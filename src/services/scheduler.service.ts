import { db, withServiceDb } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/evolution";
import type { StudioNotificationJobData } from "@/lib/notification-processor";
import {
  computeHighResExpirationDate,
  HIGH_RES_EXPIRY_WARNING_DAYS,
} from "@/lib/plan-retention";
import { formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";
import { archiveDeliveredGalleryCore } from "@/services/gallery.service";
import {
  createPhotographerAlert,
  createQueuedNotificationLog,
  dispatchStudioNotifications,
} from "@/services/notification.service";

export interface SchedulerSweepReport {
  executedAt: string;
  reconciled: {
    overduePaymentsMarked: number;
    expiredProposalsMarked: number;
    archivedDeliveredGalleries: number;
    freedStorageBytes: number;
  };
  queued: {
    proposalExpiring: number;
    contractPendingEntry: number;
    eventReminder: number;
    selectionDeadlineWarning: number;
    installmentDueReminder: number;
    highResExpirationWarning: number;
  };
  totalQueued: number;
}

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

function formatBrDateUtc(date: Date): string {
  return date.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function getUtcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Varre lembretes agendados do PRD sem duplicar envios (`MessageLog.dedupKey`):
 * 1) Proposta preste a expirar (<= 48h)
 * 2) Contrato assinado há mais de 24h aguardando entrada
 * 3) Lembrete de ensaio/evento nas próximas 48h (cliente + fotógrafo)
 * 4) Prazo limite de seleção da galeria nos próximos 48h
 * 5) Vencimento próximo de parcela do contrato (próximas 72h)
 */
export async function runScheduledNotificationSweep(options?: {
  now?: Date;
  awaitCompletion?: boolean;
}): Promise<SchedulerSweepReport> {
  const now = options?.now ?? new Date();
  const baseUrl = getAppBaseUrl();
  const in48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const in72h = new Date(now.getTime() + 72 * 60 * 60 * 1000);
  const inHighResWarn = new Date(
    now.getTime() + HIGH_RES_EXPIRY_WARNING_DAYS * 24 * 60 * 60 * 1000
  );
  const ago24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const ago30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const todayKey = getUtcDayKey(now);

  const todayStartUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );

  const [newlyOverduePayments, newlyExpiredProposals] = await withServiceDb((tx) =>
    Promise.all([
      tx.paymentTransaction.findMany({
        where: {
          status: "PENDING",
          dueDate: { lt: todayStartUtc },
          photographer: { accountStatus: "ACTIVE" },
        },
        select: {
          id: true,
          photographerId: true,
          grossAmount: true,
          dueDate: true,
          photographer: { select: { name: true, phone: true, email: true } },
          contract: {
            select: {
              proposal: { select: { title: true } },
              client: { select: { name: true } },
            },
          },
          extraPhotoOrder: {
            select: {
              gallery: {
                select: { title: true, client: { select: { name: true } } },
              },
            },
          },
        },
        take: 250,
      }),
      tx.proposal.findMany({
        where: {
          status: { in: ["SENT", "VIEWED"] },
          contract: null,
          validUntil: { lt: now },
          photographer: { accountStatus: "ACTIVE" },
        },
        select: {
          id: true,
          photographerId: true,
          title: true,
          photographer: { select: { name: true, phone: true, email: true } },
          client: { select: { name: true } },
        },
        take: 250,
      }),
    ])
  );

  const [overdueRes, expiredRes] = await withServiceDb((tx) =>
    Promise.all([
      tx.paymentTransaction.updateMany({
        where: {
          status: "PENDING",
          dueDate: { lt: todayStartUtc },
        },
        data: { status: "OVERDUE" },
      }),
      tx.proposal.updateMany({
        where: {
          status: { in: ["SENT", "VIEWED"] },
          contract: null,
          validUntil: { lt: now },
        },
        data: { status: "EXPIRED" },
      }),
    ])
  );

  const [
    expiringProposals,
    pendingEntryContracts,
    upcomingEvents,
    expiringGalleries,
    upcomingInstallments,
    deliveredGalleries,
  ] = await withServiceDb(async (tx) =>
    Promise.all([
      tx.proposal.findMany({
        where: {
          status: { in: ["SENT", "VIEWED"] },
          contract: null,
          validUntil: { gte: now, lte: in48h },
          photographer: { accountStatus: "ACTIVE" },
        },
        include: {
          photographer: { select: { id: true, name: true, studioName: true } },
          client: { select: { name: true, phone: true, email: true } },
        },
        take: 250,
      }),
      tx.contract.findMany({
        where: {
          status: "AWAITING_ENTRY_PAYMENT",
          signedAt: { gte: ago30d, lte: ago24h },
          photographer: { accountStatus: "ACTIVE" },
        },
        include: {
          photographer: { select: { id: true, name: true, studioName: true } },
          client: { select: { name: true, phone: true, email: true } },
          proposal: { select: { publicToken: true, title: true } },
          payments: {
            where: { origin: "CONTRACT_ENTRY", status: { in: ["PENDING", "OVERDUE"] } },
            select: { grossAmount: true },
            take: 1,
          },
        },
        take: 250,
      }),
      tx.proposal.findMany({
        where: {
          eventDate: { gte: now, lte: in48h },
          status: "ACCEPTED",
          photographer: { accountStatus: "ACTIVE" },
          contract: {
            status: { in: ["ACTIVE", "AWAITING_ENTRY_PAYMENT"] },
          },
        },
        include: {
          photographer: {
            select: {
              id: true,
              name: true,
              studioName: true,
              phone: true,
              email: true,
            },
          },
          client: { select: { name: true, phone: true, email: true } },
        },
        take: 250,
      }),
      tx.gallery.findMany({
        where: {
          status: "AWAITING_SELECTION",
          selectionDeadline: { gte: now, lte: in48h },
          photographer: { accountStatus: "ACTIVE" },
        },
        include: {
          photographer: { select: { id: true, name: true, studioName: true } },
          client: { select: { name: true, phone: true, email: true } },
        },
        take: 250,
      }),
      tx.paymentTransaction.findMany({
        where: {
          origin: "CONTRACT_INSTALLMENT",
          status: "PENDING",
          dueDate: { gte: now, lte: in72h },
          photographer: { accountStatus: "ACTIVE" },
          contract: {
            status: "ACTIVE",
          },
        },
        include: {
          photographer: { select: { id: true, name: true, studioName: true } },
          contract: {
            select: {
              id: true,
              client: { select: { name: true, phone: true, email: true } },
              proposal: { select: { publicToken: true, title: true } },
            },
          },
        },
        take: 250,
      }),
      tx.gallery.findMany({
        where: {
          status: "DELIVERED",
          deliveredAt: { not: null },
          photographer: { accountStatus: "ACTIVE" },
        },
        include: {
          photographer: {
            select: {
              id: true,
              name: true,
              studioName: true,
              phone: true,
              email: true,
              planTier: true,
            },
          },
          client: { select: { name: true, phone: true, email: true } },
        },
        take: 250,
      }),
    ])
  );

  const jobsToDispatch: Array<StudioNotificationJobData | null> = [];
  const counts = {
    proposalExpiring: 0,
    contractPendingEntry: 0,
    eventReminder: 0,
    selectionDeadlineWarning: 0,
    installmentDueReminder: 0,
    highResExpirationWarning: 0,
  };
  let archivedDeliveredGalleries = 0;
  let freedStorageBytes = 0;

  for (const prop of expiringProposals) {
    const studio = getStudioLabel(prop.photographer);
    const url = `${baseUrl}/p/${prop.publicToken}`;
    const expiryKey = getUtcDayKey(prop.validUntil);
    const job = await createQueuedNotificationLog(db, {
      photographerId: prop.photographerId,
      dedupKey: `sched:proposal_expiring:${prop.id}:${expiryKey}:CLIENT`,
      recipientRole: "CLIENT",
      recipientName: prop.client.name,
      recipientPhone: prop.client.phone,
      recipientEmail: prop.client.email,
      triggerEvent: "PROPOSAL_EXPIRING",
      subject: `Sua proposta "${prop.title}" vence em ${formatBrDateUtc(prop.validUntil)} - ${studio}`,
      messageText: `Olá ${getFirstName(prop.client.name)}! Lembrete de *${studio}*: sua proposta "${prop.title}" (${formatCurrencyBrl(Number(prop.totalAmount))}) vence em ${formatBrDateUtc(prop.validUntil)}. Acesse para revisar e assinar: ${url}`,
      templateVars: {
        cliente_nome: getFirstName(prop.client.name),
        estudio_nome: studio,
        titulo: prop.title,
        valor_total: formatCurrencyBrl(Number(prop.totalAmount)),
        data: formatBrDateUtc(prop.validUntil),
        link: url,
      },
    });
    if (job) {
      counts.proposalExpiring += 1;
      jobsToDispatch.push(job);
    }
  }

  for (const contract of pendingEntryContracts) {
    const studio = getStudioLabel(contract.photographer);
    const url = `${baseUrl}/p/${contract.proposal.publicToken}`;
    const entryAmt = Number(contract.payments[0]?.grossAmount ?? 0);
    const job = await createQueuedNotificationLog(db, {
      photographerId: contract.photographerId,
      dedupKey: `sched:contract_pending_entry:${contract.id}:${todayKey}:CLIENT`,
      recipientRole: "CLIENT",
      recipientName: contract.client.name,
      recipientPhone: contract.client.phone,
      recipientEmail: contract.client.email,
      triggerEvent: "CONTRACT_SIGNED_PENDING_ENTRY",
      subject: `Confirme a entrada do contrato "${contract.proposal.title}" - ${studio}`,
      messageText: `Olá ${getFirstName(contract.client.name)}! Seu contrato "${contract.proposal.title}" com *${studio}* já está assinado e aguarda o pagamento da entrada${entryAmt > 0 ? ` (${formatCurrencyBrl(entryAmt)})` : ""} para confirmar a reserva. Conclua em: ${url}`,
      templateVars: {
        cliente_nome: getFirstName(contract.client.name),
        estudio_nome: studio,
        titulo: contract.proposal.title,
        valor_entrada:
          entryAmt > 0 ? formatCurrencyBrl(entryAmt) : "valor pendente",
        link: url,
      },
    });
    if (job) {
      counts.contractPendingEntry += 1;
      jobsToDispatch.push(job);
    }
  }

  for (const evt of upcomingEvents) {
    if (!evt.eventDate) continue;
    const studio = getStudioLabel(evt.photographer);
    const eventDayKey = getUtcDayKey(evt.eventDate);
    const eventDateLabel = formatBrDateUtc(evt.eventDate);
    const locationSnippet = evt.eventLocation?.trim()
      ? ` em ${evt.eventLocation.trim()}`
      : "";

    const clientJob = await createQueuedNotificationLog(db, {
      photographerId: evt.photographerId,
      dedupKey: `sched:event_reminder:${evt.id}:${eventDayKey}:CLIENT`,
      recipientRole: "CLIENT",
      recipientName: evt.client.name,
      recipientPhone: evt.client.phone,
      recipientEmail: evt.client.email,
      triggerEvent: "EVENT_REMINDER",
      subject: `Lembrete: "${evt.title}" em ${eventDateLabel} - ${studio}`,
      messageText: `Olá ${getFirstName(evt.client.name)}! Tudo pronto em *${studio}* para "${evt.title}" em ${eventDateLabel}${locationSnippet}. Em caso de dúvida, responda por aqui.`,
      templateVars: {
        cliente_nome: getFirstName(evt.client.name),
        estudio_nome: studio,
        titulo: evt.title,
        data: eventDateLabel,
        local: locationSnippet,
      },
    });

    const photographerJob = await createPhotographerAlert(db, {
      photographerId: evt.photographerId,
      photographerName: evt.photographer.name,
      photographerPhone: evt.photographer.phone,
      photographerEmail: evt.photographer.email,
      category: "SYSTEM",
      triggerEvent: "EVENT_REMINDER",
      title: `Ensaio próximo: "${evt.title}" (${eventDateLabel})`,
      body: `Lembrete de agenda *${studio}*: "${evt.title}" com ${evt.client.name} em ${eventDateLabel}${locationSnippet}.`,
      subject: `Agenda próxima: "${evt.title}" com ${evt.client.name} (${eventDateLabel})`,
      href: "/agenda",
      entityType: "PROPOSAL",
      entityId: evt.id,
      externalDedupKey: `sched:event_reminder:${evt.id}:${eventDayKey}:PHOTOGRAPHER`,
      panelDedupKey: `panel:sched:event_reminder:${evt.id}:${eventDayKey}`,
    });

    if (clientJob) {
      counts.eventReminder += 1;
      jobsToDispatch.push(clientJob);
    }
    if (photographerJob) {
      counts.eventReminder += 1;
      jobsToDispatch.push(photographerJob);
    }
  }

  for (const gal of expiringGalleries) {
    if (!gal.selectionDeadline) continue;
    const studio = getStudioLabel(gal.photographer);
    const url = `${baseUrl}/g/${gal.publicToken}`;
    const deadlineKey = getUtcDayKey(gal.selectionDeadline);
    const job = await createQueuedNotificationLog(db, {
      photographerId: gal.photographerId,
      dedupKey: `sched:selection_deadline:${gal.id}:${deadlineKey}:CLIENT`,
      recipientRole: "CLIENT",
      recipientName: gal.client.name,
      recipientPhone: gal.client.phone,
      recipientEmail: gal.client.email,
      triggerEvent: "SELECTION_DEADLINE_WARNING",
      subject: `Prazo encerrando para escolher fotos de "${gal.title}" - ${studio}`,
      messageText: `Olá ${getFirstName(gal.client.name)}! A seleção da galeria "${gal.title}" em *${studio}* encerra em ${formatBrDateUtc(gal.selectionDeadline)}. Garanta suas escolhas pelo link: ${url}`,
      templateVars: {
        cliente_nome: getFirstName(gal.client.name),
        estudio_nome: studio,
        titulo: gal.title,
        data: formatBrDateUtc(gal.selectionDeadline),
        link: url,
      },
    });
    if (job) {
      counts.selectionDeadlineWarning += 1;
      jobsToDispatch.push(job);
    }
  }

  for (const txRow of upcomingInstallments) {
    if (!txRow.contract) continue;
    const studio = getStudioLabel(txRow.photographer);
    const url = `${baseUrl}/p/${txRow.contract.proposal.publicToken}`;
    const dueKey = getUtcDayKey(txRow.dueDate);
    const job = await createQueuedNotificationLog(db, {
      photographerId: txRow.photographerId,
      dedupKey: `sched:installment_due:${txRow.id}:${dueKey}:CLIENT`,
      recipientRole: "CLIENT",
      recipientName: txRow.contract.client.name,
      recipientPhone: txRow.contract.client.phone,
      recipientEmail: txRow.contract.client.email,
      triggerEvent: "INSTALLMENT_DUE_REMINDER",
      subject: `Parcela de "${txRow.contract.proposal.title}" vence em ${formatBrDateUtc(txRow.dueDate)} - ${studio}`,
      messageText: `Olá ${getFirstName(txRow.contract.client.name)}! Lembrete de *${studio}*: sua parcela do contrato "${txRow.contract.proposal.title}" no valor de ${formatCurrencyBrl(Number(txRow.grossAmount))} vence em ${formatBrDateUtc(txRow.dueDate)}. Acesse para pagar por Pix, Cartão ou Boleto: ${url}`,
      templateVars: {
        cliente_nome: getFirstName(txRow.contract.client.name),
        estudio_nome: studio,
        titulo: txRow.contract.proposal.title,
        valor_parcela: formatCurrencyBrl(Number(txRow.grossAmount)),
        data: formatBrDateUtc(txRow.dueDate),
        link: url,
      },
    });
    if (job) {
      counts.installmentDueReminder += 1;
      jobsToDispatch.push(job);
    }
  }

  for (const ov of newlyOverduePayments) {
    const clientName =
      ov.contract?.client.name ??
      ov.extraPhotoOrder?.gallery.client.name ??
      "Cliente";
    const titleRef =
      ov.contract?.proposal.title ??
      ov.extraPhotoOrder?.gallery.title ??
      "Cobrança";
    const job = await createPhotographerAlert(db, {
      photographerId: ov.photographerId,
      photographerName: ov.photographer.name,
      photographerPhone: ov.photographer.phone,
      photographerEmail: ov.photographer.email,
      category: "FINANCE",
      triggerEvent: "PAYMENT_OVERDUE",
      title: `Cobrança vencida: ${clientName} (${formatCurrencyBrl(Number(ov.grossAmount))})`,
      body: `A cobrança de ${formatCurrencyBrl(Number(ov.grossAmount))} referente a "${titleRef}" venceu em ${formatBrDateUtc(ov.dueDate)} e foi marcada como atrasada.`,
      href: "/finance",
      entityType: "PAYMENT",
      entityId: ov.id,
      dedupKey: `sched:payment_overdue:${ov.id}:PHOTOGRAPHER`,
    });
    if (job) jobsToDispatch.push(job);
  }

  for (const exp of newlyExpiredProposals) {
    const job = await createPhotographerAlert(db, {
      photographerId: exp.photographerId,
      photographerName: exp.photographer.name,
      photographerPhone: exp.photographer.phone,
      photographerEmail: exp.photographer.email,
      category: "PROPOSAL",
      triggerEvent: "PROPOSAL_EXPIRED",
      title: `Orçamento expirado: "${exp.title}"`,
      body: `A proposta "${exp.title}" enviada para ${exp.client.name} venceu sem assinatura. Você pode atualizar a validade e reenviar.`,
      href: "/proposals",
      entityType: "PROPOSAL",
      entityId: exp.id,
      dedupKey: `sched:proposal_expired:${exp.id}:PHOTOGRAPHER`,
    });
    if (job) jobsToDispatch.push(job);
  }

  for (const gal of deliveredGalleries) {
    if (!gal.deliveredAt) continue;
    const expiresAt = computeHighResExpirationDate(
      gal.deliveredAt,
      gal.photographer.planTier
    );
    const studio = getStudioLabel(gal.photographer);
    const url = `${baseUrl}/g/${gal.publicToken}`;

    if (expiresAt.getTime() <= now.getTime()) {
      const archived = await archiveDeliveredGalleryCore({
        galleryId: gal.id,
        photographerId: gal.photographerId,
        now,
      });

      if (archived.ok) {
        archivedDeliveredGalleries += 1;
        freedStorageBytes += archived.freedBytes;
        const job = await createPhotographerAlert(db, {
          photographerId: gal.photographerId,
          photographerName: gal.photographer.name,
          photographerPhone: gal.photographer.phone,
          photographerEmail: gal.photographer.email,
          category: "GALLERY",
          triggerEvent: "GALLERY_HIGHRES_ARCHIVED",
          title: `Espaço reciclado: "${gal.title}"`,
          body: `Os arquivos em alta resolução da galeria "${gal.title}" cumpriram o ciclo do plano (${formatBrDateUtc(expiresAt)}) e ${formatBytesToGb(archived.freedBytes)} GB foram liberados no R2. O álbum WebP do cliente continua online neste link: ${url}`,
          href: `/galleries/${gal.id}`,
          entityType: "GALLERY",
          entityId: gal.id,
          externalDedupKey: `sched:highres_archived:${gal.id}:PHOTOGRAPHER`,
          panelDedupKey: `panel:sched:highres_archived:${gal.id}`,
        });
        if (job) jobsToDispatch.push(job);
      }
      continue;
    }

    if (expiresAt.getTime() <= inHighResWarn.getTime()) {
      const expiresKey = getUtcDayKey(expiresAt);
      const job = await createQueuedNotificationLog(db, {
        photographerId: gal.photographerId,
        dedupKey: `sched:highres_expiring:${gal.id}:${expiresKey}:CLIENT`,
        recipientRole: "CLIENT",
        recipientName: gal.client.name,
        recipientPhone: gal.client.phone,
        recipientEmail: gal.client.email,
        triggerEvent: "GALLERY_HIGHRES_EXPIRING",
        subject: `Baixe suas fotos em alta resolução de "${gal.title}" até ${formatBrDateUtc(expiresAt)} - ${studio}`,
        messageText: `Olá ${getFirstName(gal.client.name)}! Lembrete de *${studio}*: os arquivos originais em alta resolução da galeria "${gal.title}" ficam disponíveis para download até ${formatBrDateUtc(expiresAt)}. Depois dessa data, seu álbum online em WebP continua no ar para sempre para rever e compartilhar: ${url}`,
        templateVars: {
          cliente_nome: getFirstName(gal.client.name),
          estudio_nome: studio,
          titulo: gal.title,
          data: formatBrDateUtc(expiresAt),
          link: url,
        },
      });
      if (job) {
        counts.highResExpirationWarning += 1;
        jobsToDispatch.push(job);
      }
    }
  }

  await dispatchStudioNotifications(jobsToDispatch, {
    awaitCompletion: options?.awaitCompletion,
  });

  const totalQueued =
    counts.proposalExpiring +
    counts.contractPendingEntry +
    counts.eventReminder +
    counts.selectionDeadlineWarning +
    counts.installmentDueReminder +
    counts.highResExpirationWarning;

  return {
    executedAt: now.toISOString(),
    reconciled: {
      overduePaymentsMarked: overdueRes.count,
      expiredProposalsMarked: expiredRes.count,
      archivedDeliveredGalleries,
      freedStorageBytes,
    },
    queued: counts,
    totalQueued,
  };
}
