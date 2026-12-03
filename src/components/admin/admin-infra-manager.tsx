"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  HardDrive,
  Images,
  MessageSquare,
  RefreshCw,
  Server,
  WifiOff,
} from "lucide-react";
import type { getAdminInfrastructureAndMessagingData } from "@/services/admin.service";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { useAdminHref } from "@/components/admin/admin-routing-context";
import { useAdminToast } from "@/components/admin/admin-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn, formatBytesToGb } from "@/lib/utils";

type InfraData = Awaited<
  ReturnType<typeof getAdminInfrastructureAndMessagingData>
>;

interface AdminInfraManagerProps {
  initialData: InfraData;
}

type InfraTabId = "storage" | "galleries" | "messaging" | "webhooks";

const INFRA_TABS: Array<{ id: InfraTabId; label: string }> = [
  { id: "storage", label: "Ranking R2 por Estúdio" },
  { id: "galleries", label: "Maiores Galerias" },
  { id: "messaging", label: "Monitor de Mensageria" },
  { id: "webhooks", label: "Webhooks & Retry" },
];

export function AdminInfraManager({ initialData }: AdminInfraManagerProps) {
  const router = useRouter();
  const { notify } = useAdminToast();
  const adminHref = useAdminHref();
  const [data, setData] = useState<InfraData>(initialData);
  const [activeTab, setActiveTab] = useState<InfraTabId>("storage");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [channelFilter, setChannelFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);
  const [retryingWebhookId, setRetryingWebhookId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const filteredMessages = useMemo(() => {
    return data.messageLogs.filter((m) => {
      if (channelFilter !== "ALL" && m.channel !== channelFilter) return false;
      if (statusFilter !== "ALL" && m.status !== statusFilter) return false;
      return true;
    });
  }, [data.messageLogs, channelFilter, statusFilter]);

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const nextIdx = (idx + 1) % INFRA_TABS.length;
      const next = INFRA_TABS[nextIdx];
      if (next) {
        setActiveTab(next.id);
        tabRefs.current[nextIdx]?.focus();
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prevIdx = (idx - 1 + INFRA_TABS.length) % INFRA_TABS.length;
      const prev = INFRA_TABS[prevIdx];
      if (prev) {
        setActiveTab(prev.id);
        tabRefs.current[prevIdx]?.focus();
      }
    }
  }

  function handleTenantAction(
    tenantId: string,
    action: "recalculate_storage" | "reset_whatsapp"
  ) {
    setBusyTenantId(tenantId);
    startTransition(async () => {
      const res = await fetchWithSessionGuard(
        `/api/admin/tenants/${tenantId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        storageUsedBytes?: number;
      };

      setBusyTenantId(null);

      if (!res.ok) {
        notify({
          title: "Erro na ação de infraestrutura",
          description: payload.error ?? "Falha ao executar comando.",
          tone: "error",
        });
        return;
      }

      if (action === "recalculate_storage") {
        setData((prev) => ({
          ...prev,
          tenantStorageRanking: prev.tenantStorageRanking.map((row) => {
            if (row.id !== tenantId) return row;
            const nextUsed = payload.storageUsedBytes ?? row.storageUsedBytes;
            const nextPct =
              row.storageLimitBytes > 0
                ? Math.round((nextUsed / row.storageLimitBytes) * 10000) / 100
                : 0;
            return {
              ...row,
              storageUsedBytes: nextUsed,
              usagePercent: nextPct,
            };
          }),
        }));
      } else {
        setData((prev) => ({
          ...prev,
          tenantStorageRanking: prev.tenantStorageRanking.map((row) =>
            row.id === tenantId ? { ...row, evolutionConnected: false } : row
          ),
        }));
      }

      router.refresh();
      notify({
        title:
          action === "recalculate_storage"
            ? "R2 recalculado"
            : "WhatsApp desconectado",
        description:
          action === "recalculate_storage"
            ? "Ocupação de armazenamento reconciliada com sucesso."
            : "Sessão Evolution encerrada remotamente.",
        tone: "success",
      });
    });
  }

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-6 space-y-1">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
          Infraestrutura, Filas & Canais
        </p>
        <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground">
          Cloudflare R2, BullMQ & Mensageria
        </h2>
        <p className="text-base text-muted-foreground">
          Audite consumo real de storage por estúdio, galerias mais pesadas,
          filas Redis e disparos WhatsApp/E-mail.
        </p>
      </section>

      {/* Cards de Infraestrutura */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Modo Storage</span>
              <HardDrive className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium">
              {data.storageMode === "r2"
                ? "Cloudflare R2"
                : "Local Fallback R2"}
            </p>
            <p className="text-sm text-muted-foreground">
              {data.tenantStorageRanking.length} estúdios monitorados
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                Fila Imagens (Sharp)
              </span>
              <Server className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {data.queues.imageQueueWaiting} aguardo ·{" "}
              {data.queues.imageQueueFailed} falhas
            </p>
            <p className="text-sm text-muted-foreground">
              Redis: {data.queues.redisReachable ? "Conectado" : "Offline"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                Fila WhatsApp
              </span>
              <Activity className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {data.queues.whatsappQueueWaiting} aguardo ·{" "}
              {data.queues.whatsappQueueFailed} falhas
            </p>
            <p className="text-sm text-muted-foreground">
              Evolution API v2 + BullMQ
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                Mensagens (Amostra {data.messagingStats.totalSampled})
              </span>
              <MessageSquare className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {data.messagingStats.whatsappDelivered} WA ·{" "}
              {data.messagingStats.emailDelivered} E-mail
            </p>
            <p className="text-sm text-muted-foreground">
              Falhas recentes: {data.messagingStats.failedMessages}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs Single-Row WAI-ARIA */}
      <div
        role="tablist"
        aria-label="Módulos de infraestrutura"
        className="admin-tablist"
      >
        {INFRA_TABS.map((tab, idx) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`tab-infra-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-infra-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
            className="admin-tab"
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "storage" && (
        <div
          id="panel-infra-storage"
          role="tabpanel"
          aria-labelledby="tab-infra-storage"
        >
          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Ranking de armazenamento R2 por estúdio"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Plano'",
                    "--label-3": "'Uso / Cota'",
                    "--label-4": "'Ocupação'",
                    "--label-5": "'Galerias'",
                    "--label-6": "'WhatsApp'",
                    "--label-7": "'Ações'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Estúdio</th>
                    <th>Plano</th>
                    <th>Uso / Cota</th>
                    <th>Ocupação</th>
                    <th>Galerias</th>
                    <th>WhatsApp</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tenantStorageRanking.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link
                          href={adminHref(`/tenants/${row.id}`)}
                          className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold text-foreground hover:text-accent-text hover:underline"
                        >
                          {row.studioDisplay}
                        </Link>
                      </td>
                      <td>{row.planTier}</td>
                      <td className="tabular-nums">
                        {formatBytesToGb(row.storageUsedBytes)} /{" "}
                        {formatBytesToGb(row.storageLimitBytes)} GB
                      </td>
                      <td>
                        <span
                          className={cn(
                            "font-semibold tabular-nums",
                            row.usagePercent >= 85
                              ? "text-destructive"
                              : "text-foreground"
                          )}
                        >
                          {row.usagePercent}%
                        </span>
                      </td>
                      <td>{row.galleriesCount}</td>
                      <td>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium",
                            row.evolutionConnected
                              ? "bg-fg-success-bg text-fg-success-text"
                              : "bg-secondary text-muted-foreground"
                          )}
                        >
                          {row.evolutionConnected ? "Online" : "Offline"}
                        </span>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busyTenantId === row.id}
                            onClick={() =>
                              handleTenantAction(row.id, "recalculate_storage")
                            }
                            className="min-h-11 sm:min-h-9 cursor-pointer"
                          >
                            <RefreshCw
                              className={cn(
                                "mr-1.5 h-4 w-4",
                                busyTenantId === row.id && "animate-spin"
                              )}
                            />
                            Recalcular R2
                          </Button>
                          {row.evolutionConnected && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busyTenantId === row.id}
                              onClick={() =>
                                handleTenantAction(row.id, "reset_whatsapp")
                              }
                              className="min-h-11 sm:min-h-9 cursor-pointer"
                            >
                              <WifiOff className="mr-1.5 h-4 w-4" />
                              Resetar WA
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {activeTab === "galleries" && (
        <div
          id="panel-infra-galleries"
          role="tabpanel"
          aria-labelledby="tab-infra-galleries"
        >
          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Maiores galerias por tamanho"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Estúdio'",
                    "--label-3": "'Modo'",
                    "--label-4": "'Status'",
                    "--label-5": "'Fotos'",
                    "--label-6": "'Volume R2'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Galeria</th>
                    <th>Estúdio</th>
                    <th>Modo</th>
                    <th>Status</th>
                    <th>Fotos</th>
                    <th>Volume R2</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topGalleries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Nenhuma galeria armazenada até o momento.
                      </td>
                    </tr>
                  ) : (
                    data.topGalleries.map((g) => (
                      <tr key={g.id}>
                        <td className="font-semibold">
                          <span className="inline-flex items-center gap-2">
                            <Images className="h-4 w-4 text-accent-text" />
                            {g.title}
                          </span>
                        </td>
                        <td>
                          <Link
                            href={adminHref(`/tenants/${g.photographerId}`)}
                            className="inline-flex min-h-11 sm:min-h-0 items-center hover:text-accent-text hover:underline"
                          >
                            {g.studioDisplay}
                          </Link>
                        </td>
                        <td>
                          {g.mode === "PROOFING_FIRST" ? "Modo A" : "Modo B"}
                        </td>
                        <td>{g.status}</td>
                        <td>{g.photosCount}</td>
                        <td className="tabular-nums font-medium">
                          {formatBytesToGb(g.totalBytes)} GB
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {activeTab === "messaging" && (
        <div
          id="panel-infra-messaging"
          role="tabpanel"
          aria-labelledby="tab-infra-messaging"
          className="space-y-4"
        >
          <Card className="border-border bg-card">
            <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                aria-label="Filtrar por canal de mensageria"
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="ALL">Todos os canais</option>
                <option value="WHATSAPP_EVOLUTION">WhatsApp Evolution</option>
                <option value="EMAIL">E-mail (Resend)</option>
                <option value="SYSTEM_PANEL">Painel do Sistema</option>
              </select>
              <select
                aria-label="Filtrar por status do disparo"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="ALL">Todos status</option>
                <option value="QUEUED">Na fila (QUEUED)</option>
                <option value="DELIVERED">Entregue (DELIVERED)</option>
                <option value="FAILED">Falha (FAILED)</option>
              </select>
            </CardContent>
          </Card>

          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Logs globais de mensageria"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Canal & Evento'",
                    "--label-3": "'Destino'",
                    "--label-4": "'Status'",
                    "--label-5": "'Data'",
                    "--label-6": "'Erro / Resumo'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Estúdio</th>
                    <th>Canal & Evento</th>
                    <th>Destino</th>
                    <th>Status</th>
                    <th>Data</th>
                    <th>Erro / Resumo</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMessages.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Nenhum log de disparo encontrado para os filtros.
                      </td>
                    </tr>
                  ) : (
                    filteredMessages.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <Link
                            href={adminHref(`/tenants/${m.photographerId}`)}
                            className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold hover:text-accent-text hover:underline"
                          >
                            {m.studioDisplay}
                          </Link>
                        </td>
                        <td>
                          {m.channel} · {m.triggerEvent}
                        </td>
                        <td>{m.recipientPhone || m.recipientEmail || "—"}</td>
                        <td>
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium",
                              m.status === "FAILED"
                                ? "bg-fg-danger-bg text-fg-danger-text"
                                : m.status === "QUEUED"
                                  ? "bg-fg-warning-bg text-fg-warning-text"
                                  : "bg-fg-success-bg text-fg-success-text"
                            )}
                          >
                            {m.status}
                          </span>
                        </td>
                        <td>
                          {new Date(m.sentAt).toLocaleString("pt-BR")}
                        </td>
                        <td className="max-w-xs truncate">
                          {m.errorMessage || m.contentSent}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {activeTab === "webhooks" && (
        <div
          id="panel-infra-webhooks"
          role="tabpanel"
          aria-labelledby="tab-infra-webhooks"
          className="space-y-4"
        >
          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Monitor e reprocessamento de webhooks recebidos"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Evento'",
                    "--label-3": "'Status'",
                    "--label-4": "'Tentativas'",
                    "--label-5": "'Último Erro / Data'",
                    "--label-6": "'Ações'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Provedor &amp; ID</th>
                    <th>Evento</th>
                    <th>Status</th>
                    <th>Tentativas</th>
                    <th>Último Erro / Data</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentWebhooks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Nenhum evento de webhook registrado ainda.
                      </td>
                    </tr>
                  ) : (
                    data.recentWebhooks.map((wh) => (
                      <tr key={wh.id}>
                        <td>
                          <p className="font-semibold uppercase text-foreground">
                            {wh.provider}
                          </p>
                          <p className="font-mono text-sm text-muted-foreground truncate max-w-[14rem]">
                            {wh.externalId}
                          </p>
                        </td>
                        <td className="font-medium text-foreground">{wh.eventType}</td>
                        <td>
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium",
                              wh.status === "FAILED"
                                ? "bg-fg-danger-bg text-fg-danger-text"
                                : wh.status === "PROCESSED"
                                  ? "bg-fg-success-bg text-fg-success-text"
                                  : "bg-secondary text-foreground"
                            )}
                          >
                            {wh.status}
                          </span>
                        </td>
                        <td className="tabular-nums">{wh.attempts}</td>
                        <td className="max-w-xs">
                          <p className="text-sm text-foreground truncate">
                            {wh.lastError || "Sem erros"}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {new Date(wh.createdAt).toLocaleString("pt-BR")}
                          </p>
                        </td>
                        <td>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={retryingWebhookId === wh.id}
                            onClick={async () => {
                              setRetryingWebhookId(wh.id);
                              try {
                                const res = await fetchWithSessionGuard(
                                  `/api/admin/webhooks/${wh.id}/retry`,
                                  { method: "POST" },
                                  "admin"
                                );
                                const payload = (await res.json().catch(() => ({}))) as {
                                  ok?: boolean;
                                  error?: string;
                                  result?: { status?: string };
                                };
                                if (!res.ok) {
                                  notify({
                                    title: "Falha ao reprocessar webhook",
                                    description: payload.error ?? "Erro inesperado.",
                                    tone: "error",
                                  });
                                  return;
                                }
                                const nextStatus =
                                  (payload.result?.status as typeof wh.status) || "PROCESSED";
                                setData((prev) => ({
                                  ...prev,
                                  recentWebhooks: prev.recentWebhooks.map((row) =>
                                    row.id === wh.id
                                      ? {
                                          ...row,
                                          status: nextStatus,
                                          attempts: row.attempts + 1,
                                          lastError: null,
                                          processedAt: new Date().toISOString(),
                                        }
                                      : row
                                  ),
                                }));
                                notify({
                                  title: "Webhook reprocessado",
                                  description: `Evento ${wh.eventType} atualizado para ${nextStatus}.`,
                                  tone: "success",
                                });
                                router.refresh();
                              } finally {
                                setRetryingWebhookId(null);
                              }
                            }}
                          >
                            <RefreshCw
                              className={cn(
                                "h-4 w-4 mr-1.5",
                                retryingWebhookId === wh.id && "animate-spin"
                              )}
                            />
                            Reprocessar
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

