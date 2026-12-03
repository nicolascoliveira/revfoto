import type {
  ContractStatus,
  GalleryMode,
  GalleryStatus,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import { db, withServiceDb } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/evolution";
import {
  GALLERY_MODE_META,
  GALLERY_STATUS_META,
  getAllowedNextGalleryStatuses,
} from "@/lib/gallery-constants";
import type { StudioNotificationJobData } from "@/lib/notification-processor";
import { deleteStorageObjects, type StorageBucketKind } from "@/lib/r2";
import {
  createPhotographerAlert,
  createQueuedNotificationLog,
} from "@/services/notification.service";
import { calculateExtraPhotosOrder } from "@/services/pricing.service";

export {
  GALLERY_MODE_META,
  GALLERY_STATUS_META,
  getAllowedNextGalleryStatuses,
};

export interface ContractSettlementCheck {
  settled: boolean;
  blockingReason: string | null;
}

export function isGalleryContractSettled(params: {
  requireContractPaidToDownload: boolean;
  contract: {
    status: ContractStatus;
    totalAmount: Prisma.Decimal | number | string;
    paidAmount: Prisma.Decimal | number | string;
    payments?: Array<{ status: PaymentStatus }>;
  } | null;
}): ContractSettlementCheck {
  if (!params.requireContractPaidToDownload || !params.contract) {
    return { settled: true, blockingReason: null };
  }

  const { contract } = params;
  if (contract.status === "CANCELED") {
    return {
      settled: false,
      blockingReason: "O contrato vinculado a este álbum foi cancelado.",
    };
  }

  if (
    contract.status === "PENDING_SIGNATURE" ||
    contract.status === "AWAITING_ENTRY_PAYMENT"
  ) {
    return {
      settled: false,
      blockingReason:
        "Download bloqueado até a assinatura do contrato e confirmação da entrada.",
    };
  }

  const totalAmount = Number(contract.totalAmount);
  const paidAmount = Number(contract.paidAmount);
  const hasOpenPayment = (contract.payments ?? []).some(
    (p) => p.status === "PENDING" || p.status === "OVERDUE"
  );

  if (
    contract.status === "COMPLETED" ||
    (!hasOpenPayment && totalAmount > 0 && paidAmount + 0.01 >= totalAmount)
  ) {
    return { settled: true, blockingReason: null };
  }

  return {
    settled: false,
    blockingReason:
      "Este álbum exige quitação integral do contrato para liberar o download em alta resolução.",
  };
}

type DbLike = Prisma.TransactionClient | typeof db;

export async function recomputeGallerySelectionTotals(
  client: DbLike,
  galleryId: string
) {
  const gallery = await client.gallery.findUnique({
    where: { id: galleryId },
    select: {
      id: true,
      includedPhotosLimit: true,
      baseExtraPhotoPrice: true,
      pricingTiers: {
        orderBy: { minExtraCount: "asc" },
      },
      photos: {
        where: { selectionState: { not: "UNSELECTED" } },
        orderBy: [{ selectedAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          originalFilename: true,
          clientComment: true,
          selectionState: true,
        },
      },
    },
  });

  if (!gallery) {
    throw new Error("Galeria não encontrada para recálculo.");
  }

  const selected = gallery.photos;
  const includedIds: string[] = [];
  const extraIds: string[] = [];

  for (let i = 0; i < selected.length; i += 1) {
    const item = selected[i];
    if (!item) continue;
    if (i < gallery.includedPhotosLimit) {
      includedIds.push(item.id);
    } else {
      extraIds.push(item.id);
    }
  }

  if (includedIds.length > 0) {
    await client.galleryPhoto.updateMany({
      where: {
        id: { in: includedIds },
        selectionState: { not: "SELECTED_INCLUDED" },
      },
      data: { selectionState: "SELECTED_INCLUDED" },
    });
  }

  if (extraIds.length > 0) {
    await client.galleryPhoto.updateMany({
      where: {
        id: { in: extraIds },
        selectionState: { not: "SELECTED_EXTRA" },
      },
      data: { selectionState: "SELECTED_EXTRA" },
    });
  }

  const tiers = gallery.pricingTiers.map((t) => ({
    minExtraCount: t.minExtraCount,
    maxExtraCount: t.maxExtraCount,
    pricePerPhoto: Number(t.pricePerPhoto),
  }));

  const summary = calculateExtraPhotosOrder(
    selected.length,
    gallery.includedPhotosLimit,
    Number(gallery.baseExtraPhotoPrice),
    tiers
  );

  await client.gallery.update({
    where: { id: galleryId },
    data: {
      totalSelectedCount: selected.length,
      extraSelectedCount: summary.extraCount,
      extraPhotosTotalAmount: summary.extraTotalAmount.toFixed(2),
    },
  });

  return {
    summary,
    selectedPhotos: selected,
    includedIds,
    extraIds,
  };
}

export function buildSelectionCodeListMessage(params: {
  galleryTitle: string;
  clientName: string;
  photos: Array<{ originalFilename: string; clientComment: string | null }>;
  extraCount: number;
}): string {
  const codes = params.photos.map((p) => p.originalFilename).join(", ");
  const commentLines = params.photos
    .filter((p) => Boolean(p.clientComment?.trim()))
    .map((p) => `- ${p.originalFilename}: ${p.clientComment?.trim()}`);

  const lines = [
    `Seleção concluída por ${params.clientName} na galeria "${params.galleryTitle}".`,
    `Total escolhidas: ${params.photos.length} (${params.extraCount} extra(s)).`,
    `Códigos para edição (Lightroom): ${codes}`,
  ];

  if (commentLines.length > 0) {
    lines.push("Comentários por foto:", ...commentLines);
  }

  return lines.join("\n");
}

export async function recordGalleryNotificationLog(
  client: DbLike,
  params: {
    photographerId: string;
    recipientPhone?: string | null;
    recipientEmail?: string | null;
    triggerEvent: string;
    contentSent: string;
  }
) {
  await client.messageLog.create({
    data: {
      photographerId: params.photographerId,
      channel: "SYSTEM_PANEL",
      recipientPhone: params.recipientPhone ?? null,
      recipientEmail: params.recipientEmail ?? null,
      triggerEvent: params.triggerEvent,
      contentSent: params.contentSent,
      status: "DELIVERED",
    },
  });
}

export function parseExtraOrderPhotoIds(
  rawJson: string | null | undefined
): string[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0
        )
      )
    );
  } catch {
    return [];
  }
}

export async function advanceGalleryAfterSelectionOrPayment(
  client: DbLike,
  params: {
    galleryId: string;
    triggerEvent: "GALLERY_SELECTION_COMPLETED" | "EXTRA_PHOTOS_PAID";
    dedupKeyPrefix?: string;
    paidExtraPhotoIds?: string[];
  }
): Promise<{
  status: GalleryStatus;
  contractSettled: boolean;
  blockingReason: string | null;
  unlockedCount: number;
  notificationJobs: StudioNotificationJobData[];
}> {
  const gallery = await client.gallery.findUnique({
    where: { id: params.galleryId },
    include: {
      client: { select: { name: true, phone: true, email: true } },
      photographer: {
        select: { id: true, name: true, studioName: true, phone: true, email: true },
      },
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
        orderBy: [{ selectedAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          originalFilename: true,
          clientComment: true,
        },
      },
    },
  });

  if (!gallery) {
    throw new Error("Galeria não encontrada.");
  }

  const now = new Date();
  const settlement = isGalleryContractSettled({
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contract: gallery.contract,
  });

  if (
    params.triggerEvent === "EXTRA_PHOTOS_PAID" &&
    gallery.status !== "PENDING_EXTRA_PAY"
  ) {
    return {
      status: gallery.status,
      contractSettled: settlement.settled,
      blockingReason: settlement.blockingReason,
      unlockedCount: 0,
      notificationJobs: [],
    };
  }

  const galleryUrl = `${getAppBaseUrl()}/g/${gallery.publicToken}`;
  const studioName =
    gallery.photographer.studioName?.trim() || gallery.photographer.name;
  const notificationJobs: StudioNotificationJobData[] = [];

  if (gallery.mode === "PROOFING_FIRST") {
    await client.gallery.update({
      where: { id: gallery.id },
      data: {
        status: "IN_POST_PRODUCTION",
        selectionSubmittedAt: gallery.selectionSubmittedAt ?? now,
      },
    });

    const selectionSummary = buildSelectionCodeListMessage({
      galleryTitle: gallery.title,
      clientName: gallery.client.name,
      photos: gallery.photos,
      extraCount: gallery.extraSelectedCount,
    });

    const dedupPrefix =
      params.dedupKeyPrefix ||
      `gal_mode_a:${gallery.id}:${params.triggerEvent}`;

    const pJob = await createPhotographerAlert(client, {
      photographerId: gallery.photographerId,
      photographerName: gallery.photographer.name,
      photographerPhone: gallery.photographer.phone,
      photographerEmail: gallery.photographer.email,
      category:
        params.triggerEvent === "EXTRA_PHOTOS_PAID" ? "SALE" : "GALLERY",
      triggerEvent: params.triggerEvent,
      title:
        params.triggerEvent === "EXTRA_PHOTOS_PAID"
          ? `Venda de ${gallery.extraSelectedCount} foto(s) extra(s) em "${gallery.title}"`
          : `Seleção concluída por ${gallery.client.name} em "${gallery.title}"`,
      body: selectionSummary,
      subject:
        params.triggerEvent === "EXTRA_PHOTOS_PAID"
          ? `Fotos extras pagas em "${gallery.title}"`
          : `Seleção concluída em "${gallery.title}"`,
      whatsappMessageText: selectionSummary,
      href: `/galleries/${gallery.id}`,
      entityType: "GALLERY",
      entityId: gallery.id,
      externalDedupKey: `${dedupPrefix}:PHOTOGRAPHER`,
      panelDedupKey: `panel:${dedupPrefix}`,
    });
    if (pJob) notificationJobs.push(pJob);

    const cJob = await createQueuedNotificationLog(client, {
      photographerId: gallery.photographerId,
      dedupKey: `${dedupPrefix}:CLIENT`,
      recipientRole: "CLIENT",
      recipientName: gallery.client.name,
      recipientPhone: gallery.client.phone,
      recipientEmail: gallery.client.email,
      triggerEvent: params.triggerEvent,
      subject:
        params.triggerEvent === "EXTRA_PHOTOS_PAID"
          ? `Pagamento das fotos extras confirmado - ${studioName}`
          : `Seleção recebida na galeria "${gallery.title}"`,
      messageText:
        params.triggerEvent === "EXTRA_PHOTOS_PAID"
          ? `Pagamento das suas ${gallery.extraSelectedCount} foto(s) extra(s) confirmado na galeria "${gallery.title}"! ${studioName} já iniciou o tratamento das ${gallery.photos.length} imagem(ns) escolhida(s).`
          : `Recebemos sua seleção de ${gallery.photos.length} foto(s) na galeria "${gallery.title}" (${studioName})! Em breve enviaremos as versões finais tratadas.`,
      templateVars: {
        cliente_nome: gallery.client.name.split(" ")[0] || gallery.client.name,
        estudio_nome: studioName,
        titulo: gallery.title,
        fotos:
          params.triggerEvent === "EXTRA_PHOTOS_PAID"
            ? gallery.extraSelectedCount
            : gallery.photos.length,
        link: galleryUrl,
      },
    });
    if (cJob) notificationJobs.push(cJob);

    return {
      status: "IN_POST_PRODUCTION",
      contractSettled: settlement.settled,
      blockingReason: settlement.blockingReason,
      unlockedCount: 0,
      notificationJobs,
    };
  }

  // Modo B (READY_TO_DOWNLOAD): Fotos já sobem prontas
  let unlockedCount = 0;
  if (settlement.settled && gallery.photos.length > 0) {
    const paidIds = Array.from(new Set(params.paidExtraPhotoIds ?? []));
    const unlockWhere =
      params.triggerEvent === "EXTRA_PHOTOS_PAID"
        ? {
            galleryId: gallery.id,
            OR: [
              { selectionState: "SELECTED_INCLUDED" as const },
              ...(paidIds.length > 0
                ? [
                    {
                      selectionState: "SELECTED_EXTRA" as const,
                      id: { in: paidIds },
                    },
                  ]
                : []),
            ],
          }
        : {
            galleryId: gallery.id,
            selectionState: "SELECTED_INCLUDED" as const,
          };

    const unlockRes = await client.galleryPhoto.updateMany({
      where: unlockWhere,
      data: { isUnlockedForDownload: true },
    });
    unlockedCount = unlockRes.count;
  }

  await client.gallery.update({
    where: { id: gallery.id },
    data: {
      status: "DELIVERED",
      selectionSubmittedAt: gallery.selectionSubmittedAt ?? now,
      deliveredAt: now,
    },
  });

  const dedupPrefixB =
    params.dedupKeyPrefix ||
    `gal_mode_b:${gallery.id}:${params.triggerEvent}`;

  const isExtraPaid = params.triggerEvent === "EXTRA_PHOTOS_PAID";
  const pJobB = await createPhotographerAlert(client, {
    photographerId: gallery.photographerId,
    photographerName: gallery.photographer.name,
    photographerPhone: gallery.photographer.phone,
    photographerEmail: gallery.photographer.email,
    category: isExtraPaid ? "SALE" : "GALLERY",
    triggerEvent: params.triggerEvent,
    title: isExtraPaid
      ? `Fotos extras pagas em "${gallery.title}"`
      : `Seleção finalizada na galeria "${gallery.title}"`,
    body: isExtraPaid
      ? `${gallery.client.name} quitou ${gallery.extraSelectedCount} foto(s) extra(s) na galeria Modo B "${gallery.title}". ${
          settlement.settled
            ? `${unlockedCount} foto(s) liberada(s) para download imediato.`
            : "Aguardando quitação integral do contrato para desbloquear downloads."
        }`
      : `${gallery.client.name} finalizou a seleção de ${gallery.photos.length} foto(s) na galeria Modo B "${gallery.title}". ${
          settlement.settled
            ? `${unlockedCount} foto(s) já liberada(s) para download.`
            : "Downloads aguardando quitação integral do contrato."
        }`,
    subject: isExtraPaid
      ? `Fotos extras pagas na galeria "${gallery.title}"`
      : `Seleção finalizada em "${gallery.title}"`,
    href: `/galleries/${gallery.id}`,
    entityType: "GALLERY",
    entityId: gallery.id,
    externalDedupKey: `${dedupPrefixB}:PHOTOGRAPHER`,
    panelDedupKey: `panel:${dedupPrefixB}`,
  });
  if (pJobB) notificationJobs.push(pJobB);

  const cJob = await createQueuedNotificationLog(client, {
    photographerId: gallery.photographerId,
    dedupKey: `${dedupPrefixB}:CLIENT_FINAL`,
    recipientRole: "CLIENT",
    recipientName: gallery.client.name,
    recipientPhone: gallery.client.phone,
    recipientEmail: gallery.client.email,
    triggerEvent: "FINAL_PHOTOS_READY",
    subject: `Suas fotos finais de "${gallery.title}" estão prontas - ${studioName}`,
    messageText: settlement.settled
      ? `Suas ${unlockedCount} foto(s) em alta resolução de "${gallery.title}" (${studioName}) já estão liberadas para download imediato! Acesse: ${galleryUrl}`
      : `Recebemos sua seleção em "${gallery.title}" (${studioName}). Os arquivos finais serão desbloqueados automaticamente após a quitação integral do contrato: ${galleryUrl}`,
    templateVars: {
      cliente_nome: gallery.client.name.split(" ")[0] || gallery.client.name,
      estudio_nome: studioName,
      titulo: gallery.title,
      fotos: unlockedCount,
      link: galleryUrl,
    },
  });
  if (cJob) notificationJobs.push(cJob);

  return {
    status: "DELIVERED",
    contractSettled: settlement.settled,
    blockingReason: settlement.blockingReason,
    unlockedCount,
    notificationJobs,
  };
}

/**
 * Reconcilia `isUnlockedForDownload = true` em galerias já entregues (`DELIVERED`)
 * caso o contrato vinculado seja quitado posteriormente à seleção/entrega.
 */
export async function syncDeliveredGalleryUnlockState(
  client: DbLike,
  params: {
    galleryId: string;
    mode: GalleryMode;
    status: GalleryStatus;
    contractSettled: boolean;
  }
): Promise<boolean> {
  if (params.status !== "DELIVERED" || !params.contractSettled) {
    return false;
  }

  const paidOrders = await client.extraPhotoOrder.findMany({
    where: {
      galleryId: params.galleryId,
      status: { in: ["RECEIVED", "CONFIRMED"] },
    },
    select: { photoIdsJson: true },
  });

  const paidExtraIds = Array.from(
    new Set(paidOrders.flatMap((o) => parseExtraOrderPhotoIds(o.photoIdsJson)))
  );

  const res = await client.galleryPhoto.updateMany({
    where: {
      galleryId: params.galleryId,
      isUnlockedForDownload: false,
      ...(params.mode === "PROOFING_FIRST"
        ? { finalTreatedKey: { not: null } }
        : {}),
      OR: [
        { selectionState: "SELECTED_INCLUDED" },
        ...(paidExtraIds.length > 0
          ? [{ selectionState: "SELECTED_EXTRA" as const, id: { in: paidExtraIds } }]
          : []),
      ],
    },
    data: { isUnlockedForDownload: true },
  });

  return res.count > 0;
}

export type ArchiveDeliveredGalleryResult =
  | {
      ok: true;
      id: string;
      publicToken: string;
      title: string;
      freedBytes: number;
      removedFilesCount: number;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Remove arquivos privados em alta resolução (originais, finais tratadas e ZIP em cache)
 * mantendo intactos thumbnails e previews WebP públicos no link da galeria,
 * e abate `freedBytes` da cota ativa do estúdio.
 */
export async function archiveDeliveredGalleryCore(params: {
  galleryId: string;
  photographerId: string;
  now?: Date;
}): Promise<ArchiveDeliveredGalleryResult> {
  const gallery = await withServiceDb((tx) =>
    tx.gallery.findFirst({
      where: {
        id: params.galleryId,
        photographerId: params.photographerId,
      },
      select: {
        id: true,
        title: true,
        status: true,
        publicToken: true,
        zipArchiveKey: true,
        photos: {
          select: {
            id: true,
            fileSizeBytes: true,
            originalStorageKey: true,
            finalTreatedKey: true,
          },
        },
      },
    })
  );

  if (!gallery) {
    return { ok: false, error: "Galeria não encontrada neste estúdio." };
  }

  if (gallery.status !== "DELIVERED") {
    return {
      ok: false,
      error:
        "Apenas galerias com status Entregue (DELIVERED) podem ser arquivadas para limpeza de espaço R2.",
    };
  }

  const privateObjects: Array<{ bucket: StorageBucketKind; key: string }> = [];
  let freedBytesBigInt = BigInt(0);

  for (const photo of gallery.photos) {
    if (photo.originalStorageKey) {
      privateObjects.push({ bucket: "private", key: photo.originalStorageKey });
    }
    if (photo.finalTreatedKey) {
      privateObjects.push({ bucket: "private", key: photo.finalTreatedKey });
    }
    freedBytesBigInt += photo.fileSizeBytes;
  }

  if (gallery.zipArchiveKey) {
    privateObjects.push({ bucket: "private", key: gallery.zipArchiveKey });
  }

  await deleteStorageObjects(privateObjects);

  const now = params.now ?? new Date();
  await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${params.photographerId} FOR UPDATE`;

    await tx.galleryPhoto.updateMany({
      where: { galleryId: gallery.id },
      data: {
        isUnlockedForDownload: false,
        fileSizeBytes: BigInt(0),
      },
    });

    await tx.gallery.update({
      where: { id: gallery.id },
      data: {
        status: "ARCHIVED",
        archivedAt: now,
        zipArchiveKey: null,
        zipArchiveGeneratedAt: null,
      },
    });

    const photographer = await tx.photographer.findUnique({
      where: { id: params.photographerId },
      select: { storageUsedBytes: true },
    });

    const current = photographer?.storageUsedBytes ?? BigInt(0);
    const nextUsed =
      current > freedBytesBigInt ? current - freedBytesBigInt : BigInt(0);

    await tx.photographer.update({
      where: { id: params.photographerId },
      data: { storageUsedBytes: nextUsed },
    });
  });

  return {
    ok: true,
    id: gallery.id,
    publicToken: gallery.publicToken,
    title: gallery.title,
    freedBytes: Number(freedBytesBigInt),
    removedFilesCount: privateObjects.length,
  };
}
