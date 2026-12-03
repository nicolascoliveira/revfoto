import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import { createPresignedDownloadGetUrl } from "@/lib/r2";
import {
  isGalleryContractSettled,
  syncDeliveredGalleryUnlockState,
} from "@/services/gallery.service";
import { notifyGalleryDownloaded } from "@/services/notification.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ galleryToken: string; photoId: string }> }
) {
  const { galleryToken, photoId } = await context.params;

  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    select: {
      id: true,
      photographerId: true,
      title: true,
      publicToken: true,
      accessPin: true,
      mode: true,
      status: true,
      requireContractPaidToDownload: true,
      client: { select: { name: true } },
      photographer: { select: { name: true, phone: true, email: true } },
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
      { error: "Galeria não encontrada." },
      { status: 404 }
    );
  }

  const authorized = await isCurrentRequestPinAuthorized({
    galleryId: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
  });

  if (!authorized) {
    return NextResponse.json(
      { error: "PIN obrigatório para baixar fotos." },
      { status: 403 }
    );
  }

  const photo = await db.galleryPhoto.findFirst({
    where: {
      id: photoId,
      galleryId: gallery.id,
    },
    select: {
      id: true,
      originalFilename: true,
      originalStorageKey: true,
      finalTreatedKey: true,
      selectionState: true,
      isUnlockedForDownload: true,
    },
  });

  if (!photo) {
    return NextResponse.json(
      { error: "Foto não encontrada nesta galeria." },
      { status: 404 }
    );
  }

  if (gallery.status !== "DELIVERED") {
    return NextResponse.json(
      {
        error:
          "Esta galeria não está liberada para download em alta resolução no momento.",
      },
      { status: 409 }
    );
  }

  if (photo.selectionState === "UNSELECTED") {
    return NextResponse.json(
      {
        error:
          "Esta foto não está incluída na seleção liberada para download.",
      },
      { status: 403 }
    );
  }

  const settlement = isGalleryContractSettled({
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contract: gallery.contract,
  });

  if (!settlement.settled) {
    return NextResponse.json(
      {
        error:
          settlement.blockingReason ||
          "Download aguardando quitação integral do contrato.",
      },
      { status: 403 }
    );
  }

  let isUnlocked = photo.isUnlockedForDownload;
  if (
    !isUnlocked &&
    (gallery.mode === "READY_TO_DOWNLOAD" || Boolean(photo.finalTreatedKey))
  ) {
    await syncDeliveredGalleryUnlockState(db, {
      galleryId: gallery.id,
      mode: gallery.mode,
      status: gallery.status,
      contractSettled: settlement.settled,
    });
    const refreshedPhoto = await db.galleryPhoto.findUnique({
      where: { id: photo.id },
      select: { isUnlockedForDownload: true },
    });
    isUnlocked = Boolean(refreshedPhoto?.isUnlockedForDownload);
  }

  if (!isUnlocked) {
    return NextResponse.json(
      {
        error:
          "Download em alta resolução bloqueado para esta foto no momento.",
      },
      { status: 403 }
    );
  }

  if (gallery.mode === "PROOFING_FIRST" && !photo.finalTreatedKey) {
    return NextResponse.json(
      {
        error:
          "A versão final tratada desta foto ainda está sendo enviada pelo estúdio.",
      },
      { status: 409 }
    );
  }

  const targetKey = photo.finalTreatedKey || photo.originalStorageKey;
  const downloadUrl = await createPresignedDownloadGetUrl({
    key: targetKey,
    filename: photo.originalFilename,
    expiresInSeconds: 900,
  });

  await notifyGalleryDownloaded({
    photographerId: gallery.photographerId,
    photographerName: gallery.photographer.name,
    photographerPhone: gallery.photographer.phone,
    photographerEmail: gallery.photographer.email,
    galleryId: gallery.id,
    galleryTitle: gallery.title,
    clientName: gallery.client.name,
    downloadKind: "PHOTO",
  }).catch(() => undefined);

  return NextResponse.json({ downloadUrl, expiresInSeconds: 900 });
}

