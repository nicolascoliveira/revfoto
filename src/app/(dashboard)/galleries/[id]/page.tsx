import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requirePhotographerSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { getStorageMode } from "@/lib/r2";
import { isGalleryContractSettled } from "@/services/gallery.service";
import { GalleryWorkspace } from "@/components/galleries/gallery-workspace";
import type {
  GalleryClientOption,
  GalleryContractOption,
  SerializedGallery,
  SerializedGalleryPhoto,
} from "@/app/(dashboard)/galleries/actions";

export const metadata: Metadata = {
  title: "Gerenciar Galeria",
};

export default async function GalleryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const photographer = await requirePhotographerSession();
  const { id } = await params;

  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") || "http";
  const baseUrl = host
    ? `${proto}://${host}`
    : (process.env.NEXTAUTH_URL || "http://localhost:3000");

  const [gallery, clients, contracts] = await Promise.all([
    db.gallery.findFirst({
      where: {
        id,
        photographerId: photographer.photographerId,
      },
      include: {
        client: { select: { id: true, name: true, phone: true } },
        contract: {
          select: {
            id: true,
            status: true,
            totalAmount: true,
            paidAmount: true,
            payments: { select: { status: true } },
            proposal: { select: { title: true } },
          },
        },
        pricingTiers: {
          orderBy: { minExtraCount: "asc" },
        },
        photos: {
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    db.client.findMany({
      where: { photographerId: photographer.photographerId },
      select: { id: true, name: true, phone: true },
      orderBy: { name: "asc" },
    }),
    db.contract.findMany({
      where: { photographerId: photographer.photographerId },
      include: {
        proposal: {
          select: {
            title: true,
            includedPhotosCount: true,
            extraPhotoUnitPrice: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!gallery) {
    notFound();
  }

  const serializedGallery: SerializedGallery = {
    id: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
    title: gallery.title,
    clientId: gallery.clientId,
    clientName: gallery.client.name,
    clientPhone: gallery.client.phone,
    contractId: gallery.contractId,
    contractTitle: gallery.contract?.proposal.title ?? null,
    contractStatus: gallery.contract?.status ?? null,
    mode: gallery.mode,
    status: gallery.status,
    selectionDeadline: gallery.selectionDeadline
      ? gallery.selectionDeadline.toISOString()
      : null,
    includedPhotosLimit: gallery.includedPhotosLimit,
    baseExtraPhotoPrice: Number(gallery.baseExtraPhotoPrice),
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    applyWatermark: gallery.applyWatermark,
    totalSelectedCount: gallery.totalSelectedCount,
    extraSelectedCount: gallery.extraSelectedCount,
    extraPhotosTotalAmount: Number(gallery.extraPhotosTotalAmount),
    photosCount: gallery.photos.length,
    coverThumbUrl:
      (gallery.coverPhotoId
        ? gallery.photos.find((p) => p.id === gallery.coverPhotoId)?.thumbUrl
        : null) ??
      gallery.photos[0]?.thumbUrl ??
      null,
    coverPhotoId: gallery.coverPhotoId,
    welcomeMessage: gallery.welcomeMessage,
    deliveredAt: gallery.deliveredAt ? gallery.deliveredAt.toISOString() : null,
    archivedAt: gallery.archivedAt ? gallery.archivedAt.toISOString() : null,
    pricingTiers: gallery.pricingTiers.map((t) => ({
      id: t.id,
      minExtraCount: t.minExtraCount,
      maxExtraCount: t.maxExtraCount,
      pricePerPhoto: Number(t.pricePerPhoto),
    })),
    createdAt: gallery.createdAt.toISOString(),
    updatedAt: gallery.updatedAt.toISOString(),
  };

  const settlement = isGalleryContractSettled({
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contract: gallery.contract,
  });

  const initialPhotos: SerializedGalleryPhoto[] = gallery.photos.map((p) => ({
    id: p.id,
    originalFilename: p.originalFilename,
    fileSizeBytes: Number(p.fileSizeBytes),
    width: p.width,
    height: p.height,
    thumbUrl: p.thumbUrl,
    previewWatermarkUrl: p.previewWatermarkUrl,
    selectionState: p.selectionState,
    clientComment: p.clientComment,
    isUnlockedForDownload: p.isUnlockedForDownload,
    hasFinalTreated: Boolean(p.finalTreatedKey),
    createdAt: p.createdAt.toISOString(),
  }));

  const clientOptions: GalleryClientOption[] = clients;
  const contractOptions: GalleryContractOption[] = contracts.map((c) => ({
    id: c.id,
    clientId: c.clientId,
    title: c.proposal.title,
    status: c.status,
    includedPhotosCount: c.proposal.includedPhotosCount,
    extraPhotoUnitPrice: Number(c.proposal.extraPhotoUnitPrice),
  }));

  return (
    <GalleryWorkspace
      gallery={serializedGallery}
      initialPhotos={initialPhotos}
      clients={clientOptions}
      contracts={contractOptions}
      storageUsedBytes={Number(photographer.storageUsedBytes)}
      storageLimitBytes={Number(photographer.storageLimitBytes)}
      storageMode={getStorageMode()}
      initialWatermarkUrl={photographer.watermarkImageUrl}
      initialWatermarkOpacity={photographer.watermarkOpacity}
      initialWatermarkPatternMode={photographer.watermarkPatternMode}
      initialWatermarkScale={photographer.watermarkScale}
      studioLabel={photographer.studioName || photographer.name}
      baseUrl={baseUrl}
      contractSettled={settlement.settled}
      contractBlockingReason={settlement.blockingReason}
      photographerPlanTier={photographer.planTier}
    />
  );
}

