import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  buildFinalTreatedPhotoKey,
  createPresignedOriginalPutUrl,
  sanitizeOriginalFilename,
} from "@/lib/r2";
import {
  finalUploadUrlsRequestSchema,
  getExtensionForImageMime,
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
      select: { id: true, mode: true },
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
  const parsed = finalUploadUrlsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Metadados inválidos para envio das finais tratadas.",
      },
      { status: 400 }
    );
  }

  const requestedPhotoIds = Array.from(
    new Set(parsed.data.items.map((item) => item.photoId))
  );

  const matchingPhotos = await db.galleryPhoto.findMany({
    where: {
      galleryId: gallery.id,
      id: { in: requestedPhotoIds },
    },
    select: { id: true, originalFilename: true },
  });

  if (matchingPhotos.length !== requestedPhotoIds.length) {
    return NextResponse.json(
      { error: "Uma ou mais fotos selecionadas não pertencem a esta galeria." },
      { status: 404 }
    );
  }

  const batchBytes = parsed.data.items.reduce(
    (sum, item) => sum + BigInt(item.sizeBytes),
    BigInt(0)
  );
  if (photographer.storageUsedBytes + batchBytes > photographer.storageLimitBytes) {
    return NextResponse.json(
      {
        error:
          "Espaço insuficiente na sua cota R2 para enviar as fotos finais tratadas.",
      },
      { status: 413 }
    );
  }

  let runtimeMode: "r2" | "local-r2" = "local-r2";
  const uploads = await Promise.all(
    parsed.data.items.map(async (item) => {
      const ext = getExtensionForImageMime(item.contentType);
      const finalKey = buildFinalTreatedPhotoKey(
        photographerId,
        gallery.id,
        item.photoId,
        ext
      );
      const presigned = await createPresignedOriginalPutUrl({
        key: finalKey,
        contentType: item.contentType,
        contentLength: item.sizeBytes,
        expiresInSeconds: 900,
      });
      runtimeMode = presigned.storageMode;

      return {
        photoId: item.photoId,
        finalKey,
        filename: sanitizeOriginalFilename(item.filename),
        contentType: item.contentType,
        sizeBytes: item.sizeBytes,
        putUrl: presigned.putUrl,
        requiredHeaders: presigned.requiredHeaders,
      };
    })
  );

  return NextResponse.json({ storageMode: runtimeMode, uploads });
}

