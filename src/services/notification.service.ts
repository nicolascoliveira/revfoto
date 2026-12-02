import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/evolution";
import {
  NOTIFICATION_TRIGGER_LABELS,
  parseNotificationTemplatesJson,
  renderStudioMessageTemplate,
} from "@/lib/message-templates";
import type { StudioNotificationJobData } from "@/lib/notification-processor";
import {
  parsePhotographerNotificationPreferences,
  shouldSendPhotographerExternalAlert,
  type PhotographerAlertEvent,
  type StudioNotificationCategory,
} from "@/lib/studio-notifications";
import { formatCurrencyBrl } from "@/lib/utils";
import { enqueueAndDispatchNotification } from "@/lib/whatsapp-queue";

type DbLike = PrismaClient | Prisma.TransactionClient;

function getFirstName(fullName: string): string {
  const part = fullName.trim().split(/\s+/)[0];
  return part || fullName.trim();
}

function getStudioLabel(photographer: {
  studioName?: string | null;
  name: string;
}): string {
  return photographer.studioName?.trim() || photographer.name.trim();
}

export async function recordStudioPanelNotification(
  client: DbLike,
  params: {
    photographerId: string;
    category: StudioNotificationCategory;
    triggerEvent: PhotographerAlertEvent;
    title: string;
    body: string;
    href?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    dedupKey?: string | null;
  }
): Promise<boolean> {
  const dedupKey = params.dedupKey?.trim() || null;

  if (dedupKey) {
    const res = await client.studioNotification.createMany({
      data: [
        {
          photographerId: params.photographerId,
          category: params.category,
          triggerEvent: params.triggerEvent,
          title: params.title.slice(0, 180),
          body: params.body.slice(0, 1000),
          href: params.href ?? null,
          entityType: params.entityType ?? null,
          entityId: params.entityId ?? null,
          dedupKey,
        },
      ],
      skipDuplicates: true,
    });
    return res.count > 0;
  }

  await client.studioNotification.create({
    data: {
      photographerId: params.photographerId,
      category: params.category,
      triggerEvent: params.triggerEvent,
      title: params.title.slice(0, 180),
      body: params.body.slice(0, 1000),
      href: params.href ?? null,
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
    },
  });
  return true;
}

export async function createQueuedNotificationLog(
  client: DbLike,
  params: Omit<StudioNotificationJobData, "messageLogId">
): Promise<StudioNotificationJobData | null> {
  const dedupKey = params.dedupKey?.trim() || null;
  let resolvedMessageText = params.messageText;

  if (params.recipientRole === "CLIENT" && params.templateVars) {
    const photographerRow = await client.photographer
      .findUnique({
        where: { id: params.photographerId },
        select: { notificationTemplatesJson: true },
      })
      .catch(() => null);
    const customMap = parseNotificationTemplatesJson(
      photographerRow?.notificationTemplatesJson
    );
    const customTemplate = customMap[params.triggerEvent];
    if (customTemplate) {
      resolvedMessageText = renderStudioMessageTemplate(
        customTemplate,
        params.templateVars
      );
    }
  }

  if (dedupKey) {
    const inserted = await client.messageLog.createMany({
      data: [
        {
          photographerId: params.photographerId,
          channel: "WHATSAPP_EVOLUTION",
          recipientPhone: params.recipientPhone ?? null,
          recipientEmail: params.recipientEmail ?? null,
          triggerEvent: params.triggerEvent,
          contentSent: resolvedMessageText,
          status: "QUEUED",
          dedupKey,
        },
      ],
      skipDuplicates: true,
    });

    if (inserted.count === 0) {
      return null;
    }

    const row = await client.messageLog.findUnique({
      where: { dedupKey },
      select: { id: true },
    });

    return {
      ...params,
      messageText: resolvedMessageText,
      dedupKey,
      messageLogId: row?.id ?? null,
    };
  }

  const row = await client.messageLog.create({
    data: {
      photographerId: params.photographerId,
      channel: "WHATSAPP_EVOLUTION",
      recipientPhone: params.recipientPhone ?? null,
      recipientEmail: params.recipientEmail ?? null,
      triggerEvent: params.triggerEvent,
      contentSent: resolvedMessageText,
      status: "QUEUED",
    },
    select: { id: true },
  });

  return {
    ...params,
    messageText: resolvedMessageText,
    messageLogId: row.id,
  };
}

/**
 * Registra alerta híbrido para o fotógrafo:
 * 1) Grava sempre na Central In-App (`StudioNotification`) com deduplicação idempotente.
 * 2) Consulta as preferências do estúdio (`notificationPreferencesJson`) e, se o evento
 *    estiver habilitado para canal externo, enfileira WhatsApp/E-mail (`MessageLog`).
 */
export async function createPhotographerAlert(
  client: DbLike,
  params: {
    photographerId: string;
    photographerName: string;
    photographerPhone: string | null;
    photographerEmail: string | null;
    category: StudioNotificationCategory;
    triggerEvent: PhotographerAlertEvent;
    title: string;
    body: string;
    subject?: string;
    whatsappMessageText?: string;
    href?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    dedupKey?: string | null;
    panelDedupKey?: string | null;
    externalDedupKey?: string | null;
  }
): Promise<StudioNotificationJobData | null> {
  const panelKey =
    params.panelDedupKey ??
    (params.dedupKey ? `panel:${params.dedupKey}` : null);
  const externalKey = params.externalDedupKey ?? params.dedupKey ?? null;

  await recordStudioPanelNotification(client, {
    photographerId: params.photographerId,
    category: params.category,
    triggerEvent: params.triggerEvent,
    title: params.title,
    body: params.body,
    href: params.href ?? null,
    entityType: params.entityType ?? null,
    entityId: params.entityId ?? null,
    dedupKey: panelKey,
  });

  const photographerRow = await client.photographer
    .findUnique({
      where: { id: params.photographerId },
      select: { notificationPreferencesJson: true },
    })
    .catch(() => null);

  const prefs = parsePhotographerNotificationPreferences(
    photographerRow?.notificationPreferencesJson
  );

  if (!shouldSendPhotographerExternalAlert(prefs, params.triggerEvent)) {
    return null;
  }

  return createQueuedNotificationLog(client, {
    photographerId: params.photographerId,
    dedupKey: externalKey,
    recipientRole: "PHOTOGRAPHER",
    recipientName: params.photographerName,
    recipientPhone: params.photographerPhone,
    recipientEmail: params.photographerEmail,
    triggerEvent: params.triggerEvent,
    subject: params.subject ?? params.title,
    messageText: params.whatsappMessageText ?? params.body,
  });
}

export async function dispatchStudioNotifications(
  jobs: Array<StudioNotificationJobData | null>,
  options?: { awaitCompletion?: boolean }
): Promise<void> {
  for (const job of jobs) {
    if (!job) continue;
    try {
      await enqueueAndDispatchNotification(job, options);
    } catch (error) {
      console.error(
        `[dispatchStudioNotifications] Erro ao despachar ${job.triggerEvent}:`,
        error instanceof Error ? error.message : String(error)
      );
    }
  }
}

export async function notifyProposalSent(params: {
  photographerId: string;
  studioName?: string | null;
  photographerName: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  proposalTitle: string;
  proposalToken: string;
  totalAmount: number;
  entryAmount: number;
  dedupKeyOverride?: string | null;
}): Promise<void> {
  const url = `${getAppBaseUrl()}/p/${params.proposalToken}`;
  const studio = getStudioLabel({
    studioName: params.studioName,
    name: params.photographerName,
  });

  const job = await createQueuedNotificationLog(db, {
    photographerId: params.photographerId,
    dedupKey:
      params.dedupKeyOverride ?? `proposal_sent:${params.proposalToken}:CLIENT`,
    recipientRole: "CLIENT",
    recipientName: params.clientName,
    recipientPhone: params.clientPhone,
    recipientEmail: params.clientEmail,
    triggerEvent: "PROPOSAL_SENT",
    subject: `Sua proposta "${params.proposalTitle}" - ${studio}`,
    messageText: `Olá ${getFirstName(
      params.clientName
    )}! Preparei sua proposta comercial "${params.proposalTitle}" em *${studio}* (Total: ${formatCurrencyBrl(
      params.totalAmount
    )} | Entrada: ${formatCurrencyBrl(
      params.entryAmount
    )}). Veja todos os detalhes e assine seu contrato digital aqui: ${url}`,
    templateVars: {
      cliente_nome: getFirstName(params.clientName),
      estudio_nome: studio,
      titulo: params.proposalTitle,
      valor_total: formatCurrencyBrl(params.totalAmount),
      valor_entrada: formatCurrencyBrl(params.entryAmount),
      link: url,
    },
  });

  await dispatchStudioNotifications([job]);
}

export async function notifyProposalViewed(params: {
  photographerId: string;
  photographerName: string;
  photographerPhone: string;
  photographerEmail: string;
  proposalId: string;
  proposalTitle: string;
  clientName: string;
}): Promise<void> {
  const job = await createPhotographerAlert(db, {
    photographerId: params.photographerId,
    photographerName: params.photographerName,
    photographerPhone: params.photographerPhone,
    photographerEmail: params.photographerEmail,
    category: "PROPOSAL",
    triggerEvent: "PROPOSAL_VIEWED",
    title: `Orçamento visualizado por ${params.clientName}`,
    body: `${params.clientName} abriu a proposta "${params.proposalTitle}". Bom momento para acompanhar o fechamento.`,
    subject: `Proposta visualizada: "${params.proposalTitle}"`,
    href: "/proposals",
    entityType: "PROPOSAL",
    entityId: params.proposalId,
    dedupKey: `proposal_viewed:${params.proposalId}:PHOTOGRAPHER`,
  });

  await dispatchStudioNotifications([job], { awaitCompletion: false });
}

export async function notifyContractSigned(params: {
  photographerId: string;
  studioName?: string | null;
  photographerName: string;
  photographerPhone: string;
  photographerEmail: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  proposalTitle: string;
  proposalToken: string;
  entryAmount: number;
  contractId?: string | null;
}): Promise<void> {
  const url = `${getAppBaseUrl()}/p/${params.proposalToken}`;
  const studio = getStudioLabel({
    studioName: params.studioName,
    name: params.photographerName,
  });

  const clientJob = await createQueuedNotificationLog(db, {
    photographerId: params.photographerId,
    dedupKey: `contract_signed:${params.proposalToken}:CLIENT`,
    recipientRole: "CLIENT",
    recipientName: params.clientName,
    recipientPhone: params.clientPhone,
    recipientEmail: params.clientEmail,
    triggerEvent: "CONTRACT_SIGNED",
    subject: `Contrato assinado: "${params.proposalTitle}" - ${studio}`,
    messageText: `Olá ${getFirstName(
      params.clientName
    )}! Recebemos sua assinatura digital do contrato "${
      params.proposalTitle
    }" com *${studio}*. Para garantir sua data na agenda, finalize o pagamento da entrada (${formatCurrencyBrl(
      params.entryAmount
    )}) no mesmo link: ${url}`,
    templateVars: {
      cliente_nome: getFirstName(params.clientName),
      estudio_nome: studio,
      titulo: params.proposalTitle,
      valor_entrada: formatCurrencyBrl(params.entryAmount),
      link: url,
    },
  });

  const photographerJob = await createPhotographerAlert(db, {
    photographerId: params.photographerId,
    photographerName: params.photographerName,
    photographerPhone: params.photographerPhone,
    photographerEmail: params.photographerEmail,
    category: "CONTRACT",
    triggerEvent: "CONTRACT_SIGNED",
    title: `Contrato assinado por ${params.clientName}`,
    body: `${params.clientName} assinou "${
      params.proposalTitle
    }" e avançou para o pagamento da entrada (${formatCurrencyBrl(
      params.entryAmount
    )}).`,
    subject: `Novo contrato assinado por ${params.clientName}`,
    whatsappMessageText: `Contrato assinado! ${params.clientName} assinou "${
      params.proposalTitle
    }" e avançou para a etapa de pagamento da entrada (${formatCurrencyBrl(
      params.entryAmount
    )}).`,
    href: "/contracts?tab=contracts",
    entityType: "CONTRACT",
    entityId: params.contractId ?? null,
    externalDedupKey: `contract_signed:${params.proposalToken}:PHOTOGRAPHER`,
    panelDedupKey: `panel:contract_signed:${params.proposalToken}`,
  });

  await dispatchStudioNotifications([clientJob, photographerJob]);
}

export async function notifyGalleryPublished(params: {
  photographerId: string;
  studioName?: string | null;
  photographerName: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  galleryTitle: string;
  galleryToken: string;
  accessPin?: string | null;
  includedPhotosLimit: number;
}): Promise<void> {
  const url = `${getAppBaseUrl()}/g/${params.galleryToken}`;
  const studio = getStudioLabel({
    studioName: params.studioName,
    name: params.photographerName,
  });
  const pinSnippet = params.accessPin
    ? ` | PIN de acesso: ${params.accessPin}`
    : "";

  const job = await createQueuedNotificationLog(db, {
    photographerId: params.photographerId,
    dedupKey: `gallery_published:${params.galleryToken}:CLIENT`,
    recipientRole: "CLIENT",
    recipientName: params.clientName,
    recipientPhone: params.clientPhone,
    recipientEmail: params.clientEmail,
    triggerEvent: "GALLERY_PUBLISHED",
    subject: `Sua galeria "${params.galleryTitle}" foi liberada - ${studio}`,
    messageText: `Olá ${getFirstName(
      params.clientName
    )}! Sua galeria "${params.galleryTitle}" em *${studio}* já está aberta para seleção (${
      params.includedPhotosLimit
    } fotos inclusas). Acesse por este link: ${url}${pinSnippet}`,
    templateVars: {
      cliente_nome: getFirstName(params.clientName),
      estudio_nome: studio,
      titulo: params.galleryTitle,
      fotos: params.includedPhotosLimit,
      link: url,
      pin: pinSnippet,
    },
  });

  await dispatchStudioNotifications([job]);
}

export async function notifyExtraPhotosOrderCreated(params: {
  photographerId: string;
  photographerName: string;
  photographerPhone: string;
  photographerEmail: string;
  galleryId: string;
  galleryTitle: string;
  clientName: string;
  orderId: string;
  extraPhotosCount: number;
  totalAmount: number;
}): Promise<void> {
  const job = await createPhotographerAlert(db, {
    photographerId: params.photographerId,
    photographerName: params.photographerName,
    photographerPhone: params.photographerPhone,
    photographerEmail: params.photographerEmail,
    category: "GALLERY",
    triggerEvent: "EXTRA_PHOTOS_ORDER_CREATED",
    title: `Pedido de ${params.extraPhotosCount} foto(s) extra(s) iniciado`,
    body: `${params.clientName} selecionou ${params.extraPhotosCount} foto(s) extra(s) (${formatCurrencyBrl(
      params.totalAmount
    )}) na galeria "${params.galleryTitle}" e está no checkout.`,
    subject: `Checkout de fotos extras iniciado em "${params.galleryTitle}"`,
    href: `/galleries/${params.galleryId}`,
    entityType: "GALLERY",
    entityId: params.galleryId,
    dedupKey: `extra_order_created:${params.orderId}:PHOTOGRAPHER`,
  });

  await dispatchStudioNotifications([job], { awaitCompletion: false });
}

export async function notifyGalleryDownloaded(params: {
  photographerId: string;
  photographerName: string;
  photographerPhone: string;
  photographerEmail: string;
  galleryId: string;
  galleryTitle: string;
  clientName: string;
  downloadKind: "ZIP" | "PHOTO";
}): Promise<void> {
  const kindText =
    params.downloadKind === "ZIP"
      ? "baixou o pacote ZIP em alta resolução"
      : "iniciou o download das fotos em alta resolução";

  const job = await createPhotographerAlert(db, {
    photographerId: params.photographerId,
    photographerName: params.photographerName,
    photographerPhone: params.photographerPhone,
    photographerEmail: params.photographerEmail,
    category: "GALLERY",
    triggerEvent: "GALLERY_DOWNLOADED",
    title: `${params.clientName} baixou as fotos de "${params.galleryTitle}"`,
    body: `${params.clientName} ${kindText} na galeria "${params.galleryTitle}".`,
    subject: `Fotos baixadas na galeria "${params.galleryTitle}"`,
    href: `/galleries/${params.galleryId}`,
    entityType: "GALLERY",
    entityId: params.galleryId,
    dedupKey: `gallery_downloaded:${params.galleryId}:FIRST:PHOTOGRAPHER`,
  });

  await dispatchStudioNotifications([job], { awaitCompletion: false });
}

export async function notifyPayoutStatusChanged(params: {
  photographerId: string;
  photographerName: string;
  photographerPhone: string;
  photographerEmail: string;
  payoutId: string;
  amount: number;
  status: "DONE" | "FAILED";
  failureReason?: string | null;
}): Promise<void> {
  const isDone = params.status === "DONE";
  const job = await createPhotographerAlert(db, {
    photographerId: params.photographerId,
    photographerName: params.photographerName,
    photographerPhone: params.photographerPhone,
    photographerEmail: params.photographerEmail,
    category: "FINANCE",
    triggerEvent: isDone ? "PAYOUT_DONE" : "PAYOUT_FAILED",
    title: isDone
      ? `Saque Pix de ${formatCurrencyBrl(params.amount)} concluído`
      : `Falha no saque Pix de ${formatCurrencyBrl(params.amount)}`,
    body: isDone
      ? `Seu saque de ${formatCurrencyBrl(params.amount)} foi transferido com sucesso para sua conta cadastrada.`
      : `A transferência de ${formatCurrencyBrl(params.amount)} falhou${
          params.failureReason ? `: ${params.failureReason}` : "."
        } Revise sua chave Pix no financeiro.`,
    href: "/finance",
    entityType: "PAYOUT",
    entityId: params.payoutId,
    dedupKey: `payout_${params.status.toLowerCase()}:${params.payoutId}:PHOTOGRAPHER`,
  });

  await dispatchStudioNotifications([job], { awaitCompletion: false });
}

export function buildTriggerLabelPt(event: string): string {
  return NOTIFICATION_TRIGGER_LABELS[event] ?? event;
}
