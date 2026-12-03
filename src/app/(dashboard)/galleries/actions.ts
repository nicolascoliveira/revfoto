"use server";

import { revalidatePath } from "next/cache";
import type {
  ContractStatus,
  GalleryMode,
  GalleryStatus,
  PhotoSelectionState,
  PlanTier,
} from "@prisma/client";
import { requirePhotographerSession } from "@/lib/auth-session";
import { generatePublicBearerToken } from "@/lib/crypto";
import { db, withServiceDb } from "@/lib/db";
import {
  deleteStorageObjects,
  extractPublicKeyFromUrl,
  isPublicDerivativeKey,
  type StorageBucketKind,
} from "@/lib/r2";
import { getAppBaseUrl } from "@/lib/evolution";
import { calculateExtraPhotosOrder } from "@/services/pricing.service";
import {
  archiveDeliveredGalleryCore,
  getAllowedNextGalleryStatuses,
  isGalleryContractSettled,
} from "@/services/gallery.service";
import {
  createQueuedNotificationLog,
  dispatchStudioNotifications,
  notifyGalleryPublished,
} from "@/services/notification.service";
import { cancelPendingGalleryExtraCharges } from "@/services/payment.service";
import { gallerySchema, type GalleryInput } from "@/lib/validators";

export interface SerializedPricingTier {
  id: string;
  minExtraCount: number;
  maxExtraCount: number | null;
  pricePerPhoto: number;
}

export interface SerializedGalleryPhoto {
  id: string;
  originalFilename: string;
  fileSizeBytes: number;
  width: number | null;
  height: number | null;
  thumbUrl: string;
  previewWatermarkUrl: string;
  selectionState: PhotoSelectionState;
  clientComment: string | null;
  isUnlockedForDownload: boolean;
  hasFinalTreated: boolean;
  createdAt: string;
}

export interface SerializedGallery {
  id: string;
  publicToken: string;
  accessPin: string | null;
  title: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  contractId: string | null;
  contractTitle: string | null;
  contractStatus: ContractStatus | null;
  mode: GalleryMode;
  status: GalleryStatus;
  selectionDeadline: string | null;
  includedPhotosLimit: number;
  baseExtraPhotoPrice: number;
  requireContractPaidToDownload: boolean;
  applyWatermark: boolean;
  totalSelectedCount: number;
  extraSelectedCount: number;
  extraPhotosTotalAmount: number;
  photosCount: number;
  coverThumbUrl: string | null;
  coverPhotoId?: string | null;
  welcomeMessage?: string | null;
  deliveredAt?: string | null;
  archivedAt?: string | null;
  pricingTiers: SerializedPricingTier[];
  createdAt: string;
  updatedAt: string;
}

export interface GalleryClientOption {
  id: string;
  name: string;
  phone: string;
}

export interface GalleryContractOption {
  id: string;
  clientId: string;
  title: string;
  status: ContractStatus;
  includedPhotosCount: number;
  extraPhotoUnitPrice: number;
}

export interface GalleryActionResult {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

function mapFieldErrors(
  issues: Array<{ path: (string | number)[]; message: string }>
): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!mapped[key]) {
      mapped[key] = issue.message;
    }
  }
  return mapped;
}

function parseOptionalDate(val?: string | null): Date | null {
  if (!val || val.trim() === "") return null;
  return new Date(`${val.trim()}T23:59:59.000Z`);
}

const DEFAULT_MONTHLY_GALLERY_LIMITS: Record<PlanTier, number | null> = {
  START: null,
  PRO: null,
  STUDIO: null,
};

function getUtcMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

function normalizeTiersForCompare(
  tiers: Array<{
    minExtraCount: number;
    maxExtraCount: number | null;
    pricePerPhoto: number | string | { toString(): string };
  }>
) {
  return [...tiers]
    .sort((a, b) => a.minExtraCount - b.minExtraCount)
    .map((tier) => ({
      minExtraCount: tier.minExtraCount,
      maxExtraCount: tier.maxExtraCount ?? null,
      pricePerPhoto: Number(tier.pricePerPhoto).toFixed(2),
    }));
}

function arePricingTiersEqual(
  left: ReturnType<typeof normalizeTiersForCompare>,
  right: ReturnType<typeof normalizeTiersForCompare>
): boolean {
  if (left.length !== right.length) return false;
  return left.every(
    (item, idx) =>
      item.minExtraCount === right[idx]?.minExtraCount &&
      item.maxExtraCount === right[idx]?.maxExtraCount &&
      item.pricePerPhoto === right[idx]?.pricePerPhoto
  );
}

function revalidateGalleryPaths(galleryId?: string) {
  try {
    revalidatePath("/galleries");
    if (galleryId) {
      revalidatePath(`/galleries/${galleryId}`);
    }
    revalidatePath("/dashboard");
    revalidatePath("/settings");
  } catch {
    // Em testes fora do contexto Next.js HTTP
  }
}

export async function createGalleryAction(
  input: GalleryInput
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const parsed = gallerySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revise os dados da galeria.",
      fieldErrors: mapFieldErrors(parsed.error.issues),
    };
  }

  const normalizedContractId = parsed.data.contractId?.trim() || null;
  const sortedTiers = [...parsed.data.pricingTiers].sort(
    (a, b) => a.minExtraCount - b.minExtraCount
  );

  const txResult = await db.$transaction<GalleryActionResult>(
    async (tx): Promise<GalleryActionResult> => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;

    const photographer = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: { planTier: true },
    });
    if (!photographer) {
      return {
        ok: false as const,
        error: "Estúdio não encontrado.",
      };
    }

    const planConfig = await tx.saasPlanConfig.findUnique({
      where: { tier: photographer.planTier },
      select: { maxMonthlyGalleries: true, displayName: true },
    });

    const monthlyLimit =
      planConfig !== null
        ? planConfig.maxMonthlyGalleries
        : DEFAULT_MONTHLY_GALLERY_LIMITS[photographer.planTier];

    if (monthlyLimit !== null && monthlyLimit !== undefined) {
      const monthlyCount = await tx.gallery.count({
        where: {
          photographerId,
          createdAt: { gte: getUtcMonthStart() },
        },
      });

      if (monthlyCount >= monthlyLimit) {
        return {
          ok: false as const,
          error: `Limite mensal de ${monthlyLimit} galerias do plano ${planConfig?.displayName ?? photographer.planTier} atingido neste mês.`,
        };
      }
    }

    const client = await tx.client.findFirst({
      where: { id: parsed.data.clientId, photographerId },
      select: { id: true },
    });

    if (!client) {
      return {
        ok: false as const,
        error: "Cliente inválido para este estúdio.",
        fieldErrors: { clientId: "Selecione um cliente válido." },
      };
    }

    if (normalizedContractId) {
      const contract = await tx.contract.findFirst({
        where: { id: normalizedContractId, photographerId },
        select: { id: true, clientId: true },
      });
      if (!contract) {
        return {
          ok: false as const,
          error: "Contrato selecionado não pertence a este estúdio.",
          fieldErrors: { contractId: "Contrato inválido." },
        };
      }
    }

    const created = await tx.gallery.create({
      data: {
        photographerId,
        clientId: client.id,
        contractId: normalizedContractId,
        publicToken: generatePublicBearerToken(),
        title: parsed.data.title.trim(),
        mode: parsed.data.mode,
        status: "DRAFT",
        accessPin: parsed.data.accessPin?.trim() || null,
        selectionDeadline: parseOptionalDate(parsed.data.selectionDeadline),
        includedPhotosLimit: parsed.data.includedPhotosLimit,
        baseExtraPhotoPrice: parsed.data.baseExtraPhotoPrice.toFixed(2),
        requireContractPaidToDownload: parsed.data.requireContractPaidToDownload,
        applyWatermark: parsed.data.applyWatermark,
        pricingTiers:
          sortedTiers.length > 0
            ? {
                create: sortedTiers.map((tier) => ({
                  minExtraCount: tier.minExtraCount,
                  maxExtraCount: tier.maxExtraCount,
                  pricePerPhoto: tier.pricePerPhoto.toFixed(2),
                })),
              }
            : undefined,
      },
      select: { id: true },
    });

    return { ok: true as const, id: created.id };
  });

  if (!txResult.ok) {
    return txResult;
  }

  revalidateGalleryPaths(txResult.id);
  return { ok: true, id: txResult.id };
}

export async function updateGalleryAction(
  galleryId: string,
  input: GalleryInput
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const parsed = gallerySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revise os dados da galeria.",
      fieldErrors: mapFieldErrors(parsed.error.issues),
    };
  }

  const normalizedContractId = parsed.data.contractId?.trim() || null;
  const sortedTiers = [...parsed.data.pricingTiers].sort(
    (a, b) => a.minExtraCount - b.minExtraCount
  );

  const txResult = await db.$transaction<GalleryActionResult>(
    async (tx): Promise<GalleryActionResult> => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Gallery"
      WHERE id = ${galleryId} AND "photographerId" = ${photographerId}
      FOR UPDATE
    `;
    if (locked.length === 0) {
      return {
        ok: false as const,
        error: "Galeria não encontrada neste estúdio.",
      };
    }

    const existing = await tx.gallery.findFirst({
      where: { id: galleryId, photographerId },
      select: {
        id: true,
        status: true,
        clientId: true,
        contractId: true,
        mode: true,
        includedPhotosLimit: true,
        baseExtraPhotoPrice: true,
        requireContractPaidToDownload: true,
        pricingTiers: {
          select: {
            minExtraCount: true,
            maxExtraCount: true,
            pricePerPhoto: true,
          },
        },
        extraPhotoOrders: {
          where: {
            status: { in: ["PENDING", "RECEIVED", "CONFIRMED"] },
          },
          select: { id: true },
          take: 1,
        },
        _count: {
          select: { photos: true },
        },
      },
    });

    if (!existing) {
      return {
        ok: false as const,
        error: "Galeria não encontrada neste estúdio.",
      };
    }

    const client = await tx.client.findFirst({
      where: { id: parsed.data.clientId, photographerId },
      select: { id: true },
    });

    if (!client) {
      return {
        ok: false as const,
        error: "Cliente inválido para este estúdio.",
        fieldErrors: { clientId: "Selecione um cliente válido." },
      };
    }

    if (normalizedContractId) {
      const contract = await tx.contract.findFirst({
        where: { id: normalizedContractId, photographerId },
        select: { id: true },
      });
      if (!contract) {
        return {
          ok: false as const,
          error: "Contrato inválido para este estúdio.",
        };
      }
    }

    const isEditableCommercialState =
      existing.status === "DRAFT" || existing.status === "AWAITING_SELECTION";
    const hasActiveExtraOrder = existing.extraPhotoOrders.length > 0;
    const isCommercialFrozen = !isEditableCommercialState || hasActiveExtraOrder;

    const incomingPriceStr = parsed.data.baseExtraPhotoPrice.toFixed(2);
    const existingPriceStr = Number(existing.baseExtraPhotoPrice).toFixed(2);
    const commercialChanged =
      client.id !== existing.clientId ||
      normalizedContractId !== existing.contractId ||
      parsed.data.mode !== existing.mode ||
      parsed.data.includedPhotosLimit !== existing.includedPhotosLimit ||
      incomingPriceStr !== existingPriceStr ||
      parsed.data.requireContractPaidToDownload !==
        existing.requireContractPaidToDownload ||
      !arePricingTiersEqual(
        normalizeTiersForCompare(sortedTiers),
        normalizeTiersForCompare(existing.pricingTiers)
      );

    if (parsed.data.mode !== existing.mode && existing._count.photos > 0) {
      return {
        ok: false as const,
        error:
          "Não é possível alterar o modo da galeria (Prova / Pronta para Download) após o envio de fotos.",
      };
    }

    if (isCommercialFrozen && commercialChanged) {
      return {
        ok: false as const,
        error:
          "Configurações comerciais (modo, cliente, contrato, franquia, preços extras e faixas) ficam bloqueadas após pedido de extras ou avanço/entrega da galeria.",
      };
    }

    if (isCommercialFrozen) {
      await tx.gallery.update({
        where: { id: galleryId },
        data: {
          title: parsed.data.title.trim(),
          accessPin: parsed.data.accessPin?.trim() || null,
          selectionDeadline: parseOptionalDate(parsed.data.selectionDeadline),
          applyWatermark: parsed.data.applyWatermark,
        },
      });
      return { ok: true as const };
    }

    await tx.extraPhotoPricingTier.deleteMany({
      where: { galleryId },
    });

    await tx.gallery.update({
      where: { id: galleryId },
      data: {
        clientId: client.id,
        contractId: normalizedContractId,
        title: parsed.data.title.trim(),
        mode: parsed.data.mode,
        accessPin: parsed.data.accessPin?.trim() || null,
        selectionDeadline: parseOptionalDate(parsed.data.selectionDeadline),
        includedPhotosLimit: parsed.data.includedPhotosLimit,
        baseExtraPhotoPrice: incomingPriceStr,
        requireContractPaidToDownload: parsed.data.requireContractPaidToDownload,
        applyWatermark: parsed.data.applyWatermark,
        pricingTiers:
          sortedTiers.length > 0
            ? {
                create: sortedTiers.map((tier) => ({
                  minExtraCount: tier.minExtraCount,
                  maxExtraCount: tier.maxExtraCount,
                  pricePerPhoto: tier.pricePerPhoto.toFixed(2),
                })),
              }
            : undefined,
      },
    });

    return { ok: true as const };
  });

  if (!txResult.ok) {
    return txResult;
  }

  revalidateGalleryPaths(galleryId);
  return { ok: true, id: galleryId };
}

export async function updateGalleryStatusAction(
  galleryId: string,
  nextStatus: GalleryStatus
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    select: {
      id: true,
      title: true,
      publicToken: true,
      accessPin: true,
      includedPhotosLimit: true,
      mode: true,
      status: true,
      client: { select: { name: true, phone: true, email: true } },
      photographer: { select: { name: true, studioName: true } },
      _count: { select: { photos: true } },
    },
  });

  if (!gallery) {
    return { ok: false, error: "Galeria não encontrada neste estúdio." };
  }

  const allowed = getAllowedNextGalleryStatuses(gallery.mode, gallery.status);
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: "Transição de status não permitida para o estado atual.",
    };
  }

  if (nextStatus === "AWAITING_SELECTION" && gallery._count.photos === 0) {
    return {
      ok: false,
      error:
        "Faça upload de pelo menos 1 foto antes de liberar a galeria para o cliente.",
    };
  }

  if (
    gallery.status === "PENDING_EXTRA_PAY" &&
    nextStatus === "AWAITING_SELECTION"
  ) {
    await cancelPendingGalleryExtraCharges(galleryId);
  }

  await db.$transaction(async (tx) => {
    await tx.gallery.update({
      where: { id: galleryId },
      data: {
        status: nextStatus,
        ...(nextStatus === "DELIVERED" ? { deliveredAt: new Date() } : {}),
      },
    });

    if (gallery.status === "DELIVERED" && nextStatus !== "DELIVERED") {
      await tx.galleryPhoto.updateMany({
        where: { galleryId },
        data: { isUnlockedForDownload: false },
      });
    }

    if (
      gallery.status === "PENDING_EXTRA_PAY" &&
      nextStatus === "AWAITING_SELECTION"
    ) {
      await tx.paymentTransaction.updateMany({
        where: {
          origin: "EXTRA_PHOTOS_ORDER",
          status: "PENDING",
          extraPhotoOrder: { galleryId },
        },
        data: { status: "CANCELED" },
      });
      await tx.extraPhotoOrder.updateMany({
        where: {
          galleryId,
          status: "PENDING",
        },
        data: { status: "CANCELED" },
      });
    }
  });

  if (
    nextStatus === "AWAITING_SELECTION" &&
    gallery.status !== "AWAITING_SELECTION"
  ) {
    await notifyGalleryPublished({
      photographerId,
      studioName: gallery.photographer.studioName,
      photographerName: gallery.photographer.name,
      clientName: gallery.client.name,
      clientPhone: gallery.client.phone,
      clientEmail: gallery.client.email,
      galleryTitle: gallery.title,
      galleryToken: gallery.publicToken,
      accessPin: gallery.accessPin,
      includedPhotosLimit: gallery.includedPhotosLimit,
    });
  }

  revalidateGalleryPaths(galleryId);
  revalidatePath("/settings");
  return { ok: true, id: galleryId };
}

export async function deleteGalleryPhotoAction(
  galleryId: string,
  photoId: string
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const photo = await db.galleryPhoto.findFirst({
    where: {
      id: photoId,
      galleryId,
      gallery: { photographerId },
    },
    select: {
      id: true,
      fileSizeBytes: true,
      originalStorageKey: true,
      finalTreatedKey: true,
      thumbUrl: true,
      previewWatermarkUrl: true,
    },
  });

  if (!photo) {
    return { ok: false, error: "Foto não encontrada nesta galeria." };
  }

  const objectsToDelete: Array<{ bucket: StorageBucketKind; key: string }> = [
    { bucket: "private", key: photo.originalStorageKey },
  ];
  if (photo.finalTreatedKey) {
    objectsToDelete.push({ bucket: "private", key: photo.finalTreatedKey });
  }
  const thumbKey = extractPublicKeyFromUrl(photo.thumbUrl);
  if (thumbKey && isPublicDerivativeKey(thumbKey)) {
    objectsToDelete.push({ bucket: "public", key: thumbKey });
  }
  const previewKey = extractPublicKeyFromUrl(photo.previewWatermarkUrl);
  if (previewKey && isPublicDerivativeKey(previewKey)) {
    objectsToDelete.push({ bucket: "public", key: previewKey });
  }

  await deleteStorageObjects(objectsToDelete);

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
    await tx.galleryPhoto.delete({ where: { id: photo.id } });
    const photographer = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: { storageUsedBytes: true },
    });
    const current = photographer?.storageUsedBytes ?? BigInt(0);
    const nextUsed =
      current > photo.fileSizeBytes ? current - photo.fileSizeBytes : BigInt(0);

    await tx.photographer.update({
      where: { id: photographerId },
      data: { storageUsedBytes: nextUsed },
    });
  });

  revalidateGalleryPaths(galleryId);
  return { ok: true };
}

export async function deleteGalleryPhotosBatchAction(
  galleryId: string,
  photoIds: string[]
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();
  const cleanIds = Array.from(
    new Set(photoIds.map((id) => id.trim()).filter(Boolean))
  );

  if (cleanIds.length === 0) {
    return { ok: false, error: "Selecione ao menos uma foto para remover." };
  }

  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    select: {
      id: true,
      includedPhotosLimit: true,
      baseExtraPhotoPrice: true,
      pricingTiers: {
        orderBy: { minExtraCount: "asc" },
        select: {
          minExtraCount: true,
          maxExtraCount: true,
          pricePerPhoto: true,
        },
      },
    },
  });

  if (!gallery) {
    return { ok: false, error: "Galeria não encontrada neste estúdio." };
  }

  const photos = await db.galleryPhoto.findMany({
    where: {
      galleryId,
      id: { in: cleanIds },
      gallery: { photographerId },
    },
    select: {
      id: true,
      fileSizeBytes: true,
      originalStorageKey: true,
      finalTreatedKey: true,
      thumbUrl: true,
      previewWatermarkUrl: true,
    },
  });

  if (photos.length === 0) {
    return {
      ok: false,
      error: "Nenhuma foto válida selecionada para remoção.",
    };
  }

  const matchedIds = photos.map((p) => p.id);
  const matchedSet = new Set(matchedIds);

  const paidOrders = await db.extraPhotoOrder.findMany({
    where: {
      galleryId,
      status: { in: ["CONFIRMED", "RECEIVED"] },
    },
    select: { photoIdsJson: true },
  });

  for (const order of paidOrders) {
    try {
      const parsed = JSON.parse(order.photoIdsJson) as unknown;
      if (Array.isArray(parsed)) {
        const hasLockedPhoto = parsed.some(
          (id) => typeof id === "string" && matchedSet.has(id)
        );
        if (hasLockedPhoto) {
          return {
            ok: false,
            error:
              "Uma ou mais fotos selecionadas fazem parte de um pedido de fotos extras já pago e não podem ser excluídas.",
          };
        }
      }
    } catch {
      // Ignora JSON inválido antigo
    }
  }

  const objectsToDelete: Array<{ bucket: StorageBucketKind; key: string }> = [];
  let freedBytes = BigInt(0);

  for (const photo of photos) {
    freedBytes += photo.fileSizeBytes;
    objectsToDelete.push({ bucket: "private", key: photo.originalStorageKey });
    if (photo.finalTreatedKey) {
      objectsToDelete.push({ bucket: "private", key: photo.finalTreatedKey });
    }
    const thumbKey = extractPublicKeyFromUrl(photo.thumbUrl);
    if (thumbKey && isPublicDerivativeKey(thumbKey)) {
      objectsToDelete.push({ bucket: "public", key: thumbKey });
    }
    const previewKey = extractPublicKeyFromUrl(photo.previewWatermarkUrl);
    if (previewKey && isPublicDerivativeKey(previewKey)) {
      objectsToDelete.push({ bucket: "public", key: previewKey });
    }
  }

  const tiers = gallery.pricingTiers.map((t) => ({
    minExtraCount: t.minExtraCount,
    maxExtraCount: t.maxExtraCount,
    pricePerPhoto: Number(t.pricePerPhoto),
  }));

  await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
    await tx.galleryPhoto.deleteMany({
      where: {
        galleryId,
        id: { in: matchedIds },
      },
    });

    const remainingSelected = await tx.galleryPhoto.findMany({
      where: {
        galleryId,
        selectionState: { not: "UNSELECTED" },
      },
      orderBy: [{ selectedAt: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });

    const includedIds = remainingSelected
      .slice(0, gallery.includedPhotosLimit)
      .map((p) => p.id);
    const extraIds = remainingSelected
      .slice(gallery.includedPhotosLimit)
      .map((p) => p.id);

    if (includedIds.length > 0) {
      await tx.galleryPhoto.updateMany({
        where: { galleryId, id: { in: includedIds } },
        data: { selectionState: "SELECTED_INCLUDED" },
      });
    }
    if (extraIds.length > 0) {
      await tx.galleryPhoto.updateMany({
        where: { galleryId, id: { in: extraIds } },
        data: { selectionState: "SELECTED_EXTRA" },
      });
    }

    const orderSummary = calculateExtraPhotosOrder(
      remainingSelected.length,
      gallery.includedPhotosLimit,
      Number(gallery.baseExtraPhotoPrice),
      tiers
    );

    await tx.gallery.update({
      where: { id: galleryId },
      data: {
        totalSelectedCount: remainingSelected.length,
        extraSelectedCount: orderSummary.extraCount,
        extraPhotosTotalAmount: orderSummary.extraTotalAmount.toFixed(2),
      },
    });

    if (freedBytes > BigInt(0)) {
      const photographer = await tx.photographer.findUnique({
        where: { id: photographerId },
        select: { storageUsedBytes: true },
      });
      const current = photographer?.storageUsedBytes ?? BigInt(0);
      const nextUsed = current > freedBytes ? current - freedBytes : BigInt(0);
      await tx.photographer.update({
        where: { id: photographerId },
        data: { storageUsedBytes: nextUsed },
      });
    }
  });

  await deleteStorageObjects(objectsToDelete);

  revalidateGalleryPaths(galleryId);
  return { ok: true, id: galleryId };
}

export async function deleteGalleryAction(
  galleryId: string
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    include: {
      photos: {
        select: {
          id: true,
          fileSizeBytes: true,
          originalStorageKey: true,
          finalTreatedKey: true,
          thumbUrl: true,
          previewWatermarkUrl: true,
        },
      },
    },
  });

  if (!gallery) {
    return { ok: false, error: "Galeria não encontrada neste estúdio." };
  }

  const objectsToDelete: Array<{ bucket: StorageBucketKind; key: string }> = [];
  let freedBytes = BigInt(0);

  if (gallery.zipArchiveKey) {
    objectsToDelete.push({ bucket: "private", key: gallery.zipArchiveKey });
  }

  for (const photo of gallery.photos) {
    freedBytes += photo.fileSizeBytes;
    objectsToDelete.push({ bucket: "private", key: photo.originalStorageKey });
    if (photo.finalTreatedKey) {
      objectsToDelete.push({ bucket: "private", key: photo.finalTreatedKey });
    }
    const thumbKey = extractPublicKeyFromUrl(photo.thumbUrl);
    if (thumbKey && isPublicDerivativeKey(thumbKey)) {
      objectsToDelete.push({ bucket: "public", key: thumbKey });
    }
    const previewKey = extractPublicKeyFromUrl(photo.previewWatermarkUrl);
    if (previewKey && isPublicDerivativeKey(previewKey)) {
      objectsToDelete.push({ bucket: "public", key: previewKey });
    }
  }

  await deleteStorageObjects(objectsToDelete);

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;
    await tx.gallery.delete({ where: { id: galleryId } });
    if (freedBytes > BigInt(0)) {
      const photographer = await tx.photographer.findUnique({
        where: { id: photographerId },
        select: { storageUsedBytes: true },
      });
      const current = photographer?.storageUsedBytes ?? BigInt(0);
      const nextUsed = current > freedBytes ? current - freedBytes : BigInt(0);
      await tx.photographer.update({
        where: { id: photographerId },
        data: { storageUsedBytes: nextUsed },
      });
    }
  });

  revalidateGalleryPaths();
  return { ok: true };
}

export async function deliverFinalTreatedGalleryAction(
  galleryId: string
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    include: {
      client: { select: { name: true, phone: true, email: true } },
      photographer: { select: { name: true, studioName: true } },
      contract: {
        select: {
          status: true,
          totalAmount: true,
          paidAmount: true,
          payments: { select: { status: true } },
        },
      },
      photos: {
        where: { selectionState: { not: "UNSELECTED" } },
        select: {
          id: true,
          originalFilename: true,
          finalTreatedKey: true,
        },
      },
    },
  });

  if (!gallery) {
    return { ok: false, error: "Galeria não encontrada neste estúdio." };
  }

  const treatedIds = gallery.photos
    .filter((p) => Boolean(p.finalTreatedKey))
    .map((p) => p.id);

  if (treatedIds.length === 0) {
    return {
      ok: false,
      error:
        "Suba ao menos 1 foto final tratada antes de liberar os downloads ao cliente.",
    };
  }

  const settlement = isGalleryContractSettled({
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contract: gallery.contract,
  });

  const now = new Date();
  const galleryUrl = `${getAppBaseUrl()}/g/${gallery.publicToken}`;
  const studioName = gallery.photographer.studioName?.trim() || gallery.photographer.name;

  const finalNotificationJob = await db.$transaction(async (tx) => {
    if (settlement.settled) {
      await tx.galleryPhoto.updateMany({
        where: { id: { in: treatedIds } },
        data: { isUnlockedForDownload: true },
      });
    }

    await tx.gallery.update({
      where: { id: gallery.id },
      data: {
        status: "DELIVERED",
        deliveredAt: now,
      },
    });

    return createQueuedNotificationLog(tx, {
      photographerId,
      recipientRole: "CLIENT",
      recipientName: gallery.client.name,
      recipientPhone: gallery.client.phone,
      recipientEmail: gallery.client.email,
      triggerEvent: "FINAL_PHOTOS_READY",
      subject: `Suas fotos finais tratadas de "${gallery.title}" chegaram - ${studioName}`,
      messageText: settlement.settled
        ? `Olá ${gallery.client.name.split(" ")[0]}! ${treatedIds.length} foto(s) tratada(s) em alta resolução da galeria "${gallery.title}" (${studioName}) já estão liberadas para download: ${galleryUrl}`
        : `Olá ${gallery.client.name.split(" ")[0]}! As ${treatedIds.length} foto(s) tratada(s) da galeria "${gallery.title}" já estão prontas e serão liberadas para download assim que o saldo restante do contrato for quitado: ${galleryUrl}`,
      templateVars: {
        cliente_nome: gallery.client.name.split(" ")[0] || gallery.client.name,
        estudio_nome: studioName,
        titulo: gallery.title,
        fotos: treatedIds.length,
        link: galleryUrl,
      },
    });
  });

  await dispatchStudioNotifications([finalNotificationJob]);

  revalidateGalleryPaths(gallery.id);
  revalidatePath(`/g/${gallery.publicToken}`);
  revalidatePath("/settings");

  return { ok: true, id: gallery.id };
}

export async function updateGalleryEditorialAction(
  galleryId: string,
  input: { coverPhotoId?: string | null; welcomeMessage?: string | null }
): Promise<GalleryActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const gallery = await db.gallery.findFirst({
    where: { id: galleryId, photographerId },
    select: { id: true, publicToken: true },
  });

  if (!gallery) {
    return { ok: false, error: "Galeria não encontrada neste estúdio." };
  }

  let resolvedCoverPhotoId: string | null = null;
  if (input.coverPhotoId && input.coverPhotoId.trim() !== "") {
    const coverPhoto = await db.galleryPhoto.findFirst({
      where: { id: input.coverPhotoId.trim(), galleryId: gallery.id },
      select: { id: true },
    });
    if (!coverPhoto) {
      return {
        ok: false,
        error: "Foto de capa selecionada não pertence a esta galeria.",
      };
    }
    resolvedCoverPhotoId = coverPhoto.id;
  }

  const cleanWelcome = input.welcomeMessage?.trim() || null;
  if (cleanWelcome && cleanWelcome.length > 500) {
    return {
      ok: false,
      error: "Mensagem de boas-vindas deve ter no máximo 500 caracteres.",
    };
  }

  await db.gallery.update({
    where: { id: gallery.id },
    data: {
      coverPhotoId: resolvedCoverPhotoId,
      welcomeMessage: cleanWelcome,
    },
  });

  revalidateGalleryPaths(gallery.id);
  revalidatePath(`/g/${gallery.publicToken}`);
  return { ok: true, id: gallery.id };
}

export async function archiveDeliveredGalleryAction(
  galleryId: string
): Promise<GalleryActionResult & { freedBytes?: number; removedFilesCount?: number }> {
  const { photographerId } = await requirePhotographerSession();

  const res = await archiveDeliveredGalleryCore({
    galleryId,
    photographerId,
  });

  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  revalidateGalleryPaths(galleryId);
  try {
    revalidatePath(`/g/${res.publicToken}`);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
  } catch {
    // Em testes fora do contexto HTTP do Next.js
  }

  return {
    ok: true,
    id: res.id,
    freedBytes: res.freedBytes,
    removedFilesCount: res.removedFilesCount,
  };
}


