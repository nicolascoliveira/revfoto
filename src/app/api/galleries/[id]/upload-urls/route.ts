import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  buildOriginalPhotoKey,
  createPresignedOriginalPutUrl,
  sanitizeOriginalFilename,
} from "@/lib/r2";
import {
  getExtensionForImageMime,
  uploadUrlsRequestSchema,
} from "@/lib/validators";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const { id: galleryId } = await context.params;
  const [gallery, photographer] = await Promise.all([
    db.gallery.findFirst({
      where: { id: galleryId, photographerId },
      select: { id: true, title: true, mode: true },
    }),
    db.photographer.findUnique({
      where: { id: photographerId },
      select: { storageUsedBytes: true, storageLimitBytes: true },
    }),
  ]);

  if (!gallery || !photographer) {
    return NextResponse.json(
      { error: "Galeria não encontrada para este estúdio." },
      { status: 404 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = uploadUrlsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Metadados dos arquivos inválidos para upload.",
      },
      { status: 400 }
    );
  }

  if (gallery.mode === "READY_TO_DOWNLOAD") {
    const batchBytes = parsed.data.files.reduce(
      (sum, item) => sum + BigInt(item.sizeBytes),
      BigInt(0)
    );
    const projectedUsage = photographer.storageUsedBytes + batchBytes;
    if (projectedUsage > photographer.storageLimitBytes) {
      return NextResponse.json(
        {
          error:
            "Espaço insuficiente na sua cota de armazenamento R2 para enviar este lote. Libere espaço ou faça upgrade do plano.",
        },
        { status: 413 }
      );
    }
  }

  let runtimeMode: "r2" | "local-r2" = "local-r2";
  const uploads = await Promise.all(
    parsed.data.files.map(async (file) => {
      const photoId = `ph_${crypto.randomBytes(10).toString("hex")}`;
      const ext = getExtensionForImageMime(file.contentType);
      const originalFilename = sanitizeOriginalFilename(file.filename);
      const originalKey = buildOriginalPhotoKey(
        photographerId,
        gallery.id,
        photoId,
        ext
      );

      const presigned = await createPresignedOriginalPutUrl({
        key: originalKey,
        contentType: file.contentType,
        contentLength: file.sizeBytes,
        expiresInSeconds: 900,
      });
      runtimeMode = presigned.storageMode;

      return {
        photoId,
        originalKey,
        originalFilename,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        putUrl: presigned.putUrl,
        requiredHeaders: presigned.requiredHeaders,
      };
    })
  );

  return NextResponse.json({
    storageMode: runtimeMode,
    uploads,
  });
}

