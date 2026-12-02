-- ============================================================================
-- Migration: Arquitetura Multi-Gateway de Pagamentos (Asaas + Mercado Pago OAuth2)
-- ============================================================================
-- Esta migration é idempotente e adiciona:
--   1. Enums `PaymentProvider` e `GatewayConnectionStatus`.
--   2. Tabela `GatewayConnection` para credenciais cifradas e ciclo de vida OAuth2/KYC.
--   3. Índice único parcial impedindo mais de 1 gateway ativo por fotógrafo.
--   4. Campos multi-gateway em `Photographer`, `Client` e `PaymentTransaction` (`baseAmount`).
--   5. Backfill dos registros Asaas existentes sem quebra de cobranças em andamento.
--   6. RLS restrita (`fotogem_app`) em `GatewayConnection` + atualização do Column Guard.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentProvider') THEN
    CREATE TYPE "PaymentProvider" AS ENUM ('ASAAS', 'MERCADOPAGO');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GatewayConnectionStatus') THEN
    CREATE TYPE "GatewayConnectionStatus" AS ENUM (
      'NOT_CONNECTED',
      'PENDING_KYC',
      'UNDER_REVIEW',
      'ACTION_REQUIRED',
      'APPROVED',
      'REJECTED',
      'DISCONNECTED'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public."GatewayConnection" (
  "id" TEXT NOT NULL,
  "photographerId" TEXT NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "status" "GatewayConnectionStatus" NOT NULL DEFAULT 'NOT_CONNECTED',
  "externalAccountId" TEXT,
  "externalWalletId" TEXT,
  "externalEmail" TEXT,
  "externalPublicKey" TEXT,
  "apiKeyEncrypted" TEXT,
  "accessTokenEncrypted" TEXT,
  "refreshTokenEncrypted" TEXT,
  "tokenExpiresAt" TIMESTAMP(3),
  "refreshTokenExpiresAt" TIMESTAMP(3),
  "lastTokenRefreshAt" TIMESTAMP(3),
  "oauthScope" TEXT,
  "kycStatusDetailsJson" JSONB,
  "rejectionReason" TEXT,
  "onboardingIdempotencyKey" TEXT,
  "connectedAt" TIMESTAMP(3),
  "disconnectedAt" TIMESTAMP(3),
  "lastSyncedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "GatewayConnection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GatewayConnection_photographerId_fkey"
    FOREIGN KEY ("photographerId") REFERENCES public."Photographer"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GatewayConnection_onboardingIdempotencyKey_key"
  ON public."GatewayConnection"("onboardingIdempotencyKey");

CREATE UNIQUE INDEX IF NOT EXISTS "GatewayConnection_photographerId_provider_key"
  ON public."GatewayConnection"("photographerId", "provider");

CREATE INDEX IF NOT EXISTS "GatewayConnection_provider_externalAccountId_idx"
  ON public."GatewayConnection"("provider", "externalAccountId");

-- Constraint rígida: no máximo 1 configuração de recebimento ativa por fotógrafo/tenant
CREATE UNIQUE INDEX IF NOT EXISTS "GatewayConnection_one_active_per_photographer_idx"
  ON public."GatewayConnection"("photographerId")
  WHERE "isActive" = true;

ALTER TABLE public."Photographer"
  ADD COLUMN IF NOT EXISTS "activePaymentProvider" "PaymentProvider";

ALTER TABLE public."Client"
  ADD COLUMN IF NOT EXISTS "mercadoPagoCustomerId" TEXT;

ALTER TABLE public."PaymentTransaction"
  ADD COLUMN IF NOT EXISTS "gatewayProvider" "PaymentProvider" DEFAULT 'ASAAS',
  ADD COLUMN IF NOT EXISTS "gatewayConnectionId" TEXT,
  ADD COLUMN IF NOT EXISTS "baseAmount" DECIMAL(10, 2),
  ADD COLUMN IF NOT EXISTS "externalPaymentId" TEXT,
  ADD COLUMN IF NOT EXISTS "externalPreferenceId" TEXT,
  ADD COLUMN IF NOT EXISTS "checkoutUrl" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PaymentTransaction_gatewayConnectionId_fkey'
  ) THEN
    ALTER TABLE public."PaymentTransaction"
      ADD CONSTRAINT "PaymentTransaction_gatewayConnectionId_fkey"
      FOREIGN KEY ("gatewayConnectionId") REFERENCES public."GatewayConnection"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentTransaction_gatewayProvider_externalPaymentId_key"
  ON public."PaymentTransaction"("gatewayProvider", "externalPaymentId");

CREATE INDEX IF NOT EXISTS "PaymentTransaction_gatewayConnectionId_idx"
  ON public."PaymentTransaction"("gatewayConnectionId");

-- Backfill seguro das subcontas Asaas e transações existentes
INSERT INTO public."GatewayConnection" (
  "id",
  "photographerId",
  "provider",
  "isActive",
  "status",
  "externalAccountId",
  "externalWalletId",
  "externalEmail",
  "apiKeyEncrypted",
  "onboardingIdempotencyKey",
  "connectedAt",
  "updatedAt"
)
SELECT
  'gw_' || p."id" || '_asaas',
  p."id",
  'ASAAS'::"PaymentProvider",
  CASE WHEN p."asaasApiKeyEncrypted" IS NOT NULL THEN true ELSE false END,
  CASE p."asaasOnboardingStatus"
    WHEN 'APPROVED' THEN 'APPROVED'::"GatewayConnectionStatus"
    WHEN 'REJECTED' THEN 'REJECTED'::"GatewayConnectionStatus"
    WHEN 'UNDER_REVIEW' THEN 'UNDER_REVIEW'::"GatewayConnectionStatus"
    WHEN 'ACTION_REQUIRED' THEN 'ACTION_REQUIRED'::"GatewayConnectionStatus"
    ELSE 'PENDING_KYC'::"GatewayConnectionStatus"
  END,
  p."asaasAccountId",
  p."asaasWalletId",
  p."email",
  p."asaasApiKeyEncrypted",
  p."asaasOnboardingIdempotencyKey",
  CASE WHEN p."asaasApiKeyEncrypted" IS NOT NULL THEN p."updatedAt" ELSE NULL END,
  CURRENT_TIMESTAMP
FROM public."Photographer" p
WHERE p."asaasAccountId" IS NOT NULL
   OR p."asaasApiKeyEncrypted" IS NOT NULL
ON CONFLICT ("photographerId", "provider") DO NOTHING;

UPDATE public."Photographer" p
SET "activePaymentProvider" = 'ASAAS'::"PaymentProvider"
WHERE p."activePaymentProvider" IS NULL
  AND EXISTS (
    SELECT 1 FROM public."GatewayConnection" gc
    WHERE gc."photographerId" = p."id"
      AND gc."provider" = 'ASAAS'
      AND gc."isActive" = true
  );

UPDATE public."PaymentTransaction" t
SET
  "gatewayProvider" = COALESCE(t."gatewayProvider", 'ASAAS'::"PaymentProvider"),
  "externalPaymentId" = COALESCE(t."externalPaymentId", t."asaasPaymentId"),
  "checkoutUrl" = COALESCE(t."checkoutUrl", t."asaasInvoiceUrl"),
  "gatewayConnectionId" = COALESCE(t."gatewayConnectionId", gc."id")
FROM public."GatewayConnection" gc
WHERE gc."photographerId" = t."photographerId"
  AND gc."provider" = 'ASAAS';

-- Permissões + PostgreSQL RLS em GatewayConnection para fotogem_app
GRANT SELECT, INSERT, UPDATE, DELETE ON public."GatewayConnection" TO fotogem_app;

ALTER TABLE public."GatewayConnection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."GatewayConnection" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gateway_connection_select_policy ON public."GatewayConnection";
DROP POLICY IF EXISTS gateway_connection_insert_policy ON public."GatewayConnection";
DROP POLICY IF EXISTS gateway_connection_update_policy ON public."GatewayConnection";
DROP POLICY IF EXISTS gateway_connection_delete_policy ON public."GatewayConnection";

-- Somente servidor privilegiado ou o próprio tenant lê suas conexões (PUBLIC_CLIENT nunca acessa!)
CREATE POLICY gateway_connection_select_policy ON public."GatewayConnection"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- Criação/alteração/remoção de conexões e tokens cifrados exigem contexto privilegiado (SERVICE / SUPER_ADMIN)
CREATE POLICY gateway_connection_insert_policy ON public."GatewayConnection"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY gateway_connection_update_policy ON public."GatewayConnection"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY gateway_connection_delete_policy ON public."GatewayConnection"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- Atualiza proteção de colunas sensíveis em Photographer (inclui activePaymentProvider)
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
       OR NEW."accountStatus" IS DISTINCT FROM OLD."accountStatus"
       OR NEW."suspendedReason" IS DISTINCT FROM OLD."suspendedReason"
       OR NEW."suspendedAt" IS DISTINCT FROM OLD."suspendedAt"
       OR NEW."adminNotes" IS DISTINCT FROM OLD."adminNotes"
       OR NEW."customMonthlyPrice" IS DISTINCT FROM OLD."customMonthlyPrice"
    THEN
      RAISE EXCEPTION '[RLS_COLUMN_GUARD:Photographer] Colunas sensiveis de plano, cota, taxa, gateway ou governanca exigem contexto privilegiado.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
