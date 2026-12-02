import type { PlanTier, TenantAccountStatus } from "@prisma/client";

export interface SerializedSaasPlan {
  tier: PlanTier;
  displayName: string;
  tagline: string | null;
  monthlyPrice: number;
  defaultStorageGb: number;
  defaultPlatformFeePercent: number;
  maxMonthlyGalleries: number | null;
  features: string[];
  isFeatured: boolean;
  active: boolean;
  updatedAt: string;
}

export interface SerializedPlatformConfig {
  id: string;
  platformName: string;
  allowPublicSignups: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  defaultPlatformFeePercent: number;
  defaultStartStorageGb: number;
  supportEmail: string | null;
  supportWhatsapp: string | null;
  updatedAt: string;
}

export interface AdminMonthlyBucket {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  gmv: number;
  platformSplitRevenue: number;
  extraPhotosGmv: number;
  newTenantsCount: number;
}

export interface AdminPlanBreakdownItem {
  tier: PlanTier;
  displayName: string;
  monthlyPrice: number;
  activeCount: number;
  suspendedCount: number;
  mrrContribution: number;
  sharePercent: number;
}

export interface AdminOperationalAlert {
  id: string;
  severity: "warning" | "critical" | "info";
  title: string;
  description: string;
  href: string;
}

export interface AdminQueueSnapshot {
  redisReachable: boolean;
  imageQueueWaiting: number;
  imageQueueFailed: number;
  whatsappQueueWaiting: number;
  whatsappQueueFailed: number;
}

export interface SerializedAdminAuditLog {
  id: string;
  adminId: string | null;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  metadataJson: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface AdminOverviewData {
  kpis: {
    totalTenants: number;
    activeTenants: number;
    suspendedTenants: number;
    newTenantsLast30d: number;
    churnRatePercent: number;
    mrr: number;
    arr: number;
    arpu: number;
    gmvTotal: number;
    gmvCurrentMonth: number;
    platformSplitTotal: number;
    platformSplitCurrentMonth: number;
    gatewayFeesTotal: number;
    netToPhotographersTotal: number;
    extraPhotosGmvTotal: number;
    contractGmvTotal: number;
    storageUsedBytesTotal: number;
    storageLimitBytesTotal: number;
    storageUsagePercent: number;
    totalGalleriesCount: number;
    totalPhotosCount: number;
    totalClientsCount: number;
    totalContractsCount: number;
    asaasApprovedCount: number;
    whatsappConnectedCount: number;
    payoutsDoneTotal: number;
    payoutsPendingTotal: number;
    payoutsFailedCount: number;
  };
  planBreakdown: AdminPlanBreakdownItem[];
  monthlySeries: AdminMonthlyBucket[];
  alerts: AdminOperationalAlert[];
  infra: {
    databaseOnline: boolean;
    storageMode: "r2" | "local-r2";
    asaasMasterConfigured: boolean;
    asaasMasterWalletSet: boolean;
    asaasBaseUrl: string;
    evolutionConfigured: boolean;
    evolutionBaseUrl: string;
    resendConfigured: boolean;
    queues: AdminQueueSnapshot;
  };
  platformConfig: SerializedPlatformConfig;
  recentAuditLogs: SerializedAdminAuditLog[];
}

export interface SerializedAdminTenantRow {
  id: string;
  name: string;
  studioName: string | null;
  email: string;
  cpfCnpj: string;
  phone: string;
  planTier: PlanTier;
  accountStatus: TenantAccountStatus;
  suspendedReason: string | null;
  suspendedAt: string | null;
  customMonthlyPrice: number | null;
  effectiveMonthlyPrice: number;
  platformFeePercent: number;
  storageUsedBytes: number;
  storageLimitBytes: number;
  storageUsagePercent: number;
  asaasOnboardingStatus: string;
  asaasWalletMasked: string;
  evolutionConnected: boolean;
  evolutionInstanceName: string | null;
  clientsCount: number;
  proposalsCount: number;
  contractsCount: number;
  galleriesCount: number;
  photosCount: number;
  confirmedGmv: number;
  platformSplitGenerated: number;
  payoutsDoneTotal: number;
  createdAt: string;
}

export interface PlatformDefaultsSnapshot {
  plans: SerializedSaasPlan[];
  config: SerializedPlatformConfig;
}
