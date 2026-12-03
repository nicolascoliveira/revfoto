import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { withApiIdempotency } from "@/lib/idempotency";
import { deleteStorageObjects, headStorageObject } from "@/lib/r2";
import { confirmFinalUploadSchema } from "@/lib/validators";
import { isGalleryContractSettled } from "@/services/gallery.service";

export const runtime = "nodejs";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes ou fora do contexto Next.js HTTP
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const { id: galleryId } = await context.params;
  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    include: {
      contract: {
        select: {
          status: true,
          totalAmount: true,
          paidAmount: true,
          payments: { select: { status: true } },
        },
      },
    },
  });

  if (!gallery) {
    return NextResponse.json(
      { error: "Galeria não encontrada para este estúdio." },
      { status: 404 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = confirmFinalUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Dados inválidos para confirmar foto tratada.",
      },
      { status: 400 }
    );
  }

  const expectedPrefix = `tenants/${photographerId}/galleries/${gallery.id}/finals/${parsed.data.photoId}.`;
  if (!parsed.data.finalKey.startsWith(expectedPrefix)) {
    return NextResponse.json(
      { error: "Chave de arquivo final não pertence a esta foto." },
      { status: 403 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/galleries/${galleryId}/finals/confirm:tenant_${photographerId}`,
      body: parsed.data,
    },
    async () => {
      const photo = await db.galleryPhoto.findFirst({
        where: { id: parsed.data.photoId, galleryId: gallery.id },
        select: { id: true, finalTreatedKey: true },
      });

      if (!photo) {
        return NextResponse.json(
          { error: "Foto não encontrada nesta galeria." },
          { status: 404 }
        );
      }

      const head = await headStorageObject("private", parsed.data.finalKey);
      if (!head.exists || head.contentLength <= 0) {
        return NextResponse.json(
          { error: "Arquivo final não localizado no bucket privado R2." },
          { status: 422 }
        );
      }

      const previousHead =
        photo.finalTreatedKey && photo.finalTreatedKey !== parsed.data.finalKey
          ? await headStorageObject("private", photo.finalTreatedKey).catch(
              () => ({ exists: false, contentLength: 0 })
            )
          : null;

      const settlement = isGalleryContractSettled({
        requireContractPaidToDownload: gallery.requireContractPaidToDownload,
        contract: gallery.contract,
      });

      const shouldUnlockNow =
        gallery.status === "DELIVERED" && settlement.settled;

      const txResult = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
        await tx.$executeRaw`SELECT id FROM "GalleryPhoto" WHERE id = ${photo.id} FOR UPDATE`;

        const [freshPhoto, quota] = await Promise.all([
          tx.galleryPhoto.findUnique({
            where: { id: photo.id },
            select: {
              id: true,
              fileSizeBytes: true,
              finalTreatedKey: true,
              isUnlockedForDownload: true,
            },
          }),
          tx.photographer.findUnique({
            where: { id: photographerId },
            select: { storageUsedBytes: true, storageLimitBytes: true },
          }),
        ]);

        if (!freshPhoto) {
          return {
            found: false as const,
            quotaExceeded: false as const,
            incremented: false,
            previousFinalKey: null as string | null,
          };
        }

        const previousFinalKey = freshPhoto.finalTreatedKey;
        const previousFinalBytes =
          previousFinalKey && previousFinalKey !== parsed.data.finalKey
            ? BigInt(
                previousFinalKey === photo.finalTreatedKey &&
                  previousHead?.exists
                  ? previousHead.contentLength
                  : 0
              )
            : BigInt(0);

        const deltaBytes =
          previousFinalKey === parsed.data.finalKey
            ? BigInt(0)
            : BigInt(head.contentLength) - previousFinalBytes;

        if (
          deltaBytes > BigInt(0) &&
          (!quota ||
            quota.storageUsedBytes + deltaBytes > quota.storageLimitBytes)
        ) {
          return {
            found: true as const,
            quotaExceeded: true as const,
            incremented: false,
            previousFinalKey: null as string | null,
          };
        }

        const nextPhotoBytes =
          freshPhoto.fileSizeBytes + deltaBytes > BigInt(0)
            ? freshPhoto.fileSizeBytes + deltaBytes
            : BigInt(0);

        await tx.galleryPhoto.update({
          where: { id: photo.id },
          data: {
            finalTreatedKey: parsed.data.finalKey,
            ...(deltaBytes !== BigInt(0)
              ? { fileSizeBytes: nextPhotoBytes }
              : {}),
            ...(shouldUnlockNow ? { isUnlockedForDownload: true } : {}),
          },
        });

        if (deltaBytes !== BigInt(0) && quota) {
          const nextStorageUsed =
            quota.storageUsedBytes + deltaBytes > BigInt(0)
              ? quota.storageUsedBytes + deltaBytes
              : BigInt(0);
          await tx.photographer.update({
            where: { id: photographerId },
            data: {
              storageUsedBytes: nextStorageUsed,
            },
          });
        }

        return {
          found: true as const,
          quotaExceeded: false as const,
          incremented: deltaBytes > BigInt(0),
          previousFinalKey:
            previousFinalKey && previousFinalKey !== parsed.data.finalKey
              ? previousFinalKey
              : null,
        };
      });

      if (!txResult.found) {
        return NextResponse.json(
          { error: "Foto não encontrada nesta galeria." },
          { status: 404 }
        );
      }

      if (txResult.quotaExceeded) {
        await deleteStorageObjects([
          { bucket: "private", key: parsed.data.finalKey },
        ]).catch(() => undefined);
        return NextResponse.json(
          {
            error:
              "Espaço insuficiente na sua cota de armazenamento R2 para confirmar a foto final tratada.",
          },
          { status: 413 }
        );
      }

      if (txResult.previousFinalKey) {
        await deleteStorageObjects([
          { bucket: "private", key: txResult.previousFinalKey },
        ]).catch(() => undefined);
      }

      safeRevalidatePath(`/galleries/${gallery.id}`);
      safeRevalidatePath(`/g/${gallery.publicToken}`);

      return NextResponse.json({
        ok: true,
        photoId: photo.id,
        hasFinalTreated: true,
        storageIncremented: txResult.incremented,
        isUnlockedForDownload: shouldUnlockNow,
      });
    }
  );
}
