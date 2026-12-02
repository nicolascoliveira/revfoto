import type { EntryPaymentType } from "@prisma/client";
import { formatCurrencyBrl } from "@/lib/utils";

export interface ProposalEntryCalculation {
  entryAmount: number;
  remainingAmount: number;
}

export interface RemainingInstallmentSchedule {
  remainingAmount: number;
  installmentsCount: number;
  perInstallmentAmount: number;
}

export interface PricingTier {
  minExtraCount: number;
  maxExtraCount: number | null;
  pricePerPhoto: number;
}

function roundCurrency(value: number): number {
  return Number(Math.max(0, value).toFixed(2));
}

/**
 * Calcula exatamente o valor da entrada na assinatura e o saldo restante
 * conforme a modalidade flexível escolhida pelo fotógrafo (Seção 1.1).
 */
export function calculateProposalEntry(
  totalAmount: number,
  entryType: EntryPaymentType,
  entryConfigValue: number
): ProposalEntryCalculation {
  const safeTotal = roundCurrency(Number.isFinite(totalAmount) ? totalAmount : 0);
  const safeConfig = Math.max(0, Number.isFinite(entryConfigValue) ? entryConfigValue : 0);

  if (entryType === "FULL_AMOUNT") {
    return {
      entryAmount: safeTotal,
      remainingAmount: 0,
    };
  }

  if (entryType === "FIXED_VALUE") {
    const entry = roundCurrency(Math.min(safeConfig, safeTotal));
    return {
      entryAmount: entry,
      remainingAmount: roundCurrency(safeTotal - entry),
    };
  }

  // PERCENTAGE
  const boundedPercent = Math.min(100, safeConfig);
  const entry = roundCurrency((safeTotal * boundedPercent) / 100);
  return {
    entryAmount: entry,
    remainingAmount: roundCurrency(safeTotal - entry),
  };
}

/**
 * Calcula o valor médio de cada parcela do saldo restante.
 */
export function calculateRemainingSchedule(
  remainingAmount: number,
  remainingInstallments: number
): RemainingInstallmentSchedule {
  const safeRemaining = roundCurrency(remainingAmount);
  if (safeRemaining <= 0) {
    return {
      remainingAmount: 0,
      installmentsCount: 0,
      perInstallmentAmount: 0,
    };
  }

  const installmentsCount = Math.max(1, Math.trunc(remainingInstallments || 1));
  return {
    remainingAmount: safeRemaining,
    installmentsCount,
    perInstallmentAmount: roundCurrency(safeRemaining / installmentsCount),
  };
}

/**
 * Gera a descrição textual padronizada para exibição no orçamento e substituição em {{forma_pagamento}}.
 */
export function formatPaymentSummary(params: {
  totalAmount: number;
  entryPaymentType: EntryPaymentType;
  entryValueConfig: number;
  remainingInstallments: number;
  allowCreditCard: boolean;
  maxCardInstallments: number;
}): string {
  const { entryAmount, remainingAmount } = calculateProposalEntry(
    params.totalAmount,
    params.entryPaymentType,
    params.entryValueConfig
  );
  const schedule = calculateRemainingSchedule(
    remainingAmount,
    params.remainingInstallments
  );

  const cardText = params.allowCreditCard
    ? params.maxCardInstallments > 1
      ? `Pix ou Cartão em até ${params.maxCardInstallments}x`
      : "Pix ou Cartão à vista"
    : "Pix à vista";

  if (params.entryPaymentType === "FULL_AMOUNT" || schedule.remainingAmount <= 0) {
    return `100% no fechamento (${formatCurrencyBrl(entryAmount)}) via ${cardText}`;
  }

  const entryLabel =
    params.entryPaymentType === "PERCENTAGE"
      ? `Entrada de ${Number(params.entryValueConfig.toFixed(2))}% (${formatCurrencyBrl(entryAmount)})`
      : `Entrada fixa de ${formatCurrencyBrl(entryAmount)}`;

  const remainingText =
    schedule.installmentsCount === 1
      ? `saldo restante de ${formatCurrencyBrl(schedule.remainingAmount)} em parcela única`
      : `saldo restante de ${formatCurrencyBrl(schedule.remainingAmount)} em ${schedule.installmentsCount}x de ${formatCurrencyBrl(schedule.perInstallmentAmount)}`;

  return `${entryLabel} no ato (${cardText}) e ${remainingText}`;
}

/**
 * Calcula fotos extras selecionadas na galeria aplicando tabela de desconto progressivo (Seção 1.2).
 */
export function calculateExtraPhotosOrder(
  totalSelected: number,
  includedLimit: number,
  baseExtraPrice: number,
  tiers: PricingTier[]
): {
  includedCount: number;
  extraCount: number;
  appliedUnitPrice: number;
  extraTotalAmount: number;
  nextTierHint: string | null;
} {
  const extraCount = Math.max(0, totalSelected - includedLimit);
  if (extraCount === 0) {
    return {
      includedCount: Math.min(totalSelected, includedLimit),
      extraCount: 0,
      appliedUnitPrice: baseExtraPrice,
      extraTotalAmount: 0,
      nextTierHint: null,
    };
  }

  const matchedTier = tiers.find(
    (t) =>
      extraCount >= t.minExtraCount &&
      (t.maxExtraCount === null || extraCount <= t.maxExtraCount)
  );

  const appliedUnitPrice = matchedTier ? matchedTier.pricePerPhoto : baseExtraPrice;
  const extraTotalAmount = roundCurrency(extraCount * appliedUnitPrice);

  const nextBetterTier = tiers
    .filter(
      (t) => t.minExtraCount > extraCount && t.pricePerPhoto < appliedUnitPrice
    )
    .sort((a, b) => a.minExtraCount - b.minExtraCount)[0];

  const nextTierHint = nextBetterTier
    ? `Selecione mais ${nextBetterTier.minExtraCount - extraCount} foto(s) para pagar apenas ${formatCurrencyBrl(nextBetterTier.pricePerPhoto)} por foto extra!`
    : null;

  return {
    includedCount: includedLimit,
    extraCount,
    appliedUnitPrice,
    extraTotalAmount,
    nextTierHint,
  };
}

