import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { withApiIdempotency } from "@/lib/idempotency";
import {
  enqueueAndProcessPhoto,
  isStorageQuotaExceededError,
} from "@/lib/queues";
import {
  deleteStorageObjects,
  headStorageObject,
  sanitizeOriginalFilename,
} from "@/lib/r2";
import { confirmPhotoUploadSchema } from "@/lib/validators";

export const runtime = "nodejs";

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
    select: { id: true, mode: true },
  });

  if (!gallery) {
    return NextResponse.json(
      { error: "Galeria não encontrada para este estúdio." },
      { status: 404 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = confirmPhotoUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Dados de confirmação de upload inválidos.",
      },
      { status: 400 }
    );
  }

  const expectedPrefix = `tenants/${photographerId}/galleries/${galleryId}/originals/${parsed.data.photoId}.`;
  if (!parsed.data.originalKey.startsWith(expectedPrefix)) {
    return NextResponse.json(
      { error: "Chave de armazenamento não pertence a esta galeria." },
      { status: 403 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/galleries/${galleryId}/photos/confirm:tenant_${photographerId}`,
      body: parsed.data,
    },
    async () => {
      const head = await headStorageObject("private", parsed.data.originalKey);
      if (!head.exists || head.contentLength <= 0) {
        return NextResponse.json(
          {
            error:
              "Arquivo original não localizado no bucket privado. Refaça o upload.",
          },
          { status: 422 }
        );
      }

      const [existingPhoto, freshQuota] = await Promise.all([
        db.galleryPhoto.findUnique({
          where: { id: parsed.data.photoId },
          select: { id: true },
        }),
        db.photographer.findUnique({
          where: { id: photographerId },
          select: { storageUsedBytes: true, storageLimitBytes: true },
        }),
      ]);

      if (
        gallery.mode === "READY_TO_DOWNLOAD" &&
        !existingPhoto &&
        freshQuota &&
        freshQuota.storageUsedBytes + BigInt(head.contentLength) >
          freshQuota.storageLimitBytes
      ) {
        await deleteStorageObjects([
          { bucket: "private", key: parsed.data.originalKey },
        ]).catch(() => undefined);
        return NextResponse.json(
          {
            error:
              "Espaço insuficiente na sua cota de armazenamento R2 para concluir este upload.",
          },
          { status: 413 }
        );
      }

      try {
        const cleanFilename = sanitizeOriginalFilename(
          parsed.data.originalFilename
        );
        const { result, viaQueue } = await enqueueAndProcessPhoto({
          galleryId,
          photographerId,
          photoId: parsed.data.photoId,
          originalKey: parsed.data.originalKey,
          originalFilename: cleanFilename,
          fileSizeBytes: head.contentLength,
        });

        const photo = await db.galleryPhoto.findUnique({
          where: { id: result.photoId },
          select: {
            id: true,
            originalFilename: true,
            fileSizeBytes: true,
            width: true,
            height: true,
            thumbUrl: true,
            previewWatermarkUrl: true,
            selectionState: true,
            clientComment: true,
            isUnlockedForDownload: true,
            finalTreatedKey: true,
            createdAt: true,
          },
        });

        if (!photo) {
          throw new Error("Foto processada não encontrada no banco.");
        }

        return NextResponse.json({
          viaQueue,
          photo: {
            id: photo.id,
            originalFilename: photo.originalFilename,
            fileSizeBytes: Number(photo.fileSizeBytes),
            width: photo.width,
            height: photo.height,
            thumbUrl: photo.thumbUrl,
            previewWatermarkUrl: photo.previewWatermarkUrl,
            selectionState: photo.selectionState,
            clientComment: photo.clientComment,
            isUnlockedForDownload: photo.isUnlockedForDownload,
            hasFinalTreated: Boolean(photo.finalTreatedKey),
            createdAt: photo.createdAt.toISOString(),
          },
        });
      } catch (err) {
        if (isStorageQuotaExceededError(err)) {
          return NextResponse.json(
            {
              error:
                "Espaço insuficiente na sua cota de armazenamento R2 para concluir este upload.",
            },
            { status: 413 }
          );
        }
        console.error("[photos/confirm]", err);
        return NextResponse.json(
          {
            error:
              "Não foi possível processar a miniatura WebP e a marca d'água desta imagem.",
          },
          { status: 500 }
        );
      }
    }
  );
}
