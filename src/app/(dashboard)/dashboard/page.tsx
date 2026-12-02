import { Suspense } from "react";
import type { Metadata } from "next";
import {
  requirePhotographerSession,
  type PhotographerSessionProfile,
} from "@/lib/auth-session";
import {
  DashboardProductionDesk,
  DashboardProductionSkeleton,
  getStudioDashboardAnalytics,
} from "@/modules/dashboard/impl";
import { EventExpensesManager } from "@/components/dashboard/event-expenses-manager";
import { StudioAnalyticsCharts } from "@/components/dashboard/studio-analytics-charts";

export const metadata: Metadata = {
  title: "Visão geral",
};

export const dynamic = "force-dynamic";

async function DashboardOverviewContent({
  photographer,
}: {
  photographer: PhotographerSessionProfile;
}) {
  const analytics = await getStudioDashboardAnalytics(
    photographer.photographerId
  );

  return (
    <DashboardProductionDesk
      analytics={analytics}
      photographer={{
        photographerId: photographer.photographerId,
        name: photographer.name,
        studioName: photographer.studioName,
        planTier: photographer.planTier,
        storageUsedBytes: Number(photographer.storageUsedBytes),
        storageLimitBytes: Number(photographer.storageLimitBytes),
        activeGatewayStatus: photographer.activeGatewayStatus,
        evolutionConnected: photographer.evolutionConnected,
      }}
      belowTheFold={
        <div className="space-y-6">
          <StudioAnalyticsCharts
            monthlySeries={analytics.monthlySeries}
            totals={analytics.totals}
            conversion={analytics.conversion}
            commercialBreakdown={analytics.commercialBreakdown}
          />
          <EventExpensesManager
            initialExpenses={analytics.expenses}
            contracts={analytics.contracts}
            totalNetRevenue={analytics.totals.netRevenue}
          />
        </div>
      }
    />
  );
}

export default async function DashboardOverviewPage() {
  const photographer = await requirePhotographerSession();

  return (
    <Suspense fallback={<DashboardProductionSkeleton />}>
      <DashboardOverviewContent photographer={photographer} />
    </Suspense>
  );
}
