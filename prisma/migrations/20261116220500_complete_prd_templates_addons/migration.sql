ALTER TABLE "Photographer"
  ADD COLUMN IF NOT EXISTS "notificationTemplatesJson" TEXT;

ALTER TABLE "ServicePackage"
  ADD COLUMN IF NOT EXISTS "optionalAddonsJson" TEXT;

ALTER TABLE "Proposal"
  ADD COLUMN IF NOT EXISTS "optionalAddonsJson" TEXT,
  ADD COLUMN IF NOT EXISTS "selectedAddonIdsJson" TEXT;
