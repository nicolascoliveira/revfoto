import type { PaymentMethod, PaymentStatus } from "@prisma/client";
import { generatePixQrBase64 } from "@/lib/asaas";
import {
  cancelOrRefundMercadoPagoPayment,
  createMercadoPagoCheckoutPreference,
  createMercadoPagoPixPayment,
  getMercadoPagoPayment,
} from "@/lib/mercadopago";
import { buildEmvPixFallbackPayload } from "@/lib/pix-format";
import type {
  CreateGatewayChargeInput,
  PaymentGatewayProvider,
  ResolvedGatewayContext,
  UnifiedGatewayChargeResult,
  UnifiedRemotePaymentSnapshot,
} from "@/lib/payments/types";

export function mapMercadoPagoStatus(status?: string | null): PaymentStatus {
  switch ((status ?? "").trim().toLowerCase()) {
    case "approved":
      return "RECEIVED";
    case "authorized":
      return "CONFIRMED";
    case "refunded":
    case "charged_back":
      return "REFUNDED";
    case "cancelled":
    case "rejected":
      return "CANCELED";
    case "pending":
    case "in_process":
    case "in_mediation":
    default:
      return "PENDING";
  }
}

function mapMercadoPagoMethod(
  paymentTypeId?: string | null,
  paymentMethodId?: string | null
): PaymentMethod | null {
  if (paymentMethodId === "pix" || paymentTypeId === "bank_transfer") {
    return "PIX";
  }
  if (paymentTypeId === "credit_card" || paymentTypeId === "debit_card") {
    return "CREDIT_CARD";
  }
  if (paymentTypeId === "ticket") {
    return "BOLETO";
  }
  return null;
}

export class MercadoPagoGatewayProvider implements PaymentGatewayProvider {
  readonly provider = "MERCADOPAGO" as const;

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
          provider: "MERCADOPAGO",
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
        provider: "MERCADOPAGO",
        externalPaymentId: null,
        externalPreferenceId: null,
        checkoutUrl: null,
        pixQrCodeBase64: null,
        pixCopyPastePayload: null,
        status: "PENDING",
        simulated: true,
      };
    }

    const accessToken = ctx.credential;
    const isSimulated = accessToken.startsWith("TEST_LOCAL_SIM_");

    // Mercado Pago rejeita application_fee quando o recebedor conectado é exatamente a própria conta dona da aplicação Marketplace
    const marketplaceOwnerId =
      process.env.MERCADOPAGO_MARKETPLACE_USER_ID?.trim() || "";
    const allowMarketplaceSplit =
      input.pricing.platformSplitFee > 0 &&
      (!marketplaceOwnerId || ctx.externalAccountId !== marketplaceOwnerId);

    if (input.method === "PIX") {
      if (isSimulated) {
        const fakeId = `mp_pix_sim_${input.idempotencyKey.slice(0, 12)}`;
        return {
          provider: "MERCADOPAGO",
          externalPaymentId: fakeId,
          externalPreferenceId: null,
          checkoutUrl: `https://www.mercadopago.com.br/payments/${fakeId}`,
          pixQrCodeBase64: null,
          pixCopyPastePayload: `000201MP_SIM_${fakeId}`,
          status: "PENDING",
          simulated: true,
        };
      }

      const payment = await createMercadoPagoPixPayment(accessToken, {
        amount: input.pricing.grossAmount,
        description: input.description,
        externalReference: input.externalReference,
        applicationFee: allowMarketplaceSplit
          ? input.pricing.platformSplitFee
          : undefined,
        notificationUrl: input.notificationUrl,
        idempotencyKey: input.idempotencyKey,
        customer: {
          name: input.customer.name,
          email: input.customer.email,
          cpf: input.customer.cpf,
        },
      });

      const poi = payment.point_of_interaction?.transaction_data;
      return {
        provider: "MERCADOPAGO",
        externalPaymentId: String(payment.id),
        externalPreferenceId: null,
        checkoutUrl:
          poi?.ticket_url ||
          payment.transaction_details?.external_resource_url ||
          null,
        pixQrCodeBase64: poi?.qr_code_base64 ?? null,
        pixCopyPastePayload: poi?.qr_code ?? null,
        status: mapMercadoPagoStatus(payment.status),
        simulated: false,
      };
    }

    // CREDIT_CARD via Checkout Pro Preference
    if (isSimulated) {
      const prefId = `mp_pref_sim_${input.idempotencyKey.slice(0, 12)}`;
      return {
        provider: "MERCADOPAGO",
        externalPaymentId: null,
        externalPreferenceId: prefId,
        checkoutUrl: `https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=${prefId}`,
        pixQrCodeBase64: null,
        pixCopyPastePayload: null,
        status: "PENDING",
        simulated: true,
      };
    }

    const pref = await createMercadoPagoCheckoutPreference(accessToken, {
      itemId: input.transactionId,
      title: input.description,
      amount: input.pricing.grossAmount,
      externalReference: input.externalReference,
      marketplaceFee: allowMarketplaceSplit
        ? input.pricing.platformSplitFee
        : undefined,
      maxCardInstallments: input.maxCardInstallments ?? 12,
      paymentMode: input.method === "BOLETO" ? "BOLETO" : "CREDIT_CARD",
      notificationUrl: input.notificationUrl,
      backUrls: input.backUrls,
      idempotencyKey: input.idempotencyKey,
      customer: {
        name: input.customer.name,
        email: input.customer.email,
        cpf: input.customer.cpf,
      },
    });

    return {
      provider: "MERCADOPAGO",
      externalPaymentId: null,
      externalPreferenceId: pref.preferenceId,
      checkoutUrl: pref.checkoutUrl,
      pixQrCodeBase64: null,
      pixCopyPastePayload: null,
      status: "PENDING",
      simulated: false,
    };
  }

  async cancelOrDeleteCharge(
    ctx: ResolvedGatewayContext,
    params: {
      externalPaymentId: string;
      statusHint?: PaymentStatus;
      amount?: number;
      idempotencyKey?: string;
    }
  ): Promise<void> {
    if (!ctx.credential || !params.externalPaymentId) return;
    if (ctx.credential.startsWith("TEST_LOCAL_SIM_")) return;

    await cancelOrRefundMercadoPagoPayment(ctx.credential, params.externalPaymentId, {
      isAlreadyPaid:
        params.statusHint === "RECEIVED" || params.statusHint === "CONFIRMED",
      amount: params.amount,
      idempotencyKey: params.idempotencyKey,
    }).catch(() => {});
  }

  async fetchPaymentStatus(
    ctx: ResolvedGatewayContext,
    externalPaymentId: string
  ): Promise<UnifiedRemotePaymentSnapshot | null> {
    if (!ctx.credential || !externalPaymentId) return null;
    const remote = await getMercadoPagoPayment(ctx.credential, externalPaymentId);
    if (!remote?.id) return null;

    const grossAmount =
      typeof remote.transaction_amount === "number"
        ? Number(remote.transaction_amount.toFixed(2))
        : null;
    const netReceived =
      typeof remote.transaction_details?.net_received_amount === "number"
        ? Number(remote.transaction_details.net_received_amount.toFixed(2))
        : null;

    let gatewayFee = 0;
    let platformSplitFee = 0;
    if (Array.isArray(remote.fee_details)) {
      for (const fee of remote.fee_details) {
        const amt = Number(fee.amount ?? 0);
        if (!Number.isFinite(amt) || amt <= 0) continue;
        if (fee.type === "application_fee" || fee.type === "marketplace_fee") {
          platformSplitFee += amt;
        } else {
          gatewayFee += amt;
        }
      }
    }

    return {
      provider: "MERCADOPAGO",
      externalPaymentId: String(remote.id),
      status: mapMercadoPagoStatus(remote.status),
      rawStatus: remote.status,
      grossAmount,
      netAmount: netReceived,
      gatewayFee: gatewayFee > 0 ? Number(gatewayFee.toFixed(2)) : null,
      platformSplitFee:
        platformSplitFee > 0 ? Number(platformSplitFee.toFixed(2)) : null,
      paidAt: remote.date_approved ? new Date(remote.date_approved) : null,
      externalReference: remote.external_reference ?? null,
      method: mapMercadoPagoMethod(remote.payment_type_id, remote.payment_method_id),
    };
  }
}
