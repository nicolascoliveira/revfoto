import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  extractPhotographerIdFromInstance,
  getEvolutionConnectionState,
  isEvolutionConfigured,
  normalizeEvolutionState,
} from "@/lib/evolution";
import { sha256Hex } from "@/lib/idempotency";
import {
  type AsaasWebhookPayload,
  type MercadoPagoWebhookPayload,
  processAsaasWebhookEvent,
  processMercadoPagoWebhookEvent,
} from "@/services/payment.service";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em workers BullMQ standalone ou testes sem contexto Next.js
  }
}

export interface ClaimWebhookEventInput {
  provider: "asaas" | "mercadopago" | "evolution";
  externalId: string;
  eventKey: string;
  eventType: string;
  resourceType?: string | null;
  resourceId?: string | null;
  rawBody: string;
}

export type ClaimWebhookEventResult =
  | {
      claimed: true;
      webhookEventId: string;
      eventKey: string;
      externalId: string;
    }
  | {
      claimed: false;
      eventKey: string;
      externalId: string;
    };

/**
 * Grava o ID único do evento na tabela `ProcessedWebhookEvent` antes de qualquer
 * processamento (`INSERT ... ON CONFLICT DO NOTHING` via `createMany({ skipDuplicates: true })`).
 * Se o evento já existir (repetição sequencial ou simultânea), retorna `{ claimed: false }`.
 */
export async function claimWebhookEvent(
  input: ClaimWebhookEventInput
): Promise<ClaimWebhookEventResult> {
  const payloadHash = sha256Hex(input.rawBody);

  const inserted = await db.processedWebhookEvent.createMany({
    data: [
      {
        eventKey: input.eventKey,
        provider: input.provider,
        externalId: input.externalId,
        eventType: input.eventType,
        resourceType: input.resourceType ?? null,
        resourceId: input.resourceId ?? null,
        payloadHash,
        payloadJson: input.rawBody,
        status: "RECEIVED",
      },
    ],
    skipDuplicates: true,
  });

  if (inserted.count === 0) {
    return {
      claimed: false,
      eventKey: input.eventKey,
      externalId: input.externalId,
    };
  }

  const record = await db.processedWebhookEvent.findUnique({
    where: { eventKey: input.eventKey },
    select: { id: true },
  });

  if (!record) {
    return {
      claimed: false,
      eventKey: input.eventKey,
      externalId: input.externalId,
    };
  }

  return {
    claimed: true,
    webhookEventId: record.id,
    eventKey: input.eventKey,
    externalId: input.externalId,
  };
}

/**
 * Processa eventos de webhook da Evolution API v2, consultando o estado autoritativo
 * da instância quando configurada para nunca depender da ordem de chegada dos eventos.
 */
export async function processEvolutionWebhookPayload(
  payload: Record<string, unknown>
) {
  const rawEvent =
    typeof payload.event === "string" ? payload.event.trim() : "";
  const normalizedEvent = rawEvent.toUpperCase().replace(/\./g, "_");
  const dataObj =
    payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : {};

  const instanceName =
    typeof payload.instance === "string"
      ? payload.instance.trim()
      : typeof payload.instanceName === "string"
        ? payload.instanceName.trim()
        : typeof dataObj.instance === "string"
          ? dataObj.instance.trim()
          : "";

  if (!instanceName) {
    return { ok: true, ignored: true, reason: "EVOLUTION_INSTANCE_MISSING" };
  }

  const extractedId = extractPhotographerIdFromInstance(instanceName);
  const photographer = await db.photographer.findFirst({
    where: extractedId
      ? {
          OR: [{ evolutionInstanceName: instanceName }, { id: extractedId }],
        }
      : { evolutionInstanceName: instanceName },
    select: { id: true, evolutionConnected: true },
  });

  if (!photographer) {
    return {
      ok: true,
      ignored: true,
      reason: "EVOLUTION_INSTANCE_NOT_FOUND",
      instanceName,
    };
  }

  if (
    normalizedEvent === "CONNECTION_UPDATE" ||
    normalizedEvent === "CONNECTION"
  ) {
    const rawState =
      dataObj.state ??
      payload.state ??
      (dataObj.connectionStatus &&
      typeof dataObj.connectionStatus === "object"
        ? (dataObj.connectionStatus as Record<string, unknown>).state
        : null) ??
      dataObj.status ??
      payload.status;

    let state = normalizeEvolutionState(rawState);

    // Quando a Evolution API real estiver configurada, busca o estado atual na API
    // para evitar regressão por webhooks fora de ordem.
    if (isEvolutionConfigured()) {
      try {
        const live = await getEvolutionConnectionState(
          instanceName,
          photographer.evolutionConnected
        );
        if (!live.sandboxMode) {
          state = live.state;
        }
      } catch (err) {
        // Re-throw apenas se não for 404 para permitir reprocessamento na fila
        const message = err instanceof Error ? err.message : "";
        if (!message.includes("404")) {
          throw err;
        }
      }
    }

    const connected = state === "open";

    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographer.id} FOR UPDATE`;
      await tx.photographer.update({
        where: { id: photographer.id },
        data: {
          evolutionInstanceName: instanceName,
          evolutionConnected: connected,
        },
      });
    });

    safeRevalidatePath("/settings");
    safeRevalidatePath("/dashboard");

    return {
      ok: true,
      event: normalizedEvent,
      instanceName,
      state,
      connected,
    };
  }

  return {
    ok: true,
    ignored: true,
    event: normalizedEvent || "UNKNOWN",
    instanceName,
  };
}

/**
 * Executa de forma idempotente o processamento de um `ProcessedWebhookEvent` gravado no PostgreSQL.
 * Garante transição atômica de status e marca `PROCESSED`, `IGNORED` ou `FAILED`.
 */
export async function processRecordedWebhookEvent(
  webhookEventId: string,
  options?: { awaitNotifications?: boolean }
) {
  const staleProcessingCutoff = new Date(Date.now() - 5 * 60 * 1000);
  const claim = await db.processedWebhookEvent.updateMany({
    where: {
      id: webhookEventId,
      OR: [
        { status: { in: ["RECEIVED", "FAILED"] } },
        { status: "PROCESSING", updatedAt: { lt: staleProcessingCutoff } },
      ],
    },
    data: {
      status: "PROCESSING",
      attempts: { increment: 1 },
    },
  });

  const record = await db.processedWebhookEvent.findUnique({
    where: { id: webhookEventId },
  });

  if (!record) {
    return { ok: false, missing: true, webhookEventId };
  }

  if (claim.count === 0) {
    return {
      ok: true,
      deduplicated: true,
      status: record.status,
      webhookEventId,
    };
  }

  try {
    const parsed = JSON.parse(record.payloadJson || "{}") as Record<
      string,
      unknown
    >;

    let result: Record<string, unknown>;
    if (record.provider === "asaas") {
      result = (await processAsaasWebhookEvent(parsed as AsaasWebhookPayload, {
        awaitNotifications: options?.awaitNotifications ?? false,
      })) as Record<string, unknown>;
    } else if (record.provider === "mercadopago") {
      result = (await processMercadoPagoWebhookEvent(
        parsed as MercadoPagoWebhookPayload,
        {
          awaitNotifications: options?.awaitNotifications ?? false,
        }
      )) as Record<string, unknown>;
    } else if (record.provider === "evolution") {
      result = (await processEvolutionWebhookPayload(parsed)) as Record<
        string,
        unknown
      >;
    } else {
      result = { ok: true, ignored: true, reason: "UNKNOWN_PROVIDER" };
    }

    const finalStatus = result.ignored ? "IGNORED" : "PROCESSED";
    await db.processedWebhookEvent.update({
      where: { id: record.id },
      data: {
        status: finalStatus,
        processedAt: new Date(),
        lastError: null,
      },
    });

    return {
      ...result,
      webhookEventId: record.id,
      status: finalStatus,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Falha ao processar evento de webhook.";
    await db.processedWebhookEvent.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        lastError: message.slice(0, 500),
      },
    });
    throw err;
  }
}

