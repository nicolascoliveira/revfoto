import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { createPresignedDownloadGetUrl } from "@/lib/r2";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; photoId: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const { id: galleryId, photoId } = await context.params;
  const photo = await db.galleryPhoto.findFirst({
    where: {
      id: photoId,
      galleryId,
      gallery: { photographerId },
    },
    select: {
      id: true,
      originalFilename: true,
      originalStorageKey: true,
      finalTreatedKey: true,
      isUnlockedForDownload: true,
    },
  });

  if (!photo) {
    return NextResponse.json(
      { error: "Foto não encontrada nesta galeria." },
      { status: 404 }
    );
  }

  if (!photo.isUnlockedForDownload) {
    return NextResponse.json(
      {
        error:
          "Download do arquivo original bloqueado: a foto ainda não foi liberada para download (isUnlockedForDownload = false).",
      },
      { status: 403 }
    );
  }

  const targetKey = photo.finalTreatedKey || photo.originalStorageKey;
  const downloadUrl = await createPresignedDownloadGetUrl({
    key: targetKey,
    filename: photo.originalFilename,
    expiresInSeconds: 900,
  });

  return NextResponse.json({ downloadUrl, expiresInSeconds: 900 });
}

