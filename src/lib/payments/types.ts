import type {
  GatewayConnectionStatus,
  PaymentMethod,
  PaymentOrigin,
  PaymentProvider,
  PaymentStatus,
} from "@prisma/client";

export type SupportedPaymentProvider = PaymentProvider;

export type SupportedCheckoutMethod = Extract<
  PaymentMethod,
  "PIX" | "CREDIT_CARD" | "BOLETO"
>;

export interface FeeRule {
  provider: SupportedPaymentProvider;
  method: PaymentMethod;
  fixedFeeBrl: number;
  percentFee: number;
  label: string;
}

export interface ClientPassThroughPricing {
  /** Valor base definido pelo fotógrafo/contrato/pedido (o estúdio recebe este valor integral líquido) */
  baseAmount: number;
  /** Valor total pago pelo cliente final no checkout (baseAmount + platformSplitFee + gatewayFee) */
  grossAmount: number;
  /** Taxa de serviço/split retida pela plataforma Fotogem */
  platformSplitFee: number;
  /** Taxa oficial do gateway (Asaas ou Mercado Pago) calculada para este meio e provedor */
  gatewayFee: number;
  /** Valor líquido garantido para o fotógrafo (>= baseAmount) */
  netPhotographerAmount: number;
  /** Taxa % da plataforma aplicada sobre o valor */
  platformFeePercent: number;
  /** Detalhamento da regra oficial aplicada */
  appliedRule: FeeRule;
}

export interface ResolvedGatewayContext {
  configured: boolean;
  provider: SupportedPaymentProvider | null;
  connectionId: string | null;
  status: GatewayConnectionStatus;
  /** Token descriptografado somente em memória server-side (Asaas apiKey ou Mercado Pago access_token) */
  credential: string | null;
  externalAccountId: string | null;
  externalWalletId: string | null;
  pixKey: string | null;
  pixKeyType: string | null;
  simulated: boolean;
  /** Origem legada quando o fotógrafo possui apenas campos antigos em Photographer sem GatewayConnection */
  legacyFallback?: boolean;
}

export interface GatewayCustomerPayload {
  id: string;
  name: string;
  email?: string | null;
  cpf?: string | null;
  phone?: string | null;
  asaasCustomerId?: string | null;
  asaasCustomerIdempotencyKey?: string | null;
  mercadoPagoCustomerId?: string | null;
}

export interface CreateGatewayChargeInput {
  transactionId: string;
  idempotencyKey: string;
  origin: PaymentOrigin;
  method: SupportedCheckoutMethod;
  pricing: ClientPassThroughPricing;
  dueDate: Date;
  description: string;
  externalReference: string;
  installmentCount?: number;
  maxCardInstallments?: number;
  customer: GatewayCustomerPayload;
  studioName: string;
  notificationUrl?: string | null;
  backUrls?: {
    success: string;
    failure: string;
    pending: string;
  };
}

export interface UnifiedGatewayChargeResult {
  provider: SupportedPaymentProvider;
  externalPaymentId: string | null;
  externalPreferenceId: string | null;
  checkoutUrl: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPastePayload: string | null;
  status: PaymentStatus;
  simulated: boolean;
  updatedAsaasCustomerId?: string;
  updatedMercadoPagoCustomerId?: string;
}

export interface UnifiedRemotePaymentSnapshot {
  provider: SupportedPaymentProvider;
  externalPaymentId: string;
  status: PaymentStatus;
  rawStatus: string;
  grossAmount: number | null;
  netAmount: number | null;
  gatewayFee: number | null;
  platformSplitFee: number | null;
  paidAt: Date | null;
  externalReference: string | null;
  method: PaymentMethod | null;
}

export interface PaymentGatewayProvider {
  readonly provider: SupportedPaymentProvider;

  createCharge(
    ctx: ResolvedGatewayContext,
    input: CreateGatewayChargeInput
  ): Promise<UnifiedGatewayChargeResult>;

  cancelOrDeleteCharge(
    ctx: ResolvedGatewayContext,
    params: {
      externalPaymentId: string;
      statusHint?: PaymentStatus;
      amount?: number;
      idempotencyKey?: string;
    }
  ): Promise<void>;

  fetchPaymentStatus(
    ctx: ResolvedGatewayContext,
    externalPaymentId: string
  ): Promise<UnifiedRemotePaymentSnapshot | null>;
}
