-- Fase 3: Central de Notificações In-App (StudioNotification + RLS), Preferências do Fotógrafo e Marca d'Água Revelo Repetida

ALTER TABLE "Photographer"
  ADD COLUMN IF NOT EXISTS "notificationPreferencesJson" TEXT,
  ADD COLUMN IF NOT EXISTS "watermarkPatternMode" TEXT NOT NULL DEFAULT 'PLATFORM_TILED',
  ADD COLUMN IF NOT EXISTS "watermarkScale" INTEGER NOT NULL DEFAULT 100;

CREATE TABLE IF NOT EXISTS "StudioNotification" (
  "id" TEXT NOT NULL,
  "photographerId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "triggerEvent" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "href" TEXT,
  "entityType" TEXT,
  "entityId" TEXT,
  "dedupKey" TEXT,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "StudioNotification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StudioNotification_photographerId_fkey"
    FOREIGN KEY ("photographerId") REFERENCES "Photographer"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "StudioNotification_dedupKey_key"
  ON "StudioNotification"("dedupKey");

CREATE INDEX IF NOT EXISTS "StudioNotification_photographerId_readAt_createdAt_idx"
  ON "StudioNotification"("photographerId", "readAt", "createdAt");

CREATE INDEX IF NOT EXISTS "StudioNotification_photographerId_createdAt_idx"
  ON "StudioNotification"("photographerId", "createdAt");

-- Permissões e Row Level Security (RLS) obrigatória para role `fotogem_app`
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fotogem_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."StudioNotification" TO fotogem_app;
  END IF;
END
$$;

ALTER TABLE public."StudioNotification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StudioNotification" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS studio_notification_tenant_policy ON public."StudioNotification";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fotogem_app') THEN
    CREATE POLICY studio_notification_tenant_policy ON public."StudioNotification"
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
  END IF;
END
$$;
