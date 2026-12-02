import type { Metadata } from "next";
import { db } from "@/lib/db";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = {
  title: "Criar Conta de Fotógrafo",
};

export const dynamic = "force-dynamic";

export default async function CadastroPage({
  searchParams,
}: {
  searchParams: Promise<{
    oauth?: string;
    email?: string;
    name?: string;
  }>;
}) {
  const [params, platformConfig, startPlan] = await Promise.all([
    searchParams,
    db.platformConfig.findUnique({
      where: { id: "global" },
      select: {
        platformName: true,
        defaultStartStorageGb: true,
        allowPublicSignups: true,
        maintenanceMode: true,
        maintenanceMessage: true,
      },
    }),
    db.saasPlanConfig.findUnique({
      where: { tier: "START" },
      select: {
        displayName: true,
        defaultStorageGb: true,
      },
    }),
  ]);

  const startStorageGb =
    startPlan?.defaultStorageGb ?? platformConfig?.defaultStartStorageGb ?? 30;
  const startPlanName = startPlan?.displayName?.trim() || "Start";

  return (
    <RegisterForm
      platformName={platformConfig?.platformName || "Enquadra"}
      startPlanLabel={`Plano ${startPlanName} ${startStorageGb} GB · 0% comissão`}
      initialEmail={params.email ?? ""}
      initialName={params.name ?? ""}
      fromGoogleUnregistered={params.oauth === "unregistered"}
      signupsDisabled={
        Boolean(platformConfig?.maintenanceMode) ||
        (platformConfig !== null && !platformConfig.allowPublicSignups)
      }
      signupsDisabledMessage={
        platformConfig?.maintenanceMode
          ? platformConfig.maintenanceMessage?.trim() ||
            "A plataforma está em manutenção programada. Novos cadastros retornam em breve."
          : platformConfig && !platformConfig.allowPublicSignups
            ? "Novos cadastros públicos estão temporariamente pausados pela administração."
            : null
      }
    />
  );
}
