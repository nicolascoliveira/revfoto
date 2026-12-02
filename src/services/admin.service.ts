import { Queue } from "bullmq";
import { PlanTier, type Prisma, type TenantAccountStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
  getAsaasBaseUrl,
  getAsaasMasterWalletId,
  isAsaasMasterConfigured,
} from "@/lib/asaas";
import { maskSensitiveValue } from "@/lib/crypto";
import { getEvolutionBaseUrl, isEvolutionConfigured } from "@/lib/evolution";
import {
  createBullMqRedisConnection,
  IMAGE_PROCESSING_QUEUE_NAME,
} from "@/lib/queues";
import { getStorageMode } from "@/lib/r2";
import { isResendConfigured } from "@/lib/resend";
import { WHATSAPP_NOTIFICATIONS_QUEUE_NAME } from "@/lib/whatsapp-queue";

const BYTES_PER_GB = BigInt(1024) * BigInt(1024) * BigInt(1024);

const SHORT_MONTHS_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

const FULL_MONTHS_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getMonthKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function bytesToGbNumber(bytes: bigint | number): number {
  const num = typeof bytes === "bigint" ? Number(bytes) : bytes;
  return Math.round((num / (1024 * 1024 * 1024)) * 100) / 100;
}

export function gbToBytesBigInt(gb: number): bigint {
  return BigInt(Math.max(1, Math.round(gb))) * BYTES_PER_GB;
}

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

export interface PlatformDefaultsSnapshot {
  plans: SerializedSaasPlan[];
  config: SerializedPlatformConfig;
}

const PLATFORM_DEFAULTS_CACHE_TTL_MS = 60_000;
let cachedPlatformDefaults: {
  data: PlatformDefaultsSnapshot;
  expiresAt: number;
} | null = null;

export function invalidatePlatformDefaultsCache(): void {
  cachedPlatformDefaults = null;
}

export const DEFAULT_SAAS_PLANS: Array<{
  tier: PlanTier;
  displayName: string;
  tagline: string;
  monthlyPrice: string;
  defaultStorageGb: number;
  defaultPlatformFeePercent: string;
  maxMonthlyGalleries: number | null;
  featuresJson: string;
  isFeatured: boolean;
}> = [
  {
    tier: PlanTier.START,
    displayName: "Start",
    tagline:
      "Para fotógrafos independentes lucrarem com fotos extras sem comissão.",
    monthlyPrice: "29.90",
    defaultStorageGb: 30,
    defaultPlatformFeePercent: "0.00",
    maxMonthlyGalleries: null,
    featuresJson: JSON.stringify([
      "30 GB de Espaço Ativo (provas WebP Modo A fora da cota)",
      "0% de comissão do Enquadra nas vendas",
      "Galerias e contratos digitais SHA-256 ilimitados",
      "180 dias em alta resolução + Álbum WebP permanente",
      "Avisos por e-mail oficial + links WhatsApp 1-clique",
    ]),
    isFeatured: false,
  },
  {
    tier: PlanTier.PRO,
    displayName: "Pro",
    tagline:
      "O favorito de quem fatura com fotos extras e precisa de 1 ano em alta resolução.",
    monthlyPrice: "49.90",
    defaultStorageGb: 120,
    defaultPlatformFeePercent: "0.00",
    maxMonthlyGalleries: null,
    featuresJson: JSON.stringify([
      "120 GB de Espaço Ativo (provas WebP Modo A fora da cota)",
      "0% de comissão do Enquadra em contratos e fotos extras",
      "1 ano (365 dias) em alta resolução + Álbum WebP permanente",
      "Faixas progressivas de desconto e liberação pós-Pix",
      "Garantia de retorno em 60 dias ou dinheiro de volta",
    ]),
    isFeatured: true,
  },
  {
    tier: PlanTier.STUDIO,
    displayName: "Studio",
    tagline:
      "Para casamentos, eventos de alto volume e estúdios com equipe.",
    monthlyPrice: "89.90",
    defaultStorageGb: 350,
    defaultPlatformFeePercent: "0.00",
    maxMonthlyGalleries: null,
    featuresJson: JSON.stringify([
      "350 GB de Espaço Ativo (provas WebP Modo A fora da cota)",
      "0% de comissão do Enquadra + galerias ilimitadas",
      "2 anos (730 dias) em alta resolução + Álbum WebP permanente",
      "Gestão completa de despesas, equipe e múltiplos eventos",
      "Expansível com Cofre Permanente (+100 GB por R$ 19,90/mês)",
    ]),
    isFeatured: false,
  },
];

export const DEFAULT_PLATFORM_CONFIG = {
  id: "global",
  platformName: "Enquadra",
  allowPublicSignups: true,
  maintenanceMode: false,
  defaultPlatformFeePercent: "0.00",
  defaultStartStorageGb: 30,
  supportEmail: "suporte@enquadra.com.br",
} as const;

/**
 * Garante que os registros de Planos SaaS e Configuração Global existam no banco.
 * Usa cache em memória de 60s fora de ambiente Vitest para evitar consultas repetidas em navegação.
 */
export async function ensurePlatformDefaults(): Promise<PlatformDefaultsSnapshot> {
  if (
    !process.env.VITEST &&
    cachedPlatformDefaults &&
    Date.now() < cachedPlatformDefaults.expiresAt
  ) {
    return cachedPlatformDefaults.data;
  }

  const [existingPlans, existingConfig] = await Promise.all([
    db.saasPlanConfig.findMany(),
    db.platformConfig.findUnique({ where: { id: "global" } }),
  ]);

  const existingTiers = new Set(existingPlans.map((p) => p.tier));
  for (const plan of DEFAULT_SAAS_PLANS) {
    if (!existingTiers.has(plan.tier)) {
      await db.saasPlanConfig.upsert({
        where: { tier: plan.tier },
        update: {},
        create: plan,
      });
    }
  }

  if (!existingConfig) {
    await db.platformConfig.upsert({
      where: { id: "global" },
      update: {},
      create: { ...DEFAULT_PLATFORM_CONFIG },
    });
  }

  const [plans, config] = await Promise.all([
    db.saasPlanConfig.findMany({ orderBy: { monthlyPrice: "asc" } }),
    db.platformConfig.findUniqueOrThrow({ where: { id: "global" } }),
  ]);

  const snapshot: PlatformDefaultsSnapshot = {
    plans: plans.map((p) => {
      let features: string[] = [];
      try {
        const parsed = JSON.parse(p.featuresJson);
        if (Array.isArray(parsed)) {
          features = parsed.filter((item): item is string => typeof item === "string");
        }
      } catch {
        features = [];
      }
      return {
        tier: p.tier,
        displayName: p.displayName,
        tagline: p.tagline,
        monthlyPrice: Number(p.monthlyPrice),
        defaultStorageGb: p.defaultStorageGb,
        defaultPlatformFeePercent: Number(p.defaultPlatformFeePercent),
        maxMonthlyGalleries: p.maxMonthlyGalleries,
        features,
        isFeatured: p.isFeatured,
        active: p.active,
        updatedAt: p.updatedAt.toISOString(),
      };
    }),
    config: {
      id: config.id,
      platformName: config.platformName,
      allowPublicSignups: config.allowPublicSignups,
      maintenanceMode: config.maintenanceMode,
      maintenanceMessage: config.maintenanceMessage,
      defaultPlatformFeePercent: Number(config.defaultPlatformFeePercent),
      defaultStartStorageGb: config.defaultStartStorageGb,
      supportEmail: config.supportEmail,
      supportWhatsapp: config.supportWhatsapp,
      updatedAt: config.updatedAt.toISOString(),
    },
  };

  if (!process.env.VITEST) {
    cachedPlatformDefaults = {
      data: snapshot,
      expiresAt: Date.now() + PLATFORM_DEFAULTS_CACHE_TTL_MS,
    };
  }

  return snapshot;
}

export async function recordAdminAuditLog(params: {
  adminId?: string | null;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  try {
    await db.adminAuditLog.create({
      data: {
        adminId: params.adminId ?? null,
        adminEmail: params.adminEmail,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId ?? null,
        summary: params.summary,
        metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
      },
    });
  } catch (err) {
    console.error("[AdminAuditLog] Falha ao gravar auditoria:", err);
  }
}

async function probeBullMqQueuesSafe(): Promise<AdminQueueSnapshot> {
  const empty: AdminQueueSnapshot = {
    redisReachable: false,
    imageQueueWaiting: 0,
    imageQueueFailed: 0,
    whatsappQueueWaiting: 0,
    whatsappQueueFailed: 0,
  };

  let connection: ReturnType<typeof createBullMqRedisConnection> | null = null;
  try {
    connection = createBullMqRedisConnection();
    const imgQ = new Queue(IMAGE_PROCESSING_QUEUE_NAME, { connection });
    const waQ = new Queue(WHATSAPP_NOTIFICATIONS_QUEUE_NAME, { connection });

    const countsPromise = Promise.all([
      imgQ.getJobCounts("waiting", "active", "delayed", "failed"),
      waQ.getJobCounts("waiting", "active", "delayed", "failed"),
    ]);

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Redis timeout")), 1200)
    );

    const [imgCounts, waCounts] = await Promise.race([
      countsPromise,
      timeoutPromise,
    ]);

    await Promise.allSettled([imgQ.close(), waQ.close()]);
    return {
      redisReachable: true,
      imageQueueWaiting:
        (imgCounts.waiting ?? 0) +
        (imgCounts.active ?? 0) +
        (imgCounts.delayed ?? 0),
      imageQueueFailed: imgCounts.failed ?? 0,
      whatsappQueueWaiting:
        (waCounts.waiting ?? 0) +
        (waCounts.active ?? 0) +
        (waCounts.delayed ?? 0),
      whatsappQueueFailed: waCounts.failed ?? 0,
    };
  } catch {
    return empty;
  } finally {
    if (connection) {
      connection.disconnect();
    }
  }
}

/**
 * Torre de Comando Global SaaS (/admin): MRR, Churn, GMV, Split, Storage R2, Infra e Alertas.
 */
export async function getAdminOverviewData(): Promise<AdminOverviewData> {
  const [{ plans, config }, photographers, confirmedPayments, payouts, totalsCount, failedLogs, recentAudit, queues] =
    await Promise.all([
      ensurePlatformDefaults(),
      db.photographer.findMany({
        select: {
          id: true,
          name: true,
          studioName: true,
          planTier: true,
          accountStatus: true,
          suspendedAt: true,
          customMonthlyPrice: true,
          storageUsedBytes: true,
          storageLimitBytes: true,
          asaasOnboardingStatus: true,
          evolutionConnected: true,
          createdAt: true,
        },
      }),
      db.paymentTransaction.findMany({
        where: { status: { in: ["CONFIRMED", "RECEIVED"] } },
        select: {
          origin: true,
          grossAmount: true,
          platformSplitFee: true,
          gatewayFee: true,
          netPhotographerAmount: true,
          paidAt: true,
          createdAt: true,
        },
      }),
      db.payoutRequest.findMany({
        select: {
          id: true,
          status: true,
          amount: true,
          photographerId: true,
          requestedAt: true,
        },
      }),
      Promise.all([
        db.gallery.count(),
        db.galleryPhoto.count(),
        db.client.count(),
        db.contract.count(),
      ]),
      db.messageLog.count({ where: { status: "FAILED" } }),
      db.adminAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 12,
      }),
      probeBullMqQueuesSafe(),
    ]);

  const planPriceMap = new Map<PlanTier, number>(
    plans.map((p) => [p.tier, p.monthlyPrice])
  );
  const planNameMap = new Map<PlanTier, string>(
    plans.map((p) => [p.tier, p.displayName])
  );

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const currentMonthKey = getMonthKey(now);

  let activeTenants = 0;
  let suspendedTenants = 0;
  let newTenantsLast30d = 0;
  let suspendedLast30d = 0;
  let mrr = 0;
  let storageUsedBytesTotal = 0;
  let storageLimitBytesTotal = 0;
  let asaasApprovedCount = 0;
  let whatsappConnectedCount = 0;

  const planBuckets: Record<
    PlanTier,
    { activeCount: number; suspendedCount: number; mrrContribution: number }
  > = {
    START: { activeCount: 0, suspendedCount: 0, mrrContribution: 0 },
    PRO: { activeCount: 0, suspendedCount: 0, mrrContribution: 0 },
    STUDIO: { activeCount: 0, suspendedCount: 0, mrrContribution: 0 },
  };

  const alerts: AdminOperationalAlert[] = [];

  for (const t of photographers) {
    const used = Number(t.storageUsedBytes);
    const limit = Number(t.storageLimitBytes);
    storageUsedBytesTotal += used;
    storageLimitBytesTotal += limit;

    if (t.createdAt >= thirtyDaysAgo) {
      newTenantsLast30d += 1;
    }
    if (t.asaasOnboardingStatus === "APPROVED") {
      asaasApprovedCount += 1;
    }
    if (t.evolutionConnected) {
      whatsappConnectedCount += 1;
    }

    const monthlyPrice =
      t.customMonthlyPrice !== null
        ? Number(t.customMonthlyPrice)
        : planPriceMap.get(t.planTier) ?? 0;

    if (t.accountStatus === "ACTIVE") {
      activeTenants += 1;
      mrr += monthlyPrice;
      planBuckets[t.planTier].activeCount += 1;
      planBuckets[t.planTier].mrrContribution += monthlyPrice;
    } else {
      suspendedTenants += 1;
      planBuckets[t.planTier].suspendedCount += 1;
      if (t.suspendedAt && t.suspendedAt >= thirtyDaysAgo) {
        suspendedLast30d += 1;
      }
    }

    if (limit > 0 && used / limit >= 0.85) {
      const pct = Math.round((used / limit) * 100);
      alerts.push({
        id: `r2-${t.id}`,
        severity: pct >= 95 ? "critical" : "warning",
        title: `Cota R2 crítica: ${t.studioName || t.name}`,
        description: `${pct}% do espaço contratado em uso (${bytesToGbNumber(used)} GB de ${bytesToGbNumber(limit)} GB).`,
        href: `/admin/tenants/${t.id}`,
      });
    }

    if (t.asaasOnboardingStatus === "REJECTED") {
      alerts.push({
        id: `asaas-${t.id}`,
        severity: "critical",
        title: `Subconta Asaas rejeitada: ${t.studioName || t.name}`,
        description: "Necessita revisão de KYC/documento para voltar a processar splits.",
        href: `/admin/tenants/${t.id}`,
      });
    }
  }

  mrr = roundCurrency(mrr);
  const arr = roundCurrency(mrr * 12);
  const arpu = activeTenants > 0 ? roundCurrency(mrr / activeTenants) : 0;

  // Churn calculado pela base inicial do ciclo (ativos + suspensos recentemente ou histórico total)
  const churnBase = activeTenants + suspendedLast30d;
  const churnRatePercent =
    churnBase > 0 && suspendedLast30d > 0
      ? roundCurrency((suspendedLast30d / churnBase) * 100)
      : photographers.length > 0 && suspendedTenants > 0
        ? roundCurrency((suspendedTenants / photographers.length) * 100)
        : 0;

  // Série dos últimos 6 meses
  const monthSeriesMap = new Map<string, AdminMonthlyBucket>();
  const monthlySeries: AdminMonthlyBucket[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = getMonthKey(d);
    const monthIndex = d.getMonth();
    const bucket: AdminMonthlyBucket = {
      monthKey: key,
      shortLabel: SHORT_MONTHS_PT[monthIndex] ?? "Mês",
      fullLabel: `${FULL_MONTHS_PT[monthIndex] ?? "Mês"} ${d.getFullYear()}`,
      gmv: 0,
      platformSplitRevenue: 0,
      extraPhotosGmv: 0,
      newTenantsCount: 0,
    };
    monthSeriesMap.set(key, bucket);
    monthlySeries.push(bucket);
  }

  for (const t of photographers) {
    const b = monthSeriesMap.get(getMonthKey(t.createdAt));
    if (b) b.newTenantsCount += 1;
  }

  let gmvTotal = 0;
  let gmvCurrentMonth = 0;
  let platformSplitTotal = 0;
  let platformSplitCurrentMonth = 0;
  let gatewayFeesTotal = 0;
  let netToPhotographersTotal = 0;
  let extraPhotosGmvTotal = 0;
  let contractGmvTotal = 0;

  for (const tx of confirmedPayments) {
    const gross = Number(tx.grossAmount);
    const split = Number(tx.platformSplitFee);
    const gw = Number(tx.gatewayFee);
    const net = Number(tx.netPhotographerAmount);

    gmvTotal += gross;
    platformSplitTotal += split;
    gatewayFeesTotal += gw;
    netToPhotographersTotal += net;

    if (tx.origin === "EXTRA_PHOTOS_ORDER") {
      extraPhotosGmvTotal += gross;
    } else {
      contractGmvTotal += gross;
    }

    const refDate = tx.paidAt ?? tx.createdAt;
    const key = getMonthKey(refDate);
    if (key === currentMonthKey) {
      gmvCurrentMonth += gross;
      platformSplitCurrentMonth += split;
    }
    const bucket = monthSeriesMap.get(key);
    if (bucket) {
      bucket.gmv = roundCurrency(bucket.gmv + gross);
      bucket.platformSplitRevenue = roundCurrency(
        bucket.platformSplitRevenue + split
      );
      if (tx.origin === "EXTRA_PHOTOS_ORDER") {
        bucket.extraPhotosGmv = roundCurrency(bucket.extraPhotosGmv + gross);
      }
    }
  }

  let payoutsDoneTotal = 0;
  let payoutsPendingTotal = 0;
  let payoutsFailedCount = 0;
  for (const p of payouts) {
    const amt = Number(p.amount);
    if (p.status === "DONE") payoutsDoneTotal += amt;
    if (p.status === "PENDING" || p.status === "PROCESSING") {
      payoutsPendingTotal += amt;
    }
    if (p.status === "FAILED") payoutsFailedCount += 1;
  }

  if (payoutsFailedCount > 0) {
    alerts.push({
      id: "payouts-failed",
      severity: "critical",
      title: `${payoutsFailedCount} solicitação(ões) de saque Pix com falha`,
      description: "Verifique na Torre Financeira para reprocessar ou notificar o estúdio.",
      href: "/admin/finance",
    });
  }

  if (failedLogs > 0) {
    alerts.push({
      id: "messaging-failed",
      severity: "warning",
      title: `${failedLogs} falha(s) registrada(s) na fila de disparos`,
      description: "Confira o log consolidado WhatsApp Evolution + Resend E-mail.",
      href: "/admin/infrastructure",
    });
  }

  if (suspendedTenants > 0) {
    alerts.push({
      id: "tenants-suspended",
      severity: "info",
      title: `${suspendedTenants} estúdio(s) com conta suspensa`,
      description: "Acesso bloqueado no painel e histórico preservado no banco.",
      href: "/admin/tenants",
    });
  }

  const planBreakdown: AdminPlanBreakdownItem[] = (
    [PlanTier.START, PlanTier.PRO, PlanTier.STUDIO] as const
  ).map((tier) => {
    const bucket = planBuckets[tier];
    const mrrContrib = roundCurrency(bucket.mrrContribution);
    return {
      tier,
      displayName: planNameMap.get(tier) ?? tier,
      monthlyPrice: planPriceMap.get(tier) ?? 0,
      activeCount: bucket.activeCount,
      suspendedCount: bucket.suspendedCount,
      mrrContribution: mrrContrib,
      sharePercent: mrr > 0 ? roundCurrency((mrrContrib / mrr) * 100) : 0,
    };
  });

  const storageUsagePercent =
    storageLimitBytesTotal > 0
      ? roundCurrency((storageUsedBytesTotal / storageLimitBytesTotal) * 100)
      : 0;

  return {
    kpis: {
      totalTenants: photographers.length,
      activeTenants,
      suspendedTenants,
      newTenantsLast30d,
      churnRatePercent,
      mrr,
      arr,
      arpu,
      gmvTotal: roundCurrency(gmvTotal),
      gmvCurrentMonth: roundCurrency(gmvCurrentMonth),
      platformSplitTotal: roundCurrency(platformSplitTotal),
      platformSplitCurrentMonth: roundCurrency(platformSplitCurrentMonth),
      gatewayFeesTotal: roundCurrency(gatewayFeesTotal),
      netToPhotographersTotal: roundCurrency(netToPhotographersTotal),
      extraPhotosGmvTotal: roundCurrency(extraPhotosGmvTotal),
      contractGmvTotal: roundCurrency(contractGmvTotal),
      storageUsedBytesTotal,
      storageLimitBytesTotal,
      storageUsagePercent,
      totalGalleriesCount: totalsCount[0],
      totalPhotosCount: totalsCount[1],
      totalClientsCount: totalsCount[2],
      totalContractsCount: totalsCount[3],
      asaasApprovedCount,
      whatsappConnectedCount,
      payoutsDoneTotal: roundCurrency(payoutsDoneTotal),
      payoutsPendingTotal: roundCurrency(payoutsPendingTotal),
      payoutsFailedCount,
    },
    planBreakdown,
    monthlySeries,
    alerts: alerts.slice(0, 8),
    infra: {
      databaseOnline: true,
      storageMode: getStorageMode(),
      asaasMasterConfigured: isAsaasMasterConfigured(),
      asaasMasterWalletSet: Boolean(getAsaasMasterWalletId()),
      asaasBaseUrl: getAsaasBaseUrl(),
      evolutionConfigured: isEvolutionConfigured(),
      evolutionBaseUrl: getEvolutionBaseUrl(),
      resendConfigured: isResendConfigured(),
      queues,
    },
    platformConfig: config,
    recentAuditLogs: recentAudit.map((l) => ({
      id: l.id,
      adminId: l.adminId,
      adminEmail: l.adminEmail,
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      summary: l.summary,
      metadataJson: l.metadataJson,
      ipAddress: l.ipAddress,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}

/**
 * Listagem consolidada de todos os Estúdios/Tenants com filtros avançados.
 */
export async function listAdminTenants(filters?: {
  search?: string;
  planTier?: string;
  accountStatus?: string;
  asaasStatus?: string;
}): Promise<{
  tenants: SerializedAdminTenantRow[];
  plans: SerializedSaasPlan[];
}> {
  const { plans } = await ensurePlatformDefaults();
  const planPriceMap = new Map(plans.map((p) => [p.tier, p.monthlyPrice]));

  const where: Prisma.PhotographerWhereInput = {};
  if (
    filters?.planTier &&
    (filters.planTier === "START" ||
      filters.planTier === "PRO" ||
      filters.planTier === "STUDIO")
  ) {
    where.planTier = filters.planTier;
  }
  if (
    filters?.accountStatus &&
    (filters.accountStatus === "ACTIVE" ||
      filters.accountStatus === "SUSPENDED")
  ) {
    where.accountStatus = filters.accountStatus;
  }
  if (filters?.asaasStatus && filters.asaasStatus !== "ALL") {
    where.asaasOnboardingStatus = filters.asaasStatus;
  }
  const q = filters?.search?.trim();
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { studioName: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { cpfCnpj: { contains: q, mode: "insensitive" } },
    ];
  }

  const [rows, paymentGroups, payoutGroups, galleryStats] = await Promise.all([
    db.photographer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        studioName: true,
        email: true,
        cpfCnpj: true,
        phone: true,
        planTier: true,
        accountStatus: true,
        suspendedReason: true,
        suspendedAt: true,
        customMonthlyPrice: true,
        platformFeePercent: true,
        storageUsedBytes: true,
        storageLimitBytes: true,
        asaasOnboardingStatus: true,
        asaasWalletId: true,
        evolutionConnected: true,
        evolutionInstanceName: true,
        createdAt: true,
        _count: {
          select: {
            clients: true,
            proposals: true,
            contracts: true,
            galleries: true,
          },
        },
      },
    }),
    db.paymentTransaction.groupBy({
      by: ["photographerId"],
      where: { status: { in: ["CONFIRMED", "RECEIVED"] } },
      _sum: { grossAmount: true, platformSplitFee: true },
    }),
    db.payoutRequest.groupBy({
      by: ["photographerId"],
      where: { status: "DONE" },
      _sum: { amount: true },
    }),
    db.gallery.findMany({
      select: {
        photographerId: true,
        _count: { select: { photos: true } },
      },
    }),
  ]);

  const payMap = new Map(
    paymentGroups.map((g) => [
      g.photographerId,
      {
        gmv: Number(g._sum.grossAmount ?? 0),
        split: Number(g._sum.platformSplitFee ?? 0),
      },
    ])
  );
  const payoutMap = new Map(
    payoutGroups.map((p) => [p.photographerId, Number(p._sum.amount ?? 0)])
  );
  const photosCountMap = new Map<string, number>();
  for (const g of galleryStats) {
    photosCountMap.set(
      g.photographerId,
      (photosCountMap.get(g.photographerId) ?? 0) + g._count.photos
    );
  }

  const tenants: SerializedAdminTenantRow[] = rows.map((t) => {
    const used = Number(t.storageUsedBytes);
    const limit = Number(t.storageLimitBytes);
    const planPrice = planPriceMap.get(t.planTier) ?? 0;
    const customPrice =
      t.customMonthlyPrice !== null ? Number(t.customMonthlyPrice) : null;
    const payStats = payMap.get(t.id);

    return {
      id: t.id,
      name: t.name,
      studioName: t.studioName,
      email: t.email,
      cpfCnpj: t.cpfCnpj,
      phone: t.phone,
      planTier: t.planTier,
      accountStatus: t.accountStatus,
      suspendedReason: t.suspendedReason,
      suspendedAt: t.suspendedAt ? t.suspendedAt.toISOString() : null,
      customMonthlyPrice: customPrice,
      effectiveMonthlyPrice: customPrice ?? planPrice,
      platformFeePercent: Number(t.platformFeePercent),
      storageUsedBytes: used,
      storageLimitBytes: limit,
      storageUsagePercent: limit > 0 ? roundCurrency((used / limit) * 100) : 0,
      asaasOnboardingStatus: t.asaasOnboardingStatus,
      asaasWalletMasked: maskSensitiveValue(t.asaasWalletId),
      evolutionConnected: t.evolutionConnected,
      evolutionInstanceName: t.evolutionInstanceName,
      clientsCount: t._count.clients,
      proposalsCount: t._count.proposals,
      contractsCount: t._count.contracts,
      galleriesCount: t._count.galleries,
      photosCount: photosCountMap.get(t.id) ?? 0,
      confirmedGmv: roundCurrency(payStats?.gmv ?? 0),
      platformSplitGenerated: roundCurrency(payStats?.split ?? 0),
      payoutsDoneTotal: roundCurrency(payoutMap.get(t.id) ?? 0),
      createdAt: t.createdAt.toISOString(),
    };
  });

  return { tenants, plans };
}

/**
 * Raio-X 360° de um Estúdio específico (/admin/tenants/[id]).
 */
export async function getAdminTenantDetail(photographerId: string) {
  const { plans } = await ensurePlatformDefaults();

  const photographer = await db.photographer.findUnique({
    where: { id: photographerId },
    select: {
      id: true,
      name: true,
      studioName: true,
      email: true,
      cpfCnpj: true,
      phone: true,
      planTier: true,
      accountStatus: true,
      suspendedReason: true,
      suspendedAt: true,
      adminNotes: true,
      customMonthlyPrice: true,
      platformFeePercent: true,
      storageUsedBytes: true,
      storageLimitBytes: true,
      asaasAccountId: true,
      asaasWalletId: true,
      asaasOnboardingStatus: true,
      pixKeyType: true,
      pixKey: true,
      evolutionInstanceName: true,
      evolutionConnected: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: {
          clients: true,
          proposals: true,
          contracts: true,
          galleries: true,
          expenses: true,
        },
      },
    },
  });

  if (!photographer) {
    return null;
  }

  const [galleries, contracts, payments, payouts, messageLogs, auditLogs] =
    await Promise.all([
      db.gallery.findMany({
        where: { photographerId },
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          title: true,
          mode: true,
          status: true,
          includedPhotosLimit: true,
          extraSelectedCount: true,
          extraPhotosTotalAmount: true,
          createdAt: true,
          client: { select: { name: true } },
          photos: { select: { fileSizeBytes: true } },
        },
      }),
      db.contract.findMany({
        where: { photographerId },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          signedAt: true,
          createdAt: true,
          proposal: { select: { title: true } },
          client: { select: { name: true } },
        },
      }),
      db.paymentTransaction.findMany({
        where: { photographerId },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          origin: true,
          method: true,
          status: true,
          grossAmount: true,
          platformSplitFee: true,
          gatewayFee: true,
          netPhotographerAmount: true,
          dueDate: true,
          paidAt: true,
          createdAt: true,
        },
      }),
      db.payoutRequest.findMany({
        where: { photographerId },
        orderBy: { requestedAt: "desc" },
        take: 20,
        select: {
          id: true,
          amount: true,
          status: true,
          destinationPixKey: true,
          failureReason: true,
          requestedAt: true,
          completedAt: true,
        },
      }),
      db.messageLog.findMany({
        where: { photographerId },
        orderBy: { sentAt: "desc" },
        take: 25,
      }),
      db.adminAuditLog.findMany({
        where: { targetId: photographerId },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
    ]);

  let confirmedGmv = 0;
  let totalSplitRevenue = 0;
  let extraPhotosRevenue = 0;
  for (const tx of payments) {
    if (tx.status === "CONFIRMED" || tx.status === "RECEIVED") {
      confirmedGmv += Number(tx.grossAmount);
      totalSplitRevenue += Number(tx.platformSplitFee);
      if (tx.origin === "EXTRA_PHOTOS_ORDER") {
        extraPhotosRevenue += Number(tx.grossAmount);
      }
    }
  }

  let realPhotosBytes = BigInt(0);
  let realPhotosCount = 0;
  const serializedGalleries = galleries.map((g) => {
    let gBytes = BigInt(0);
    for (const p of g.photos) {
      gBytes += p.fileSizeBytes;
    }
    realPhotosBytes += gBytes;
    realPhotosCount += g.photos.length;

    return {
      id: g.id,
      title: g.title,
      clientName: g.client.name,
      mode: g.mode,
      status: g.status,
      photosCount: g.photos.length,
      storageBytes: Number(gBytes),
      extraSelectedCount: g.extraSelectedCount,
      extraPhotosTotalAmount: Number(g.extraPhotosTotalAmount),
      createdAt: g.createdAt.toISOString(),
    };
  });

  const planConfig = plans.find((p) => p.tier === photographer.planTier);
  const effectiveMonthlyPrice =
    photographer.customMonthlyPrice !== null
      ? Number(photographer.customMonthlyPrice)
      : planConfig?.monthlyPrice ?? 0;

  return {
    plans,
    tenant: {
      id: photographer.id,
      name: photographer.name,
      studioName: photographer.studioName,
      email: photographer.email,
      cpfCnpj: photographer.cpfCnpj,
      phone: photographer.phone,
      planTier: photographer.planTier,
      accountStatus: photographer.accountStatus,
      suspendedReason: photographer.suspendedReason,
      suspendedAt: photographer.suspendedAt
        ? photographer.suspendedAt.toISOString()
        : null,
      adminNotes: photographer.adminNotes,
      customMonthlyPrice:
        photographer.customMonthlyPrice !== null
          ? Number(photographer.customMonthlyPrice)
          : null,
      effectiveMonthlyPrice,
      platformFeePercent: Number(photographer.platformFeePercent),
      storageUsedBytes: Number(photographer.storageUsedBytes),
      storageLimitBytes: Number(photographer.storageLimitBytes),
      realCalculatedStorageBytes: Number(realPhotosBytes),
      asaasOnboardingStatus: photographer.asaasOnboardingStatus,
      asaasAccountIdMasked: maskSensitiveValue(photographer.asaasAccountId),
      asaasWalletIdMasked: maskSensitiveValue(photographer.asaasWalletId),
      pixKeyType: photographer.pixKeyType,
      pixKeyMasked: maskSensitiveValue(photographer.pixKey),
      evolutionInstanceName: photographer.evolutionInstanceName,
      evolutionConnected: photographer.evolutionConnected,
      createdAt: photographer.createdAt.toISOString(),
      updatedAt: photographer.updatedAt.toISOString(),
      counts: {
        ...photographer._count,
        photos: realPhotosCount,
      },
      financials: {
        confirmedGmv: roundCurrency(confirmedGmv),
        totalSplitRevenue: roundCurrency(totalSplitRevenue),
        extraPhotosRevenue: roundCurrency(extraPhotosRevenue),
      },
    },
    galleries: serializedGalleries,
    contracts: contracts.map((c) => ({
      id: c.id,
      title: c.proposal.title,
      clientName: c.client.name,
      status: c.status,
      totalAmount: Number(c.totalAmount),
      paidAmount: Number(c.paidAmount),
      signedAt: c.signedAt ? c.signedAt.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
    })),
    payments: payments.map((p) => ({
      id: p.id,
      origin: p.origin,
      method: p.method,
      status: p.status,
      grossAmount: Number(p.grossAmount),
      platformSplitFee: Number(p.platformSplitFee),
      gatewayFee: Number(p.gatewayFee),
      netPhotographerAmount: Number(p.netPhotographerAmount),
      dueDate: p.dueDate.toISOString(),
      paidAt: p.paidAt ? p.paidAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
    })),
    payouts: payouts.map((p) => ({
      id: p.id,
      amount: Number(p.amount),
      status: p.status,
      destinationPixKeyMasked: maskSensitiveValue(p.destinationPixKey),
      failureReason: p.failureReason,
      requestedAt: p.requestedAt.toISOString(),
      completedAt: p.completedAt ? p.completedAt.toISOString() : null,
    })),
    messageLogs: messageLogs.map((m) => ({
      id: m.id,
      channel: m.channel,
      triggerEvent: m.triggerEvent,
      status: m.status,
      recipientPhone: m.recipientPhone,
      recipientEmail: m.recipientEmail,
      contentSent: m.contentSent,
      errorMessage: m.errorMessage,
      sentAt: m.sentAt.toISOString(),
    })),
    auditLogs: auditLogs.map((l) => ({
      id: l.id,
      adminId: l.adminId,
      adminEmail: l.adminEmail,
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      summary: l.summary,
      metadataJson: l.metadataJson,
      ipAddress: l.ipAddress,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}

/**
 * Torre Financeira Global: Splits Asaas, Ledger de Transações e Saques.
 */
export async function getAdminFinanceData() {
  const [transactions, payouts] = await Promise.all([
    db.paymentTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 250,
      select: {
        id: true,
        origin: true,
        method: true,
        status: true,
        grossAmount: true,
        platformSplitFee: true,
        gatewayFee: true,
        netPhotographerAmount: true,
        dueDate: true,
        paidAt: true,
        asaasPaymentId: true,
        createdAt: true,
        photographer: {
          select: { id: true, name: true, studioName: true, platformFeePercent: true },
        },
        contract: {
          select: {
            proposal: { select: { title: true } },
            client: { select: { name: true } },
          },
        },
        extraPhotoOrder: {
          select: {
            extraPhotosCount: true,
            gallery: {
              select: { title: true, client: { select: { name: true } } },
            },
          },
        },
      },
    }),
    db.payoutRequest.findMany({
      orderBy: { requestedAt: "desc" },
      take: 150,
      select: {
        id: true,
        amount: true,
        status: true,
        asaasTransferId: true,
        destinationPixKey: true,
        failureReason: true,
        requestedAt: true,
        completedAt: true,
        photographer: {
          select: { id: true, name: true, studioName: true, email: true },
        },
      },
    }),
  ]);

  let grossConfirmed = 0;
  let platformSplitConfirmed = 0;
  let gatewayFeesConfirmed = 0;
  let netPhotographersConfirmed = 0;
  let pendingVolume = 0;
  let overdueVolume = 0;
  let extraOrdersSplit = 0;
  let contractsSplit = 0;

  for (const tx of transactions) {
    const g = Number(tx.grossAmount);
    const sp = Number(tx.platformSplitFee);
    const gw = Number(tx.gatewayFee);
    const net = Number(tx.netPhotographerAmount);

    if (tx.status === "CONFIRMED" || tx.status === "RECEIVED") {
      grossConfirmed += g;
      platformSplitConfirmed += sp;
      gatewayFeesConfirmed += gw;
      netPhotographersConfirmed += net;
      if (tx.origin === "EXTRA_PHOTOS_ORDER") {
        extraOrdersSplit += sp;
      } else {
        contractsSplit += sp;
      }
    } else if (tx.status === "PENDING") {
      pendingVolume += g;
    } else if (tx.status === "OVERDUE") {
      overdueVolume += g;
    }
  }

  return {
    summary: {
      grossConfirmed: roundCurrency(grossConfirmed),
      platformSplitConfirmed: roundCurrency(platformSplitConfirmed),
      gatewayFeesConfirmed: roundCurrency(gatewayFeesConfirmed),
      netPhotographersConfirmed: roundCurrency(netPhotographersConfirmed),
      pendingVolume: roundCurrency(pendingVolume),
      overdueVolume: roundCurrency(overdueVolume),
      extraOrdersSplit: roundCurrency(extraOrdersSplit),
      contractsSplit: roundCurrency(contractsSplit),
    },
    transactions: transactions.map((tx) => ({
      id: tx.id,
      photographerId: tx.photographer.id,
      studioDisplay: tx.photographer.studioName || tx.photographer.name,
      currentStudioFeePercent: Number(tx.photographer.platformFeePercent),
      origin: tx.origin,
      method: tx.method,
      status: tx.status,
      grossAmount: Number(tx.grossAmount),
      platformSplitFee: Number(tx.platformSplitFee),
      gatewayFee: Number(tx.gatewayFee),
      netPhotographerAmount: Number(tx.netPhotographerAmount),
      asaasPaymentId: tx.asaasPaymentId,
      contextLabel:
        tx.contract?.proposal.title ||
        (tx.extraPhotoOrder
          ? `${tx.extraPhotoOrder.gallery.title} (${tx.extraPhotoOrder.extraPhotosCount} extras)`
          : "Cobrança"),
      clientName:
        tx.contract?.client.name ||
        tx.extraPhotoOrder?.gallery.client.name ||
        "—",
      dueDate: tx.dueDate.toISOString(),
      paidAt: tx.paidAt ? tx.paidAt.toISOString() : null,
      createdAt: tx.createdAt.toISOString(),
    })),
    payouts: payouts.map((p) => ({
      id: p.id,
      photographerId: p.photographer.id,
      studioDisplay: p.photographer.studioName || p.photographer.name,
      email: p.photographer.email,
      amount: Number(p.amount),
      status: p.status,
      asaasTransferId: p.asaasTransferId,
      destinationPixKeyMasked: maskSensitiveValue(p.destinationPixKey),
      failureReason: p.failureReason,
      requestedAt: p.requestedAt.toISOString(),
      completedAt: p.completedAt ? p.completedAt.toISOString() : null,
    })),
  };
}

/**
 * Infraestrutura R2, Galerias & Monitor Global de Mensageria Evolution/Resend.
 */
export async function getAdminInfrastructureAndMessagingData() {
  const [photographers, topGalleriesRaw, messageLogs, queues, recentWebhooks] =
    await Promise.all([
      db.photographer.findMany({
        orderBy: { storageUsedBytes: "desc" },
        select: {
          id: true,
          name: true,
          studioName: true,
          planTier: true,
          storageUsedBytes: true,
          storageLimitBytes: true,
          evolutionInstanceName: true,
          evolutionConnected: true,
          _count: { select: { galleries: true, messageLogs: true } },
        },
      }),
      db.gallery.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        select: {
          id: true,
          title: true,
          mode: true,
          status: true,
          createdAt: true,
          photographer: {
            select: { id: true, name: true, studioName: true },
          },
          photos: {
            select: { fileSizeBytes: true },
          },
        },
      }),
      db.messageLog.findMany({
        orderBy: { sentAt: "desc" },
        take: 160,
        include: {
          photographer: { select: { id: true, name: true, studioName: true } },
        },
      }),
      probeBullMqQueuesSafe(),
      db.processedWebhookEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        select: {
          id: true,
          eventKey: true,
          provider: true,
          externalId: true,
          eventType: true,
          status: true,
          attempts: true,
          lastError: true,
          processedAt: true,
          createdAt: true,
        },
      }),
    ]);

  let whatsappDelivered = 0;
  let emailDelivered = 0;
  let failedMessages = 0;

  for (const log of messageLogs) {
    if (log.status === "FAILED") {
      failedMessages += 1;
    } else if (log.status === "DELIVERED" || log.status === "SENT") {
      if (log.channel === "WHATSAPP_EVOLUTION") whatsappDelivered += 1;
      else emailDelivered += 1;
    }
  }

  const galleriesWithSize = topGalleriesRaw
    .map((g) => {
      let bytes = BigInt(0);
      for (const p of g.photos) bytes += p.fileSizeBytes;
      return {
        id: g.id,
        title: g.title,
        photographerId: g.photographer.id,
        studioDisplay: g.photographer.studioName || g.photographer.name,
        mode: g.mode,
        status: g.status,
        photosCount: g.photos.length,
        totalBytes: Number(bytes),
        createdAt: g.createdAt.toISOString(),
      };
    })
    .sort((a, b) => b.totalBytes - a.totalBytes)
    .slice(0, 20);

  return {
    storageMode: getStorageMode(),
    queues,
    tenantStorageRanking: photographers.map((t) => {
      const used = Number(t.storageUsedBytes);
      const limit = Number(t.storageLimitBytes);
      return {
        id: t.id,
        studioDisplay: t.studioName || t.name,
        planTier: t.planTier,
        storageUsedBytes: used,
        storageLimitBytes: limit,
        usagePercent: limit > 0 ? roundCurrency((used / limit) * 100) : 0,
        galleriesCount: t._count.galleries,
        evolutionInstanceName: t.evolutionInstanceName,
        evolutionConnected: t.evolutionConnected,
        messagesCount: t._count.messageLogs,
      };
    }),
    topGalleries: galleriesWithSize,
    messagingStats: {
      totalSampled: messageLogs.length,
      whatsappDelivered,
      emailDelivered,
      failedMessages,
    },
    messageLogs: messageLogs.map((m) => ({
      id: m.id,
      photographerId: m.photographerId,
      studioDisplay: m.photographer.studioName || m.photographer.name,
      channel: m.channel,
      triggerEvent: m.triggerEvent,
      status: m.status,
      recipientPhone: m.recipientPhone,
      recipientEmail: m.recipientEmail,
      contentSent: m.contentSent,
      errorMessage: m.errorMessage,
      sentAt: m.sentAt.toISOString(),
    })),
    recentWebhooks: recentWebhooks.map((w) => ({
      id: w.id,
      eventKey: w.eventKey,
      provider: w.provider,
      externalId: w.externalId,
      eventType: w.eventType,
      status: w.status,
      attempts: w.attempts,
      lastError: w.lastError,
      processedAt: w.processedAt ? w.processedAt.toISOString() : null,
      createdAt: w.createdAt.toISOString(),
    })),
  };
}

/**
 * Segurança, 2FA, Administradores e Trilha de Auditoria (/admin/audit).
 */
export async function getAdminAuditAndSecurityData(currentAdminId: string) {
  const [admins, currentAdmin, auditLogs] = await Promise.all([
    db.platformAdmin.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        _count: { select: { auditLogs: true } },
      },
    }),
    db.platformAdmin.findUnique({
      where: { id: currentAdminId },
      select: {
        id: true,
        name: true,
        email: true,
        twoFactorEnabled: true,
      },
    }),
    db.adminAuditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
  ]);

  return {
    currentAdmin,
    admins: admins.map((a) => ({
      id: a.id,
      name: a.name,
      email: a.email,
      isActive: a.isActive,
      twoFactorEnabled: a.twoFactorEnabled,
      lastLoginAt: a.lastLoginAt ? a.lastLoginAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
      auditActionsCount: a._count.auditLogs,
    })),
    auditLogs: auditLogs.map((l) => ({
      id: l.id,
      adminId: l.adminId,
      adminEmail: l.adminEmail,
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      summary: l.summary,
      metadataJson: l.metadataJson,
      ipAddress: l.ipAddress,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}

