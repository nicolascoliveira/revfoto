import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  HardDrive,
  Images,
  MessageSquare,
  ReceiptText,
  Settings,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  requirePhotographerSession,
  type PhotographerSessionProfile,
} from "@/lib/auth-session";
import { formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";
import { getStudioDashboardAnalytics } from "@/services/dashboard.service";
import { EventExpensesManager } from "@/components/dashboard/event-expenses-manager";
import { StudioAnalyticsCharts } from "@/components/dashboard/studio-analytics-charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Visão Geral",
};

export const dynamic = "force-dynamic";

function formatRadarDateBr(isoDay: string): string {
  if (!isoDay) return "A definir";
  const parsed = new Date(`${isoDay}T12:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return isoDay;
  return parsed.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

function DashboardAnalyticsFallback() {
  return (
    <div
      role="status"
      aria-label="Carregando indicadores do estúdio"
      className="space-y-8"
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index}>
            <CardHeader className="pb-3">
              <Skeleton tone="subtle" className="h-4 w-32" />
            </CardHeader>
            <CardContent className="space-y-2">
              <Skeleton className="h-9 w-36 rounded-xl" />
              <Skeleton tone="subtle" className="h-4 w-44 max-w-full" />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="space-y-2">
            <Skeleton className="h-6 w-52" />
            <Skeleton tone="subtle" className="h-4 w-72 max-w-full" />
          </CardHeader>
          <CardContent>
            <Skeleton tone="subtle" className="h-60 w-full rounded-2xl" />
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader className="space-y-2">
            <Skeleton className="h-6 w-40" />
            <Skeleton tone="subtle" className="h-4 w-48 max-w-full" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-14 w-full rounded-2xl" />
            <Skeleton className="h-14 w-full rounded-2xl" />
            <Skeleton tone="subtle" className="h-14 w-full rounded-2xl" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

async function DashboardAnalyticsContent({
  photographer,
}: {
  photographer: PhotographerSessionProfile;
}) {
  const analytics = await getStudioDashboardAnalytics(
    photographer.photographerId
  );

  const usedGb = formatBytesToGb(photographer.storageUsedBytes);
  const limitGb = formatBytesToGb(photographer.storageLimitBytes);

  const executiveMetrics = [
    {
      label: "Faturamento no mês",
      value: formatCurrencyBrl(analytics.totals.monthlyGrossCurrent),
      helper: `Acumulado: ${formatCurrencyBrl(analytics.totals.grossRevenue)}`,
      href: "/finance",
      icon: CircleDollarSign,
    },
    {
      label: "Receita com fotos extras",
      value: formatCurrencyBrl(analytics.totals.extraPhotosRevenue),
      helper: `${analytics.totals.extraSharePercent
        .toFixed(1)
        .replace(".", ",")}% da receita · ${
        analytics.totals.extraOrdersCount
      } pedido(s)`,
      href: "/galleries",
      icon: Sparkles,
    },
    {
      label: "Conversão de propostas",
      value: `${analytics.conversion.conversionRatePercent
        .toFixed(1)
        .replace(".", ",")}%`,
      helper: `${analytics.conversion.acceptedCount} de ${analytics.conversion.evaluatedCount} proposta(s) fechada(s)`,
      href: "/proposals",
      icon: TrendingUp,
    },
    {
      label: "Lucro líquido real",
      value: formatCurrencyBrl(analytics.totals.netProfit),
      helper: `Despesas totais: ${formatCurrencyBrl(
        analytics.totals.totalExpenses
      )}`,
      href: "/contracts",
      icon: Wallet,
    },
  ];

  const onboardingChecklist = [
    {
      step: "01",
      title: "Conta do Estúdio e Multi-Tenancy",
      description: `${analytics.counts.clientsCount} cliente(s), ${analytics.counts.activeContractsCount} contrato(s) ativo(s) e ${analytics.counts.galleriesCount} galeria(s) isolada(s).`,
      done: true,
      href: "/settings",
      cta: "Ver dados do estúdio",
    },
    {
      step: "02",
      title: "Conta Mercado Pago",
      description:
        photographer.activeGatewayStatus === "APPROVED"
          ? "Conta própria Mercado Pago conectada para recebimento direto com repasse de taxas."
          : "Conecte sua conta Mercado Pago via Access Token, OAuth2 ou Sandbox Local.",
      done: photographer.activeGatewayStatus === "APPROVED",
      href: "/finance/onboarding",
      cta: "Configurar Mercado Pago",
    },
    {
      step: "03",
      title: "WhatsApp do Estúdio (Evolution API v2)",
      description: photographer.evolutionConnected
        ? "Instância conectada! Disparos de propostas, assinatura e galerias ativos."
        : "Conecte seu número via QR Code para automatizar mensagens (fallback Resend ativo).",
      done: photographer.evolutionConnected,
      href: "/settings",
      cta: photographer.evolutionConnected ? "Gerenciar WhatsApp" : "Conectar WhatsApp",
    },
    {
      step: "04",
      title: "CRM, Pacotes de Serviço e Template de Contrato",
      description:
        "Cadastre clientes, monte pacotes comerciais e mantenha modelos com variáveis dinâmicas.",
      done:
        analytics.counts.clientsCount > 0 &&
        analytics.counts.packagesCount > 0 &&
        analytics.counts.templatesCount > 0,
      href: "/clients",
      cta: "Acessar CRM",
    },
  ];

  return (
    <div className="space-y-8">
      {/* Alerta de falhas recentes de envio (WhatsApp / E-mail) */}
      {analytics.counts.failedMessagesCount > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-[20px] border border-fg-danger-border bg-fg-danger-bg px-5 py-4 text-sm text-fg-danger-text sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold text-base">
                {analytics.counts.failedMessagesCount}{" "}
                {analytics.counts.failedMessagesCount === 1
                  ? "notificação falhou no envio"
                  : "notificações falharam no envio"}
              </p>
              <p className="text-sm opacity-90">
                Verifique o histórico de disparos e a conexão do WhatsApp em
                Configurações para não atrasar respostas aos clientes.
              </p>
            </div>
          </div>
          <Button asChild variant="secondary" className="min-h-11 shrink-0">
            <Link href="/settings">Revisar disparos</Link>
          </Button>
        </div>
      )}

      {/* Indicadores Executivos */}
      <section
        aria-label="Indicadores financeiros e operacionais"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {executiveMetrics.map((item, idx) => {
          const Icon = item.icon;
          const isHeroLime = idx === 0;
          return (
            <Link
              key={item.label}
              href={item.href}
              className="group block min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-[24px]"
            >
              <Card
                tone={isHeroLime ? "lime" : "default"}
                className={
                  isHeroLime
                    ? "h-full min-w-0 transition-transform duration-200 group-hover:-translate-y-0.5"
                    : "h-full min-w-0 transition-colors group-hover:border-primary/40 dark:group-hover:border-accent/50"
                }
              >
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                  <CardDescription
                    className={
                      isHeroLime
                        ? "font-semibold text-fg-cream-subtle"
                        : "font-medium text-foreground/80"
                    }
                  >
                    {item.label}
                  </CardDescription>
                  <span
                    className={
                      isHeroLime
                        ? "inline-flex h-10 w-10 items-center justify-center rounded-full bg-fg-cream text-fg-darkroom shadow-xs"
                        : "inline-flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-foreground group-hover:bg-accent group-hover:text-accent-foreground transition-colors"
                    }
                  >
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  <p
                    className={
                      isHeroLime
                        ? "font-serif text-3xl sm:text-4xl font-medium tracking-tight text-fg-cream fg-tabular"
                        : "font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground fg-tabular"
                    }
                  >
                    {item.value}
                  </p>
                  <p
                    className={
                      isHeroLime
                        ? "text-sm font-medium text-fg-cream-muted flex items-center justify-between gap-2"
                        : "text-sm text-muted-foreground flex items-center justify-between gap-2"
                    }
                  >
                    <span>{item.helper}</span>
                    <ArrowUpRight
                      aria-hidden="true"
                      className={
                        isHeroLime
                          ? "h-4 w-4 shrink-0 text-fg-cream"
                          : "h-4 w-4 shrink-0 text-muted-foreground group-hover:text-accent-text transition-colors"
                      }
                    />
                  </p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </section>

      {/* Radar Operacional dos Próximos 7 Dias */}
      <section
        aria-label="Radar dos Próximos 7 Dias"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-2xl font-medium text-foreground">
              Radar dos Próximos 7 Dias
            </h3>
            <p className="text-sm text-muted-foreground">
              Acompanhamento imediato de ensaios confirmados, cobranças, prazos
              de seleção e propostas perto do vencimento.
            </p>
          </div>
          <Badge variant="outline" className="text-sm">
            Agenda &amp; Vencimentos
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* 1. Ensaios & Eventos (7 dias) */}
          <Card className="min-w-0 overflow-hidden flex flex-col justify-between">
            <CardHeader className="pb-3 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <CardTitle className="text-base inline-flex items-center gap-2 min-w-0">
                  <Calendar className="h-4 w-4 shrink-0 text-accent-text" />
                  <span>Ensaios</span>
                </CardTitle>
                <Badge variant="secondary" className="shrink-0">
                  {analytics.weeklyRadar.upcomingShoots.length}
                </Badge>
              </div>
              <CardDescription>
                Propostas aceitas com data nos próximos 7 dias.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 flex-1 min-w-0">
              {analytics.weeklyRadar.upcomingShoots.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-border p-3">
                  Nenhum ensaio agendado para os próximos 7 dias.
                </p>
              ) : (
                <ul className="space-y-2 min-w-0">
                  {analytics.weeklyRadar.upcomingShoots.map((shoot) => (
                    <li
                      key={shoot.id}
                      className="min-w-0 rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="min-w-0 font-semibold text-foreground truncate">
                          {shoot.clientName}
                        </span>
                        <Badge variant="outline" className="shrink-0 whitespace-nowrap">
                          {formatRadarDateBr(shoot.eventDate)}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground truncate mt-0.5">
                        {shoot.title}
                        {shoot.eventLocation ? ` · ${shoot.eventLocation}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
            <div className="px-6 pb-5 pt-1">
              <Button asChild variant="outline" size="sm" className="w-full min-h-11">
                <Link href="/contracts?tab=contracts">Abrir contratos</Link>
              </Button>
            </div>
          </Card>

          {/* 2. Cobranças Vencendo / Atrasadas */}
          <Card className="min-w-0 overflow-hidden flex flex-col justify-between">
            <CardHeader className="pb-3 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <CardTitle className="text-base inline-flex items-center gap-2 min-w-0">
                  <CircleDollarSign className="h-4 w-4 shrink-0 text-accent-text" />
                  <span>Cobranças</span>
                </CardTitle>
                <Badge
                  className="shrink-0"
                  variant={
                    analytics.weeklyRadar.dueOrOverduePayments.some(
                      (p) => p.status === "OVERDUE"
                    )
                      ? "destructive"
                      : "secondary"
                  }
                >
                  {analytics.weeklyRadar.dueOrOverduePayments.length}
                </Badge>
              </div>
              <CardDescription>
                Parcelas em atraso ou vencendo em até 7 dias.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 flex-1 min-w-0">
              {analytics.weeklyRadar.dueOrOverduePayments.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-border p-3">
                  Nenhuma parcela vencida ou vencendo nesta semana.
                </p>
              ) : (
                <ul className="space-y-2 min-w-0">
                  {analytics.weeklyRadar.dueOrOverduePayments.map((pay) => (
                    <li
                      key={pay.id}
                      className="min-w-0 rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="min-w-0 font-semibold text-foreground truncate">
                          {pay.clientName}
                        </span>
                        <Badge
                          variant={
                            pay.status === "OVERDUE" ? "destructive" : "warning"
                          }
                          className="shrink-0 whitespace-nowrap"
                        >
                          {pay.status === "OVERDUE" ? "Atrasada" : formatRadarDateBr(pay.dueDate)}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5 text-sm text-muted-foreground min-w-0">
                        <span className="min-w-0 truncate">{pay.contractTitle}</span>
                        <span className="font-semibold text-foreground tabular-nums shrink-0">
                          {formatCurrencyBrl(pay.grossAmount)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
            <div className="px-6 pb-5 pt-1">
              <Button asChild variant="outline" size="sm" className="w-full min-h-11">
                <Link href="/finance">Ver financeiro</Link>
              </Button>
            </div>
          </Card>

          {/* 3. Prazos de Seleção de Galeria */}
          <Card className="min-w-0 overflow-hidden flex flex-col justify-between">
            <CardHeader className="pb-3 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <CardTitle className="text-base inline-flex items-center gap-2 min-w-0">
                  <Clock className="h-4 w-4 shrink-0 text-accent-text" />
                  <span>Galerias</span>
                </CardTitle>
                <Badge variant="secondary" className="shrink-0">
                  {analytics.weeklyRadar.expiringGalleries.length}
                </Badge>
              </div>
              <CardDescription>
                Galerias aguardando cliente com prazo nos próximos 7 dias.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 flex-1 min-w-0">
              {analytics.weeklyRadar.expiringGalleries.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-border p-3">
                  Nenhuma galeria com prazo de seleção próximo.
                </p>
              ) : (
                <ul className="space-y-2 min-w-0">
                  {analytics.weeklyRadar.expiringGalleries.map((gal) => (
                    <li
                      key={gal.id}
                      className="min-w-0 rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                    >
                      <Link
                        href={`/galleries/${gal.id}`}
                        className="block min-w-0 group focus-visible:outline-none"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="min-w-0 font-semibold text-foreground group-hover:text-accent-text transition-colors truncate">
                            {gal.title}
                          </span>
                          <Badge variant="warning" className="shrink-0 whitespace-nowrap">
                            {formatRadarDateBr(gal.selectionDeadline)}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground truncate mt-0.5">
                          {gal.clientName}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
            <div className="px-6 pb-5 pt-1">
              <Button asChild variant="outline" size="sm" className="w-full min-h-11">
                <Link href="/galleries">Abrir galerias</Link>
              </Button>
            </div>
          </Card>

          {/* 4. Orçamentos Prestes a Vencer */}
          <Card className="min-w-0 overflow-hidden flex flex-col justify-between">
            <CardHeader className="pb-3 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <CardTitle className="text-base inline-flex items-center gap-2 min-w-0">
                  <ReceiptText className="h-4 w-4 shrink-0 text-accent-text" />
                  <span>Propostas</span>
                </CardTitle>
                <Badge variant="secondary" className="shrink-0">
                  {analytics.weeklyRadar.expiringProposals.length}
                </Badge>
              </div>
              <CardDescription>
                Orçamentos abertos que expiram nos próximos 7 dias.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 flex-1 min-w-0">
              {analytics.weeklyRadar.expiringProposals.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-border p-3">
                  Nenhuma proposta prestes a expirar esta semana.
                </p>
              ) : (
                <ul className="space-y-2 min-w-0">
                  {analytics.weeklyRadar.expiringProposals.map((prop) => (
                    <li
                      key={prop.id}
                      className="min-w-0 rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="min-w-0 font-semibold text-foreground truncate">
                          {prop.title}
                        </span>
                        <Badge
                          variant={
                            prop.status === "VIEWED" ? "warning" : "outline"
                          }
                          className="shrink-0 whitespace-nowrap"
                        >
                          {formatRadarDateBr(prop.validUntil)}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground truncate mt-0.5">
                        {prop.clientName}
                        {prop.status === "VIEWED" ? " · Visualizada" : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
            <div className="px-6 pb-5 pt-1">
              <Button asChild variant="outline" size="sm" className="w-full min-h-11">
                <Link href="/proposals">Gerenciar orçamentos</Link>
              </Button>
            </div>
          </Card>
        </div>
      </section>

      {/* Gráficos de Faturamento, Conversão e Fotos Extras */}
      <StudioAnalyticsCharts
        monthlySeries={analytics.monthlySeries}
        totals={analytics.totals}
        conversion={analytics.conversion}
        commercialBreakdown={analytics.commercialBreakdown}
      />

      {/* Controle de Despesas por Evento e Rentabilidade por Contrato */}
      <EventExpensesManager
        initialExpenses={analytics.expenses}
        contracts={analytics.contracts}
        totalNetRevenue={analytics.totals.netRevenue}
      />

      {/* Infraestrutura e Checklist do Estúdio */}
      <section className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8 min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Checklist de Ativação do Estúdio</CardTitle>
            <CardDescription>
              Etapas essenciais para operar propostas, assinaturas, Pix,
              WhatsApp e galerias automatizadas.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {onboardingChecklist.map((item) => (
              <div
                key={item.step}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-border bg-background p-4"
              >
                <div className="flex items-start gap-3.5">
                  <span
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                      item.done
                        ? "bg-fg-success-bg text-fg-success-text"
                        : "bg-secondary text-foreground"
                    }`}
                  >
                    {item.done ? (
                      <CheckCircle2 className="h-4.5 w-4.5" />
                    ) : (
                      item.step
                    )}
                  </span>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">
                        {item.title}
                      </p>
                      <Badge variant={item.done ? "success" : "secondary"}>
                        {item.done ? "Concluído" : "Pendente"}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>

                <Button
                  asChild
                  variant="outline"
                  className="min-h-[44px] shrink-0 self-start sm:self-center"
                >
                  <Link href={item.href}>{item.cta}</Link>
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4 min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Saúde da Infraestrutura</CardTitle>
            <CardDescription>
              Status em tempo real da sua conta multi-tenant.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-2xl border border-border bg-background p-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="inline-flex items-center gap-2 font-medium text-foreground">
                  <MessageSquare className="h-4 w-4 text-accent-text" />
                  WhatsApp Evolution v2
                </span>
                <Badge
                  variant={
                    photographer.evolutionConnected ? "success" : "warning"
                  }
                >
                  {photographer.evolutionConnected ? "Conectado" : "Offline"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {photographer.evolutionConnected
                  ? "Disparos de orçamento, contrato e galeria via WhatsApp ativos."
                  : `${analytics.counts.pendingMessagesFallbackCount} aviso(s) encaminhado(s) via fallback de e-mail.`}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-background p-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="inline-flex items-center gap-2 font-medium text-foreground">
                  <HardDrive className="h-4 w-4 text-accent-text" />
                  Cota Cloudflare R2
                </span>
                <span className="font-semibold text-foreground fg-tabular">
                  {usedGb} / {limitGb} GB
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                Plano atual:{" "}
                <strong className="text-foreground">
                  {photographer.planTier}
                </strong>
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-background p-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="inline-flex items-center gap-2 font-medium text-foreground">
                  <Wallet className="h-4 w-4 text-accent-text" />
                  Gateway Mercado Pago
                </span>
                <Badge
                  variant={
                    photographer.activeGatewayStatus === "APPROVED"
                      ? "success"
                      : "warning"
                  }
                >
                  {photographer.activeGatewayStatus === "APPROVED"
                    ? "Conectado"
                    : "Pendente"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {analytics.counts.proposalsCount} orçamento(s) ·{" "}
                {analytics.counts.activeContractsCount} contrato(s) ativo(s) ·{" "}
                {analytics.counts.galleriesCount} galeria(s).
              </p>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

export default async function DashboardOverviewPage() {
  const photographer = await requirePhotographerSession();

  return (
    <div className="space-y-8">
      {/* Cabeçalho Editorial da Visão Geral */}
      <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-border pb-6">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-accent-text">
            /Painel Executivo do Estúdio
          </p>
          <h2 className="fg-editorial-two-tone text-3xl sm:text-4xl font-semibold">
            Olá,{" "}
            <span className="fg-muted-clause font-serif italic font-normal">
              {photographer.studioName || photographer.name}
            </span>
          </h2>
          <p className="text-base text-muted-foreground max-w-2xl leading-relaxed">
            Acompanhe faturamento mensal, receita exclusiva de fotos extras,
            conversão de propostas e margem real descontando as despesas por
            evento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Button asChild variant="secondary" className="min-h-[44px]">
            <Link href="/settings">
              <Settings className="h-4 w-4" />
              Configurações &amp; WhatsApp
            </Link>
          </Button>
          <Button asChild variant="accent" className="min-h-[44px]">
            <Link href="/galleries">
              <Images className="h-4 w-4" />
              Ir para Galerias
            </Link>
          </Button>
        </div>
      </section>

      <Suspense fallback={<DashboardAnalyticsFallback />}>
        <DashboardAnalyticsContent photographer={photographer} />
      </Suspense>
    </div>
  );
}
