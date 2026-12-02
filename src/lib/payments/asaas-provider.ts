import type { PaymentMethod, PaymentStatus } from "@prisma/client";
import {
  createAsaasPaymentWithSplit,
  deleteAsaasPayment,
  ensureAsaasCustomer,
  generatePixQrBase64,
  getAsaasPayment,
  getAsaasPixQrCode,
  isSimulatedAsaasKey,
} from "@/lib/asaas";
import { buildEmvPixFallbackPayload } from "@/lib/pix-format";
import type {
  CreateGatewayChargeInput,
  PaymentGatewayProvider,
  ResolvedGatewayContext,
  UnifiedGatewayChargeResult,
  UnifiedRemotePaymentSnapshot,
} from "@/lib/payments/types";

function formatYmdUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function mapAsaasRemoteStatus(status?: string | null): PaymentStatus {
  switch ((status ?? "").trim().toUpperCase()) {
    case "RECEIVED":
    case "RECEIVED_IN_CASH":
    case "DUNNING_RECEIVED":
      return "RECEIVED";
    case "CONFIRMED":
      return "CONFIRMED";
    case "OVERDUE":
      return "OVERDUE";
    case "REFUNDED":
    case "REFUND_REQUESTED":
    case "REFUND_IN_PROGRESS":
    case "CHARGEBACK_REQUESTED":
    case "CHARGEBACK_DISPUTE":
    case "AWAITING_CHARGEBACK_REVERSAL":
      return "REFUNDED";
    case "DELETED":
      return "CANCELED";
    default:
      return "PENDING";
  }
}

function mapAsaasBillingMethod(billingType?: string | null): PaymentMethod | null {
  const up = (billingType ?? "").trim().toUpperCase();
  if (up === "PIX") return "PIX";
  if (up === "CREDIT_CARD") return "CREDIT_CARD";
  if (up === "BOLETO") return "BOLETO";
  return null;
}

export class AsaasGatewayProvider implements PaymentGatewayProvider {
  readonly provider = "ASAAS" as const;

  async createCharge(
    ctx: ResolvedGatewayContext,
    input: CreateGatewayChargeInput
  ): Promise<UnifiedGatewayChargeResult> {
    if (!ctx.configured || !ctx.credential) {
      if (input.method === "PIX") {
        const payload = buildEmvPixFallbackPayload({
          pixKey: ctx.pixKey,
          studioName: input.studioName,
          amount: input.pricing.grossAmount,
          referenceId: input.transactionId,
        });
        const qrBase64 = await generatePixQrBase64(payload);
        return {
          provider: "ASAAS",
          externalPaymentId: null,
          externalPreferenceId: null,
          checkoutUrl: null,
          pixQrCodeBase64: qrBase64,
          pixCopyPastePayload: payload,
          status: "PENDING",
          simulated: true,
        };
      }

      return {
        provider: "ASAAS",
        externalPaymentId: null,
        externalPreferenceId: null,
        checkoutUrl: null,
        pixQrCodeBase64: null,
        pixCopyPastePayload: null,
        status: "PENDING",
        simulated: true,
      };
    }

    const subaccountApiKey = ctx.credential;
    const { customerId } = await ensureAsaasCustomer(subaccountApiKey, {
      id: input.customer.id,
      name: input.customer.name,
      email: input.customer.email,
      cpf: input.customer.cpf,
      phone: input.customer.phone,
      idempotencyKey: input.customer.asaasCustomerIdempotencyKey ?? undefined,
      existingAsaasCustomerId: input.customer.asaasCustomerId ?? null,
    });

    const payment = await createAsaasPaymentWithSplit(subaccountApiKey, {
      customerId,
      billingType: input.method,
      value: input.pricing.grossAmount,
      dueDate: formatYmdUtc(input.dueDate),
      description: input.description,
      externalReference: input.externalReference,
      platformFeePercent: input.pricing.platformFeePercent,
      platformSplitFixedValue:
        input.pricing.platformSplitFee > 0
          ? input.pricing.platformSplitFee
          : undefined,
      subaccountWalletId: ctx.externalWalletId,
      installmentCount: input.installmentCount,
      idempotencyKey: input.idempotencyKey,
    });

    let pixQrCodeBase64: string | null = null;
    let pixCopyPastePayload: string | null = null;

    if (input.method === "PIX") {
      const qr = await getAsaasPixQrCode(subaccountApiKey, payment.id, {
        pixKey: ctx.pixKey,
        studioName: input.studioName,
        amount: input.pricing.grossAmount,
        referenceId: input.transactionId,
      });
      pixQrCodeBase64 = qr.encodedImage;
      pixCopyPastePayload = qr.payload;
    }

    return {
      provider: "ASAAS",
      externalPaymentId: payment.id,
      externalPreferenceId: null,
      checkoutUrl:
        input.method === "BOLETO"
          ? payment.bankSlipUrl || payment.invoiceUrl
          : payment.invoiceUrl,
      pixQrCodeBase64,
      pixCopyPastePayload,
      status: mapAsaasRemoteStatus(payment.status),
      simulated: payment.simulated,
      updatedAsaasCustomerId:
        customerId && customerId !== input.customer.asaasCustomerId
          ? customerId
          : undefined,
    };
  }

  async cancelOrDeleteCharge(
    ctx: ResolvedGatewayContext,
    params: {
      externalPaymentId: string;
    }
  ): Promise<void> {
    if (!ctx.credential || isSimulatedAsaasKey(ctx.credential)) return;
    await deleteAsaasPayment(ctx.credential, params.externalPaymentId).catch(
      () => {}
    );
  }

  async fetchPaymentStatus(
    ctx: ResolvedGatewayContext,
    externalPaymentId: string
  ): Promise<UnifiedRemotePaymentSnapshot | null> {
    if (!ctx.credential) return null;
    const remote = await getAsaasPayment(ctx.credential, externalPaymentId);
    if (!remote?.id) return null;

    const grossAmount =
      typeof remote.value === "number" ? Number(remote.value.toFixed(2)) : null;
    const netValue =
      typeof remote.netValue === "number"
        ? Number(remote.netValue.toFixed(2))
        : null;
    const splitSum = Array.isArray(remote.split)
      ? remote.split.reduce((acc, s) => acc + Number(s.totalValue ?? 0), 0)
      : 0;

    return {
      provider: "ASAAS",
      externalPaymentId: remote.id,
      status: mapAsaasRemoteStatus(remote.status),
      rawStatus: remote.status,
      grossAmount,
      netAmount: netValue,
      gatewayFee:
        grossAmount !== null && netValue !== null
          ? Math.max(0, Number((grossAmount - netValue - splitSum).toFixed(2)))
          : null,
      platformSplitFee: splitSum > 0 ? Number(splitSum.toFixed(2)) : null,
      paidAt:
        remote.status === "RECEIVED" ||
        remote.status === "CONFIRMED" ||
        remote.status === "RECEIVED_IN_CASH"
          ? new Date()
          : null,
      externalReference: remote.externalReference ?? null,
      method: mapAsaasBillingMethod(remote.billingType),
    };
  }
}
