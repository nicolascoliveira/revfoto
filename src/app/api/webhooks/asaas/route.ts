import { NextResponse } from "next/server";
import { verifyAsaasWebhookRequest } from "@/lib/asaas";
import { buildNonPiiWebhookEventKey } from "@/lib/idempotency";
import { enqueueWebhookProcessing } from "@/lib/webhook-queue";
import type { AsaasWebhookPayload } from "@/services/payment.service";
import { claimWebhookEvent } from "@/services/webhook.service";

export async function POST(request: Request) {
  // 1. Leitura do corpo bruto ANTES de qualquer parse JSON para verificar assinatura/token
  const rawBody = await request.text();
  const verification = verifyAsaasWebhookRequest(request, rawBody);

  if (!verification.ok) {
    return NextResponse.json(
      { error: verification.reason },
      { status: 401 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: "Payload de webhook Asaas inválido." },
      { status: 400 }
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return NextResponse.json(
      { error: "Payload de webhook Asaas inválido." },
      { status: 400 }
    );
  }

  const payload = parsed as AsaasWebhookPayload & {
    id?: unknown;
    account?: { id?: string | null };
  };
  const eventType =
    typeof payload.event === "string" ? payload.event.trim() : "";

  if (!eventType) {
    return NextResponse.json(
      { error: "Campo `event` ausente no webhook Asaas." },
      { status: 400 }
    );
  }

  const topLevelId =
    typeof payload.id === "string" ? payload.id.trim() : "";
  const resourceType = payload.transfer?.id
    ? "transfer"
    : payload.payment?.id
      ? "payment"
      : payload.account?.id
        ? "account"
        : null;
  const resourceId =
    payload.transfer?.id ?? payload.payment?.id ?? payload.account?.id ?? null;

  const { eventKey, externalId } = buildNonPiiWebhookEventKey({
    provider: "asaas",
    externalEventId: topLevelId || null,
    eventType,
    resourceId,
    rawBody,
  });

  // 2. Grava o ID único do evento antes de qualquer processamento; se já existir, 200 sem efeitos
  const claim = await claimWebhookEvent({
    provider: "asaas",
    externalId,
    eventKey,
    eventType,
    resourceType,
    resourceId,
    rawBody,
  });

  if (!claim.claimed) {
    return NextResponse.json(
      {
        ok: true,
        deduplicated: true,
        event: eventType,
        eventKey,
      },
      { status: 200 }
    );
  }

  // 3. Responde 200 rápido e envia o processamento pesado para a fila BullMQ
  const queued = await enqueueWebhookProcessing({
    webhookEventId: claim.webhookEventId,
    provider: "asaas",
    eventKey,
    eventType,
  });

  return NextResponse.json(
    {
      ok: true,
      queued: true,
      viaQueue: queued.viaQueue,
      jobId: queued.jobId,
      webhookEventId: claim.webhookEventId,
      event: eventType,
      eventKey,
    },
    { status: 200 }
  );
}
