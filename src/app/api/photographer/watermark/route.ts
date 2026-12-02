import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  buildWatermarkKey,
  deleteStorageObjects,
  extractPublicKeyFromUrl,
  getPublicAssetUrl,
  headStorageObject,
  isPublicDerivativeKey,
  putStorageObjectBuffer,
} from "@/lib/r2";
import {
  clampWatermarkScale,
  normalizePhotographerWatermarkPng,
  normalizeWatermarkPatternMode,
  WATERMARK_PATTERN_MODES,
} from "@/services/image-processing.service";

export const runtime = "nodejs";

const MAX_WATERMARK_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json(
      { error: "Envie um arquivo de imagem válido para a marca d'água." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const rawOpacity = formData.get("opacity");
  const rawPatternMode = formData.get("patternMode");
  const rawScale = formData.get("scale");
  const parsedOpacity =
    typeof rawOpacity === "string" && rawOpacity.trim() !== ""
      ? Math.min(100, Math.max(10, Math.round(Number(rawOpacity))))
      : undefined;
  const parsedPatternMode =
    typeof rawPatternMode === "string" && rawPatternMode.trim() !== ""
      ? normalizeWatermarkPatternMode(rawPatternMode)
      : undefined;
  const parsedScale =
    typeof rawScale === "string" && rawScale.trim() !== ""
      ? clampWatermarkScale(Number(rawScale))
      : undefined;

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Selecione um arquivo PNG, WebP ou JPG para a marca d'água." },
      { status: 400 }
    );
  }

  if (file.size <= 0 || file.size > MAX_WATERMARK_BYTES) {
    return NextResponse.json(
      { error: "A marca d'água deve ter entre 1 byte e 5 MB." },
      { status: 400 }
    );
  }

  try {
    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const normalized = await normalizePhotographerWatermarkPng(rawBuffer);
    const newBytes = BigInt(normalized.pngBuffer.length);

    const newKey = buildWatermarkKey(photographerId);
    await putStorageObjectBuffer({
      bucket: "public",
      key: newKey,
      buffer: normalized.pngBuffer,
      contentType: "image/png",
    });

    const publicUrl = getPublicAssetUrl(newKey);

    const txResult = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;

      const photographer = await tx.photographer.findUnique({
        where: { id: photographerId },
        select: {
          watermarkImageUrl: true,
          watermarkOpacity: true,
          storageUsedBytes: true,
          storageLimitBytes: true,
        },
      });

      if (!photographer) {
        return { quotaExceeded: false as const, missing: true as const };
      }

      const oldKey = photographer.watermarkImageUrl
        ? extractPublicKeyFromUrl(photographer.watermarkImageUrl)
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
        photographer.storageUsedBytes > oldBytes
          ? photographer.storageUsedBytes - oldBytes
          : BigInt(0);
      const nextUsed = baseUsed + newBytes;

      if (nextUsed > photographer.storageLimitBytes) {
        return {
          quotaExceeded: true as const,
          missing: false as const,
        };
      }

      const updated = await tx.photographer.update({
        where: { id: photographerId },
        data: {
          watermarkImageUrl: publicUrl,
          storageUsedBytes: nextUsed,
          ...(parsedOpacity !== undefined && Number.isFinite(parsedOpacity)
            ? { watermarkOpacity: parsedOpacity }
            : {}),
          ...(parsedPatternMode ? { watermarkPatternMode: parsedPatternMode } : {}),
          ...(parsedScale !== undefined ? { watermarkScale: parsedScale } : {}),
        },
        select: {
          watermarkImageUrl: true,
          watermarkOpacity: true,
          watermarkPatternMode: true,
          watermarkScale: true,
        },
      });

      return {
        quotaExceeded: false as const,
        missing: false as const,
        oldKeyToDelete: oldKey,
        updated,
      };
    });

    if (txResult.missing) {
      await deleteStorageObjects([{ bucket: "public", key: newKey }]).catch(
        () => undefined
      );
      return NextResponse.json(
        { error: "Estúdio não encontrado." },
        { status: 404 }
      );
    }

    if (txResult.quotaExceeded) {
      await deleteStorageObjects([{ bucket: "public", key: newKey }]).catch(
        () => undefined
      );
      return NextResponse.json(
        {
          error:
            "Espaço insuficiente na sua cota de armazenamento R2 para salvar esta marca d'água.",
        },
        { status: 413 }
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

    return NextResponse.json({
      watermarkImageUrl: txResult.updated.watermarkImageUrl,
      watermarkOpacity: txResult.updated.watermarkOpacity,
      watermarkPatternMode: txResult.updated.watermarkPatternMode,
      watermarkScale: txResult.updated.watermarkScale,
      width: normalized.width,
      height: normalized.height,
    });
  } catch (err) {
    console.error("[photographer/watermark POST]", err);
    return NextResponse.json(
      { error: "Não foi possível processar esta imagem de marca d'água." },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const updateData: {
    watermarkOpacity?: number;
    watermarkPatternMode?: string;
    watermarkScale?: number;
  } = {};

  if (body?.watermarkOpacity !== undefined) {
    const opacity = Number(body.watermarkOpacity);
    if (!Number.isFinite(opacity) || opacity < 10 || opacity > 100) {
      return NextResponse.json(
        { error: "A opacidade deve estar entre 10% e 100%." },
        { status: 400 }
      );
    }
    updateData.watermarkOpacity = Math.round(opacity);
  }

  if (body?.watermarkPatternMode !== undefined) {
    const mode = String(body.watermarkPatternMode).trim();
    if (
      !WATERMARK_PATTERN_MODES.includes(
        mode as (typeof WATERMARK_PATTERN_MODES)[number]
      )
    ) {
      return NextResponse.json(
        { error: "Modo de repetição de marca d'água inválido." },
        { status: 400 }
      );
    }
    updateData.watermarkPatternMode = mode;
  }

  if (body?.watermarkScale !== undefined) {
    const scale = Number(body.watermarkScale);
    if (!Number.isFinite(scale) || scale < 60 || scale > 150) {
      return NextResponse.json(
        { error: "A escala da marca d'água deve estar entre 60% e 150%." },
        { status: 400 }
      );
    }
    updateData.watermarkScale = Math.round(scale);
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json(
      { error: "Informe ao menos uma configuração de marca d'água para atualizar." },
      { status: 400 }
    );
  }

  const updated = await db.photographer.update({
    where: { id: photographerId },
    data: updateData,
    select: {
      watermarkImageUrl: true,
      watermarkOpacity: true,
      watermarkPatternMode: true,
      watermarkScale: true,
    },
  });

  return NextResponse.json(updated);
}

export async function DELETE() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const oldKey = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
    const photographer = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: { watermarkImageUrl: true, storageUsedBytes: true },
    });

    const candidateKey = photographer?.watermarkImageUrl
      ? extractPublicKeyFromUrl(photographer.watermarkImageUrl)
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
        watermarkImageUrl: null,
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

  return NextResponse.json({ watermarkImageUrl: null });
}

