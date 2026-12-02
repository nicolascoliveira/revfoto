import type { Metadata } from "next";
import { headers } from "next/headers";
import { requirePhotographerSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { getStorageMode } from "@/lib/r2";
import { GalleriesManager } from "@/components/galleries/galleries-manager";
import type {
  GalleryClientOption,
  GalleryContractOption,
  SerializedGallery,
} from "@/app/(dashboard)/galleries/actions";

export const metadata: Metadata = {
  title: "Galerias",
};

export default async function GalleriesPage({
  searchParams,
}: {
  searchParams?: Promise<{ new?: string; contractId?: string }>;
}) {
  const photographer = await requirePhotographerSession();
  const resolvedParams = searchParams ? await searchParams : undefined;
  const initialCreateOpen = resolvedParams?.new === "1";
  const initialContractId = resolvedParams?.contractId ?? null;
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") || "http";
  const baseUrl = host
    ? `${proto}://${host}`
    : (process.env.NEXTAUTH_URL || "http://localhost:3000");

  const [galleries, clients, contracts] = await Promise.all([
    db.gallery.findMany({
      where: { photographerId: photographer.photographerId },
      include: {
        client: { select: { id: true, name: true, phone: true } },
        contract: {
          select: {
            id: true,
            status: true,
            proposal: { select: { title: true } },
          },
        },
        pricingTiers: {
          orderBy: { minExtraCount: "asc" },
        },
        photos: {
          take: 1,
          orderBy: { createdAt: "asc" },
          select: { id: true, thumbUrl: true },
        },
        _count: { select: { photos: true } },
      },
      orderBy: { createdAt: "desc" },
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

  const missingCoverIds = Array.from(
    new Set(
      galleries
        .filter(
          (gal) =>
            Boolean(gal.coverPhotoId) &&
            gal.photos[0]?.id !== gal.coverPhotoId
        )
        .map((gal) => gal.coverPhotoId!)
    )
  );

  const explicitCovers =
    missingCoverIds.length > 0
      ? await db.galleryPhoto.findMany({
          where: {
            id: { in: missingCoverIds },
            gallery: { photographerId: photographer.photographerId },
          },
          select: { id: true, thumbUrl: true },
        })
      : [];
  const coverThumbMap = new Map(explicitCovers.map((p) => [p.id, p.thumbUrl]));

  const initialGalleries: SerializedGallery[] = galleries.map((gal) => ({
    id: gal.id,
    publicToken: gal.publicToken,
    accessPin: gal.accessPin,
    title: gal.title,
    clientId: gal.clientId,
    clientName: gal.client.name,
    clientPhone: gal.client.phone,
    contractId: gal.contractId,
    contractTitle: gal.contract?.proposal.title ?? null,
    contractStatus: gal.contract?.status ?? null,
    mode: gal.mode,
    status: gal.status,
    selectionDeadline: gal.selectionDeadline
      ? gal.selectionDeadline.toISOString()
      : null,
    includedPhotosLimit: gal.includedPhotosLimit,
    baseExtraPhotoPrice: Number(gal.baseExtraPhotoPrice),
    requireContractPaidToDownload: gal.requireContractPaidToDownload,
    applyWatermark: gal.applyWatermark,
    totalSelectedCount: gal.totalSelectedCount,
    extraSelectedCount: gal.extraSelectedCount,
    extraPhotosTotalAmount: Number(gal.extraPhotosTotalAmount),
    photosCount: gal._count.photos,
    coverThumbUrl:
      (gal.coverPhotoId
        ? coverThumbMap.get(gal.coverPhotoId) ??
          (gal.photos[0]?.id === gal.coverPhotoId
            ? gal.photos[0].thumbUrl
            : null)
        : null) ??
      gal.photos[0]?.thumbUrl ??
      null,
    coverPhotoId: gal.coverPhotoId,
    welcomeMessage: gal.welcomeMessage,
    deliveredAt: gal.deliveredAt ? gal.deliveredAt.toISOString() : null,
    archivedAt: gal.archivedAt ? gal.archivedAt.toISOString() : null,
    pricingTiers: gal.pricingTiers.map((t) => ({
      id: t.id,
      minExtraCount: t.minExtraCount,
      maxExtraCount: t.maxExtraCount,
      pricePerPhoto: Number(t.pricePerPhoto),
    })),
    createdAt: gal.createdAt.toISOString(),
    updatedAt: gal.updatedAt.toISOString(),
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
    <GalleriesManager
      initialGalleries={initialGalleries}
      clients={clientOptions}
      contracts={contractOptions}
      storageUsedBytes={Number(photographer.storageUsedBytes)}
      storageLimitBytes={Number(photographer.storageLimitBytes)}
      storageMode={getStorageMode()}
      initialWatermarkUrl={photographer.watermarkImageUrl}
      initialWatermarkOpacity={photographer.watermarkOpacity}
      studioLabel={photographer.studioName || photographer.name}
      baseUrl={baseUrl}
      initialCreateOpen={initialCreateOpen}
      initialContractId={initialContractId}
    />
  );
}
