import { NextResponse } from "next/server";
import { buildNonPiiWebhookEventKey } from "@/lib/idempotency";
import { verifyMercadoPagoWebhookRequest } from "@/lib/mercadopago";
import { enqueueWebhookProcessing } from "@/lib/webhook-queue";
import type { MercadoPagoWebhookPayload } from "@/services/payment.service";
import { claimWebhookEvent } from "@/services/webhook.service";

export async function POST(request: Request) {
  const rawBody = await request.text();

  const url = new URL(request.url);
  const queryDataId =
    url.searchParams.get("data.id") || url.searchParams.get("id") || null;

  let parsed: unknown = null;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    // Primeiro verifica assinatura antes de responder 400 para corpo malformado
    const preCheck = verifyMercadoPagoWebhookRequest({
      xSignature: request.headers.get("x-signature"),
      xRequestId: request.headers.get("x-request-id"),
      dataIdFromQuery: queryDataId,
    });
    if (!preCheck.ok) {
      return NextResponse.json({ error: preCheck.reason }, { status: 401 });
    }
    return NextResponse.json(
      { error: "Payload de webhook Mercado Pago inválido." },
      { status: 400 }
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return NextResponse.json(
      { error: "Payload de webhook Mercado Pago inválido." },
      { status: 400 }
    );
  }

  const payload = parsed as MercadoPagoWebhookPayload;
  const bodyDataId =
    payload.data?.id !== undefined && payload.data?.id !== null
      ? String(payload.data.id)
      : payload.id !== undefined && payload.id !== null
        ? String(payload.id)
        : null;

  // 1. Verifica assinatura HMAC (`x-signature` com manifest `id:...;request-id:...;ts:...;`)
  const verification = verifyMercadoPagoWebhookRequest({
    xSignature: request.headers.get("x-signature"),
    xRequestId: request.headers.get("x-request-id"),
    dataIdFromQuery: queryDataId,
    dataIdFromBody: bodyDataId,
  });

  if (!verification.ok) {
    return NextResponse.json(
      { error: verification.reason },
      { status: 401 }
    );
  }

  const eventType = String(
    payload.action || payload.type || payload.topic || "payment.updated"
  ).trim();
  const verifiedDataId = verification.dataId || queryDataId || bodyDataId || null;
  const resourceId = verifiedDataId;
  const xRequestId = request.headers.get("x-request-id")?.trim() || null;
  const topLevelId =
    payload.id !== undefined && payload.id !== null
      ? String(payload.id).trim()
      : null;
  const externalEventId = xRequestId
    ? `${verifiedDataId ?? "mp"}:${xRequestId}`
    : topLevelId;
  const effectiveRawBody =
    !bodyDataId && verifiedDataId
      ? JSON.stringify({
          ...payload,
          data: { ...(payload.data ?? {}), id: verifiedDataId },
        })
      : rawBody;

  const { eventKey, externalId } = buildNonPiiWebhookEventKey({
    provider: "mercadopago",
    externalEventId,
    eventType,
    resourceId,
    rawBody: effectiveRawBody,
  });

  // 2. Claim idempotente na tabela ProcessedWebhookEvent
  const claim = await claimWebhookEvent({
    provider: "mercadopago",
    externalId,
    eventKey,
    eventType,
    resourceType: String(payload.type || payload.topic || "payment"),
    resourceId,
    rawBody: effectiveRawBody,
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

  // 3. Enfileira na fila BullMQ e responde 200 imediato
  const queued = await enqueueWebhookProcessing({
    webhookEventId: claim.webhookEventId,
    provider: "mercadopago",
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
