import type {
  GalleryMode,
  GalleryStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  PhotoSelectionState,
} from "@prisma/client";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import { isGallerySelectionExpired } from "@/lib/gallery-constants";
import { buildEmvPixFallbackPayload } from "@/lib/pix-format";
import { computeHighResExpirationDate } from "@/lib/plan-retention";
import {
  isGalleryContractSettled,
  syncDeliveredGalleryUnlockState,
} from "@/services/gallery.service";
import { resolveActiveGatewayContext } from "@/services/gateway-connection.service";
import { calculateExtraPhotosOrder } from "@/services/pricing.service";

export interface SerializedPublicPricingTier {
  id: string;
  minExtraCount: number;
  maxExtraCount: number | null;
  pricePerPhoto: number;
}

export interface SerializedPublicPhoto {
  id: string;
  originalFilename: string;
  width: number | null;
  height: number | null;
  thumbUrl: string;
  previewWatermarkUrl: string;
  selectionState: PhotoSelectionState;
  clientComment: string | null;
  selectedAt: string | null;
  isUnlockedForDownload: boolean;
  hasFinalTreated: boolean;
}

export interface SerializedPublicExtraOrder {
  id: string;
  extraPhotosCount: number;
  unitPriceApplied: number;
  baseAmount?: number;
  totalAmount: number;
  grossAmount?: number;
  gatewayFee?: number;
  platformSplitFee?: number;
  status: PaymentStatus;
  method: PaymentMethod;
  gatewayProvider?: PaymentProvider;
  externalPaymentId?: string | null;
  checkoutUrl?: string | null;
  gatewayConfigured?: boolean;
  asaasPaymentId: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPastePayload: string | null;
  asaasInvoiceUrl: string | null;
  pixKey: string | null;
  pixKeyType: string | null;
  asaasConfigured: boolean;
  sandboxAllowed?: boolean;
  createdAt: string;
  paidAt: string | null;
}

export interface SerializedPublicGallery {
  id: string;
  publicToken: string;
  requiresPin: boolean;
  isPinAuthorized: boolean;
  title: string;
  mode: GalleryMode;
  status: GalleryStatus;
  selectionDeadline: string | null;
  isSelectionExpired: boolean;
  includedPhotosLimit: number;
  baseExtraPhotoPrice: number;
  requireContractPaidToDownload: boolean;
  contractSettled: boolean;
  contractBlockingReason: string | null;
  totalSelectedCount: number;
  extraSelectedCount: number;
  extraPhotosTotalAmount: number;
  appliedUnitPrice: number;
  nextTierHint: string | null;
  selectionSubmittedAt: string | null;
  deliveredAt: string | null;
  highResExpiresAt?: string | null;
  archivedAt?: string | null;
  coverBannerUrl?: string | null;
  welcomeMessage?: string | null;
  studioDisplayName: string;
  studioLogoUrl: string | null;
  studioPhone: string;
  studioEmail: string;
  clientName: string;
  pricingTiers: SerializedPublicPricingTier[];
  photos: SerializedPublicPhoto[];
  activeOrder: SerializedPublicExtraOrder | null;
}

export const buildFallbackPixPayload = buildEmvPixFallbackPayload;

export async function loadPublicGalleryData(
  galleryToken: string
): Promise<SerializedPublicGallery | null> {
  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    include: {
      photographer: {
        select: {
          name: true,
          studioName: true,
          logoUrl: true,
          phone: true,
          email: true,
          planTier: true,
          pixKey: true,
          pixKeyType: true,
          asaasApiKeyEncrypted: true,
        },
      },
      client: {
        select: { name: true },
      },
      contract: {
        select: {
          status: true,
          totalAmount: true,
          paidAmount: true,
          payments: {
            select: { status: true },
          },
        },
      },
      pricingTiers: {
        orderBy: { minExtraCount: "asc" },
      },
      photos: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          originalFilename: true,
          width: true,
          height: true,
          thumbUrl: true,
          previewWatermarkUrl: true,
          selectionState: true,
          clientComment: true,
          selectedAt: true,
          isUnlockedForDownload: true,
          finalTreatedKey: true,
        },
      },
      extraPhotoOrders: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          paymentTransaction: {
            select: {
              method: true,
              status: true,
              gatewayProvider: true,
              baseAmount: true,
              grossAmount: true,
              gatewayFee: true,
              platformSplitFee: true,
              externalPaymentId: true,
              checkoutUrl: true,
              asaasPaymentId: true,
              pixQrCodeBase64: true,
              pixCopyPastePayload: true,
              asaasInvoiceUrl: true,
            },
          },
        },
      },
    },
  });

  if (!gallery) {
    return null;
  }

  const isPinAuthorized = await isCurrentRequestPinAuthorized({
    galleryId: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
  });

  const studioDisplayName =
    gallery.photographer.studioName || gallery.photographer.name;

  if (!isPinAuthorized) {
    return {
      id: gallery.id,
      publicToken: gallery.publicToken,
      requiresPin: true,
      isPinAuthorized: false,
      title: gallery.title,
      mode: gallery.mode,
      status: "AWAITING_SELECTION",
      selectionDeadline: null,
      isSelectionExpired: false,
      includedPhotosLimit: 0,
      baseExtraPhotoPrice: 0,
      requireContractPaidToDownload: false,
      contractSettled: false,
      contractBlockingReason: null,
      totalSelectedCount: 0,
      extraSelectedCount: 0,
      extraPhotosTotalAmount: 0,
      appliedUnitPrice: 0,
      nextTierHint: null,
      selectionSubmittedAt: null,
      deliveredAt: null,
      highResExpiresAt: null,
      archivedAt: null,
      coverBannerUrl: null,
      welcomeMessage: null,
      studioDisplayName,
      studioLogoUrl: gallery.photographer.logoUrl ?? null,
      studioPhone: "",
      studioEmail: "",
      clientName: "Cliente",
      pricingTiers: [],
      photos: [],
      activeOrder: null,
    };
  }

  const settlement = isGalleryContractSettled({
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contract: gallery.contract,
  });

  const needsUnlockSync =
    gallery.status === "DELIVERED" &&
    settlement.settled &&
    gallery.photos.some(
      (p) =>
        p.selectionState !== "UNSELECTED" &&
        !p.isUnlockedForDownload &&
        (gallery.mode === "READY_TO_DOWNLOAD" || Boolean(p.finalTreatedKey))
    );

  if (needsUnlockSync) {
    await syncDeliveredGalleryUnlockState(db, {
      galleryId: gallery.id,
      mode: gallery.mode,
      status: gallery.status,
      contractSettled: settlement.settled,
    });
    for (const p of gallery.photos) {
      if (
        p.selectionState !== "UNSELECTED" &&
        (gallery.mode === "READY_TO_DOWNLOAD" || Boolean(p.finalTreatedKey))
      ) {
        p.isUnlockedForDownload = true;
      }
    }
  }

  const tiers: SerializedPublicPricingTier[] = gallery.pricingTiers.map((t) => ({
    id: t.id,
    minExtraCount: t.minExtraCount,
    maxExtraCount: t.maxExtraCount,
    pricePerPhoto: Number(t.pricePerPhoto),
  }));

  const selectedCount = gallery.photos.filter(
    (p) => p.selectionState !== "UNSELECTED"
  ).length;

  const summary = calculateExtraPhotosOrder(
    selectedCount,
    gallery.includedPhotosLimit,
    Number(gallery.baseExtraPhotoPrice),
    tiers
  );

  const latestOrder = gallery.extraPhotoOrders[0] ?? null;
  const gatewayCtx = await resolveActiveGatewayContext(gallery.photographerId).catch(
    () => null
  );
  const gatewayConfigured =
    gatewayCtx?.configured ?? Boolean(gallery.photographer.asaasApiKeyEncrypted);
  const tx = latestOrder?.paymentTransaction ?? null;
  const effectiveCheckoutUrl = tx?.checkoutUrl ?? tx?.asaasInvoiceUrl ?? null;

  const activeOrder: SerializedPublicExtraOrder | null =
    isPinAuthorized && latestOrder
      ? {
          id: latestOrder.id,
          extraPhotosCount: latestOrder.extraPhotosCount,
          unitPriceApplied: Number(latestOrder.unitPriceApplied),
          baseAmount: Number(tx?.baseAmount ?? latestOrder.totalAmount),
          totalAmount: Number(tx?.grossAmount ?? latestOrder.totalAmount),
          grossAmount: Number(tx?.grossAmount ?? latestOrder.totalAmount),
          gatewayFee: Number(tx?.gatewayFee ?? 0),
          platformSplitFee: Number(tx?.platformSplitFee ?? 0),
          status: latestOrder.status,
          method: tx?.method ?? "PIX",
          gatewayProvider:
            tx?.gatewayProvider ?? gatewayCtx?.provider ?? "ASAAS",
          externalPaymentId: tx?.externalPaymentId ?? tx?.asaasPaymentId ?? null,
          checkoutUrl: effectiveCheckoutUrl,
          gatewayConfigured,
          asaasPaymentId: tx?.asaasPaymentId ?? null,
          pixQrCodeBase64: tx?.pixQrCodeBase64 ?? null,
          pixCopyPastePayload: tx?.pixCopyPastePayload ?? null,
          asaasInvoiceUrl: effectiveCheckoutUrl,
          pixKey: gallery.photographer.pixKey,
          pixKeyType: gallery.photographer.pixKeyType,
          asaasConfigured: gatewayConfigured,
          sandboxAllowed: process.env.NODE_ENV !== "production",
          createdAt: latestOrder.createdAt.toISOString(),
          paidAt: latestOrder.paidAt ? latestOrder.paidAt.toISOString() : null,
        }
      : null;

  const coverPhoto =
    (gallery.coverPhotoId
      ? gallery.photos.find((p) => p.id === gallery.coverPhotoId)
      : null) ?? gallery.photos[0] ?? null;

  return {
    id: gallery.id,
    publicToken: gallery.publicToken,
    requiresPin: Boolean(gallery.accessPin),
    isPinAuthorized,
    title: gallery.title,
    mode: gallery.mode,
    status: gallery.status,
    selectionDeadline: gallery.selectionDeadline
      ? gallery.selectionDeadline.toISOString()
      : null,
    isSelectionExpired: isGallerySelectionExpired(gallery.selectionDeadline),
    includedPhotosLimit: gallery.includedPhotosLimit,
    baseExtraPhotoPrice: Number(gallery.baseExtraPhotoPrice),
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contractSettled: settlement.settled,
    contractBlockingReason: settlement.blockingReason,
    totalSelectedCount: selectedCount,
    extraSelectedCount: summary.extraCount,
    extraPhotosTotalAmount: summary.extraTotalAmount,
    appliedUnitPrice: summary.appliedUnitPrice,
    nextTierHint: summary.nextTierHint,
    selectionSubmittedAt: gallery.selectionSubmittedAt
      ? gallery.selectionSubmittedAt.toISOString()
      : null,
    deliveredAt: gallery.deliveredAt ? gallery.deliveredAt.toISOString() : null,
    highResExpiresAt: gallery.deliveredAt
      ? computeHighResExpirationDate(
          gallery.deliveredAt,
          gallery.photographer.planTier
        ).toISOString()
      : null,
    archivedAt: gallery.archivedAt ? gallery.archivedAt.toISOString() : null,
    coverBannerUrl: isPinAuthorized
      ? (coverPhoto?.previewWatermarkUrl || coverPhoto?.thumbUrl || null)
      : null,
    welcomeMessage: gallery.welcomeMessage ?? null,
    studioDisplayName,
    studioLogoUrl: gallery.photographer.logoUrl ?? null,
    studioPhone: gallery.photographer.phone,
    studioEmail: gallery.photographer.email,
    clientName: gallery.client.name,
    pricingTiers: isPinAuthorized ? tiers : [],
    photos: isPinAuthorized
      ? gallery.photos.map((p) => ({
          id: p.id,
          originalFilename: p.originalFilename,
          width: p.width,
          height: p.height,
          thumbUrl: p.thumbUrl,
          previewWatermarkUrl: p.previewWatermarkUrl,
          selectionState: p.selectionState,
          clientComment: p.clientComment,
          selectedAt: p.selectedAt ? p.selectedAt.toISOString() : null,
          isUnlockedForDownload: p.isUnlockedForDownload,
          hasFinalTreated: Boolean(p.finalTreatedKey),
        }))
      : [],
    activeOrder,
  };
}

