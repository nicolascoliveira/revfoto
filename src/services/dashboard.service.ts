/**
 * Thin re-export retrocompatível para testes e importadores legados.
 * A implementação oficial reside em src/modules/dashboard/{api,impl}.
 */
export type {
  ContractProfitabilitySummary,
  DashboardMonthlyBucket,
  DashboardNextShoot,
  DashboardPlannerBadgeLabel,
  DashboardPlannerItem,
  DashboardPlannerItemKind,
  DashboardRadarGalleryItem,
  DashboardRadarPaymentItem,
  DashboardRadarProposalItem,
  DashboardRadarShootItem,
  DashboardWeeklySummary,
  SerializedEventExpense,
  StudioDashboardAnalytics,
} from "@/modules/dashboard/api";

export { getStudioDashboardAnalytics } from "@/modules/dashboard/impl/analytics.service";
