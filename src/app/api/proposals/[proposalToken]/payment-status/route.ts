import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { buildRateLimitHeaders, enforceRateLimits } from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import { resolveActiveGatewayContext } from "@/services/gateway-connection.service";
import {
  processMercadoPagoWebhookEvent,
  serializeContractInstallments,
} from "@/services/payment.service";

async function loadProposalPaymentStatus(proposalToken: string) {
  return db.proposal.findUnique({
    where: { publicToken: proposalToken },
    select: {
      status: true,
      photographerId: true,
      photographer: {
        select: {
          pixKey: true,
          pixKeyType: true,
          asaasApiKeyEncrypted: true,
          activePaymentProvider: true,
        },
      },
      contract: {
        select: {
          id: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          payments: {
            where: { status: { not: "CANCELED" } },
            orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
          },
        },
      },
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ proposalToken: string }> }
) {
  const { proposalToken } = await context.params;
  const ip = extractClientIp(request);
  const rl = await enforceRateLimits([
    {
      key: `rl:proposal-status:${proposalToken}:${ip}`,
      limit: 30,
      windowMs: 60 * 1000,
    },
  ]);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas consultas de status em sequência. Aguarde instantes." },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  const initialProposal = await loadProposalPaymentStatus(proposalToken);

  if (!initialProposal || !initialProposal.contract) {
    return NextResponse.json(
      { error: "Proposta ou contrato não encontrado." },
      { status: 404 }
    );
  }

  if (
    initialProposal.status === "CANCELED" ||
    initialProposal.contract.status === "CANCELED"
  ) {
    return NextResponse.json(
      { error: "Esta proposta ou contrato foi cancelado pelo estúdio." },
      { status: 410 }
    );
  }

  let proposal = initialProposal;
  let contract = initialProposal.contract;

  const gatewayCtx = await resolveActiveGatewayContext(proposal.photographerId).catch(
    () => null
  );
  const gatewayConfigured =
    gatewayCtx?.configured ?? Boolean(proposal.photographer.asaasApiKeyEncrypted);
  const activeProvider =
    gatewayCtx?.provider ?? proposal.photographer.activePaymentProvider ?? "ASAAS";

  let entryPayments = contract.payments.filter(
    (p) => p.origin === "CONTRACT_ENTRY"
  );
  let latestEntryPayment = entryPayments[entryPayments.length - 1] ?? null;

  if (
    !process.env.VITEST &&
    latestEntryPayment?.status === "PENDING" &&
    (latestEntryPayment.gatewayProvider ?? activeProvider) === "MERCADOPAGO" &&
    latestEntryPayment.externalPaymentId
  ) {
    const syncCooldown = await enforceRateLimits([
      {
        key: `rl:mp-poll-sync:${latestEntryPayment.externalPaymentId}`,
        limit: 1,
        windowMs: 12 * 1000,
      },
    ]);
    if (syncCooldown.allowed) {
      const syncResult = await processMercadoPagoWebhookEvent({
        type: "payment",
        data: { id: latestEntryPayment.externalPaymentId },
      }).catch(() => null);

      if (syncResult && !syncResult.ignored) {
        const refreshed = await loadProposalPaymentStatus(proposalToken);
        if (refreshed?.contract) {
          proposal = refreshed;
          contract = refreshed.contract;
          entryPayments = contract.payments.filter(
            (p) => p.origin === "CONTRACT_ENTRY"
          );
          latestEntryPayment = entryPayments[entryPayments.length - 1] ?? null;
        }
      }
    }
  }

  const installments = serializeContractInstallments({
    payments: contract.payments,
    pixKey: proposal.photographer.pixKey,
    pixKeyType: proposal.photographer.pixKeyType,
    asaasConfigured: gatewayConfigured,
    gatewayProvider: activeProvider,
  });

  const effectiveCheckoutUrl =
    latestEntryPayment?.checkoutUrl ?? latestEntryPayment?.asaasInvoiceUrl ?? null;

  return NextResponse.json({
    contractStatus: contract.status,
    totalAmount: Number(contract.totalAmount),
    paidAmount: Number(contract.paidAmount),
    activePaymentProvider: activeProvider,
    gatewayConfigured,
    paymentIntent: latestEntryPayment
      ? {
          id: latestEntryPayment.id,
          method: latestEntryPayment.method,
          status: latestEntryPayment.status,
          baseAmount: Number(
            latestEntryPayment.baseAmount ?? latestEntryPayment.grossAmount
          ),
          grossAmount: Number(latestEntryPayment.grossAmount),
          platformSplitFee: Number(latestEntryPayment.platformSplitFee),
          gatewayFee: Number(latestEntryPayment.gatewayFee),
          dueDate: latestEntryPayment.dueDate.toISOString(),
          gatewayProvider: latestEntryPayment.gatewayProvider ?? activeProvider,
          externalPaymentId:
            latestEntryPayment.externalPaymentId ?? latestEntryPayment.asaasPaymentId,
          checkoutUrl: effectiveCheckoutUrl,
          gatewayConfigured,
          asaasPaymentId: latestEntryPayment.asaasPaymentId,
          asaasInvoiceUrl: effectiveCheckoutUrl,
          pixQrCodeBase64: latestEntryPayment.pixQrCodeBase64,
          pixCopyPastePayload: latestEntryPayment.pixCopyPastePayload,
          pixKey: proposal.photographer.pixKey,
          pixKeyType: proposal.photographer.pixKeyType,
          asaasConfigured: gatewayConfigured,
        }
      : null,
    installments,
  });
}
