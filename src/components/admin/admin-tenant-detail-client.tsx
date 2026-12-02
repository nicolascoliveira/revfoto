"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PlanTier, TenantAccountStatus } from "@prisma/client";
import {
  ArrowLeft,
  CheckCircle2,
  FileSignature,
  HardDrive,
  Images,
  Landmark,
  Loader2,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import type { getAdminTenantDetail } from "@/services/admin.service";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { useAdminToast } from "@/components/admin/admin-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";

type TenantDetailPayload = NonNullable<
  Awaited<ReturnType<typeof getAdminTenantDetail>>
>;

interface AdminTenantDetailClientProps {
  initialDetail: TenantDetailPayload;
  sandboxAllowed?: boolean;
}

type DetailTabId =
  | "overview"
  | "galleries"
  | "contracts"
  | "finance"
  | "logs";

const DETAIL_TABS: Array<{ id: DetailTabId; label: string }> = [
  { id: "overview", label: "Visão & Governança" },
  { id: "galleries", label: "Galerias & R2" },
  { id: "contracts", label: "Contratos" },
  { id: "finance", label: "Financeiro & Saques" },
  { id: "logs", label: "Mensageria & Auditoria" },
];

export function AdminTenantDetailClient({
  initialDetail,
  sandboxAllowed = false,
}: AdminTenantDetailClientProps) {
  const router = useRouter();
  const { notify } = useAdminToast();
  const [detail, setDetail] = useState<TenantDetailPayload>(initialDetail);
  const [activeTab, setActiveTab] = useState<DetailTabId>("overview");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [isPending, startTransition] = useTransition();

  // Estados de edição do estúdio
  const [planTier, setPlanTier] = useState<PlanTier>(detail.tenant.planTier);
  const [applyPlanDefaults, setApplyPlanDefaults] = useState(false);
  const [accountStatus, setAccountStatus] = useState<TenantAccountStatus>(
    detail.tenant.accountStatus
  );
  const [storageQuotaGb, setStorageQuotaGb] = useState(
    String(
      Math.max(
        1,
        Math.round(detail.tenant.storageLimitBytes / (1024 * 1024 * 1024))
      )
    )
  );
  const [platformFeePercent, setPlatformFeePercent] = useState(
    String(detail.tenant.platformFeePercent)
  );
  const [customMonthlyPrice, setCustomMonthlyPrice] = useState(
    detail.tenant.customMonthlyPrice !== null
      ? String(detail.tenant.customMonthlyPrice)
      : ""
  );
  const [suspendedReason, setSuspendedReason] = useState(
    detail.tenant.suspendedReason ?? ""
  );
  const [adminNotes, setAdminNotes] = useState(detail.tenant.adminNotes ?? "");

  async function reloadDetail() {
    const res = await fetchWithSessionGuard(
      `/api/admin/tenants/${detail.tenant.id}`,
      {
        cache: "no-store",
      },
      "admin"
    );
    if (res.ok) {
      const next = (await res.json()) as TenantDetailPayload;
      setDetail(next);
      setPlanTier(next.tenant.planTier);
      setAccountStatus(next.tenant.accountStatus);
      setStorageQuotaGb(
        String(
          Math.max(
            1,
            Math.round(next.tenant.storageLimitBytes / (1024 * 1024 * 1024))
          )
        )
      );
      setPlatformFeePercent(String(next.tenant.platformFeePercent));
      setCustomMonthlyPrice(
        next.tenant.customMonthlyPrice !== null
          ? String(next.tenant.customMonthlyPrice)
          : ""
      );
      setSuspendedReason(next.tenant.suspendedReason ?? "");
      setAdminNotes(next.tenant.adminNotes ?? "");
      router.refresh();
    }
  }

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const nextIdx = (idx + 1) % DETAIL_TABS.length;
      const nextTab = DETAIL_TABS[nextIdx];
      if (nextTab) {
        setActiveTab(nextTab.id);
        tabRefs.current[nextIdx]?.focus();
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prevIdx = (idx - 1 + DETAIL_TABS.length) % DETAIL_TABS.length;
      const prevTab = DETAIL_TABS[prevIdx];
      if (prevTab) {
        setActiveTab(prevTab.id);
        tabRefs.current[prevIdx]?.focus();
      }
    }
  }

  function handleSaveGovernance(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const trimmedPrice = customMonthlyPrice.trim();
      const res = await fetchWithSessionGuard(
        `/api/admin/tenants/${detail.tenant.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            planTier,
            applyPlanDefaults,
            accountStatus,
            suspendedReason:
              accountStatus === "SUSPENDED"
                ? suspendedReason.trim() ||
                  "Conta suspensa administrativamente."
                : "",
            storageLimitGb: Number(storageQuotaGb),
            platformFeePercent: Number(platformFeePercent),
            customMonthlyPrice:
              trimmedPrice === "" ? null : Number(trimmedPrice),
            adminNotes: adminNotes.trim(),
          }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        notify({
          title: "Erro ao atualizar governança",
          description: payload.error ?? "Verifique os valores informados.",
          tone: "error",
        });
        return;
      }

      setApplyPlanDefaults(false);
      await reloadDetail();
      notify({
        title: "Estúdio atualizado",
        description: "Parâmetros de plano, cota e acesso salvos no banco.",
        tone: "success",
      });
    });
  }

  function handleOperationalAction(
    action: "recalculate_storage" | "reset_whatsapp" | "approve_asaas_sandbox"
  ) {
    startTransition(async () => {
      const res = await fetchWithSessionGuard(
        `/api/admin/tenants/${detail.tenant.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
        "admin"
      );
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        notify({
          title: "Ação não concluída",
          description: payload.error ?? "Falha ao executar ação corretiva.",
          tone: "error",
        });
        return;
      }
      await reloadDetail();
      notify({
        title: "Operação concluída",
        description:
          action === "recalculate_storage"
            ? "Uso real no R2 recalculado."
            : action === "reset_whatsapp"
            ? "Sessão Evolution WhatsApp desconectada."
            : "Subconta Asaas aprovada em sandbox.",
        tone: "success",
      });
    });
  }

  const { tenant } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <p className="text-sm text-muted-foreground inline-flex items-center gap-2">
            <Link
              href="/admin/tenants"
              className="inline-flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
              Estúdios
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground font-medium">
              {tenant.studioName || tenant.name}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              {tenant.studioName || tenant.name}
            </h1>
            <span
              className={cn(
                "inline-flex items-center rounded-full px-3 py-1 text-sm font-medium",
                tenant.accountStatus === "ACTIVE"
                  ? "bg-fg-success-bg text-fg-success-text"
                  : "bg-fg-danger-bg text-fg-danger-text"
              )}
            >
              {tenant.accountStatus === "ACTIVE" ? "Ativo" : "Suspenso"}
            </span>
          </div>
          <p className="text-base text-muted-foreground">
            {tenant.name} · {tenant.email} · {tenant.cpfCnpj} · {tenant.phone}
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => handleOperationalAction("recalculate_storage")}
            className="min-h-11 cursor-pointer"
          >
            <HardDrive className="mr-2 h-4 w-4" />
            Recalcular R2 Real
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isPending || !tenant.evolutionConnected}
            onClick={() => handleOperationalAction("reset_whatsapp")}
            className="min-h-11 cursor-pointer"
          >
            <WifiOff className="mr-2 h-4 w-4" />
            Resetar WhatsApp
          </Button>
        </div>
      </div>

      {/* Navegação em Tabs Single-Row WAI-ARIA logo abaixo do cabeçalho (frame 13:153) */}
      <div
        role="tablist"
        aria-label="Seções do Raio-X do estúdio"
        className="admin-tablist"
      >
        {DETAIL_TABS.map((tab, idx) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
            className="admin-tab"
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Visão geral — ordem fiel ao frame 13:153: Plano e acesso -> Conta e cobrança -> Recursos do estúdio */}
      {activeTab === "overview" && (
        <div
          id="panel-overview"
          role="tabpanel"
          aria-labelledby="tab-overview"
          className="space-y-6"
        >
          {/* 1. Plano e acesso (~y191) */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="font-serif text-2xl font-medium">
                Plano e acesso
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveGovernance} className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="xray-plan">Plano</Label>
                    <select
                      id="xray-plan"
                      value={planTier}
                      onChange={(e) => setPlanTier(e.target.value as PlanTier)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
                    >
                      {detail.plans.map((p) => (
                        <option key={p.tier} value={p.tier}>
                          {p.displayName} ({formatCurrencyBrl(p.monthlyPrice)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="xray-status">Estado de Acesso</Label>
                    <select
                      id="xray-status"
                      value={accountStatus}
                      onChange={(e) =>
                        setAccountStatus(e.target.value as TenantAccountStatus)
                      }
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
                    >
                      <option value="ACTIVE">Ativo</option>
                      <option value="SUSPENDED">Suspenso</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-secondary/35 px-4 py-3">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="xray-apply-defaults"
                      className="text-sm font-semibold cursor-pointer"
                    >
                      Aplicar cota R2 e split padrão do plano
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      Substitui personalizações manuais pelos valores de{" "}
                      {planTier}.
                    </p>
                  </div>
                  <Switch
                    id="xray-apply-defaults"
                    checked={applyPlanDefaults}
                    onCheckedChange={setApplyPlanDefaults}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="xray-gb">Cota R2 (GB)</Label>
                    <Input
                      id="xray-gb"
                      type="number"
                      min={1}
                      disabled={applyPlanDefaults}
                      value={storageQuotaGb}
                      onChange={(e) => setStorageQuotaGb(e.target.value)}
                      className="min-h-11"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="xray-fee">Split SaaS (%)</Label>
                    <Input
                      id="xray-fee"
                      type="number"
                      step="0.1"
                      min={0}
                      max={50}
                      disabled={applyPlanDefaults}
                      value={platformFeePercent}
                      onChange={(e) => setPlatformFeePercent(e.target.value)}
                      className="min-h-11"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="xray-vip">Mensalidade VIP (R$)</Label>
                    <Input
                      id="xray-vip"
                      type="number"
                      step="0.01"
                      placeholder="Padrão do plano"
                      value={customMonthlyPrice}
                      onChange={(e) => setCustomMonthlyPrice(e.target.value)}
                      className="min-h-11"
                    />
                  </div>
                </div>

                {accountStatus === "SUSPENDED" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="xray-reason">Motivo da suspensão</Label>
                    <Input
                      id="xray-reason"
                      value={suspendedReason}
                      onChange={(e) => setSuspendedReason(e.target.value)}
                      placeholder="Informe o motivo administrativo"
                      className="min-h-11"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="xray-notes">Notas internas</Label>
                  <Textarea
                    id="xray-notes"
                    rows={3}
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="Histórico de atendimento, acordos comerciais ou alertas..."
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isPending}
                  className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
                >
                  {isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    "Salvar Alterações"
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* 2. Conta e cobrança (~y533) */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="font-serif text-2xl font-medium">
                Conta e cobrança
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-lg border border-border bg-background p-4 space-y-1 text-sm">
                <p className="text-muted-foreground">GMV confirmado</p>
                <p className="font-serif text-2xl font-medium tabular-nums text-foreground">
                  {formatCurrencyBrl(tenant.financials.confirmedGmv)}
                </p>
                <p className="text-muted-foreground">
                  Split retido: {formatCurrencyBrl(tenant.financials.totalSplitRevenue)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1 text-sm">
                <p className="text-muted-foreground">Assinatura e split</p>
                <p className="font-serif text-2xl font-medium tabular-nums text-foreground">
                  {tenant.planTier} · {formatCurrencyBrl(tenant.effectiveMonthlyPrice)}
                </p>
                <p className="text-muted-foreground">
                  Taxa split: {tenant.platformFeePercent.toFixed(2)}%
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1.5 text-sm">
                <p className="font-semibold text-foreground flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-accent-text" />
                  Subconta Asaas ({tenant.asaasOnboardingStatus})
                </p>
                <p className="text-muted-foreground">
                  Account: <span className="font-mono">{tenant.asaasAccountIdMasked}</span>
                </p>
                <p className="text-muted-foreground">
                  Chave Pix ({tenant.pixKeyType ?? "—"}):{" "}
                  <span className="font-mono">{tenant.pixKeyMasked}</span>
                </p>
                {sandboxAllowed && tenant.asaasOnboardingStatus !== "APPROVED" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isPending}
                    onClick={() => handleOperationalAction("approve_asaas_sandbox")}
                    className="mt-2 min-h-10 w-full cursor-pointer"
                  >
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Aprovar Subconta (Sandbox)
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* 3. Recursos do estúdio (~y807) */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="font-serif text-2xl font-medium">
                Recursos do estúdio
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-lg border border-border bg-background p-4 space-y-1 text-sm">
                <p className="text-muted-foreground">Armazenamento R2</p>
                <p className="font-serif text-2xl font-medium tabular-nums text-foreground">
                  {formatBytesToGb(tenant.storageUsedBytes)} / {formatBytesToGb(tenant.storageLimitBytes)} GB
                </p>
                <p className="text-muted-foreground">
                  Real auditado: {formatBytesToGb(tenant.realCalculatedStorageBytes)} GB
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1 text-sm">
                <p className="text-muted-foreground">Volume operacional</p>
                <p className="font-serif text-2xl font-medium tabular-nums text-foreground">
                  {tenant.counts.galleries} galerias · {tenant.counts.photos} fotos
                </p>
                <p className="text-muted-foreground">
                  {tenant.counts.clients} clientes · {tenant.counts.contracts} contratos
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1.5 text-sm">
                <p className="font-semibold text-foreground flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-accent-text" />
                  Evolution WhatsApp
                </p>
                <p className="text-muted-foreground">
                  Conectado:{" "}
                  <strong className="text-foreground">
                    {tenant.evolutionConnected ? "Sim (Online)" : "Não"}
                  </strong>
                </p>
                <p className="text-muted-foreground">
                  Instância:{" "}
                  <span className="font-mono">
                    {tenant.evolutionInstanceName ?? "Não provisionada"}
                  </span>
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab 2: Galerias & R2 */}
      {activeTab === "galleries" && (
        <div
          id="panel-galleries"
          role="tabpanel"
          aria-labelledby="tab-galleries"
        >
          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Galerias do estúdio e consumo no Cloudflare R2"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Cliente'",
                    "--label-3": "'Modo'",
                    "--label-4": "'Status'",
                    "--label-5": "'Fotos'",
                    "--label-6": "'Consumo'",
                    "--label-7": "'Criada em'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Galeria</th>
                    <th>Cliente</th>
                    <th>Modo</th>
                    <th>Status</th>
                    <th>Fotos</th>
                    <th>Consumo</th>
                    <th>Criada em</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.galleries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        Nenhuma galeria criada por este estúdio.
                      </td>
                    </tr>
                  ) : (
                    detail.galleries.map((g) => (
                      <tr key={g.id}>
                        <td className="font-semibold">
                          <span className="inline-flex items-center gap-2">
                            <Images className="h-4 w-4 text-accent-text" />
                            {g.title}
                          </span>
                        </td>
                        <td>{g.clientName}</td>
                        <td>{g.mode === "PROOFING_FIRST" ? "Modo A" : "Modo B"}</td>
                        <td>{g.status}</td>
                        <td>{g.photosCount}</td>
                        <td className="tabular-nums">
                          {formatBytesToGb(g.storageBytes)} GB
                        </td>
                        <td>
                          {new Date(g.createdAt).toLocaleDateString("pt-BR")}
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

      {/* Tab 3: Contratos */}
      {activeTab === "contracts" && (
        <div
          id="panel-contracts"
          role="tabpanel"
          aria-labelledby="tab-contracts"
        >
          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Contratos gerados pelo estúdio"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Cliente'",
                    "--label-3": "'Status'",
                    "--label-4": "'Valor Total'",
                    "--label-5": "'Valor Pago'",
                    "--label-6": "'Assinado em'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Proposta / Contrato</th>
                    <th>Cliente</th>
                    <th>Status</th>
                    <th>Valor Total</th>
                    <th>Valor Pago</th>
                    <th>Assinado em</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.contracts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Nenhum contrato emitido até o momento.
                      </td>
                    </tr>
                  ) : (
                    detail.contracts.map((c) => (
                      <tr key={c.id}>
                        <td className="font-semibold">
                          <span className="inline-flex items-center gap-2">
                            <FileSignature className="h-4 w-4 text-accent-text" />
                            {c.title}
                          </span>
                        </td>
                        <td>{c.clientName}</td>
                        <td>{c.status}</td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(c.totalAmount)}
                        </td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(c.paidAmount)}
                        </td>
                        <td>
                          {c.signedAt
                            ? new Date(c.signedAt).toLocaleDateString("pt-BR")
                            : "Pendente"}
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

      {/* Tab 4: Financeiro & Saques */}
      {activeTab === "finance" && (
        <div
          id="panel-finance"
          role="tabpanel"
          aria-labelledby="tab-finance"
          className="space-y-6"
        >
          <Card className="border-border bg-card overflow-hidden">
            <CardHeader>
              <CardTitle className="font-serif text-xl font-medium">
                Cobranças & Split Gerado
              </CardTitle>
            </CardHeader>
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Transações do estúdio"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Método'",
                    "--label-3": "'Status'",
                    "--label-4": "'Bruto'",
                    "--label-5": "'Split SaaS'",
                    "--label-6": "'Líquido Estúdio'",
                    "--label-7": "'Data'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Origem</th>
                    <th>Método</th>
                    <th>Status</th>
                    <th>Bruto</th>
                    <th>Split SaaS</th>
                    <th>Líquido Estúdio</th>
                    <th>Data</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.payments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        Nenhuma transação registrada para este estúdio.
                      </td>
                    </tr>
                  ) : (
                    detail.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold">{p.origin}</td>
                        <td>{p.method}</td>
                        <td>{p.status}</td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(p.grossAmount)}
                        </td>
                        <td className="tabular-nums text-accent-text font-medium">
                          {formatCurrencyBrl(p.platformSplitFee)}
                        </td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(p.netPhotographerAmount)}
                        </td>
                        <td>
                          {new Date(p.createdAt).toLocaleDateString("pt-BR")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="border-border bg-card overflow-hidden">
            <CardHeader>
              <CardTitle className="font-serif text-xl font-medium">
                Saques Solicitados
              </CardTitle>
            </CardHeader>
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Solicitações de saque do estúdio"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Status'",
                    "--label-3": "'Chave Pix'",
                    "--label-4": "'Solicitado em'",
                    "--label-5": "'Falha / Obs'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Chave Pix</th>
                    <th>Solicitado em</th>
                    <th>Falha / Obs</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.payouts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-muted-foreground">
                        Nenhum saque solicitado.
                      </td>
                    </tr>
                  ) : (
                    detail.payouts.map((w) => (
                      <tr key={w.id}>
                        <td className="font-semibold tabular-nums">
                          {formatCurrencyBrl(w.amount)}
                        </td>
                        <td>{w.status}</td>
                        <td className="font-mono">{w.destinationPixKeyMasked}</td>
                        <td>
                          {new Date(w.requestedAt).toLocaleString("pt-BR")}
                        </td>
                        <td>{w.failureReason ?? "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 5: Mensageria & Auditoria */}
      {activeTab === "logs" && (
        <div
          id="panel-logs"
          role="tabpanel"
          aria-labelledby="tab-logs"
          className="grid grid-cols-1 gap-6 lg:grid-cols-2"
        >
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="font-serif text-xl font-medium">
                Últimos Disparos do Estúdio
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {detail.messageLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum disparo registrado.
                </p>
              ) : (
                detail.messageLogs.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-border bg-background p-3.5 space-y-1 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {m.channel} · {m.triggerEvent}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-sm font-medium",
                          m.status === "FAILED"
                            ? "bg-fg-danger-bg text-fg-danger-text"
                            : "bg-fg-success-bg text-fg-success-text"
                        )}
                      >
                        {m.status}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      Destino: {m.recipientPhone || m.recipientEmail || "—"}
                    </p>
                    {m.errorMessage && (
                      <p className="text-destructive">{m.errorMessage}</p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="font-serif text-xl font-medium flex items-center gap-2">
                {tenant.accountStatus === "SUSPENDED" ? (
                  <ShieldAlert className="h-5 w-5 text-destructive" />
                ) : (
                  <ShieldCheck className="h-5 w-5 text-accent-text" />
                )}
                Auditoria Administrativa neste Tenant
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {detail.auditLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma ação administrativa registrada sobre este estúdio.
                </p>
              ) : (
                detail.auditLogs.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-lg border border-border bg-background p-3.5 space-y-1 text-sm"
                  >
                    <p className="font-semibold text-foreground">{l.summary}</p>
                    <p className="text-muted-foreground">
                      {l.adminEmail} · {l.action} ·{" "}
                      {new Date(l.createdAt).toLocaleString("pt-BR")}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
