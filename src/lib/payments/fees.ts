import type { PaymentMethod, PaymentProvider } from "@prisma/client";
import type { ClientPassThroughPricing, FeeRule } from "@/lib/payments/types";

function parsePositiveNumberEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * Tabela oficial de tarifas por plataforma no Brasil (Asaas vs Mercado Pago).
 * Valores padrão baseados nas tabelas públicas vigentes:
 * - Asaas: Pix R$ 1,99 fixo | Cartão de Crédito à vista R$ 0,49 + 2,99% | Boleto R$ 1,99 fixo
 * - Mercado Pago (recebimento na hora): Pix 0,99% | Cartão de Crédito à vista 4,98% | Boleto R$ 3,49
 */
export function getGatewayFeeRule(
  provider: PaymentProvider,
  method: PaymentMethod
): FeeRule {
  if (provider === "ASAAS") {
    if (method === "PIX") {
      return {
        provider,
        method,
        fixedFeeBrl: parsePositiveNumberEnv("ASAAS_PIX_FEE_FIXED", 1.99),
        percentFee: parsePositiveNumberEnv("ASAAS_PIX_FEE_PERCENT", 0),
        label: "Asaas Pix (R$ 1,99 por transação)",
      };
    }
    if (method === "CREDIT_CARD") {
      return {
        provider,
        method,
        fixedFeeBrl: parsePositiveNumberEnv("ASAAS_CARD_FEE_FIXED", 0.49),
        percentFee: parsePositiveNumberEnv("ASAAS_CARD_FEE_PERCENT", 2.99),
        label: "Asaas Cartão à vista (2,99% + R$ 0,49)",
      };
    }
    return {
      provider,
      method,
      fixedFeeBrl: parsePositiveNumberEnv("ASAAS_BOLETO_FEE_FIXED", 1.99),
      percentFee: parsePositiveNumberEnv("ASAAS_BOLETO_FEE_PERCENT", 0),
      label: "Asaas Boleto (R$ 1,99 por transação)",
    };
  }

  // MERCADOPAGO
  if (method === "PIX") {
    return {
      provider,
      method,
      fixedFeeBrl: parsePositiveNumberEnv("MERCADOPAGO_PIX_FEE_FIXED", 0),
      percentFee: parsePositiveNumberEnv("MERCADOPAGO_PIX_FEE_PERCENT", 0.99),
      label: "Mercado Pago Pix na hora (0,99%)",
    };
  }
  if (method === "CREDIT_CARD") {
    return {
      provider,
      method,
      fixedFeeBrl: parsePositiveNumberEnv("MERCADOPAGO_CARD_FEE_FIXED", 0),
      percentFee: parsePositiveNumberEnv("MERCADOPAGO_CARD_FEE_PERCENT", 4.98),
      label: "Mercado Pago Cartão na hora (4,98%)",
    };
  }
  return {
    provider,
    method,
    fixedFeeBrl: parsePositiveNumberEnv("MERCADOPAGO_BOLETO_FEE_FIXED", 3.49),
    percentFee: parsePositiveNumberEnv("MERCADOPAGO_BOLETO_FEE_PERCENT", 0),
    label: "Mercado Pago Boleto (R$ 3,49)",
  };
}

function roundCentsToBrl(cents: number): number {
  return Number((Math.round(cents) / 100).toFixed(2));
}

function round2(value: number): number {
  return Number((Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2));
}

/**
 * Calcula o valor final cobrado do cliente (gross-up) garantindo que:
 * 1) O cliente pague exatamente a taxa oficial do gateway escolhido + taxa da plataforma.
 * 2) O fotógrafo receba integralmente o `baseAmount` contratado (sem perda no repasse).
 * 3) `grossAmount === netPhotographerAmount + platformSplitFee + gatewayFee` com precisão de centavos.
 */
export function calculateClientPassThroughPricing(params: {
  baseAmount: number;
  provider: PaymentProvider | null;
  method: PaymentMethod;
  platformFeePercent: number;
  gatewayConfigured: boolean;
}): ClientPassThroughPricing {
  const safeBase = round2(Math.max(0.01, params.baseAmount));
  const safePlatformPct = Math.max(0, Number(params.platformFeePercent) || 0);

  // Sem gateway conectado (modo fallback local/sandbox sem chave real): sem tarifa de processamento nem split automático
  if (!params.gatewayConfigured || !params.provider) {
    return {
      baseAmount: safeBase,
      grossAmount: safeBase,
      platformSplitFee: 0,
      gatewayFee: 0,
      netPhotographerAmount: safeBase,
      platformFeePercent: 0,
      appliedRule: {
        provider: params.provider ?? "ASAAS",
        method: params.method,
        fixedFeeBrl: 0,
        percentFee: 0,
        label: "Sem gateway online ativo (valor direto)",
      },
    };
  }

  const rule = getGatewayFeeRule(params.provider, params.method);
  const totalPercentRate = (rule.percentFee + safePlatformPct) / 100;

  if (totalPercentRate >= 0.99) {
    throw new Error("Percentual combinado de taxas excede o limite operacional.");
  }

  const rawGross = (safeBase + rule.fixedFeeBrl) / (1 - totalPercentRate);
  const centerCents = Math.round(rawGross * 100);
  const baseCents = Math.round(safeBase * 100);

  // Busca o menor gross em centavos cujo líquido pós-taxas atinge pelo menos baseAmount
  for (let delta = -1; delta <= 6; delta += 1) {
    const candidateCents = Math.max(baseCents, centerCents + delta);
    const gross = roundCentsToBrl(candidateCents);
    const gatewayFee = round2(rule.fixedFeeBrl + (gross * rule.percentFee) / 100);
    const platformSplitFee = round2((gross * safePlatformPct) / 100);
    const feeSumCents = Math.round((gatewayFee + platformSplitFee) * 100);
    const netCents = candidateCents - feeSumCents;

    if (netCents >= baseCents) {
      return {
        baseAmount: safeBase,
        grossAmount: gross,
        platformSplitFee,
        gatewayFee,
        netPhotographerAmount: roundCentsToBrl(netCents),
        platformFeePercent: safePlatformPct,
        appliedRule: rule,
      };
    }
  }

  const fallbackGross = round2(Math.max(safeBase, Math.ceil(rawGross * 100) / 100));
  const gatewayFee = round2(rule.fixedFeeBrl + (fallbackGross * rule.percentFee) / 100);
  const platformSplitFee = round2((fallbackGross * safePlatformPct) / 100);
  const net = round2(Math.max(0, fallbackGross - gatewayFee - platformSplitFee));

  return {
    baseAmount: safeBase,
    grossAmount: fallbackGross,
    platformSplitFee,
    gatewayFee,
    netPhotographerAmount: net,
    platformFeePercent: safePlatformPct,
    appliedRule: rule,
  };
}

/**
 * Preview informativo para a UI do fotógrafo e comparativo entre Asaas e Mercado Pago.
 */
export function buildGatewayFeeComparison(
  sampleBaseAmount = 500,
  platformFeePercent = 2.5
): {
  asaas: {
    pix: ClientPassThroughPricing;
    creditCard: ClientPassThroughPricing;
  };
  mercadopago: {
    pix: ClientPassThroughPricing;
    creditCard: ClientPassThroughPricing;
  };
} {
  return {
    asaas: {
      pix: calculateClientPassThroughPricing({
        baseAmount: sampleBaseAmount,
        provider: "ASAAS",
        method: "PIX",
        platformFeePercent,
        gatewayConfigured: true,
      }),
      creditCard: calculateClientPassThroughPricing({
        baseAmount: sampleBaseAmount,
        provider: "ASAAS",
        method: "CREDIT_CARD",
        platformFeePercent,
        gatewayConfigured: true,
      }),
    },
    mercadopago: {
      pix: calculateClientPassThroughPricing({
        baseAmount: sampleBaseAmount,
        provider: "MERCADOPAGO",
        method: "PIX",
        platformFeePercent,
        gatewayConfigured: true,
      }),
      creditCard: calculateClientPassThroughPricing({
        baseAmount: sampleBaseAmount,
        provider: "MERCADOPAGO",
        method: "CREDIT_CARD",
        platformFeePercent,
        gatewayConfigured: true,
      }),
    },
  };
}
