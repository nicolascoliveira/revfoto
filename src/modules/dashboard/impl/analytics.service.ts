import { db } from "@/lib/db";
import type {
  ContractProfitabilitySummary,
  DashboardExpenseCategory,
  DashboardMonthlyBucket,
  DashboardNextShoot,
  DashboardPlannerItem,
  DashboardRadarGalleryItem,
  DashboardRadarPaymentItem,
  DashboardRadarProposalItem,
  DashboardRadarShootItem,
  SerializedEventExpense,
  StudioDashboardAnalytics,
} from "@/modules/dashboard/api";

const PT_MONTHS_SHORT = [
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
];

const PT_MONTHS_FULL = [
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
];

const ALLOWED_CATEGORIES = new Set<DashboardExpenseCategory>([
  "STAFF",
  "ALBUM",
  "TRANSPORT",
  "EQUIPMENT",
  "OTHER",
]);

const PLANNER_KIND_SORT_ORDER: Record<DashboardPlannerItem["kind"], number> = {
  PAYMENT: 0,
  GALLERY: 1,
  SHOOT: 2,
  PROPOSAL: 3,
};

function toUtcMonthKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function toSaoPauloIsoDay(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? String(date.getUTCFullYear());
  const month =
    parts.find((p) => p.type === "month")?.value ??
    String(date.getUTCMonth() + 1).padStart(2, "0");
  const day =
    parts.find((p) => p.type === "day")?.value ??
    String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatTimeOrFallback(date: Date, fallback: string): string {
  const h = date.getUTCHours();
  const m = date.getUTCMinutes();
  // Datas salvas sem horário explícito costumam vir como 00:00 ou 12:00 UTC
  if ((h === 0 || h === 12) && m === 0) {
    return fallback;
  }
  const spParts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hh = spParts.find((p) => p.type === "hour")?.value;
  const mm = spParts.find((p) => p.type === "minute")?.value;
  if (!hh || !mm) return fallback;
  return `${hh}h${mm}`;
}

function buildLastMonthsWindow(
  monthCount: number,
  referenceDate = new Date()
): DashboardMonthlyBucket[] {
  const baseYear = referenceDate.getUTCFullYear();
  const baseMonth = referenceDate.getUTCMonth();
  const buckets: DashboardMonthlyBucket[] = [];

  for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - offset, 15));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, "0")}`;
    buckets.push({
      monthKey: key,
      shortLabel: `${PT_MONTHS_SHORT[m]}/${String(y).slice(-2)}`,
      fullLabel: `${PT_MONTHS_FULL[m]} ${y}`,
      grossRevenue: 0,
      netRevenue: 0,
      baseContractRevenue: 0,
      extraPhotosRevenue: 0,
      extraOrdersCount: 0,
      expensesTotal: 0,
      netProfit: 0,
    });
  }

  return buckets;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeCategory(raw: string): DashboardExpenseCategory {
  if (ALLOWED_CATEGORIES.has(raw as DashboardExpenseCategory)) {
    return raw as DashboardExpenseCategory;
  }
  return "OTHER";
}

function formatPaymentSubtitle(
  origin: string,
  method: string,
  status: string,
  contractTitle: string
): string {
  const methodLabel =
    method === "PIX"
      ? "Pix"
      : method === "CREDIT_CARD"
        ? "Cartão"
        : method === "BOLETO"
          ? "Boleto"
          : "Pagamento";
  if (status === "OVERDUE") {
    return `${methodLabel} em atraso · ${contractTitle}`;
  }
  if (origin === "CONTRACT_ENTRY") {
    return `${methodLabel} da entrada do contrato`;
  }
  if (origin === "EXTRA_PHOTOS_ORDER") {
    return `${methodLabel} de fotos extras`;
  }
  return `${methodLabel} da parcela · ${contractTitle}`;
}

/**
 * Calcula métricas executivas consolidadas do estúdio, séries dos últimos 6 meses,
 * receita exclusiva de fotos extras, conversão de propostas, lucro líquido por contrato
 * e compromissos estruturados do Planner da Mesa de Produção.
 * Todas as queries aplicam isolamento estrito por `photographerId`.
 */
export async function getStudioDashboardAnalytics(
  photographerId: string
): Promise<StudioDashboardAnalytics> {
  const now = new Date();
  const referenceDateIso = toSaoPauloIsoDay(now);
  const currentMonthKey = toUtcMonthKey(now);
  const todayStartUtc = new Date(`${referenceDateIso}T00:00:00.000Z`);
  const in7DaysUtc = new Date(
    todayStartUtc.getTime() + 7 * 24 * 60 * 60 * 1000 + (24 * 60 * 60 * 1000 - 1)
  );
  const plannerStartUtc = new Date(
    todayStartUtc.getTime() - 21 * 24 * 60 * 60 * 1000
  );
  const plannerEndUtc = new Date(
    todayStartUtc.getTime() + 45 * 24 * 60 * 60 * 1000
  );

  const [
    photographerCounts,
    proposals,
    contractsRaw,
    galleriesRaw,
    paidTransactions,
    expensesRaw,
    messageLogGroups,
    dueOrOverduePaymentsRaw,
    plannerPaymentsRaw,
  ] = await Promise.all([
    db.photographer.findUnique({
      where: { id: photographerId },
      select: {
        _count: {
          select: {
            clients: true,
            packages: true,
            contractTemplates: true,
          },
        },
      },
    }),
    db.proposal.findMany({
      where: { photographerId },
      select: {
        id: true,
        title: true,
        status: true,
        totalAmount: true,
        eventDate: true,
        eventLocation: true,
        validUntil: true,
        client: { select: { name: true } },
        contract: { select: { id: true } },
      },
    }),
    db.contract.findMany({
      where: {
        photographerId,
        status: { in: ["AWAITING_ENTRY_PAYMENT", "ACTIVE", "COMPLETED"] },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        totalAmount: true,
        paidAmount: true,
        proposal: { select: { title: true, eventDate: true } },
        client: { select: { name: true } },
      },
    }),
    db.gallery.findMany({
      where: { photographerId },
      select: {
        id: true,
        title: true,
        status: true,
        mode: true,
        selectionDeadline: true,
        client: { select: { name: true } },
        extraPhotoOrders: {
          where: { status: { in: ["RECEIVED", "CONFIRMED"] } },
          select: { totalAmount: true },
        },
      },
    }),
    db.paymentTransaction.findMany({
      where: {
        photographerId,
        status: { in: ["RECEIVED", "CONFIRMED"] },
      },
      select: {
        origin: true,
        method: true,
        gatewayProvider: true,
        gatewayFee: true,
        grossAmount: true,
        netPhotographerAmount: true,
        paidAt: true,
        dueDate: true,
      },
    }),
    db.eventExpense.findMany({
      where: { photographerId },
      orderBy: [{ incurredAt: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        description: true,
        category: true,
        amount: true,
        incurredAt: true,
        createdAt: true,
        contractId: true,
        contract: {
          select: {
            id: true,
            proposal: { select: { title: true } },
            client: { select: { name: true } },
          },
        },
      },
    }),
    db.messageLog.groupBy({
      by: ["channel", "status"],
      where: {
        photographerId,
        OR: [{ channel: "EMAIL" }, { status: "FAILED" }],
      },
      _count: { _all: true },
    }),
    db.paymentTransaction.findMany({
      where: {
        photographerId,
        OR: [
          { status: "OVERDUE" },
          { status: "PENDING", dueDate: { lte: in7DaysUtc } },
        ],
      },
      orderBy: { dueDate: "asc" },
      take: 8,
      select: {
        id: true,
        status: true,
        origin: true,
        method: true,
        dueDate: true,
        grossAmount: true,
        contract: {
          select: {
            proposal: { select: { title: true } },
            client: { select: { name: true } },
          },
        },
        extraPhotoOrder: {
          select: {
            gallery: {
              select: {
                title: true,
                client: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    db.paymentTransaction.findMany({
      where: {
        photographerId,
        status: { in: ["PENDING", "OVERDUE"] },
        dueDate: { gte: plannerStartUtc, lte: plannerEndUtc },
      },
      orderBy: { dueDate: "asc" },
      take: 60,
      select: {
        id: true,
        status: true,
        origin: true,
        method: true,
        dueDate: true,
        grossAmount: true,
        contract: {
          select: {
            proposal: { select: { title: true } },
            client: { select: { name: true } },
          },
        },
        extraPhotoOrder: {
          select: {
            gallery: {
              select: {
                title: true,
                client: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const clientsCount = photographerCounts?._count.clients ?? 0;
  const packagesCount = photographerCounts?._count.packages ?? 0;
  const templatesCount = photographerCounts?._count.contractTemplates ?? 0;
  const galleriesCount = galleriesRaw.length;

  let emailFallbacksCount = 0;
  let failedMessagesCount = 0;
  for (const row of messageLogGroups) {
    if (row.channel === "EMAIL") {
      emailFallbacksCount += row._count._all;
    }
    if (row.status === "FAILED") {
      failedMessagesCount += row._count._all;
    }
  }

  const allFutureAcceptedShoots = proposals
    .filter(
      (p) =>
        p.status === "ACCEPTED" &&
        p.eventDate !== null &&
        p.eventDate >= todayStartUtc
    )
    .sort((a, b) => a.eventDate!.getTime() - b.eventDate!.getTime());

  const upcomingShootsRaw = allFutureAcceptedShoots
    .filter((p) => p.eventDate! <= in7DaysUtc)
    .slice(0, 8);

  const firstNextShoot = allFutureAcceptedShoots[0] ?? null;
  const nextShoot: DashboardNextShoot | null = firstNextShoot
    ? {
        id: firstNextShoot.id,
        title: firstNextShoot.title,
        clientName: firstNextShoot.client.name,
        eventDateIso: firstNextShoot.eventDate!.toISOString().slice(0, 10),
        timeLabel: formatTimeOrFallback(firstNextShoot.eventDate!, "14h30"),
        eventLocation: firstNextShoot.eventLocation,
        href: "/contracts?tab=contracts",
      }
    : null;

  const expiringProposalsRaw = proposals
    .filter(
      (p) =>
        (p.status === "SENT" || p.status === "VIEWED") &&
        p.contract === null &&
        p.validUntil >= todayStartUtc &&
        p.validUntil <= in7DaysUtc
    )
    .sort((a, b) => a.validUntil.getTime() - b.validUntil.getTime())
    .slice(0, 8);

  const expiringGalleriesRaw = galleriesRaw
    .filter(
      (g) =>
        (g.status === "AWAITING_SELECTION" || g.status === "PENDING_EXTRA_PAY") &&
        g.selectionDeadline !== null &&
        g.selectionDeadline >= todayStartUtc &&
        g.selectionDeadline <= in7DaysUtc
    )
    .sort((a, b) => a.selectionDeadline!.getTime() - b.selectionDeadline!.getTime())
    .slice(0, 8);

  // Itens estruturados do Planner (janela ±3 a 6 semanas para navegação na faixa semanal)
  const plannerItems: DashboardPlannerItem[] = [];

  for (const pay of plannerPaymentsRaw) {
    const clientName =
      pay.contract?.client.name ??
      pay.extraPhotoOrder?.gallery.client.name ??
      "Cliente";
    const contractTitle =
      pay.contract?.proposal.title ??
      (pay.extraPhotoOrder?.gallery.title
        ? `Fotos Extras · ${pay.extraPhotoOrder.gallery.title}`
        : "Cobrança avulsa");
    plannerItems.push({
      id: `pay-${pay.id}`,
      kind: "PAYMENT",
      dateIso: pay.dueDate.toISOString().slice(0, 10),
      timeLabel: formatTimeOrFallback(pay.dueDate, "09h00"),
      title: `Cobrança · ${clientName}`,
      subtitle: formatPaymentSubtitle(
        pay.origin,
        pay.method,
        pay.status,
        contractTitle
      ),
      badgeLabel: "Parcela",
      href: "/finance",
      amount: roundCurrency(Number(pay.grossAmount)),
      isOverdue: pay.status === "OVERDUE",
    });
  }

  for (const gal of galleriesRaw) {
    if (
      (gal.status === "AWAITING_SELECTION" || gal.status === "PENDING_EXTRA_PAY") &&
      gal.selectionDeadline !== null &&
      gal.selectionDeadline >= plannerStartUtc &&
      gal.selectionDeadline <= plannerEndUtc
    ) {
      plannerItems.push({
        id: `gal-${gal.id}`,
        kind: "GALLERY",
        dateIso: gal.selectionDeadline.toISOString().slice(0, 10),
        timeLabel: formatTimeOrFallback(gal.selectionDeadline, "11h00"),
        title: `Seleção · ${gal.title}`,
        subtitle:
          gal.status === "PENDING_EXTRA_PAY"
            ? `${gal.client.name} · Aguardando pagamento de extras`
            : "Galeria aguardando cliente",
        badgeLabel: "Galeria",
        href: `/galleries/${gal.id}`,
      });
    }
  }

  for (const prop of proposals) {
    if (
      prop.status === "ACCEPTED" &&
      prop.eventDate !== null &&
      prop.eventDate >= plannerStartUtc &&
      prop.eventDate <= plannerEndUtc
    ) {
      plannerItems.push({
        id: `shoot-${prop.id}`,
        kind: "SHOOT",
        dateIso: prop.eventDate.toISOString().slice(0, 10),
        timeLabel: formatTimeOrFallback(prop.eventDate, "14h30"),
        title: `Ensaio · ${prop.client.name}`,
        subtitle: prop.eventLocation
          ? `${prop.title} · ${prop.eventLocation}`
          : "Proposta aceita",
        badgeLabel: "Ensaio",
        href: "/contracts?tab=contracts",
      });
    } else if (
      (prop.status === "SENT" || prop.status === "VIEWED") &&
      prop.contract === null &&
      prop.validUntil >= plannerStartUtc &&
      prop.validUntil <= plannerEndUtc
    ) {
      plannerItems.push({
        id: `prop-${prop.id}`,
        kind: "PROPOSAL",
        dateIso: prop.validUntil.toISOString().slice(0, 10),
        timeLabel: formatTimeOrFallback(prop.validUntil, "18h00"),
        title: `Orçamento · ${prop.client.name}`,
        subtitle:
          prop.status === "VIEWED"
            ? "Visualizado · Prazo para resposta do cliente"
            : "Prazo para resposta do cliente",
        badgeLabel: "Orçamento",
        href: "/proposals",
      });
    }
  }

  plannerItems.sort((a, b) => {
    if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
    if (a.timeLabel !== b.timeLabel) return a.timeLabel.localeCompare(b.timeLabel);
    return PLANNER_KIND_SORT_ORDER[a.kind] - PLANNER_KIND_SORT_ORDER[b.kind];
  });

  const buckets = buildLastMonthsWindow(6, now);
  const bucketMap = new Map(buckets.map((b) => [b.monthKey, b]));

  let totalGross = 0;
  let totalNet = 0;
  let totalExtra = 0;
  let extraOrdersCount = 0;
  let monthlyGrossCurrent = 0;
  let monthlyExtraCurrent = 0;

  const methodAggMap = new Map<
    string,
    { method: string; count: number; grossRevenue: number }
  >();
  const gatewayAggMap = new Map<
    string,
    { provider: string; count: number; grossRevenue: number; gatewayFeeTotal: number }
  >();

  for (const tx of paidTransactions) {
    const gross = Number(tx.grossAmount);
    const net = Number(tx.netPhotographerAmount);
    const gatewayFee = Number(tx.gatewayFee ?? 0);
    const effectiveDate = tx.paidAt ?? tx.dueDate;
    const key = toUtcMonthKey(effectiveDate);
    const isExtra = tx.origin === "EXTRA_PHOTOS_ORDER";

    totalGross += gross;
    totalNet += net;
    if (isExtra) {
      totalExtra += gross;
      extraOrdersCount += 1;
    }

    const methodEntry = methodAggMap.get(tx.method) ?? {
      method: tx.method,
      count: 0,
      grossRevenue: 0,
    };
    methodEntry.count += 1;
    methodEntry.grossRevenue = roundCurrency(methodEntry.grossRevenue + gross);
    methodAggMap.set(tx.method, methodEntry);

    const providerKey = tx.gatewayProvider ?? "ASAAS";
    const gatewayEntry = gatewayAggMap.get(providerKey) ?? {
      provider: providerKey,
      count: 0,
      grossRevenue: 0,
      gatewayFeeTotal: 0,
    };
    gatewayEntry.count += 1;
    gatewayEntry.grossRevenue = roundCurrency(gatewayEntry.grossRevenue + gross);
    gatewayEntry.gatewayFeeTotal = roundCurrency(
      gatewayEntry.gatewayFeeTotal + gatewayFee
    );
    gatewayAggMap.set(providerKey, gatewayEntry);

    if (key === currentMonthKey) {
      monthlyGrossCurrent += gross;
      if (isExtra) monthlyExtraCurrent += gross;
    }

    const bucket = bucketMap.get(key);
    if (bucket) {
      bucket.grossRevenue = roundCurrency(bucket.grossRevenue + gross);
      bucket.netRevenue = roundCurrency(bucket.netRevenue + net);
      if (isExtra) {
        bucket.extraPhotosRevenue = roundCurrency(
          bucket.extraPhotosRevenue + gross
        );
        bucket.extraOrdersCount += 1;
      } else {
        bucket.baseContractRevenue = roundCurrency(
          bucket.baseContractRevenue + gross
        );
      }
    }
  }

  const galleryModeMap = new Map<
    string,
    { mode: string; galleriesCount: number; extraOrdersCount: number; extraRevenue: number }
  >([
    [
      "PROOFING_FIRST",
      { mode: "PROOFING_FIRST", galleriesCount: 0, extraOrdersCount: 0, extraRevenue: 0 },
    ],
    [
      "READY_TO_DOWNLOAD",
      {
        mode: "READY_TO_DOWNLOAD",
        galleriesCount: 0,
        extraOrdersCount: 0,
        extraRevenue: 0,
      },
    ],
  ]);

  for (const gal of galleriesRaw) {
    const entry = galleryModeMap.get(gal.mode) ?? {
      mode: gal.mode,
      galleriesCount: 0,
      extraOrdersCount: 0,
      extraRevenue: 0,
    };
    entry.galleriesCount += 1;
    for (const order of gal.extraPhotoOrders) {
      entry.extraOrdersCount += 1;
      entry.extraRevenue = roundCurrency(
        entry.extraRevenue + Number(order.totalAmount)
      );
    }
    galleryModeMap.set(gal.mode, entry);
  }

  let totalExpenses = 0;
  let monthlyExpensesCurrent = 0;
  const expensesByContractId = new Map<string, number>();

  const serializedExpenses: SerializedEventExpense[] = expensesRaw.map((exp) => {
    const amount = roundCurrency(Number(exp.amount));
    const key = toUtcMonthKey(exp.incurredAt);

    totalExpenses += amount;
    if (key === currentMonthKey) {
      monthlyExpensesCurrent += amount;
    }
    if (exp.contractId) {
      expensesByContractId.set(
        exp.contractId,
        roundCurrency((expensesByContractId.get(exp.contractId) ?? 0) + amount)
      );
    }

    const bucket = bucketMap.get(key);
    if (bucket) {
      bucket.expensesTotal = roundCurrency(bucket.expensesTotal + amount);
    }

    return {
      id: exp.id,
      description: exp.description,
      category: normalizeCategory(exp.category),
      amount,
      incurredAt: exp.incurredAt.toISOString().slice(0, 10),
      createdAt: exp.createdAt.toISOString(),
      contractId: exp.contractId,
      contractTitle: exp.contract?.proposal.title ?? null,
      clientName: exp.contract?.client.name ?? null,
    };
  });

  for (const bucket of buckets) {
    bucket.netProfit = roundCurrency(bucket.netRevenue - bucket.expensesTotal);
  }

  let draftCount = 0;
  let acceptedCount = 0;
  let pendingCount = 0;
  let lostCount = 0;
  let acceptedTicketSum = 0;

  for (const p of proposals) {
    if (p.status === "DRAFT") {
      draftCount += 1;
    } else if (p.status === "ACCEPTED") {
      acceptedCount += 1;
      acceptedTicketSum += Number(p.totalAmount);
    } else if (p.status === "SENT" || p.status === "VIEWED") {
      pendingCount += 1;
    } else {
      lostCount += 1;
    }
  }

  const evaluatedCount = acceptedCount + pendingCount + lostCount;
  const conversionRatePercent =
    evaluatedCount > 0
      ? Math.round((acceptedCount / evaluatedCount) * 1000) / 10
      : 0;
  const averageAcceptedTicket =
    acceptedCount > 0 ? roundCurrency(acceptedTicketSum / acceptedCount) : 0;

  const activeContractsCount = contractsRaw.filter(
    (c) => c.status === "ACTIVE"
  ).length;

  const contractSummaries: ContractProfitabilitySummary[] = contractsRaw.map(
    (contract) => {
      const paidAmount = roundCurrency(Number(contract.paidAmount));
      const expensesForContract = roundCurrency(
        expensesByContractId.get(contract.id) ?? 0
      );
      return {
        id: contract.id,
        title: contract.proposal.title,
        clientName: contract.client.name,
        status: contract.status,
        eventDate: contract.proposal.eventDate
          ? contract.proposal.eventDate.toISOString().slice(0, 10)
          : null,
        totalAmount: roundCurrency(Number(contract.totalAmount)),
        paidAmount,
        expensesTotal: expensesForContract,
        netProfit: roundCurrency(paidAmount - expensesForContract),
      };
    }
  );

  const extraSharePercent =
    totalGross > 0 ? Math.round((totalExtra / totalGross) * 1000) / 10 : 0;
  const averageExtraOrderTicket =
    extraOrdersCount > 0 ? roundCurrency(totalExtra / extraOrdersCount) : 0;

  const upcomingShoots: DashboardRadarShootItem[] = upcomingShootsRaw.map(
    (item) => ({
      id: item.id,
      title: item.title,
      clientName: item.client.name,
      eventDate: item.eventDate ? item.eventDate.toISOString().slice(0, 10) : "",
      eventLocation: item.eventLocation,
    })
  );

  const expiringGalleries: DashboardRadarGalleryItem[] = expiringGalleriesRaw.map(
    (item) => ({
      id: item.id,
      title: item.title,
      clientName: item.client.name,
      selectionDeadline: item.selectionDeadline
        ? item.selectionDeadline.toISOString().slice(0, 10)
        : "",
      status: item.status,
    })
  );

  const dueOrOverduePayments: DashboardRadarPaymentItem[] =
    dueOrOverduePaymentsRaw.map((item) => ({
      id: item.id,
      clientName:
        item.contract?.client.name ??
        item.extraPhotoOrder?.gallery.client.name ??
        "Cliente",
      contractTitle:
        item.contract?.proposal.title ??
        (item.extraPhotoOrder?.gallery.title
          ? `Fotos Extras · ${item.extraPhotoOrder.gallery.title}`
          : "Cobrança avulsa"),
      dueDate: item.dueDate.toISOString().slice(0, 10),
      grossAmount: roundCurrency(Number(item.grossAmount)),
      status: item.status === "OVERDUE" ? "OVERDUE" : "PENDING",
    }));

  const expiringProposals: DashboardRadarProposalItem[] =
    expiringProposalsRaw.map((item) => ({
      id: item.id,
      title: item.title,
      clientName: item.client.name,
      validUntil: item.validUntil.toISOString().slice(0, 10),
      status: item.status,
    }));

  const dueOrOverduePaymentsAmount = roundCurrency(
    dueOrOverduePayments.reduce((sum, item) => sum + item.grossAmount, 0)
  );
  const overduePaymentsCount = dueOrOverduePayments.filter(
    (item) => item.status === "OVERDUE"
  ).length;

  return {
    referenceDateIso,
    counts: {
      clientsCount,
      proposalsCount: proposals.length,
      activeContractsCount,
      galleriesCount,
      packagesCount,
      templatesCount,
      pendingMessagesFallbackCount: emailFallbacksCount,
      failedMessagesCount,
    },
    totals: {
      grossRevenue: roundCurrency(totalGross),
      netRevenue: roundCurrency(totalNet),
      extraPhotosRevenue: roundCurrency(totalExtra),
      extraSharePercent,
      extraOrdersCount,
      averageExtraOrderTicket,
      totalExpenses: roundCurrency(totalExpenses),
      netProfit: roundCurrency(totalNet - totalExpenses),
      monthlyGrossCurrent: roundCurrency(monthlyGrossCurrent),
      monthlyExtraCurrent: roundCurrency(monthlyExtraCurrent),
      monthlyExpensesCurrent: roundCurrency(monthlyExpensesCurrent),
    },
    conversion: {
      evaluatedCount,
      draftCount,
      acceptedCount,
      pendingCount,
      lostCount,
      conversionRatePercent,
      averageAcceptedTicket,
    },
    monthlySeries: buckets,
    expenses: serializedExpenses,
    contracts: contractSummaries,
    weeklyRadar: {
      upcomingShoots,
      expiringGalleries,
      dueOrOverduePayments,
      expiringProposals,
    },
    weeklySummary: {
      expiringProposalsCount: expiringProposals.length,
      expiringGalleriesCount: expiringGalleries.length,
      dueOrOverduePaymentsCount: dueOrOverduePayments.length,
      dueOrOverduePaymentsAmount,
      overduePaymentsCount,
    },
    nextShoot,
    plannerItems,
    commercialBreakdown: {
      byMethod: Array.from(methodAggMap.values()).sort(
        (a, b) => b.grossRevenue - a.grossRevenue
      ),
      byGateway: Array.from(gatewayAggMap.values()).sort(
        (a, b) => b.grossRevenue - a.grossRevenue
      ),
      byGalleryMode: Array.from(galleryModeMap.values()),
    },
  };
}
