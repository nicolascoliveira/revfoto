"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { BarChart3, Sparkles, TrendingUp } from "lucide-react";
import { formatCurrencyBrl } from "@/lib/utils";
import type { StudioDashboardAnalytics } from "@/services/dashboard.service";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface StudioAnalyticsChartsProps {
  monthlySeries: StudioDashboardAnalytics["monthlySeries"];
  totals: StudioDashboardAnalytics["totals"];
  conversion: StudioDashboardAnalytics["conversion"];
  commercialBreakdown?: StudioDashboardAnalytics["commercialBreakdown"];
}

function getBarHeightPercent(value: number, maxValue: number): number {
  if (maxValue <= 0 || value <= 0) return 0;
  return Math.max(6, Math.round((value / maxValue) * 100));
}

export function StudioAnalyticsCharts({
  monthlySeries,
  totals,
  conversion,
  commercialBreakdown,
}: StudioAnalyticsChartsProps) {
  const defaultSelectedIndex = useMemo(() => {
    for (let i = monthlySeries.length - 1; i >= 0; i -= 1) {
      const m = monthlySeries[i];
      if (m && (m.grossRevenue > 0 || m.expensesTotal > 0)) {
        return i;
      }
    }
    return Math.max(0, monthlySeries.length - 1);
  }, [monthlySeries]);

  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number>(
    defaultSelectedIndex
  );

  const selectedMonth =
    monthlySeries[selectedMonthIdx] ??
    monthlySeries[monthlySeries.length - 1] ??
    null;

  const maxMonthlyCombined = useMemo(() => {
    let peak = 0;
    for (const item of monthlySeries) {
      peak = Math.max(peak, item.grossRevenue, item.expensesTotal);
    }
    return peak > 0 ? peak : 1000;
  }, [monthlySeries]);

  const maxExtraMonthly = useMemo(() => {
    let peak = 0;
    for (const item of monthlySeries) {
      peak = Math.max(peak, item.extraPhotosRevenue);
    }
    return peak > 0 ? peak : 500;
  }, [monthlySeries]);

  const clampedConversion = Math.min(
    100,
    Math.max(0, conversion.conversionRatePercent)
  );

  return (
    <section aria-label="Gráficos de desempenho e receita" className="grid gap-6 xl:grid-cols-12">
      {/* 1. Gráfico de Faturamento Mensal vs. Despesas */}
      <Card className="xl:col-span-7 min-w-0">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="inline-flex items-center gap-2.5">
                <BarChart3 className="h-5 w-5 text-accent-text" />
                Faturamento Mensal &amp; Despesas
              </CardTitle>
              <CardDescription>
                Receita bruta confirmada (entradas, parcelas e extras) comparada
                às despesas lançadas nos últimos 6 meses.
              </CardDescription>
            </div>
            <Badge variant="outline">6 meses</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Legenda monocromática escalonada (paleta Enquadra) */}
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="inline-flex items-center gap-2 text-foreground">
              <span className="h-3 w-3 rounded-sm bg-primary" />
              Faturamento bruto
            </span>
            <span className="inline-flex items-center gap-2 text-foreground">
              <span className="h-3 w-3 rounded-sm bg-fg-chart-secondary" />
              Fotos extras
            </span>
            <span className="inline-flex items-center gap-2 text-foreground">
              <span className="h-3 w-3 rounded-sm bg-fg-chart-tertiary" aria-hidden="true" />
              Despesas
            </span>
          </div>

          {/* Área de barras responsiva sem overflow horizontal */}
          <div className="rounded-2xl border border-border bg-background p-4">
            <div
              className="grid grid-cols-6 gap-2 sm:gap-4 items-end h-52 pt-4"
              role="group"
              aria-label="Colunas mensais de faturamento e despesas"
            >
              {monthlySeries.map((month, idx) => {
                const grossHeight = getBarHeightPercent(
                  month.grossRevenue,
                  maxMonthlyCombined
                );
                const extraHeight = getBarHeightPercent(
                  month.extraPhotosRevenue,
                  maxMonthlyCombined
                );
                const expenseHeight = getBarHeightPercent(
                  month.expensesTotal,
                  maxMonthlyCombined
                );
                const isSelected = idx === selectedMonthIdx;

                return (
                  <button
                    key={month.monthKey}
                    type="button"
                    onClick={() => setSelectedMonthIdx(idx)}
                    onMouseEnter={() => setSelectedMonthIdx(idx)}
                    aria-pressed={isSelected}
                    aria-label={`${month.fullLabel}: faturamento ${formatCurrencyBrl(
                      month.grossRevenue
                    )}, fotos extras ${formatCurrencyBrl(
                      month.extraPhotosRevenue
                    )}, despesas ${formatCurrencyBrl(month.expensesTotal)}`}
                    className={`group flex flex-col items-center justify-end h-full min-h-[44px] rounded-lg px-1 py-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected ? "bg-secondary/90" : "hover:bg-secondary/50"
                    }`}
                  >
                    <div className="flex items-end justify-center gap-1 w-full flex-1 border-b border-border pb-1.5">
                      <span
                        className="w-2.5 sm:w-3.5 rounded-t-sm bg-primary transition-[height,opacity] duration-300"
                        style={{
                          height: `${grossHeight > 0 ? grossHeight : 3}%`,
                          opacity: grossHeight > 0 ? 1 : 0.22,
                        }}
                      />
                      <span
                        className="w-2 sm:w-3 rounded-t-sm bg-fg-chart-secondary transition-[height,opacity] duration-300"
                        style={{
                          height: `${extraHeight > 0 ? extraHeight : 3}%`,
                          opacity: extraHeight > 0 ? 1 : 0.28,
                        }}
                      />
                      <span
                        className="w-2.5 sm:w-3.5 rounded-t-sm bg-fg-chart-tertiary transition-[height,opacity] duration-300"
                        style={{
                          height: `${expenseHeight > 0 ? expenseHeight : 3}%`,
                          opacity: expenseHeight > 0 ? 1 : 0.28,
                        }}
                      />
                    </div>
                    <span
                      className={`mt-2 text-sm tabular-nums ${
                        isSelected
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {month.shortLabel.split("/")[0]}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Painel detalhado do mês selecionado (desktop & touch) */}
            {selectedMonth && (
              <div className="mt-4 grid gap-3 sm:grid-cols-4 rounded-lg border border-border bg-card p-3.5">
                <div>
                  <p className="text-sm text-muted-foreground">Período</p>
                  <p className="text-sm font-semibold text-foreground">
                    {selectedMonth.fullLabel}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Bruto</p>
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    {formatCurrencyBrl(selectedMonth.grossRevenue)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Despesas</p>
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    {formatCurrencyBrl(selectedMonth.expensesTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Lucro real</p>
                  <p
                    className={`text-sm font-semibold tabular-nums ${
                      selectedMonth.netProfit >= 0
                        ? "text-fg-success-text"
                        : "text-destructive"
                    }`}
                  >
                    {formatCurrencyBrl(selectedMonth.netProfit)}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Tabela acessível invisível visualmente para leitores de tela */}
          <div className="visually-hidden">
            <table>
              <caption>Faturamento mensal e despesas do estúdio</caption>
              <thead>
                <tr>
                  <th>Mês</th>
                  <th>Faturamento bruto</th>
                  <th>Fotos extras</th>
                  <th>Despesas</th>
                  <th>Lucro líquido real</th>
                </tr>
              </thead>
              <tbody>
                {monthlySeries.map((m) => (
                  <tr key={m.monthKey}>
                    <td>{m.fullLabel}</td>
                    <td>{formatCurrencyBrl(m.grossRevenue)}</td>
                    <td>{formatCurrencyBrl(m.extraPhotosRevenue)}</td>
                    <td>{formatCurrencyBrl(m.expensesTotal)}</td>
                    <td>{formatCurrencyBrl(m.netProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* 2. Taxa de Conversão de Propostas (Progress Ring MWG) */}
      <Card className="xl:col-span-5 min-w-0">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="inline-flex items-center gap-2.5">
                <TrendingUp className="h-5 w-5 text-accent-text" />
                Taxa de Conversão de Propostas
              </CardTitle>
              <CardDescription>
                Relação entre orçamentos aceitos/assinados e o total de
                propostas enviadas pelo estúdio.
              </CardDescription>
            </div>
            <Badge variant="outline">
              {conversion.evaluatedCount} avaliada(s)
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col sm:flex-row items-center gap-6 rounded-xl border border-border bg-background p-5">
            <div className="progress-ring-container shrink-0">
              <progress
                className="progress-ring"
                max={100}
                value={clampedConversion}
                aria-label={`Taxa de conversão de propostas: ${clampedConversion.toFixed(
                  1
                )}%`}
                style={
                  {
                    "--progress-value": clampedConversion,
                  } as CSSProperties
                }
              >
                {clampedConversion.toFixed(1)}%
              </progress>
              <div className="progress-ring-content" aria-hidden="true">
                <span className="block font-serif text-3xl font-medium text-foreground tabular-nums">
                  {clampedConversion.toFixed(1).replace(".", ",")}%
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  Conversão
                </span>
              </div>
            </div>

            <dl className="grid w-full gap-3 text-sm">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <dt className="text-muted-foreground">Fechadas / Assinadas</dt>
                <dd className="font-semibold text-foreground tabular-nums">
                  {conversion.acceptedCount}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <dt className="text-muted-foreground">Em aberto (enviadas)</dt>
                <dd className="font-semibold text-foreground tabular-nums">
                  {conversion.pendingCount}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <dt className="text-muted-foreground">Expiradas / canceladas</dt>
                <dd className="font-semibold text-foreground tabular-nums">
                  {conversion.lostCount}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Ticket médio fechado</dt>
                <dd className="font-semibold text-accent-text fg-tabular">
                  {formatCurrencyBrl(conversion.averageAcceptedTicket)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-border bg-background p-3.5">
              <p className="text-sm text-muted-foreground">
                Faturamento acumulado
              </p>
              <p className="mt-1 font-serif text-2xl font-medium text-foreground tabular-nums">
                {formatCurrencyBrl(totals.grossRevenue)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3.5">
              <p className="text-sm text-muted-foreground">
                Lucro líquido real
              </p>
              <p
                className={`mt-1 font-serif text-2xl font-medium tabular-nums ${
                  totals.netProfit >= 0
                    ? "text-fg-success-text"
                    : "text-destructive"
                }`}
              >
                {formatCurrencyBrl(totals.netProfit)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Receita Gerada Exclusivamente com Fotos Extras */}
      <Card className="xl:col-span-12 min-w-0">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="inline-flex items-center gap-2.5">
                <Sparkles className="h-5 w-5 text-accent-text" aria-hidden="true" />
                Receita Gerada Apenas com Fotos Extras
              </CardTitle>
              <CardDescription>
                Acompanhamento exclusivo do faturamento de upsell gerado após o
                fechamento dos contratos nas galerias de prova e entrega.
              </CardDescription>
            </div>
            <Badge variant="outline">
              {totals.extraOrdersCount} pedido(s) extra(s) quitado(s)
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-12 items-center">
          <div className="lg:col-span-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div className="rounded-[20px] bg-fg-pine p-4 text-fg-cream">
              <p className="text-sm text-fg-cream-muted">
                Total em fotos extras
              </p>
              <p className="mt-1 font-serif text-3xl font-medium text-accent fg-tabular">
                {formatCurrencyBrl(totals.extraPhotosRevenue)}
              </p>
              <p className="mt-1 text-sm text-fg-cream-muted">
                Neste mês:{" "}
                <strong className="text-fg-cream fg-tabular">
                  {formatCurrencyBrl(totals.monthlyExtraCurrent)}
                </strong>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-border bg-background p-3.5">
                <p className="text-sm text-muted-foreground">Participação</p>
                <p className="mt-1 font-serif text-2xl font-medium text-foreground fg-tabular">
                  {totals.extraSharePercent.toFixed(1).replace(".", ",")}%
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-background p-3.5">
                <p className="text-sm text-muted-foreground">Ticket extra</p>
                <p className="mt-1 font-serif text-2xl font-medium text-foreground fg-tabular">
                  {formatCurrencyBrl(totals.averageExtraOrderTicket)}
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-2xl border border-border bg-background p-4 space-y-3">
            {monthlySeries.map((month) => {
              const barPct = getBarHeightPercent(
                month.extraPhotosRevenue,
                maxExtraMonthly
              );
              return (
                <div
                  key={month.monthKey}
                  className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3"
                >
                  <span className="text-sm font-medium text-foreground fg-tabular">
                    {month.shortLabel}
                  </span>
                  <div className="h-4 w-full rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary dark:bg-accent transition-[width] duration-300"
                      style={{
                        width: `${month.extraPhotosRevenue > 0 ? barPct : 0}%`,
                      }}
                    />
                  </div>
                  <span className="text-sm font-semibold text-foreground tabular-nums text-right min-w-[6.5rem]">
                    {formatCurrencyBrl(month.extraPhotosRevenue)}
                  </span>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {commercialBreakdown && (
        <Card className="xl:col-span-12 min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <CardTitle>Decomposição Comercial (Meios, Gateways &amp; Modos)</CardTitle>
                <CardDescription>
                  Distribuição das receitas confirmadas por meio de pagamento, gateway ativo
                  e desempenho das galerias em Modo A vs. Modo B.
                </CardDescription>
              </div>
              <Badge variant="outline">Analytics Comercial</Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-border bg-background p-4 space-y-3">
              <p className="text-sm font-semibold text-foreground">Por Meio de Pagamento</p>
              {commercialBreakdown.byMethod.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sem recebimentos confirmados ainda.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {commercialBreakdown.byMethod.map((row) => (
                    <li
                      key={row.method}
                      className="flex items-center justify-between gap-2 border-b border-border/70 pb-1.5 last:border-b-0 last:pb-0"
                    >
                      <span className="text-foreground">
                        {row.method === "PIX"
                          ? "Pix"
                          : row.method === "CREDIT_CARD"
                            ? "Cartão de Crédito"
                            : row.method === "BOLETO"
                              ? "Boleto"
                              : row.method}{" "}
                        ({row.count})
                      </span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatCurrencyBrl(row.grossRevenue)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-border bg-background p-4 space-y-3">
              <p className="text-sm font-semibold text-foreground">Por Gateway &amp; Taxas</p>
              {commercialBreakdown.byGateway.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma transação processada.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {commercialBreakdown.byGateway.map((row) => (
                    <li
                      key={row.provider}
                      className="flex items-center justify-between gap-2 border-b border-border/70 pb-1.5 last:border-b-0 last:pb-0"
                    >
                      <span className="text-foreground">
                        {row.provider === "MERCADOPAGO" ||
                        row.provider === "MERCADO_PAGO"
                          ? "Mercado Pago"
                          : row.provider === "ASAAS"
                            ? "Asaas"
                            : row.provider}{" "}
                        ({row.count})
                      </span>
                      <span className="text-right tabular-nums">
                        <strong className="block font-semibold text-foreground">
                          {formatCurrencyBrl(row.grossRevenue)}
                        </strong>
                        <span className="text-sm text-muted-foreground">
                          Taxa: {formatCurrencyBrl(row.gatewayFeeTotal)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-border bg-background p-4 space-y-3">
              <p className="text-sm font-semibold text-foreground">Galerias Modo A vs. Modo B</p>
              <ul className="space-y-2 text-sm">
                {commercialBreakdown.byGalleryMode.map((row) => (
                  <li
                    key={row.mode}
                    className="flex items-center justify-between gap-2 border-b border-border/70 pb-1.5 last:border-b-0 last:pb-0"
                  >
                    <div>
                      <p className="font-medium text-foreground">
                        {row.mode === "PROOFING_FIRST" ? "Modo A · Seleção Primeiro" : "Modo B · Download Direto"}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {row.galleriesCount} galeria(s) · {row.extraOrdersCount} extra(s)
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatCurrencyBrl(row.extraRevenue)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}

