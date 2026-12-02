import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { requirePhotographerSession } from "@/lib/auth-session";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const photographer = await requirePhotographerSession();

  return (
    <DashboardShell
      photographer={{
        photographerId: photographer.photographerId,
        name: photographer.name,
        studioName: photographer.studioName,
        logoUrl: photographer.logoUrl,
        email: photographer.email,
        planTier: photographer.planTier,
        storageUsedBytes: Number(photographer.storageUsedBytes),
        storageLimitBytes: Number(photographer.storageLimitBytes),
        activePaymentProvider: photographer.activePaymentProvider,
        activeGatewayStatus: photographer.activeGatewayStatus,
        asaasOnboardingStatus: photographer.asaasOnboardingStatus,
        evolutionConnected: photographer.evolutionConnected,
        unreadNotificationsCount: photographer.unreadNotificationsCount,
      }}
    >
      {children}
    </DashboardShell>
  );
}

