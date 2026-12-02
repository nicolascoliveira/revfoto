import type { PlanTier } from "@prisma/client";

export const PLAN_HIGH_RES_RETENTION_DAYS: Record<PlanTier, number> = {
  START: 180,
  PRO: 365,
  STUDIO: 730,
};

export const PLAN_HIGH_RES_RETENTION_LABELS: Record<PlanTier, string> = {
  START: "180 dias em alta resolução",
  PRO: "1 ano (365 dias) em alta resolução",
  STUDIO: "2 anos (730 dias) em alta resolução",
};

export const HIGH_RES_EXPIRY_WARNING_DAYS = 7;

export const FOUNDER_ADDON_OFFERS = {
  vault: {
    name: "Cofre Permanente",
    storageGb: 100,
    monthlyPrice: 19.9,
    summary:
      "Espaço extra que não expira para guardar seus eventos favoritos em alta resolução.",
  },
  singlePass: {
    name: "Passe Avulso por Galeria",
    storageGb: 5,
    retentionDays: 180,
    price: 19.9,
    summary:
      "Sem mensalidade fixa — ideal para eventos esporádicos, com álbum WebP permanente e 0% de comissão.",
  },
  guaranteeHeadline: "Garantia de retorno em 60 dias",
  guaranteeText:
    "Se o Enquadra não se pagar vendendo fotos extras nos primeiros 60 dias, devolvemos 100% do seu dinheiro.",
} as const;

export function getPlanHighResRetentionDays(planTier: PlanTier): number {
  return PLAN_HIGH_RES_RETENTION_DAYS[planTier] ?? PLAN_HIGH_RES_RETENTION_DAYS.START;
}

export function computeHighResExpirationDate(
  deliveredAt: Date | string,
  planTier: PlanTier
): Date {
  const baseDate =
    typeof deliveredAt === "string" ? new Date(deliveredAt) : deliveredAt;
  const retentionDays = getPlanHighResRetentionDays(planTier);
  return new Date(baseDate.getTime() + retentionDays * 24 * 60 * 60 * 1000);
}

export function getDaysUntilHighResExpiration(
  deliveredAt: Date | string,
  planTier: PlanTier,
  now = new Date()
): number {
  const expiresAt = computeHighResExpirationDate(deliveredAt, planTier);
  return Math.ceil((expiresAt.getTime() - now.getTime()) / 86_400_000);
}
