-- Fase 2: Evolução de Core (Assinatura SaaS, Agenda/Bloqueios + .ics, 2FA Estúdio, Capa Editorial, Arquivamento R2 e Cache ZIP)

ALTER TABLE "Photographer"
  ADD COLUMN IF NOT EXISTS "calendarFeedToken" TEXT,
  ADD COLUMN IF NOT EXISTS "blockedDatesJson" TEXT,
  ADD COLUMN IF NOT EXISTS "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "twoFactorSecretEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "planSubscriptionStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "planBillingMethod" "PaymentMethod" NOT NULL DEFAULT 'PIX',
  ADD COLUMN IF NOT EXISTS "planCurrentPeriodEnd" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "planLastInvoiceAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "planLastInvoicePaidAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "Photographer_calendarFeedToken_key"
  ON "Photographer"("calendarFeedToken");

ALTER TABLE "Gallery"
  ADD COLUMN IF NOT EXISTS "coverPhotoId" TEXT,
  ADD COLUMN IF NOT EXISTS "welcomeMessage" TEXT,
  ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "zipArchiveKey" TEXT,
  ADD COLUMN IF NOT EXISTS "zipArchiveGeneratedAt" TIMESTAMP(3);
