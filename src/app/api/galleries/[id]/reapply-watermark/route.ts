import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { processPhotoJob } from "@/lib/queues";

export const runtime = "nodejs";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes fora do contexto HTTP do Next.js
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;
  const { id: galleryId } = await context.params;

  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    select: {
      id: true,
      publicToken: true,
      applyWatermark: true,
      status: true,
      photos: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          originalStorageKey: true,
          originalFilename: true,
          fileSizeBytes: true,
        },
      },
    },
  });

  if (!gallery) {
    return NextResponse.json(
      { error: "Galeria não encontrada neste estúdio." },
      { status: 404 }
    );
  }

  if (gallery.status === "ARCHIVED") {
    return NextResponse.json(
      {
        error:
          "Galerias arquivadas não possuem mais arquivos originais disponíveis para reprocessamento.",
      },
      { status: 409 }
    );
  }

  if (gallery.photos.length === 0) {
    return NextResponse.json({
      ok: true,
      reprocessedCount: 0,
      failedCount: 0,
      totalCount: 0,
    });
  }

  const cacheBustVersion = String(Date.now());
  let reprocessedCount = 0;
  let failedCount = 0;
  const batchSize = 3;

  for (let i = 0; i < gallery.photos.length; i += batchSize) {
    const batch = gallery.photos.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map((photo) =>
        processPhotoJob({
          galleryId: gallery.id,
          photographerId,
          photoId: photo.id,
          originalKey: photo.originalStorageKey,
          originalFilename: photo.originalFilename,
          fileSizeBytes: Number(photo.fileSizeBytes),
          cacheBustVersion,
        })
      )
    );
    for (const res of results) {
      if (res.status === "fulfilled") {
        reprocessedCount += 1;
      } else {
        failedCount += 1;
      }
    }
  }

  safeRevalidatePath(`/galleries/${gallery.id}`);
  safeRevalidatePath(`/g/${gallery.publicToken}`);
  safeRevalidatePath("/galleries");

  return NextResponse.json({
    ok: true,
    reprocessedCount,
    failedCount,
    totalCount: gallery.photos.length,
    applyWatermark: gallery.applyWatermark,
  });
}
