import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/auth-session";
import { db, withServiceDb } from "@/lib/db";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { recordAdminAuditLog } from "@/services/admin.service";
import { processRecordedWebhookEvent } from "@/services/webhook.service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const meta = extractRequestClientMeta(request);

  const existing = await db.processedWebhookEvent.findUnique({
    where: { id },
    select: {
      id: true,
      provider: true,
      eventType: true,
      status: true,
      eventKey: true,
    },
  });

  if (!existing) {
    return NextResponse.json(
      { error: "Evento de webhook não encontrado." },
      { status: 404 }
    );
  }

  if (existing.status === "PROCESSING") {
    return NextResponse.json(
      { error: "Este evento já está em processamento no momento." },
      { status: 409 }
    );
  }

  if (existing.status !== "RECEIVED" && existing.status !== "FAILED") {
    await withServiceDb((tx) =>
      tx.processedWebhookEvent.update({
        where: { id: existing.id },
        data: { status: "FAILED" },
      })
    );
  }

  try {
    const result = await processRecordedWebhookEvent(existing.id, {
      awaitNotifications: true,
    });

    await recordAdminAuditLog({
      adminId: guard.admin.adminId,
      adminEmail: guard.admin.email,
      action: "ADMIN_WEBHOOK_RETRIED",
      targetType: "PROCESSED_WEBHOOK_EVENT",
      targetId: existing.id,
      summary: `Reprocessamento manual de webhook (${existing.provider}: ${existing.eventType}).`,
      ...meta,
    });

    return NextResponse.json({
      ok: true,
      result,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Falha ao reprocessar evento de webhook.";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 }
    );
  }
}
