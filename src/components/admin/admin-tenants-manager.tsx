"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { PlanTier, TenantAccountStatus } from "@prisma/client";
import {
  Building2,
  CheckCircle2,
  Eye,
  HardDrive,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import type {
  SerializedAdminTenantRow,
  SerializedSaasPlan,
} from "@/modules/admin/api";
import { useAdminToast } from "@/components/admin/admin-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";
import { fetchWithSessionGuard } from "@/lib/client-fetch";

interface AdminTenantsManagerProps {
  initialTenants: SerializedAdminTenantRow[];
  plans: SerializedSaasPlan[];
  sandboxAllowed?: boolean;
}

export function AdminTenantsManager({
  initialTenants,
  plans,
  sandboxAllowed = false,
}: AdminTenantsManagerProps) {
  const [tenants, setTenants] =
    useState<SerializedAdminTenantRow[]>(initialTenants);
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [asaasFilter, setAsaasFilter] = useState<string>("ALL");
  const [isRefreshing, startRefresh] = useTransition();
  const { notify } = useAdminToast();

  // Modal Criar Tenant
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, startCreate] = useTransition();
  const [newName, setNewName] = useState("");
  const [newStudioName, setNewStudioName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newCpfCnpj, setNewCpfCnpj] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPlanTier, setNewPlanTier] = useState<PlanTier>("START");

  // Modal Editar Governança
  const [editingTenant, setEditingTenant] =
    useState<SerializedAdminTenantRow | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, startSaveEdit] = useTransition();
  const [editPlanTier, setEditPlanTier] = useState<PlanTier>("START");
  const [applyPlanDefaults, setApplyPlanDefaults] = useState(false);
  const [editAccountStatus, setEditAccountStatus] =
    useState<TenantAccountStatus>("ACTIVE");
  const [editSuspendedReason, setEditSuspendedReason] = useState("");
  const [editStorageGb, setEditStorageGb] = useState("50");
  const [editFeePercent, setEditFeePercent] = useState("2.50");
  const [editCustomMonthlyPrice, setEditCustomMonthlyPrice] = useState("");
  const [editAdminNotes, setEditAdminNotes] = useState("");

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter((t) => {
      if (planFilter !== "ALL" && t.planTier !== planFilter) return false;
      if (statusFilter !== "ALL" && t.accountStatus !== statusFilter) return false;
      if (asaasFilter !== "ALL" && t.asaasOnboardingStatus !== asaasFilter)
        return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.studioName ?? "").toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.cpfCnpj.toLowerCase().includes(q)
      );
    });
  }, [tenants, search, planFilter, statusFilter, asaasFilter]);

  function openEditModal(tenant: SerializedAdminTenantRow) {
    setEditingTenant(tenant);
    setEditError(null);
    setEditPlanTier(tenant.planTier);
    setApplyPlanDefaults(false);
    setEditAccountStatus(tenant.accountStatus);
    setEditSuspendedReason(tenant.suspendedReason ?? "");
    const gb = Math.max(
      1,
      Math.round(tenant.storageLimitBytes / (1024 * 1024 * 1024))
    );
    setEditStorageGb(String(gb));
    setEditFeePercent(String(tenant.platformFeePercent));
    setEditCustomMonthlyPrice(
      tenant.customMonthlyPrice !== null
        ? String(tenant.customMonthlyPrice)
        : ""
    );
    setEditAdminNotes("");
  }

  async function reloadTenantsFromApi() {
    const res = await fetchWithSessionGuard(
      "/api/admin/tenants",
      { cache: "no-store" },
      "admin"
    );
    if (res.ok) {
      const payload = (await res.json()) as {
        tenants: SerializedAdminTenantRow[];
      };
      setTenants(payload.tenants);
    }
  }

  function handleRefresh() {
    startRefresh(async () => {
      await reloadTenantsFromApi();
      notify({
        title: "Lista atualizada",
        description: "Dados de estúdios sincronizados.",
        tone: "info",
      });
    });
  }

  function handleCreateSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateError(null);

    startCreate(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/tenants",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: newName,
            studioName: newStudioName || undefined,
            email: newEmail,
            cpfCnpj: newCpfCnpj,
            phone: newPhone,
            password: newPassword,
            planTier: newPlanTier,
          }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        setCreateError(payload.error ?? "Erro ao criar novo estúdio.");
        return;
      }

      await reloadTenantsFromApi();
      setCreateOpen(false);
      setNewName("");
      setNewStudioName("");
      setNewEmail("");
      setNewCpfCnpj("");
      setNewPhone("");
      setNewPassword("");
      setNewPlanTier("START");
      notify({
        title: "Estúdio criado",
        description: "Conta provisionada e liberada para login.",
        tone: "success",
      });
    });
  }

  function handleSaveGovernance(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingTenant) return;
    setEditError(null);

    const parsedGb = Number(editStorageGb);
    const parsedFee = Number(editFeePercent);
    const trimmedCustomPrice = editCustomMonthlyPrice.trim();
    const parsedCustomPrice =
      trimmedCustomPrice === "" ? null : Number(trimmedCustomPrice);

    startSaveEdit(async () => {
      const res = await fetchWithSessionGuard(
        `/api/admin/tenants/${editingTenant.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            planTier: editPlanTier,
            applyPlanDefaults,
            accountStatus: editAccountStatus,
            suspendedReason:
              editAccountStatus === "SUSPENDED"
                ? editSuspendedReason.trim() ||
                  "Conta suspensa administrativamente."
                : "",
            storageLimitGb: Number.isFinite(parsedGb) ? parsedGb : undefined,
            platformFeePercent: Number.isFinite(parsedFee) ? parsedFee : undefined,
            customMonthlyPrice:
              parsedCustomPrice !== null && Number.isFinite(parsedCustomPrice)
                ? parsedCustomPrice
                : null,
            adminNotes: editAdminNotes.trim(),
          }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        setEditError(payload.error ?? "Não foi possível salvar governança.");
        return;
      }

      await reloadTenantsFromApi();
      setEditingTenant(null);
      notify({
        title: "Governança salva",
        description: `Estúdio ${editingTenant.studioName || editingTenant.name} atualizado.`,
        tone: "success",
      });
    });
  }

  function handleQuickTenantAction(
    tenantId: string,
    action: "recalculate_storage" | "reset_whatsapp" | "approve_asaas_sandbox"
  ) {
    startSaveEdit(async () => {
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
      };

      if (!res.ok) {
        setEditError(payload.error ?? "Falha ao executar ação administrativa.");
        return;
      }

      await reloadTenantsFromApi();
      setEditingTenant(null);
      notify({
        title: "Ação concluída",
        description:
          action === "recalculate_storage"
            ? "Uso real de Cloudflare R2 recalculado com sucesso."
            : action === "reset_whatsapp"
            ? "Instância WhatsApp desconectada remotamente."
            : "Subconta Asaas aprovada em ambiente sandbox.",
        tone: "success",
      });
    });
  }

  const activeCount = tenants.filter(
    (t) => t.accountStatus === "ACTIVE"
  ).length;
  const suspendedCount = tenants.filter(
    (t) => t.accountStatus === "SUSPENDED"
  ).length;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Estúdios
          </h1>
          <p className="text-base text-muted-foreground">
            Consulte e administre as contas dos estúdios.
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
            Atualizar
          </Button>
          <Button
            type="button"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Novo estúdio
          </Button>
        </div>
      </section>

      {/* Aba única de contexto (frame 13:87) */}
      <div role="tablist" aria-label="Visão de estúdios" className="inline-flex">
        <button type="button" role="tab" aria-selected={true}>
          Estúdios ({tenants.length})
        </button>
      </div>

      {/* Busca e filtros no primeiro bloco (~y190) */}
      <Card className="border-border bg-card">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Buscar estúdio por nome, e-mail ou CPF/CNPJ"
                placeholder="Buscar por nome, estúdio, e-mail ou documento..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-h-11 pl-9"
              />
            </div>

            <div className="md:col-span-2">
              <select
                aria-label="Filtrar por plano"
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="ALL">Todos planos</option>
                <option value="START">Start</option>
                <option value="PRO">Pro</option>
                <option value="STUDIO">Studio</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                aria-label="Filtrar por status da conta"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="ALL">Todos status</option>
                <option value="ACTIVE">Ativos</option>
                <option value="SUSPENDED">Suspensos</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filtrar por status Asaas"
                value={asaasFilter}
                onChange={(e) => setAsaasFilter(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="ALL">Asaas: Todos</option>
                <option value="APPROVED">Asaas Aprovado</option>
                <option value="PENDING">Asaas Pendente</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabela Responsiva de Estúdios */}
      <Card className="border-border bg-card overflow-hidden">
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Tabela de estúdios cadastrados na plataforma"
        >
          <table
            className="fotogem-table"
            style={
              {
                "--label-2": "'Plano & Split'",
                "--label-3": "'Status'",
                "--label-4": "'Nuvem R2'",
                "--label-5": "'Integrações'",
                "--label-6": "'GMV & Split'",
                "--label-7": "'Ações'",
              } as React.CSSProperties
            }
          >
            <thead>
              <tr>
                <th>Estúdio / Fotógrafo</th>
                <th>Plano & Split</th>
                <th>Status</th>
                <th>Nuvem R2</th>
                <th>Integrações</th>
                <th>GMV & Split</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredTenants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-muted-foreground">
                    Nenhum estúdio encontrado com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filteredTenants.map((tenant) => (
                  <tr key={tenant.id}>
                    <td>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">
                          {tenant.studioName || tenant.name}
                        </p>
                        <p className="text-sm text-muted-foreground truncate">
                          {tenant.email}
                        </p>
                      </div>
                    </td>
                    <td>
                      <div className="text-sm">
                        <p className="font-semibold text-foreground">
                          {tenant.planTier} ·{" "}
                          {formatCurrencyBrl(tenant.effectiveMonthlyPrice)}/mês
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Split {tenant.platformFeePercent.toFixed(2)}%
                        </p>
                      </div>
                    </td>
                    <td>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-medium",
                          tenant.accountStatus === "ACTIVE"
                            ? "bg-fg-success-bg text-fg-success-text"
                            : "bg-fg-danger-bg text-fg-danger-text"
                        )}
                      >
                        {tenant.accountStatus === "ACTIVE"
                          ? "Ativo"
                          : "Suspenso"}
                      </span>
                    </td>
                    <td>
                      <div className="text-sm">
                        <p className="font-medium tabular-nums">
                          {formatBytesToGb(tenant.storageUsedBytes)} /{" "}
                          {formatBytesToGb(tenant.storageLimitBytes)} GB
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {tenant.galleriesCount} galerias · {tenant.photosCount}{" "}
                          fotos
                        </p>
                      </div>
                    </td>
                    <td>
                      <div className="text-sm space-y-0.5">
                        <p>
                          Asaas:{" "}
                          <strong className="font-medium">
                            {tenant.asaasOnboardingStatus === "APPROVED"
                              ? "Ativo"
                              : "Pendente"}
                          </strong>
                        </p>
                        <p className="text-muted-foreground">
                          WA: {tenant.evolutionConnected ? "Online" : "Offline"}
                        </p>
                      </div>
                    </td>
                    <td>
                      <div className="text-sm tabular-nums">
                        <p className="font-medium text-foreground">
                          {formatCurrencyBrl(tenant.confirmedGmv)}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Split: {formatCurrencyBrl(tenant.platformSplitGenerated)}
                        </p>
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="min-h-11 sm:min-h-9"
                        >
                          <Link href={`/admin/tenants/${tenant.id}`}>
                            <Eye className="mr-1.5 h-4 w-4" />
                            Raio-X
                          </Link>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(tenant)}
                          className="min-h-11 sm:min-h-9 cursor-pointer"
                        >
                          <Settings2 className="mr-1.5 h-4 w-4" />
                          Gerir
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Contadores complementares abaixo da tabela (frame 13:87) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="border-border bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Total cadastrado</p>
              <p className="font-serif text-2xl font-medium tabular-nums">{tenants.length}</p>
            </div>
            <Building2 className="h-5 w-5 text-accent-text" aria-hidden="true" />
          </CardContent>
        </Card>
        <Card className="border-border bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Contas ativas</p>
              <p className="font-serif text-2xl font-medium tabular-nums">{activeCount}</p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-fg-success-text" aria-hidden="true" />
          </CardContent>
        </Card>
        <Card className="border-border bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Contas suspensas</p>
              <p className="font-serif text-2xl font-medium tabular-nums">{suspendedCount}</p>
            </div>
            <ShieldAlert className="h-5 w-5 text-destructive" />
          </CardContent>
        </Card>
      </div>

      {/* Dialog: Novo Estúdio */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Provisionar Novo Estúdio
            </DialogTitle>
            <DialogDescription>
              Cria a conta do fotógrafo já vinculada ao plano escolhido e pronta
              para o primeiro login.
            </DialogDescription>
          </DialogHeader>

          {createError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {createError}
            </div>
          )}

          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-name">Nome completo</Label>
                <Input
                  id="new-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Marina Campos"
                  className="min-h-11"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-studio">Nome do estúdio</Label>
                <Input
                  id="new-studio"
                  value={newStudioName}
                  onChange={(e) => setNewStudioName(e.target.value)}
                  placeholder="Ateliê Luz"
                  className="min-h-11"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-email">E-mail de acesso</Label>
                <Input
                  id="new-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="estudio@exemplo.com.br"
                  className="min-h-11"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-cpfcnpj">CPF ou CNPJ</Label>
                <Input
                  id="new-cpfcnpj"
                  value={newCpfCnpj}
                  onChange={(e) => setNewCpfCnpj(e.target.value)}
                  placeholder="12.345.678/0001-90"
                  className="min-h-11"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-phone">WhatsApp</Label>
                <Input
                  id="new-phone"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="(11) 99999-0000"
                  className="min-h-11"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-plan">Plano SaaS</Label>
                <select
                  id="new-plan"
                  value={newPlanTier}
                  onChange={(e) => setNewPlanTier(e.target.value as PlanTier)}
                  className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                >
                  {plans.map((p) => (
                    <option key={p.tier} value={p.tier}>
                      {p.displayName} ({p.defaultStorageGb} GB)
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-password">Senha inicial</Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="min-h-11"
                  required
                />
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                className="min-h-11 cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isCreating}
                className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Criando...
                  </>
                ) : (
                  "Criar Estúdio"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Governança do Tenant */}
      <Dialog
        open={Boolean(editingTenant)}
        onOpenChange={(open) => {
          if (!open) setEditingTenant(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Governança do Estúdio:{" "}
              {editingTenant?.studioName || editingTenant?.name}
            </DialogTitle>
            <DialogDescription>
              Ajuste plano, cota Cloudflare R2, taxa de split, preço negociado
              ou suspensão imediata do acesso.
            </DialogDescription>
          </DialogHeader>

          {editError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {editError}
            </div>
          )}

          {editingTenant && (
            <form onSubmit={handleSaveGovernance} className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-plan">Plano SaaS</Label>
                  <select
                    id="edit-plan"
                    value={editPlanTier}
                    onChange={(e) => setEditPlanTier(e.target.value as PlanTier)}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {plans.map((p) => (
                      <option key={p.tier} value={p.tier}>
                        {p.displayName} — {formatCurrencyBrl(p.monthlyPrice)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-status">Status da conta</Label>
                  <select
                    id="edit-status"
                    value={editAccountStatus}
                    onChange={(e) =>
                      setEditAccountStatus(
                        e.target.value as TenantAccountStatus
                      )
                    }
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                  >
                    <option value="ACTIVE">Ativo (Acesso liberado)</option>
                    <option value="SUSPENDED">
                      Suspenso (Login e painel bloqueados)
                    </option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-secondary/35 px-4 py-3">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="apply-plan-defaults"
                    className="text-sm font-semibold cursor-pointer"
                  >
                    Sincronizar cota R2 e taxa de split padrão do plano
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Sobrescreve os campos abaixo com os padrões do plano{" "}
                    {editPlanTier}.
                  </p>
                </div>
                <Switch
                  id="apply-plan-defaults"
                  checked={applyPlanDefaults}
                  onCheckedChange={setApplyPlanDefaults}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-storage-gb">Cota R2 (GB)</Label>
                  <Input
                    id="edit-storage-gb"
                    type="number"
                    min={1}
                    max={50000}
                    disabled={applyPlanDefaults}
                    value={editStorageGb}
                    onChange={(e) => setEditStorageGb(e.target.value)}
                    className="min-h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-fee">Taxa Split (%)</Label>
                  <Input
                    id="edit-fee"
                    type="number"
                    step="0.1"
                    min={0}
                    max={50}
                    disabled={applyPlanDefaults}
                    value={editFeePercent}
                    onChange={(e) => setEditFeePercent(e.target.value)}
                    className="min-h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-custom-price">
                    Mensalidade VIP (R$)
                  </Label>
                  <Input
                    id="edit-custom-price"
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder="Padrão do plano"
                    value={editCustomMonthlyPrice}
                    onChange={(e) => setEditCustomMonthlyPrice(e.target.value)}
                    className="min-h-11"
                  />
                </div>
              </div>

              {editAccountStatus === "SUSPENDED" && (
                <div className="space-y-1.5">
                  <Label htmlFor="edit-suspended-reason">
                    Motivo da suspensão (auditoria)
                  </Label>
                  <Input
                    id="edit-suspended-reason"
                    value={editSuspendedReason}
                    onChange={(e) => setEditSuspendedReason(e.target.value)}
                    placeholder="Ex: Chargeback pendente / violação dos termos"
                    className="min-h-11"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="edit-notes">Notas internas de auditoria</Label>
                <Textarea
                  id="edit-notes"
                  rows={2}
                  value={editAdminNotes}
                  onChange={(e) => setEditAdminNotes(e.target.value)}
                  placeholder="Observações internas visíveis apenas para Super Admins..."
                />
              </div>

              {/* Ações Rápidas Operacionais */}
              <div className="rounded-lg border border-border bg-secondary/25 p-4 space-y-3">
                <p className="text-sm font-semibold text-foreground">
                  Ações corretivas imediatas
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSavingEdit}
                    onClick={() =>
                      handleQuickTenantAction(
                        editingTenant.id,
                        "recalculate_storage"
                      )
                    }
                    className="min-h-11 cursor-pointer"
                  >
                    <HardDrive className="mr-2 h-4 w-4" />
                    Recalcular R2 Real
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      isSavingEdit || !editingTenant.evolutionConnected
                    }
                    onClick={() =>
                      handleQuickTenantAction(
                        editingTenant.id,
                        "reset_whatsapp"
                      )
                    }
                    className="min-h-11 cursor-pointer"
                  >
                    <WifiOff className="mr-2 h-4 w-4" />
                    Desconectar WhatsApp
                  </Button>
                  {sandboxAllowed && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        isSavingEdit ||
                        editingTenant.asaasOnboardingStatus === "APPROVED"
                      }
                      onClick={() =>
                        handleQuickTenantAction(
                          editingTenant.id,
                          "approve_asaas_sandbox"
                        )
                      }
                      className="min-h-11 cursor-pointer"
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Aprovar Asaas Sandbox
                    </Button>
                  )}
                </div>
              </div>

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingTenant(null)}
                  className="min-h-11 cursor-pointer"
                >
                  Fechar
                </Button>
                <Button
                  type="submit"
                  disabled={isSavingEdit}
                  className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
                >
                  {isSavingEdit ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    "Salvar Governança"
                  )}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

