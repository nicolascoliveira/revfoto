export type DashboardExpenseCategory =
  | "STAFF"
  | "ALBUM"
  | "TRANSPORT"
  | "EQUIPMENT"
  | "OTHER";

export type DashboardPlannerItemKind =
  | "PAYMENT"
  | "GALLERY"
  | "SHOOT"
  | "PROPOSAL";

export type DashboardPlannerBadgeLabel =
  | "Parcela"
  | "Galeria"
  | "Ensaio"
  | "Orçamento";

export interface DashboardPlannerItem {
  id: string;
  kind: DashboardPlannerItemKind;
  dateIso: string; // YYYY-MM-DD
  timeLabel: string; // Ex.: 09h00, 14h30
  title: string;
  subtitle: string;
  badgeLabel: DashboardPlannerBadgeLabel;
  href: string;
  amount?: number;
  isOverdue?: boolean;
}

export interface DashboardNextShoot {
  id: string;
  title: string;
  clientName: string;
  eventDateIso: string; // YYYY-MM-DD
  timeLabel: string;
  eventLocation: string | null;
  href: string;
}

export interface DashboardMonthlyBucket {
  monthKey: string; // YYYY-MM
  shortLabel: string; // Ex: Nov/26
  fullLabel: string; // Ex: Novembro 2026
  grossRevenue: number;
  netRevenue: number;
  baseContractRevenue: number;
  extraPhotosRevenue: number;
  extraOrdersCount: number;
  expensesTotal: number;
  netProfit: number;
}

export interface SerializedEventExpense {
  id: string;
  description: string;
  category: DashboardExpenseCategory;
  amount: number;
  incurredAt: string; // YYYY-MM-DD
  createdAt: string;
  contractId: string | null;
  contractTitle: string | null;
  clientName: string | null;
}

export interface ContractProfitabilitySummary {
  id: string;
  title: string;
  clientName: string;
  status: string;
  eventDate: string | null;
  totalAmount: number;
  paidAmount: number;
  expensesTotal: number;
  netProfit: number;
}

export interface DashboardRadarShootItem {
  id: string;
  title: string;
  clientName: string;
  eventDate: string; // YYYY-MM-DD
  eventLocation: string | null;
}

export interface DashboardRadarGalleryItem {
  id: string;
  title: string;
  clientName: string;
  selectionDeadline: string; // YYYY-MM-DD
  status: string;
}

export interface DashboardRadarPaymentItem {
  id: string;
  clientName: string;
  contractTitle: string;
  dueDate: string; // YYYY-MM-DD
  grossAmount: number;
  status: "PENDING" | "OVERDUE";
}

export interface DashboardRadarProposalItem {
  id: string;
  title: string;
  clientName: string;
  validUntil: string; // YYYY-MM-DD
  status: string;
}

export interface DashboardWeeklySummary {
  expiringProposalsCount: number;
  expiringGalleriesCount: number;
  dueOrOverduePaymentsCount: number;
  dueOrOverduePaymentsAmount: number;
  overduePaymentsCount: number;
}

export interface StudioDashboardAnalytics {
  referenceDateIso: string; // YYYY-MM-DD (America/Sao_Paulo)
  counts: {
    clientsCount: number;
    proposalsCount: number;
    activeContractsCount: number;
    galleriesCount: number;
    packagesCount: number;
    templatesCount: number;
    pendingMessagesFallbackCount: number;
    failedMessagesCount: number;
  };
  totals: {
    grossRevenue: number;
    netRevenue: number;
    extraPhotosRevenue: number;
    extraSharePercent: number;
    extraOrdersCount: number;
    averageExtraOrderTicket: number;
    totalExpenses: number;
    netProfit: number;
    monthlyGrossCurrent: number;
    monthlyExtraCurrent: number;
    monthlyExpensesCurrent: number;
  };
  conversion: {
    evaluatedCount: number;
    draftCount: number;
    acceptedCount: number;
    pendingCount: number;
    lostCount: number;
    conversionRatePercent: number;
    averageAcceptedTicket: number;
  };
  monthlySeries: DashboardMonthlyBucket[];
  expenses: SerializedEventExpense[];
  contracts: ContractProfitabilitySummary[];
  weeklyRadar: {
    upcomingShoots: DashboardRadarShootItem[];
    expiringGalleries: DashboardRadarGalleryItem[];
    dueOrOverduePayments: DashboardRadarPaymentItem[];
    expiringProposals: DashboardRadarProposalItem[];
  };
  weeklySummary: DashboardWeeklySummary;
  nextShoot: DashboardNextShoot | null;
  plannerItems: DashboardPlannerItem[];
  commercialBreakdown: {
    byMethod: Array<{ method: string; count: number; grossRevenue: number }>;
    byGateway: Array<{
      provider: string;
      count: number;
      grossRevenue: number;
      gatewayFeeTotal: number;
    }>;
    byGalleryMode: Array<{
      mode: string;
      galleriesCount: number;
      extraOrdersCount: number;
      extraRevenue: number;
    }>;
  };
}

export interface DashboardStudioContext {
  photographerId: string;
  name: string;
  studioName: string | null;
  planTier: string;
  storageUsedBytes: number;
  storageLimitBytes: number;
  activeGatewayStatus: string | null;
  evolutionConnected: boolean;
}
