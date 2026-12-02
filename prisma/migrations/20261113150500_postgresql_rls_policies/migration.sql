-- ============================================================================
-- Migration: PostgreSQL Row Level Security (RLS), Role Dedicada e Proteção de Colunas
-- Projeto: Fotogem SaaS
-- ============================================================================
-- Esta migration é idempotente e configura:
--   1. Role dedicada de aplicação `fotogem_app` (NOSUPERUSER, NOBYPASSRLS).
--   2. Schema auxiliar `app` com funções de leitura segura das GUCs transacionais.
--   3. ENABLE + FORCE ROW LEVEL SECURITY em todas as 20 tabelas do schema `public`.
--   4. Policies mínimas por tenant / papel (sem `USING (true)` ou `WITH CHECK (true)`).
--   5. Triggers de proteção impedindo alteração de colunas financeiras, cotas,
--      planos ou status de pagamento fora de contexto privilegiado (`SERVICE` / `SUPER_ADMIN`).
-- ============================================================================

-- 1. Role dedicada de aplicação sem privilégios de superuser ou bypass de RLS
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fotogem_app') THEN
    CREATE ROLE fotogem_app
      WITH LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOBYPASSRLS
      NOREPLICATION;
  ELSE
    ALTER ROLE fotogem_app
      WITH LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOBYPASSRLS
      NOREPLICATION;
  END IF;
END
$$;

-- 2. Schema e funções auxiliares para leitura de contexto transacional (`SET LOCAL`)
CREATE SCHEMA IF NOT EXISTS app;

GRANT USAGE ON SCHEMA public TO fotogem_app;
GRANT USAGE ON SCHEMA app TO fotogem_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO fotogem_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fotogem_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO fotogem_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO fotogem_app;

-- Garante que `PUBLIC` padrão não possua escrita/leitura irrestrita indevida
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

CREATE OR REPLACE FUNCTION app.current_actor_role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.actor_role', true), '');
$$;

CREATE OR REPLACE FUNCTION app.current_photographer_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_photographer_id', true), '');
$$;

CREATE OR REPLACE FUNCTION app.current_admin_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_admin_id', true), '');
$$;

CREATE OR REPLACE FUNCTION app.public_gallery_token()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.public_gallery_token', true), '');
$$;

CREATE OR REPLACE FUNCTION app.public_proposal_token()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.public_proposal_token', true), '');
$$;

CREATE OR REPLACE FUNCTION app.is_service_context()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app.current_actor_role() = 'SERVICE';
$$;

CREATE OR REPLACE FUNCTION app.is_admin_context()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app.current_actor_role() = 'SUPER_ADMIN'
     AND app.current_admin_id() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION app.is_privileged_server_context()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app.is_service_context() OR app.is_admin_context();
$$;

CREATE OR REPLACE FUNCTION app.is_photographer_tenant(target_photographer_id text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app.current_actor_role() = 'PHOTOGRAPHER'
     AND app.current_photographer_id() IS NOT NULL
     AND target_photographer_id = app.current_photographer_id();
$$;

CREATE OR REPLACE FUNCTION app.should_enforce_sensitive_column_guard()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM pg_roles r
    WHERE r.rolname = current_user
      AND r.rolsuper = false
      AND r.rolbypassrls = false
  ) AND NOT app.is_privileged_server_context();
$$;

GRANT EXECUTE ON FUNCTION app.current_actor_role() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.current_photographer_id() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.current_admin_id() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.public_gallery_token() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.public_proposal_token() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.is_service_context() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.is_admin_context() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.is_privileged_server_context() TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.is_photographer_tenant(text) TO fotogem_app;
GRANT EXECUTE ON FUNCTION app.should_enforce_sensitive_column_guard() TO fotogem_app;

-- ============================================================================
-- 3. Ativar e Forçar RLS nas 20 tabelas do schema `public`
-- ============================================================================

ALTER TABLE public."Photographer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Photographer" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."Client" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Client" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."ServicePackage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ServicePackage" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."ContractTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ContractTemplate" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."Proposal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Proposal" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."Contract" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Contract" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."Gallery" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Gallery" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."ExtraPhotoPricingTier" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ExtraPhotoPricingTier" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."GalleryPhoto" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."GalleryPhoto" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."ExtraPhotoOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ExtraPhotoOrder" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."PaymentTransaction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PaymentTransaction" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."PayoutRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PayoutRequest" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."EventExpense" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EventExpense" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."MessageLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MessageLog" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."PlatformAdmin" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PlatformAdmin" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."SaasPlanConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SaasPlanConfig" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."PlatformConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PlatformConfig" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."AdminAuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AdminAuditLog" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."ProcessedWebhookEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProcessedWebhookEvent" FORCE ROW LEVEL SECURITY;

ALTER TABLE public."ApiIdempotencyRecord" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ApiIdempotencyRecord" FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. Policies Mínimas por Tabela
-- ============================================================================

-- 4.1 Photographer
DROP POLICY IF EXISTS photographer_select_policy ON public."Photographer";
DROP POLICY IF EXISTS photographer_insert_policy ON public."Photographer";
DROP POLICY IF EXISTS photographer_update_policy ON public."Photographer";
DROP POLICY IF EXISTS photographer_delete_policy ON public."Photographer";

CREATE POLICY photographer_select_policy ON public."Photographer"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant(id)
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_gallery_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Gallery" g
        WHERE g."photographerId" = "Photographer".id
          AND g."publicToken" = app.public_gallery_token()
      )
    )
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_proposal_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Proposal" p
        WHERE p."photographerId" = "Photographer".id
          AND p."publicToken" = app.public_proposal_token()
      )
    )
  );

CREATE POLICY photographer_insert_policy ON public."Photographer"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY photographer_update_policy ON public."Photographer"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context() OR app.is_photographer_tenant(id))
  WITH CHECK (app.is_privileged_server_context() OR app.is_photographer_tenant(id));

CREATE POLICY photographer_delete_policy ON public."Photographer"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.2 Client
DROP POLICY IF EXISTS client_select_policy ON public."Client";
DROP POLICY IF EXISTS client_insert_policy ON public."Client";
DROP POLICY IF EXISTS client_update_policy ON public."Client";
DROP POLICY IF EXISTS client_delete_policy ON public."Client";

CREATE POLICY client_select_policy ON public."Client"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_proposal_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Proposal" p
        WHERE p."clientId" = "Client".id
          AND p."publicToken" = app.public_proposal_token()
      )
    )
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_gallery_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Gallery" g
        WHERE g."clientId" = "Client".id
          AND g."publicToken" = app.public_gallery_token()
      )
    )
  );

CREATE POLICY client_insert_policy ON public."Client"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY client_update_policy ON public."Client"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY client_delete_policy ON public."Client"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.3 ServicePackage
DROP POLICY IF EXISTS service_package_tenant_policy ON public."ServicePackage";

CREATE POLICY service_package_tenant_policy ON public."ServicePackage"
  FOR ALL
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.4 ContractTemplate
DROP POLICY IF EXISTS contract_template_select_policy ON public."ContractTemplate";
DROP POLICY IF EXISTS contract_template_insert_policy ON public."ContractTemplate";
DROP POLICY IF EXISTS contract_template_update_policy ON public."ContractTemplate";
DROP POLICY IF EXISTS contract_template_delete_policy ON public."ContractTemplate";

CREATE POLICY contract_template_select_policy ON public."ContractTemplate"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_proposal_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Proposal" p
        WHERE p."photographerId" = "ContractTemplate"."photographerId"
          AND p."publicToken" = app.public_proposal_token()
      )
    )
  );

CREATE POLICY contract_template_insert_policy ON public."ContractTemplate"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY contract_template_update_policy ON public."ContractTemplate"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY contract_template_delete_policy ON public."ContractTemplate"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.5 Proposal
DROP POLICY IF EXISTS proposal_select_policy ON public."Proposal";
DROP POLICY IF EXISTS proposal_insert_policy ON public."Proposal";
DROP POLICY IF EXISTS proposal_update_policy ON public."Proposal";
DROP POLICY IF EXISTS proposal_delete_policy ON public."Proposal";

CREATE POLICY proposal_select_policy ON public."Proposal"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_proposal_token() IS NOT NULL
      AND "publicToken" = app.public_proposal_token()
    )
  );

CREATE POLICY proposal_insert_policy ON public."Proposal"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY proposal_update_policy ON public."Proposal"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY proposal_delete_policy ON public."Proposal"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.6 Contract
DROP POLICY IF EXISTS contract_select_policy ON public."Contract";
DROP POLICY IF EXISTS contract_insert_policy ON public."Contract";
DROP POLICY IF EXISTS contract_update_policy ON public."Contract";
DROP POLICY IF EXISTS contract_delete_policy ON public."Contract";

CREATE POLICY contract_select_policy ON public."Contract"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_proposal_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Proposal" p
        WHERE p.id = "Contract"."proposalId"
          AND p."publicToken" = app.public_proposal_token()
      )
    )
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_gallery_token() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."Gallery" g
        WHERE g."contractId" = "Contract".id
          AND g."publicToken" = app.public_gallery_token()
      )
    )
  );

CREATE POLICY contract_insert_policy ON public."Contract"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY contract_update_policy ON public."Contract"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY contract_delete_policy ON public."Contract"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.7 Gallery
DROP POLICY IF EXISTS gallery_select_policy ON public."Gallery";
DROP POLICY IF EXISTS gallery_insert_policy ON public."Gallery";
DROP POLICY IF EXISTS gallery_update_policy ON public."Gallery";
DROP POLICY IF EXISTS gallery_delete_policy ON public."Gallery";

CREATE POLICY gallery_select_policy ON public."Gallery"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_gallery_token() IS NOT NULL
      AND "publicToken" = app.public_gallery_token()
    )
  );

CREATE POLICY gallery_insert_policy ON public."Gallery"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY gallery_update_policy ON public."Gallery"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY gallery_delete_policy ON public."Gallery"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.8 ExtraPhotoPricingTier
DROP POLICY IF EXISTS pricing_tier_select_policy ON public."ExtraPhotoPricingTier";
DROP POLICY IF EXISTS pricing_tier_insert_policy ON public."ExtraPhotoPricingTier";
DROP POLICY IF EXISTS pricing_tier_update_policy ON public."ExtraPhotoPricingTier";
DROP POLICY IF EXISTS pricing_tier_delete_policy ON public."ExtraPhotoPricingTier";

CREATE POLICY pricing_tier_select_policy ON public."ExtraPhotoPricingTier"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "ExtraPhotoPricingTier"."galleryId"
        AND (
          app.is_photographer_tenant(g."photographerId")
          OR (
            app.current_actor_role() = 'PUBLIC_CLIENT'
            AND app.public_gallery_token() IS NOT NULL
            AND g."publicToken" = app.public_gallery_token()
          )
        )
    )
  );

CREATE POLICY pricing_tier_insert_policy ON public."ExtraPhotoPricingTier"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "ExtraPhotoPricingTier"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  );

CREATE POLICY pricing_tier_update_policy ON public."ExtraPhotoPricingTier"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "ExtraPhotoPricingTier"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "ExtraPhotoPricingTier"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  );

CREATE POLICY pricing_tier_delete_policy ON public."ExtraPhotoPricingTier"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "ExtraPhotoPricingTier"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  );

-- 4.9 GalleryPhoto
DROP POLICY IF EXISTS gallery_photo_select_policy ON public."GalleryPhoto";
DROP POLICY IF EXISTS gallery_photo_insert_policy ON public."GalleryPhoto";
DROP POLICY IF EXISTS gallery_photo_update_policy ON public."GalleryPhoto";
DROP POLICY IF EXISTS gallery_photo_delete_policy ON public."GalleryPhoto";

CREATE POLICY gallery_photo_select_policy ON public."GalleryPhoto"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "GalleryPhoto"."galleryId"
        AND (
          app.is_photographer_tenant(g."photographerId")
          OR (
            app.current_actor_role() = 'PUBLIC_CLIENT'
            AND app.public_gallery_token() IS NOT NULL
            AND g."publicToken" = app.public_gallery_token()
          )
        )
    )
  );

CREATE POLICY gallery_photo_insert_policy ON public."GalleryPhoto"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "GalleryPhoto"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  );

CREATE POLICY gallery_photo_update_policy ON public."GalleryPhoto"
  FOR UPDATE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "GalleryPhoto"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "GalleryPhoto"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  );

CREATE POLICY gallery_photo_delete_policy ON public."GalleryPhoto"
  FOR DELETE
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "GalleryPhoto"."galleryId"
        AND app.is_photographer_tenant(g."photographerId")
    )
  );

-- 4.10 ExtraPhotoOrder (leitura restrita; escrita apenas pelo servidor privilegiado)
DROP POLICY IF EXISTS extra_photo_order_select_policy ON public."ExtraPhotoOrder";
DROP POLICY IF EXISTS extra_photo_order_insert_policy ON public."ExtraPhotoOrder";
DROP POLICY IF EXISTS extra_photo_order_update_policy ON public."ExtraPhotoOrder";
DROP POLICY IF EXISTS extra_photo_order_delete_policy ON public."ExtraPhotoOrder";

CREATE POLICY extra_photo_order_select_policy ON public."ExtraPhotoOrder"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR EXISTS (
      SELECT 1 FROM public."Gallery" g
      WHERE g.id = "ExtraPhotoOrder"."galleryId"
        AND (
          app.is_photographer_tenant(g."photographerId")
          OR (
            app.current_actor_role() = 'PUBLIC_CLIENT'
            AND app.public_gallery_token() IS NOT NULL
            AND g."publicToken" = app.public_gallery_token()
          )
        )
    )
  );

CREATE POLICY extra_photo_order_insert_policy ON public."ExtraPhotoOrder"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY extra_photo_order_update_policy ON public."ExtraPhotoOrder"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY extra_photo_order_delete_policy ON public."ExtraPhotoOrder"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.11 PaymentTransaction (escrita restrita a servidor/admin)
DROP POLICY IF EXISTS payment_transaction_select_policy ON public."PaymentTransaction";
DROP POLICY IF EXISTS payment_transaction_insert_policy ON public."PaymentTransaction";
DROP POLICY IF EXISTS payment_transaction_update_policy ON public."PaymentTransaction";
DROP POLICY IF EXISTS payment_transaction_delete_policy ON public."PaymentTransaction";

CREATE POLICY payment_transaction_select_policy ON public."PaymentTransaction"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_proposal_token() IS NOT NULL
      AND "contractId" IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public."Contract" c
        JOIN public."Proposal" p ON p.id = c."proposalId"
        WHERE c.id = "PaymentTransaction"."contractId"
          AND p."publicToken" = app.public_proposal_token()
      )
    )
    OR (
      app.current_actor_role() = 'PUBLIC_CLIENT'
      AND app.public_gallery_token() IS NOT NULL
      AND "extraPhotoOrderId" IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public."ExtraPhotoOrder" o
        JOIN public."Gallery" g ON g.id = o."galleryId"
        WHERE o.id = "PaymentTransaction"."extraPhotoOrderId"
          AND g."publicToken" = app.public_gallery_token()
      )
    )
  );

CREATE POLICY payment_transaction_insert_policy ON public."PaymentTransaction"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY payment_transaction_update_policy ON public."PaymentTransaction"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY payment_transaction_delete_policy ON public."PaymentTransaction"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.12 PayoutRequest (escrita restrita a servidor/admin)
DROP POLICY IF EXISTS payout_request_select_policy ON public."PayoutRequest";
DROP POLICY IF EXISTS payout_request_insert_policy ON public."PayoutRequest";
DROP POLICY IF EXISTS payout_request_update_policy ON public."PayoutRequest";
DROP POLICY IF EXISTS payout_request_delete_policy ON public."PayoutRequest";

CREATE POLICY payout_request_select_policy ON public."PayoutRequest"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY payout_request_insert_policy ON public."PayoutRequest"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY payout_request_update_policy ON public."PayoutRequest"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY payout_request_delete_policy ON public."PayoutRequest"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.13 EventExpense
DROP POLICY IF EXISTS event_expense_tenant_policy ON public."EventExpense";

CREATE POLICY event_expense_tenant_policy ON public."EventExpense"
  FOR ALL
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  )
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

-- 4.14 MessageLog
DROP POLICY IF EXISTS message_log_select_policy ON public."MessageLog";
DROP POLICY IF EXISTS message_log_insert_policy ON public."MessageLog";
DROP POLICY IF EXISTS message_log_update_policy ON public."MessageLog";
DROP POLICY IF EXISTS message_log_delete_policy ON public."MessageLog";

CREATE POLICY message_log_select_policy ON public."MessageLog"
  FOR SELECT
  TO fotogem_app
  USING (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY message_log_insert_policy ON public."MessageLog"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (
    app.is_privileged_server_context()
    OR app.is_photographer_tenant("photographerId")
  );

CREATE POLICY message_log_update_policy ON public."MessageLog"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY message_log_delete_policy ON public."MessageLog"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.15 PlatformAdmin
DROP POLICY IF EXISTS platform_admin_privileged_policy ON public."PlatformAdmin";

CREATE POLICY platform_admin_privileged_policy ON public."PlatformAdmin"
  FOR ALL
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

-- 4.16 SaasPlanConfig
DROP POLICY IF EXISTS saas_plan_config_select_policy ON public."SaasPlanConfig";
DROP POLICY IF EXISTS saas_plan_config_write_policy ON public."SaasPlanConfig";
DROP POLICY IF EXISTS saas_plan_config_insert_policy ON public."SaasPlanConfig";
DROP POLICY IF EXISTS saas_plan_config_update_policy ON public."SaasPlanConfig";
DROP POLICY IF EXISTS saas_plan_config_delete_policy ON public."SaasPlanConfig";

CREATE POLICY saas_plan_config_select_policy ON public."SaasPlanConfig"
  FOR SELECT
  TO fotogem_app
  USING (app.current_actor_role() IS NOT NULL);

CREATE POLICY saas_plan_config_insert_policy ON public."SaasPlanConfig"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY saas_plan_config_update_policy ON public."SaasPlanConfig"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY saas_plan_config_delete_policy ON public."SaasPlanConfig"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.17 PlatformConfig
DROP POLICY IF EXISTS platform_config_select_policy ON public."PlatformConfig";
DROP POLICY IF EXISTS platform_config_insert_policy ON public."PlatformConfig";
DROP POLICY IF EXISTS platform_config_update_policy ON public."PlatformConfig";
DROP POLICY IF EXISTS platform_config_delete_policy ON public."PlatformConfig";

CREATE POLICY platform_config_select_policy ON public."PlatformConfig"
  FOR SELECT
  TO fotogem_app
  USING (app.current_actor_role() IS NOT NULL);

CREATE POLICY platform_config_insert_policy ON public."PlatformConfig"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY platform_config_update_policy ON public."PlatformConfig"
  FOR UPDATE
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY platform_config_delete_policy ON public."PlatformConfig"
  FOR DELETE
  TO fotogem_app
  USING (app.is_privileged_server_context());

-- 4.18 AdminAuditLog (somente leitura/inserção privilegiada; imutável contra UPDATE/DELETE via fotogem_app)
DROP POLICY IF EXISTS admin_audit_log_select_policy ON public."AdminAuditLog";
DROP POLICY IF EXISTS admin_audit_log_insert_policy ON public."AdminAuditLog";
DROP POLICY IF EXISTS admin_audit_log_update_policy ON public."AdminAuditLog";
DROP POLICY IF EXISTS admin_audit_log_delete_policy ON public."AdminAuditLog";

CREATE POLICY admin_audit_log_select_policy ON public."AdminAuditLog"
  FOR SELECT
  TO fotogem_app
  USING (app.is_privileged_server_context());

CREATE POLICY admin_audit_log_insert_policy ON public."AdminAuditLog"
  FOR INSERT
  TO fotogem_app
  WITH CHECK (app.is_privileged_server_context());

CREATE POLICY admin_audit_log_update_policy ON public."AdminAuditLog"
  FOR UPDATE
  TO fotogem_app
  USING (false)
  WITH CHECK (false);

CREATE POLICY admin_audit_log_delete_policy ON public."AdminAuditLog"
  FOR DELETE
  TO fotogem_app
  USING (false);

-- 4.19 ProcessedWebhookEvent
DROP POLICY IF EXISTS processed_webhook_event_privileged_policy ON public."ProcessedWebhookEvent";

CREATE POLICY processed_webhook_event_privileged_policy ON public."ProcessedWebhookEvent"
  FOR ALL
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

-- 4.20 ApiIdempotencyRecord
DROP POLICY IF EXISTS api_idempotency_record_privileged_policy ON public."ApiIdempotencyRecord";

CREATE POLICY api_idempotency_record_privileged_policy ON public."ApiIdempotencyRecord"
  FOR ALL
  TO fotogem_app
  USING (app.is_privileged_server_context())
  WITH CHECK (app.is_privileged_server_context());

-- ============================================================================
-- 5. Triggers de Proteção de Colunas Sensíveis (Financeiro, Planos, Cotas e Status)
-- ============================================================================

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
      RAISE EXCEPTION '[RLS_COLUMN_GUARD:Photographer] Colunas sensiveis de plano, cota, taxa, Asaas ou governanca exigem contexto privilegiado.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_photographer_sensitive_columns ON public."Photographer";
CREATE TRIGGER trg_protect_photographer_sensitive_columns
  BEFORE UPDATE ON public."Photographer"
  FOR EACH ROW
  EXECUTE FUNCTION app.protect_photographer_sensitive_columns();

CREATE OR REPLACE FUNCTION app.protect_contract_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF app.should_enforce_sensitive_column_guard() THEN
    IF NEW."status" IS DISTINCT FROM OLD."status"
       OR NEW."totalAmount" IS DISTINCT FROM OLD."totalAmount"
       OR NEW."paidAmount" IS DISTINCT FROM OLD."paidAmount"
       OR NEW."contentHashSha256" IS DISTINCT FROM OLD."contentHashSha256"
       OR NEW."signedAt" IS DISTINCT FROM OLD."signedAt"
    THEN
      RAISE EXCEPTION '[RLS_COLUMN_GUARD:Contract] Status e valores financeiros de Contract exigem contexto privilegiado.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_contract_sensitive_columns ON public."Contract";
CREATE TRIGGER trg_protect_contract_sensitive_columns
  BEFORE UPDATE ON public."Contract"
  FOR EACH ROW
  EXECUTE FUNCTION app.protect_contract_sensitive_columns();

CREATE OR REPLACE FUNCTION app.protect_gallery_financial_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF app.should_enforce_sensitive_column_guard() THEN
    IF NEW."extraSelectedCount" IS DISTINCT FROM OLD."extraSelectedCount"
       OR NEW."extraPhotosTotalAmount" IS DISTINCT FROM OLD."extraPhotosTotalAmount"
    THEN
      RAISE EXCEPTION '[RLS_COLUMN_GUARD:Gallery] Totais financeiros de fotos extras em Gallery exigem contexto privilegiado.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_gallery_financial_columns ON public."Gallery";
CREATE TRIGGER trg_protect_gallery_financial_columns
  BEFORE UPDATE ON public."Gallery"
  FOR EACH ROW
  EXECUTE FUNCTION app.protect_gallery_financial_columns();

