import { NextResponse } from "next/server";
import { AsaasApiError } from "@/lib/asaas";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import { withApiIdempotency } from "@/lib/idempotency";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { adminPayoutActionSchema } from "@/lib/validators";
import { recordAdminAuditLog } from "@/services/admin.service";
import {
  PaymentServiceError,
  retryPayoutTransferAsAdmin,
} from "@/services/payment.service";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = adminPayoutActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Ação administrativa sobre saque inválida." },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `PATCH:/api/admin/payouts/${id}:admin_${guard.admin.adminId}`,
      body: parsed.data,
    },
    async () => {
      const existing = await db.payoutRequest.findUnique({
        where: { id },
        include: {
          photographer: { select: { name: true, studioName: true } },
        },
      });

      if (!existing) {
        return NextResponse.json(
          { error: "Solicitação de saque não encontrada." },
          { status: 404 }
        );
      }

      const action = parsed.data.action;

      if (action === "retry_processing") {
        try {
          const retryResult = await retryPayoutTransferAsAdmin(id);
          const meta = extractRequestClientMeta(request);
          await recordAdminAuditLog({
            adminId: guard.admin.adminId,
            adminEmail: guard.admin.email,
            action: "ADMIN_PAYOUT_RETRIED",
            targetType: "PAYOUT_REQUEST",
            targetId: id,
            summary: `Reprocessamento de saque de R$ ${retryResult.payout.amount.toFixed(2)} (${retryResult.studioLabel}): ${retryResult.previousStatus} -> ${retryResult.payout.status} (${retryResult.outcome}).`,
            metadata: {
              previousStatus: retryResult.previousStatus,
              nextStatus: retryResult.payout.status,
              outcome: retryResult.outcome,
              asaasTransferId: retryResult.payout.asaasTransferId,
            },
            ...meta,
          });

          return NextResponse.json({
            ok: true,
            outcome: retryResult.outcome,
            payout: {
              id: retryResult.payout.id,
              status: retryResult.payout.status,
              asaasTransferId: retryResult.payout.asaasTransferId,
              failureReason: retryResult.payout.failureReason,
              completedAt: retryResult.payout.completedAt,
            },
          });
        } catch (err) {
          if (err instanceof PaymentServiceError) {
            return NextResponse.json({ error: err.message }, { status: err.status });
          }
          if (err instanceof AsaasApiError) {
            return NextResponse.json(
              { error: err.message },
              {
                status:
                  err.status >= 400 && err.status < 500 ? err.status : 502,
              }
            );
          }
          return NextResponse.json(
            { error: "Falha ao reprocessar transferência Pix junto ao Asaas." },
            { status: 500 }
          );
        }
      }

      const nextStatus = action === "mark_done" ? "DONE" : "FAILED";

      if (existing.status === nextStatus) {
        return NextResponse.json({
          ok: true,
          idempotent: true,
          payout: {
            id: existing.id,
            status: existing.status,
            asaasTransferId: existing.asaasTransferId,
            failureReason: existing.failureReason,
            completedAt: existing.completedAt
              ? existing.completedAt.toISOString()
              : null,
          },
        });
      }

      const updated = await db.payoutRequest.update({
        where: { id },
        data: {
          status: nextStatus,
          completedAt: nextStatus === "DONE" ? new Date() : null,
          failureReason:
            nextStatus === "FAILED"
              ? parsed.data.failureReason?.trim() ||
                "Marcado como falha pela revisão administrativa."
              : null,
        },
      });

      const meta = extractRequestClientMeta(request);
      const studioLabel =
        existing.photographer.studioName || existing.photographer.name;
      await recordAdminAuditLog({
        adminId: guard.admin.adminId,
        adminEmail: guard.admin.email,
        action: "ADMIN_PAYOUT_REVIEWED",
        targetType: "PAYOUT_REQUEST",
        targetId: id,
        summary: `Saque de R$ ${Number(existing.amount).toFixed(2)} (${studioLabel}) alterado de ${existing.status} para ${nextStatus}.`,
        metadata: {
          previousStatus: existing.status,
          nextStatus,
          failureReason: updated.failureReason,
        },
        ...meta,
      });

      return NextResponse.json({
        ok: true,
        payout: {
          id: updated.id,
          status: updated.status,
          asaasTransferId: updated.asaasTransferId,
          failureReason: updated.failureReason,
          completedAt: updated.completedAt
            ? updated.completedAt.toISOString()
            : null,
        },
      });
    }
  );
}
