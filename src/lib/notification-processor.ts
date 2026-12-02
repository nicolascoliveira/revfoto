import { db } from "@/lib/db";
import {
  EvolutionApiError,
  getEvolutionInstanceName,
  sendEvolutionTextMessage,
} from "@/lib/evolution";
import { ResendEmailError, sendResendEmail } from "@/lib/resend";

export type NotificationTriggerEvent =
  | "PROPOSAL_SENT"
  | "PROPOSAL_VIEWED"
  | "PROPOSAL_EXPIRED"
  | "CONTRACT_SIGNED"
  | "CONTRACT_ENTRY_PAID"
  | "INSTALLMENT_PAID"
  | "CONTRACT_COMPLETED"
  | "GALLERY_PUBLISHED"
  | "GALLERY_SELECTION_COMPLETED"
  | "EXTRA_PHOTOS_ORDER_CREATED"
  | "EXTRA_PHOTOS_PAID"
  | "FINAL_PHOTOS_READY"
  | "GALLERY_DOWNLOADED"
  | "GALLERY_HIGHRES_EXPIRING"
  | "GALLERY_HIGHRES_ARCHIVED"
  | "PAYOUT_DONE"
  | "PAYOUT_FAILED"
  | "PAYMENT_OVERDUE"
  | "WHATSAPP_TEST"
  | "PROPOSAL_EXPIRING"
  | "CONTRACT_SIGNED_PENDING_ENTRY"
  | "EVENT_REMINDER"
  | "SELECTION_DEADLINE_WARNING"
  | "INSTALLMENT_DUE_REMINDER";

export interface StudioNotificationJobData {
  messageLogId?: string | null;
  dedupKey?: string | null;
  photographerId: string;
  recipientRole: "CLIENT" | "PHOTOGRAPHER";
  recipientName: string;
  recipientPhone: string | null;
  recipientEmail: string | null;
  triggerEvent: NotificationTriggerEvent;
  subject: string;
  messageText: string;
  templateVars?: Record<string, string | number | null | undefined>;
}

export interface StudioNotificationJobResult {
  messageLogId: string;
  channel: "WHATSAPP_EVOLUTION" | "EMAIL" | "SYSTEM_PANEL";
  status: "DELIVERED" | "FAILED";
  simulated: boolean;
  fallbackReason: string | null;
}

/**
 * Executa o disparo real de uma notificação para cliente ou fotógrafo:
 * 1) Verifica se o `MessageLog` já foi entregue (`DELIVERED`) para garantir idempotência em retries de fila.
 * 2) Se `evolutionConnected === true` e houver telefone, envia via Evolution API v2 (`tenant_{photographerId}`).
 * 3) Caso contrário (ou se a Evolution falhar), executa fallback automático por e-mail via Resend.
 * 4) Atualiza o registro auditável em `MessageLog` isolado por `photographerId`.
 */
export async function processStudioNotificationJob(
  job: StudioNotificationJobData
): Promise<StudioNotificationJobResult> {
  if (job.messageLogId || job.dedupKey) {
    const existingLog = await db.messageLog.findFirst({
      where: job.messageLogId
        ? { id: job.messageLogId, photographerId: job.photographerId }
        : { dedupKey: job.dedupKey!, photographerId: job.photographerId },
      select: { id: true, status: true, channel: true, errorMessage: true },
    });

    if (existingLog?.status === "DELIVERED") {
      return {
        messageLogId: existingLog.id,
        channel:
          (existingLog.channel as "WHATSAPP_EVOLUTION" | "EMAIL" | "SYSTEM_PANEL") ||
          "SYSTEM_PANEL",
        status: "DELIVERED",
        simulated: false,
        fallbackReason: existingLog.errorMessage,
      };
    }
  }

  const photographer = await db.photographer.findUnique({
    where: { id: job.photographerId },
    select: {
      id: true,
      name: true,
      studioName: true,
      email: true,
      evolutionInstanceName: true,
      evolutionConnected: true,
    },
  });

  if (!photographer) {
    throw new Error("Estúdio não encontrado para envio da notificação.");
  }

  let finalChannel: "WHATSAPP_EVOLUTION" | "EMAIL" | "SYSTEM_PANEL" =
    "SYSTEM_PANEL";
  let finalStatus: "DELIVERED" | "FAILED" = "FAILED";
  let fallbackReason: string | null = null;
  let simulated = false;

  const systemInstanceName =
    job.recipientRole === "PHOTOGRAPHER"
      ? process.env.EVOLUTION_SYSTEM_INSTANCE?.trim() || ""
      : "";
  const studioInstanceName =
    photographer.evolutionInstanceName ||
    getEvolutionInstanceName(photographer.id);
  const effectiveInstanceName = systemInstanceName || studioInstanceName;
  const canUseWhatsApp =
    Boolean(job.recipientPhone) &&
    (Boolean(systemInstanceName) || photographer.evolutionConnected);
  const dispatchIdempotencyKey =
    job.messageLogId || job.dedupKey || undefined;

  if (canUseWhatsApp && job.recipientPhone) {
    try {
      const sendRes = await sendEvolutionTextMessage({
        instanceName: effectiveInstanceName,
        number: job.recipientPhone,
        text: job.messageText,
        idempotencyKey: dispatchIdempotencyKey,
      });
      finalChannel = "WHATSAPP_EVOLUTION";
      finalStatus = "DELIVERED";
      simulated = sendRes.simulated;
    } catch (error) {
      const msg =
        error instanceof EvolutionApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Erro desconhecido na Evolution API";
      fallbackReason = `Falha WhatsApp (${msg})`;
    }
  } else if (!photographer.evolutionConnected && !systemInstanceName) {
    fallbackReason = "WhatsApp desconectado — fallback acionado";
  } else {
    fallbackReason = "Destinatário sem telefone WhatsApp — fallback acionado";
  }

  if (finalStatus !== "DELIVERED") {
    if (job.recipientEmail) {
      try {
        const emailRes = await sendResendEmail({
          to: job.recipientEmail,
          subject: job.subject,
          text: job.messageText,
          replyTo: photographer.email,
          idempotencyKey: dispatchIdempotencyKey,
        });
        finalChannel = "EMAIL";
        finalStatus = "DELIVERED";
        simulated = emailRes.simulated;
        fallbackReason = fallbackReason
          ? `${fallbackReason} e enviado por e-mail (Resend).`
          : "Enviado por e-mail (Resend).";
      } catch (emailErr) {
        const emailMsg =
          emailErr instanceof ResendEmailError
            ? emailErr.message
            : emailErr instanceof Error
              ? emailErr.message
              : "Falha ao enviar e-mail via Resend";
        finalChannel = "EMAIL";
        finalStatus = "FAILED";
        fallbackReason = `${fallbackReason ? `${fallbackReason} | ` : ""}${emailMsg}`;
      }
    } else {
      finalChannel = "SYSTEM_PANEL";
      finalStatus = "FAILED";
      fallbackReason = `${
        fallbackReason ? `${fallbackReason} — ` : ""
      }destinatário sem e-mail para fallback.`;
    }
  }

  const now = new Date();
  let messageLogId = job.messageLogId ?? "";

  if (job.messageLogId) {
    const existing = await db.messageLog.findFirst({
      where: {
        id: job.messageLogId,
        photographerId: job.photographerId,
      },
      select: { id: true },
    });

    if (existing) {
      await db.messageLog.update({
        where: { id: existing.id },
        data: {
          channel: finalChannel,
          status: finalStatus,
          errorMessage: fallbackReason,
          sentAt: now,
        },
      });
      messageLogId = existing.id;
    }
  }

  if (!messageLogId) {
    const created = await db.messageLog.create({
      data: {
        photographerId: job.photographerId,
        channel: finalChannel,
        recipientPhone: job.recipientPhone ?? null,
        recipientEmail: job.recipientEmail ?? null,
        triggerEvent: job.triggerEvent,
        contentSent: job.messageText,
        status: finalStatus,
        errorMessage: fallbackReason,
        sentAt: now,
      },
      select: { id: true },
    });
    messageLogId = created.id;
  }

  return {
    messageLogId,
    channel: finalChannel,
    status: finalStatus,
    simulated,
    fallbackReason,
  };
}

