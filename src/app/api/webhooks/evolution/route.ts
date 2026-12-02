import { NextResponse } from "next/server";
import { verifyEvolutionWebhookRequest } from "@/lib/evolution";
import { buildNonPiiWebhookEventKey } from "@/lib/idempotency";
import { enqueueWebhookProcessing } from "@/lib/webhook-queue";
import { claimWebhookEvent } from "@/services/webhook.service";

export async function POST(request: Request) {
  // 1. Verifica assinatura HMAC / segredo usando os bytes exatos do corpo bruto ANTES do JSON.parse
  const rawBody = await request.text();
  const verification = verifyEvolutionWebhookRequest(request, rawBody);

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
      { error: "Payload de webhook Evolution inválido." },
      { status: 400 }
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return NextResponse.json(
      { error: "Payload de webhook Evolution inválido." },
      { status: 400 }
    );
  }

  const payload = parsed as Record<string, unknown>;
  const rawEvent =
    typeof payload.event === "string" ? payload.event.trim() : "";
  const normalizedEvent =
    rawEvent.toUpperCase().replace(/\./g, "_") || "UNKNOWN";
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
    return NextResponse.json(
      { error: "Campo instance ausente no evento Evolution." },
      { status: 400 }
    );
  }

  const externalEventId =
    typeof payload.id === "string"
      ? payload.id.trim()
      : typeof dataObj.id === "string"
        ? dataObj.id.trim()
        : null;

  const { eventKey, externalId } = buildNonPiiWebhookEventKey({
    provider: "evolution",
    externalEventId,
    eventType: normalizedEvent,
    resourceId: instanceName,
    rawBody,
  });

  // 2. Grava o ID único do evento primeiro; repetição retorna 200 sem efeitos duplicados
  const claim = await claimWebhookEvent({
    provider: "evolution",
    externalId,
    eventKey,
    eventType: normalizedEvent,
    resourceType: "evolution_instance",
    resourceId: instanceName,
    rawBody,
  });

  if (!claim.claimed) {
    return NextResponse.json(
      {
        ok: true,
        deduplicated: true,
        event: normalizedEvent,
        eventKey,
      },
      { status: 200 }
    );
  }

  // 3. Responde 200 rápido e delega o processamento pesado para a fila BullMQ
  const queued = await enqueueWebhookProcessing({
    webhookEventId: claim.webhookEventId,
    provider: "evolution",
    eventKey,
    eventType: normalizedEvent,
  });

  return NextResponse.json(
    {
      ok: true,
      queued: true,
      viaQueue: queued.viaQueue,
      jobId: queued.jobId,
      webhookEventId: claim.webhookEventId,
      event: normalizedEvent,
      eventKey,
    },
    { status: 200 }
  );
}
