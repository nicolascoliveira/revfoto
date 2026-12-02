import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { withServiceDb } from "@/lib/db";
import {
  buildStudioLogoKey,
  deleteStorageObjects,
  extractPublicKeyFromUrl,
  getPublicAssetUrl,
  headStorageObject,
  isPublicDerivativeKey,
  putStorageObjectBuffer,
} from "@/lib/r2";
import { normalizeStudioLogoPng } from "@/services/image-processing.service";

export const runtime = "nodejs";

const MAX_LOGO_BYTES = 5 * 1024 * 1024;

function safeRevalidateBrandingPaths(): void {
  try {
    revalidatePath("/settings");
    revalidatePath("/dashboard");
  } catch {
    // Contexto fora do HTTP Next.js
  }
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Selecione uma imagem PNG, WebP ou JPG para a logo do estúdio." },
      { status: 400 }
    );
  }

  if (file.size <= 0 || file.size > MAX_LOGO_BYTES) {
    return NextResponse.json(
      { error: "A logo deve ter entre 1 byte e 5 MB." },
      { status: 400 }
    );
  }

  try {
    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const normalized = await normalizeStudioLogoPng(rawBuffer);
    const newBytes = BigInt(normalized.pngBuffer.length);
    const newKey = buildStudioLogoKey(photographerId);

    await putStorageObjectBuffer({
      bucket: "public",
      key: newKey,
      buffer: normalized.pngBuffer,
      contentType: "image/png",
    });

    const publicUrl = getPublicAssetUrl(newKey);

    const txResult = await withServiceDb(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
      const existing = await tx.photographer.findUnique({
        where: { id: photographerId },
        select: {
          logoUrl: true,
          storageUsedBytes: true,
          storageLimitBytes: true,
        },
      });

      if (!existing) {
        return { missing: true as const, quotaExceeded: false as const };
      }

      const oldKey = existing.logoUrl
        ? extractPublicKeyFromUrl(existing.logoUrl)
        : null;
      let oldBytes = BigInt(0);
      if (oldKey && oldKey !== newKey && isPublicDerivativeKey(oldKey)) {
        const oldHead = await headStorageObject("public", oldKey).catch(() => ({
          exists: false,
          contentLength: 0,
        }));
        if (oldHead.exists && oldHead.contentLength > 0) {
          oldBytes = BigInt(oldHead.contentLength);
        }
      }

      const baseUsed =
        existing.storageUsedBytes > oldBytes
          ? existing.storageUsedBytes - oldBytes
          : BigInt(0);
      const nextUsed = baseUsed + newBytes;

      if (nextUsed > existing.storageLimitBytes) {
        return { missing: false as const, quotaExceeded: true as const };
      }

      await tx.photographer.update({
        where: { id: photographerId },
        data: {
          logoUrl: publicUrl,
          storageUsedBytes: nextUsed,
        },
      });

      return {
        missing: false as const,
        quotaExceeded: false as const,
        oldKeyToDelete: oldKey,
      };
    });

    if (txResult.missing || txResult.quotaExceeded) {
      await deleteStorageObjects([{ bucket: "public", key: newKey }]).catch(
        () => undefined
      );
      return NextResponse.json(
        {
          error: txResult.missing
            ? "Estúdio não encontrado."
            : "Cota de armazenamento R2 insuficiente para esta logo.",
        },
        { status: txResult.missing ? 404 : 413 }
      );
    }

    if (
      txResult.oldKeyToDelete &&
      txResult.oldKeyToDelete !== newKey &&
      isPublicDerivativeKey(txResult.oldKeyToDelete)
    ) {
      await deleteStorageObjects([
        { bucket: "public", key: txResult.oldKeyToDelete },
      ]).catch(() => undefined);
    }

    safeRevalidateBrandingPaths();
    return NextResponse.json({
      logoUrl: publicUrl,
      width: normalized.width,
      height: normalized.height,
    });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível processar esta imagem de logo." },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const oldKey = await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
    const photographer = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: { logoUrl: true, storageUsedBytes: true },
    });

    const candidateKey = photographer?.logoUrl
      ? extractPublicKeyFromUrl(photographer.logoUrl)
      : null;
    let freedBytes = BigInt(0);
    if (candidateKey && isPublicDerivativeKey(candidateKey)) {
      const head = await headStorageObject("public", candidateKey).catch(() => ({
        exists: false,
        contentLength: 0,
      }));
      if (head.exists && head.contentLength > 0) {
        freedBytes = BigInt(head.contentLength);
      }
    }

    const currentUsed = photographer?.storageUsedBytes ?? BigInt(0);
    const nextUsed =
      currentUsed > freedBytes ? currentUsed - freedBytes : BigInt(0);

    await tx.photographer.update({
      where: { id: photographerId },
      data: {
        logoUrl: null,
        storageUsedBytes: nextUsed,
      },
    });

    return candidateKey;
  });

  if (oldKey && isPublicDerivativeKey(oldKey)) {
    await deleteStorageObjects([{ bucket: "public", key: oldKey }]).catch(
      () => undefined
    );
  }

  safeRevalidateBrandingPaths();
  return NextResponse.json({ logoUrl: null });
}
