"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Coins,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import type { AdminOverviewData } from "@/modules/admin/api";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { useAdminToast } from "@/components/admin/admin-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";

interface AdminOverviewClientProps {
  initialData: AdminOverviewData;
}

type SeriesMetric = "gmv" | "platformSplitRevenue" | "extraPhotosGmv";

const METRIC_LABELS: Record<SeriesMetric, string> = {
  gmv: "GMV Transacionado",
  platformSplitRevenue: "Receita de Split SaaS",
  extraPhotosGmv: "GMV Fotos Extras",
};

export function AdminOverviewClient({ initialData }: AdminOverviewClientProps) {
  const [data, setData] = useState<AdminOverviewData>(initialData);
  const [activeTab, setActiveTab] = useState<"summary" | "analytics">("summary");
  const [selectedMetric, setSelectedMetric] = useState<SeriesMetric>("gmv");
  const [isRefreshing, startRefresh] = useTransition();
  const { notify } = useAdminToast();

  const { kpis, planBreakdown, monthlySeries, alerts, infra, recentAuditLogs } =
    data;

  const maxBarValue = Math.max(
    1,
    ...monthlySeries.map((bucket) => bucket[selectedMetric])
  );

  function handleRefresh() {
    startRefresh(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/overview",
        { cache: "no-store" },
        "admin"
      );
      if (!res.ok) {
        notify({
          title: "Falha ao atualizar indicadores",
          description: "Não foi possível consultar o servidor agora.",
          tone: "error",
        });
        return;
      }
      const next = (await res.json()) as AdminOverviewData;
      setData(next);
      notify({
        title: "Cockpit atualizado",
        description: "Métricas SaaS, R2 e filas sincronizadas.",
        tone: "success",
      });
    });
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho Executivo (frame 13:4) */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Visão global
          </h1>
          <p className="text-base text-muted-foreground max-w-2xl">
            Acompanhe estúdios, pagamentos e operação da plataforma.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="min-h-11 gap-2 cursor-pointer"
          >
            <RefreshCw
              className={cn("h-4 w-4", isRefreshing && "animate-spin")}
            />
            {isRefreshing ? "Atualizando..." : "Atualizar métricas"}
          </Button>
          <Button
            asChild
            className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover"
          >
            <Link href="/admin/tenants">
              Gerir estúdios
              <ArrowUpRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </section>

      {/* Abas Resumo e Evolução (frame 13:4) */}
      <div role="tablist" aria-label="Visões da plataforma" className="inline-flex flex-wrap gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "summary"}
          onClick={() => setActiveTab("summary")}
        >
          Resumo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "analytics"}
          onClick={() => setActiveTab("analytics")}
        >
          Atividade e evolução
        </button>
      </div>

      {/* KPIs Executivos Primários */}
      <section aria-label="Indicadores executivos">
        <div className="desktop-studio-kpis grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card tone="lime">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">
                  MRR Estimado
                </span>
                <TrendingUp className="h-5 w-5 text-accent-text" />
              </div>
              <p className="font-serif text-3xl font-medium tabular-nums text-foreground">
                {formatCurrencyBrl(kpis.mrr)}
              </p>
              <p className="text-sm text-muted-foreground">
                ARR: {formatCurrencyBrl(kpis.arr)} · ARPU:{" "}
                {formatCurrencyBrl(kpis.arpu)}
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">
                  Receita de Split SaaS
                </span>
                <Coins className="h-5 w-5 text-accent-text" />
              </div>
              <p className="font-serif text-3xl font-medium tabular-nums text-foreground">
                {formatCurrencyBrl(kpis.platformSplitTotal)}
              </p>
              <p className="text-sm text-muted-foreground">
                Mês atual: {formatCurrencyBrl(kpis.platformSplitCurrentMonth)} ·
                GMV: {formatCurrencyBrl(kpis.gmvTotal)}
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">
                  Estúdios na Base
                </span>
                <Building2 className="h-5 w-5 text-accent-text" />
              </div>
              <p className="font-serif text-3xl font-medium tabular-nums text-foreground">
                {kpis.activeTenants}{" "}
                <span className="text-lg font-normal text-muted-foreground">
                  / {kpis.totalTenants} ativos
                </span>
              </p>
              <p className="text-sm text-muted-foreground">
                Novos (30d): +{kpis.newTenantsLast30d} · Suspensos:{" "}
                {kpis.suspendedTenants} ({kpis.churnRatePercent}%)
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">
                  Armazenamento R2 Global
                </span>
                <HardDrive className="h-5 w-5 text-accent-text" />
              </div>
              <p className="font-serif text-3xl font-medium tabular-nums text-foreground">
                {formatBytesToGb(kpis.storageUsedBytesTotal)} GB
              </p>
              <p className="text-sm text-muted-foreground">
                Cota contratada: {formatBytesToGb(kpis.storageLimitBytesTotal)}{" "}
                GB · {kpis.totalPhotosCount} fotos
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Atividade Recente em largura total logo após os 4 KPIs (frame 13:4) */}
      <section aria-label="Atividade recente">
        <Card className="border-border bg-card overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between gap-4 pb-3">
            <div>
              <CardTitle className="font-serif text-2xl font-medium flex items-center gap-2">
                <Activity className="h-5 w-5 text-accent-text" aria-hidden="true" />
                Atividade recente
              </CardTitle>
            </div>
            <Link
              href="/admin/audit"
              className="inline-flex min-h-10 items-center text-sm font-semibold text-accent-text hover:underline"
            >
              Trilha completa →
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {alerts.length > 0 && (
              <div className="space-y-2">
                {alerts.map((alert) => (
                  <Link
                    key={alert.id}
                    href={alert.href}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-lg border px-4 py-3 transition-colors hover:bg-secondary/40",
                      alert.severity === "critical"
                        ? "border-fg-danger-border bg-fg-danger-bg text-fg-danger-text"
                        : "border-fg-warning-border bg-fg-warning-bg text-fg-warning-text"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {alert.severity === "critical" ? (
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-fg-danger-text" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-fg-warning-text" aria-hidden="true" />
                      )}
                      <div>
                        <p className="text-sm font-semibold text-foreground">{alert.title}</p>
                        <p className="text-sm text-muted-foreground">{alert.description}</p>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            )}

            <div className="table-wrapper" tabIndex={0} role="region" aria-label="Atividade recente da plataforma">
              <table className="fotogem-table">
                <thead>
                  <tr>
                    <th>Registro</th>
                    <th>Operador / Estúdio</th>
                    <th>Data</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-muted-foreground">
                        Nenhuma ação registrada até o momento.
                      </td>
                    </tr>
                  ) : (
                    recentAuditLogs.slice(0, 5).map((log) => (
                      <tr key={log.id}>
                        <td className="font-medium text-foreground">{log.summary}</td>
                        <td className="text-muted-foreground">
                          {log.adminEmail}
                        </td>
                        <td className="whitespace-nowrap tabular-nums text-muted-foreground">
                          {new Date(log.createdAt).toLocaleString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="inline-flex rounded-full bg-secondary px-2.5 py-0.5 text-sm font-medium text-foreground">
                            Concluído
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Saúde da Operação logo após a tabela (frame 13:4) */}
      <section aria-label="Saúde da operação">
        <Card className="border-border bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="font-serif text-2xl font-medium flex items-center gap-2">
              <Server className="h-5 w-5 text-accent-text" />
              Saúde da operação
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[
              {
                label: "Banco PostgreSQL (Prisma)",
                ok: infra.databaseOnline,
                detail: infra.databaseOnline ? "Conectado" : "Indisponível",
              },
              {
                label: "Armazenamento de Mídia",
                ok: true,
                detail:
                  infra.storageMode === "r2"
                    ? "Cloudflare R2 Produção"
                    : "Fallback R2 Local",
              },
              {
                label: "Gateway Asaas Master",
                ok: infra.asaasMasterConfigured,
                detail: infra.asaasMasterConfigured
                  ? infra.asaasBaseUrl
                  : "Modo Sandbox Simulado",
              },
              {
                label: "Evolution API v2 Master",
                ok: infra.evolutionConfigured,
                detail: infra.evolutionConfigured
                  ? infra.evolutionBaseUrl
                  : "Sem URL configurada",
              },
              {
                label: "Resend Transacional",
                ok: infra.resendConfigured,
                detail: infra.resendConfigured ? "Ativo" : "Fallback Log",
              },
              {
                label: "Redis / Filas BullMQ",
                ok: infra.queues.redisReachable,
                detail: infra.queues.redisReachable
                  ? `Img ${infra.queues.imageQueueWaiting}w/${infra.queues.imageQueueFailed}f · WA ${infra.queues.whatsappQueueWaiting}w/${infra.queues.whatsappQueueFailed}f`
                  : "Redis desconectado",
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{item.label}</p>
                  <p className="text-sm text-muted-foreground truncate">{item.detail}</p>
                </div>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-medium",
                    item.ok
                      ? "border-fg-success-border bg-fg-success-bg text-fg-success-text"
                      : "border-fg-warning-border bg-fg-warning-bg text-fg-warning-text"
                  )}
                >
                  {item.ok ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Database className="h-4 w-4" aria-hidden="true" />
                  )}
                  {item.ok ? "OK" : "Atenção"}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      {/* Evolução de Volume + Distribuição de Planos na aba secundária ou abaixo */}
      {activeTab === "analytics" && (
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7 border-border bg-card">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="font-serif text-2xl font-medium">
                Evolução de Volume (6 meses)
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Receita de contratos, upsell de fotos extras e novos estúdios.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {(Object.keys(METRIC_LABELS) as SeriesMetric[]).map((metric) => (
                <button
                  key={metric}
                  type="button"
                  onClick={() => setSelectedMetric(metric)}
                  aria-pressed={selectedMetric === metric}
                  className={cn(
                    "min-h-11 sm:min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    selectedMetric === metric
                      ? "border-transparent bg-accent text-accent-foreground shadow-xs"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {metric === "gmv"
                    ? "GMV"
                    : metric === "platformSplitRevenue"
                    ? "Split"
                    : "Extras"}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="grid grid-cols-6 gap-3 items-end pt-4 min-h-[220px]">
              {monthlySeries.map((bucket) => {
                const value = bucket[selectedMetric];
                const heightPercent = Math.max(
                  6,
                  Math.round((value / maxBarValue) * 100)
                );

                return (
                  <div
                    key={bucket.monthKey}
                    className="flex flex-col items-center gap-2 min-w-0"
                  >
                    <span className="text-sm font-medium tabular-nums text-foreground truncate max-w-full">
                      {value >= 1000
                        ? `R$${(value / 1000).toFixed(1)}k`
                        : `R$${Math.round(value)}`}
                    </span>
                    <div className="w-full h-36 flex items-end rounded-xl bg-secondary/75 p-1.5">
                      <div
                        style={{ height: `${heightPercent}%` }}
                        className="w-full rounded-lg bg-primary dark:bg-accent transition-[height] duration-300"
                        title={`${bucket.fullLabel}: ${formatCurrencyBrl(value)}`}
                      />
                    </div>
                    <span className="text-sm font-medium text-muted-foreground">
                      {bucket.shortLabel}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Tabela acessível invisível para leitores de tela */}
            <div className="visually-hidden">
              <table>
                <caption>Resumo financeiro mensal dos últimos 6 meses</caption>
                <thead>
                  <tr>
                    <th>Mês</th>
                    <th>GMV</th>
                    <th>Split SaaS</th>
                    <th>Extras</th>
                    <th>Novos Estúdios</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlySeries.map((b) => (
                    <tr key={b.monthKey}>
                      <td>{b.fullLabel}</td>
                      <td>{formatCurrencyBrl(b.gmv)}</td>
                      <td>{formatCurrencyBrl(b.platformSplitRevenue)}</td>
                      <td>{formatCurrencyBrl(b.extraPhotosGmv)}</td>
                      <td>{b.newTenantsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-3">
              <div>
                <p className="text-sm text-muted-foreground">Contratos (GMV)</p>
                <p className="text-lg font-semibold tabular-nums">
                  {formatCurrencyBrl(kpis.contractGmvTotal)}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Fotos Extras (GMV)</p>
                <p className="text-lg font-semibold tabular-nums">
                  {formatCurrencyBrl(kpis.extraPhotosGmvTotal)}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Repasse Fotógrafos</p>
                <p className="text-lg font-semibold tabular-nums">
                  {formatCurrencyBrl(kpis.netToPhotographersTotal)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-5 border-border bg-card">
          <CardHeader>
            <CardTitle className="font-serif text-2xl font-medium">
              Distribuição de Planos & Nuvem
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Adesão por faixa e ocupação global do bucket Cloudflare R2.
            </p>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-col sm:flex-row items-center gap-5 rounded-xl border border-border bg-secondary/30 p-4">
              <div className="progress-ring-container shrink-0">
                <progress
                  className="progress-ring"
                  value={Math.min(100, kpis.storageUsagePercent)}
                  max={100}
                  aria-label="Percentual de uso global de armazenamento R2"
                  style={
                    {
                      "--progress-value": Math.min(
                        100,
                        kpis.storageUsagePercent
                      ),
                      "--progress-max": 100,
                      "--progress-ring-size": "7.5rem",
                    } as React.CSSProperties
                  }
                />
                <div className="progress-ring-content">
                  <span className="block font-serif text-2xl font-semibold text-foreground">
                    {kpis.storageUsagePercent}%
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    R2 usado
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-center sm:text-left">
                <p className="text-base font-semibold text-foreground">
                  {kpis.asaasApprovedCount} subcontas Asaas ativas
                </p>
                <p className="text-sm text-muted-foreground">
                  {kpis.whatsappConnectedCount}{" "}
                  {kpis.whatsappConnectedCount === 1
                    ? "estúdio conectado ao"
                    : "estúdios conectados ao"}{" "}
                  Evolution WhatsApp · {kpis.totalClientsCount} clientes finais
                </p>
                <Link
                  href="/admin/infrastructure"
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-text hover:underline"
                >
                  Ver ranking de armazenamento R2 →
                </Link>
              </div>
            </div>

            <div className="space-y-4">
              {planBreakdown.map((plan) => (
                <div key={plan.tier} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-foreground">
                      {plan.displayName}{" "}
                      <span className="font-normal text-muted-foreground">
                        ({plan.activeCount} ativos)
                      </span>
                    </span>
                    <span className="font-medium tabular-nums text-foreground">
                      {formatCurrencyBrl(plan.mrrContribution)} ({plan.sharePercent}
                      %)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary dark:bg-accent"
                      style={{ width: `${Math.min(100, plan.sharePercent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>
      )}
    </div>
  );
}

