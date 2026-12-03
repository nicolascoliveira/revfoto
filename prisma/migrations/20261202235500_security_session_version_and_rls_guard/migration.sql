-- ============================================================================
-- Migration: Revogação de Sessões (sessionVersion) & Proteção de Colunas Fase 2
-- ============================================================================

ALTER TABLE public."Photographer"
  ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public."PlatformAdmin"
  ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 1;

-- Atualiza trigger de proteção de colunas sensíveis em Photographer para cobrir
-- as colunas de 2FA, sessionVersion e ciclo de assinatura SaaS da Fase 2.
CREATE OR REPLACE FUNCTION app.protect_photographer_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF app.should_enforce_sensitive_column_guard() THEN
    IF NEW."planTier" IS DISTINCT FROM OLD."planTier"
       OR NEW."storageLimitBytes" IS DISTINCT FROM OLD."storageLimitBytes"
       OR NEW."storageUsedBytes" IS DISTINCT FROM OLD."storageUsedBytes"
       OR NEW."platformFeePercent" IS DISTINCT FROM OLD."platformFeePercent"
       OR NEW."activePaymentProvider" IS DISTINCT FROM OLD."activePaymentProvider"
       OR NEW."asaasAccountId" IS DISTINCT FROM OLD."asaasAccountId"
       OR NEW."asaasWalletId" IS DISTINCT FROM OLD."asaasWalletId"
       OR NEW."asaasApiKeyEncrypted" IS DISTINCT FROM OLD."asaasApiKeyEncrypted"
       OR NEW."asaasOnboardingStatus" IS DISTINCT FROM OLD."asaasOnboardingStatus"
       OR NEW."asaasOnboardingIdempotencyKey" IS DISTINCT FROM OLD."asaasOnboardingIdempotencyKey"
       OR NEW."twoFactorEnabled" IS DISTINCT FROM OLD."twoFactorEnabled"
       OR NEW."twoFactorSecretEncrypted" IS DISTINCT FROM OLD."twoFactorSecretEncrypted"
       OR NEW."sessionVersion" IS DISTINCT FROM OLD."sessionVersion"
       OR NEW."planSubscriptionStatus" IS DISTINCT FROM OLD."planSubscriptionStatus"
       OR NEW."planBillingMethod" IS DISTINCT FROM OLD."planBillingMethod"
       OR NEW."planCurrentPeriodEnd" IS DISTINCT FROM OLD."planCurrentPeriodEnd"
       OR NEW."planLastInvoiceAmount" IS DISTINCT FROM OLD."planLastInvoiceAmount"
       OR NEW."planLastInvoicePaidAt" IS DISTINCT FROM OLD."planLastInvoicePaidAt"
       OR NEW."accountStatus" IS DISTINCT FROM OLD."accountStatus"
       OR NEW."suspendedReason" IS DISTINCT FROM OLD."suspendedReason"
       OR NEW."suspendedAt" IS DISTINCT FROM OLD."suspendedAt"
       OR NEW."adminNotes" IS DISTINCT FROM OLD."adminNotes"
       OR NEW."customMonthlyPrice" IS DISTINCT FROM OLD."customMonthlyPrice"
    THEN
      RAISE EXCEPTION '[RLS_COLUMN_GUARD:Photographer] Colunas sensiveis de plano, cota, taxa, gateway, 2FA, sessao ou governanca exigem contexto privilegiado.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
