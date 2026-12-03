"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Download,
  Landmark,
  Loader2,
  Search,
  Wallet,
} from "lucide-react";
import type { getAdminFinanceData } from "@/services/admin.service";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { useAdminHref } from "@/components/admin/admin-routing-context";
import { useAdminToast } from "@/components/admin/admin-toast";
import { buildCsvDocument } from "@/lib/csv";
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
import { Textarea } from "@/components/ui/textarea";
import { cn, formatCurrencyBrl } from "@/lib/utils";

type FinanceData = Awaited<ReturnType<typeof getAdminFinanceData>>;
type PayoutRow = FinanceData["payouts"][number];

interface AdminFinanceManagerProps {
  initialData: FinanceData;
}

type FinanceTabId = "transactions" | "payouts";

export function AdminFinanceManager({ initialData }: AdminFinanceManagerProps) {
  const router = useRouter();
  const adminHref = useAdminHref();
  const { notify } = useAdminToast();
  const [data, setData] = useState<FinanceData>(initialData);
  const [activeTab, setActiveTab] = useState<FinanceTabId>("transactions");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Filtros de Transações
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [originFilter, setOriginFilter] = useState("ALL");

  // Modal de Contingência de Saques
  const [reviewingPayout, setReviewingPayout] = useState<PayoutRow | null>(null);
  const [payoutAction, setPayoutAction] = useState<
    "mark_done" | "mark_failed" | "retry_processing"
  >("mark_done");
  const [failureReason, setFailureReason] = useState("");
  const [payoutModalError, setPayoutModalError] = useState<string | null>(null);
  const [isUpdatingPayout, startUpdatePayout] = useTransition();

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.transactions.filter((tx) => {
      if (statusFilter !== "ALL" && tx.status !== statusFilter) return false;
      if (originFilter !== "ALL" && tx.origin !== originFilter) return false;
      if (!q) return true;
      return (
        tx.studioDisplay.toLowerCase().includes(q) ||
        tx.clientName.toLowerCase().includes(q) ||
        tx.contextLabel.toLowerCase().includes(q) ||
        (tx.asaasPaymentId ?? "").toLowerCase().includes(q)
      );
    });
  }, [data.transactions, search, statusFilter, originFilter]);

  function handleExportCsv() {
    const csv = buildCsvDocument(
      [
        "ID",
        "Estúdio",
        "Cliente",
        "Contexto",
        "Origem",
        "Método",
        "Status",
        "Valor Bruto",
        "Split Plataforma",
        "Taxa Gateway",
        "Líquido Fotógrafo",
        "Asaas Payment ID",
        "Data Criação",
      ],
      filteredTransactions.map((tx) => [
        tx.id,
        tx.studioDisplay,
        tx.clientName,
        tx.contextLabel,
        tx.origin,
        tx.method,
        tx.status,
        tx.grossAmount.toFixed(2),
        tx.platformSplitFee.toFixed(2),
        tx.gatewayFee.toFixed(2),
        tx.netPhotographerAmount.toFixed(2),
        tx.asaasPaymentId ?? "",
        tx.createdAt,
      ])
    );

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `enquadra-split-ledger-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    notify({
      title: "CSV exportado com proteção de fórmulas",
      description: `${filteredTransactions.length} transações exportadas.`,
      tone: "success",
    });
  }

  function handlePayoutSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reviewingPayout) return;
    setPayoutModalError(null);

    startUpdatePayout(async () => {
      const res = await fetchWithSessionGuard(
        `/api/admin/payouts/${reviewingPayout.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: payoutAction,
            failureReason:
              payoutAction === "mark_failed"
                ? failureReason.trim() || "Marcado como falha pela revisão administrativa."
                : undefined,
          }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        outcome?: string;
        payout?: {
          id: string;
          status: string;
          asaasTransferId?: string | null;
          failureReason: string | null;
          completedAt: string | null;
        };
      };

      if (!res.ok || !payload.payout) {
        const msg = payload.error ?? "Não foi possível atualizar o status.";
        setPayoutModalError(msg);
        notify({
          title: "Falha ao revisar saque",
          description: msg,
          tone: "error",
        });
        return;
      }

      setData((prev) => ({
        ...prev,
        payouts: prev.payouts.map((p) =>
          p.id === reviewingPayout.id
            ? {
                ...p,
                status: payload.payout!.status as PayoutRow["status"],
                asaasTransferId:
                  payload.payout!.asaasTransferId !== undefined
                    ? payload.payout!.asaasTransferId
                    : p.asaasTransferId,
                failureReason: payload.payout!.failureReason,
                completedAt: payload.payout!.completedAt,
              }
            : p
        ),
      }));

      setReviewingPayout(null);
      setFailureReason("");
      setPayoutModalError(null);
      router.refresh();
      notify({
        title:
          payoutAction === "retry_processing"
            ? "Saque reprocessado no Asaas"
            : "Saque atualizado",
        description:
          payload.outcome === "SYNCED_DONE"
            ? "Asaas confirmou transferência já liquidada (DONE)."
            : payload.outcome === "RE_DISPATCHED"
              ? `Nova transferência enviada ao Asaas (${payload.payout.status}).`
              : `Status alterado para ${payload.payout.status}.`,
        tone: "success",
      });
    });
  }

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next: FinanceTabId = idx === 0 ? "payouts" : "transactions";
      setActiveTab(next);
      tabRefs.current[next === "transactions" ? 0 : 1]?.focus();
    }
  }

  const { summary } = data;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-6">
        <div className="space-y-1">
          <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
            Torre Financeira & Split
          </p>
          <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground">
            Split da Plataforma, Ledger & Saques
          </h2>
          <p className="text-base text-muted-foreground">
            Monitore comissões retidas em tempo real, exporte relatórios seguros
            e revise solicitações de transferência Pix.
          </p>
        </div>

        <Button
          type="button"
          onClick={handleExportCsv}
          className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
        >
          <Download className="mr-2 h-4 w-4" />
          Exportar CSV ({filteredTransactions.length})
        </Button>
      </section>

      {/* KPIs Financeiros */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Split SaaS Retido</span>
              <Coins className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {formatCurrencyBrl(summary.platformSplitConfirmed)}
            </p>
            <p className="text-sm text-muted-foreground">
              Contratos: {formatCurrencyBrl(summary.contractsSplit)} · Extras:{" "}
              {formatCurrencyBrl(summary.extraOrdersSplit)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">GMV Confirmado</span>
              <Landmark className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {formatCurrencyBrl(summary.grossConfirmed)}
            </p>
            <p className="text-sm text-muted-foreground">
              Repasse líquido: {formatCurrencyBrl(summary.netPhotographersConfirmed)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Taxas de Gateway</span>
              <Wallet className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {formatCurrencyBrl(summary.gatewayFeesConfirmed)}
            </p>
            <p className="text-sm text-muted-foreground">
              Custo operacional de cobrança
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Pendente / Atrasado</span>
              <CheckCircle2 className="h-4 w-4 text-accent-text" />
            </div>
            <p className="font-serif text-2xl font-medium tabular-nums">
              {formatCurrencyBrl(summary.pendingVolume)}
            </p>
            <p className="text-sm text-muted-foreground">
              Vencido: {formatCurrencyBrl(summary.overdueVolume)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs WAI-ARIA */}
      <div
        role="tablist"
        aria-label="Visões financeiras"
        className="admin-tablist"
      >
        <button
          ref={(el) => {
            tabRefs.current[0] = el;
          }}
          id="tab-fin-tx"
          role="tab"
          type="button"
          aria-selected={activeTab === "transactions"}
          aria-controls="panel-fin-tx"
          tabIndex={activeTab === "transactions" ? 0 : -1}
          onClick={() => setActiveTab("transactions")}
          onKeyDown={(e) => handleTabKeyDown(e, 0)}
          className="admin-tab"
        >
          Ledger de Transações ({data.transactions.length})
        </button>
        <button
          ref={(el) => {
            tabRefs.current[1] = el;
          }}
          id="tab-fin-payouts"
          role="tab"
          type="button"
          aria-selected={activeTab === "payouts"}
          aria-controls="panel-fin-payouts"
          tabIndex={activeTab === "payouts" ? 0 : -1}
          onClick={() => setActiveTab("payouts")}
          onKeyDown={(e) => handleTabKeyDown(e, 1)}
          className="admin-tab"
        >
          Contingência de Saques Pix ({data.payouts.length})
        </button>
      </div>

      {activeTab === "transactions" ? (
        <div
          id="panel-fin-tx"
          role="tabpanel"
          aria-labelledby="tab-fin-tx"
          className="space-y-4"
        >
          <Card className="border-border bg-card">
            <CardContent className="p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <div className="relative md:col-span-6">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Buscar transação"
                    placeholder="Buscar por estúdio, cliente, proposta ou Asaas ID..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="min-h-11 pl-9"
                  />
                </div>
                <div className="md:col-span-3">
                  <select
                    aria-label="Filtrar por origem"
                    value={originFilter}
                    onChange={(e) => setOriginFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    <option value="ALL">Todas origens</option>
                    <option value="CONTRACT_DEPOSIT">Entrada de Contrato</option>
                    <option value="CONTRACT_INSTALLMENT">Parcela Contrato</option>
                    <option value="EXTRA_PHOTOS_ORDER">Fotos Extras</option>
                  </select>
                </div>
                <div className="md:col-span-3">
                  <select
                    aria-label="Filtrar por status financeiro"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    <option value="ALL">Todos status</option>
                    <option value="CONFIRMED">Confirmado</option>
                    <option value="RECEIVED">Recebido</option>
                    <option value="PENDING">Pendente</option>
                    <option value="OVERDUE">Atrasado</option>
                    <option value="REFUNDED">Estornado</option>
                  </select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Ledger global de cobranças"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Contexto & Cliente'",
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
                    <th>Estúdio</th>
                    <th>Contexto & Cliente</th>
                    <th>Status</th>
                    <th>Bruto</th>
                    <th>Split SaaS</th>
                    <th>Líquido Estúdio</th>
                    <th>Data</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        Nenhuma transação encontrada para os filtros escolhidos.
                      </td>
                    </tr>
                  ) : (
                    filteredTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td>
                          <Link
                            href={adminHref(`/tenants/${tx.photographerId}`)}
                            className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold text-foreground hover:text-accent-text hover:underline"
                          >
                            {tx.studioDisplay}
                          </Link>
                        </td>
                        <td>
                          <div className="text-sm">
                            <p className="font-medium text-foreground">
                              {tx.contextLabel}
                            </p>
                            <p className="text-muted-foreground">
                              {tx.clientName} · {tx.method}
                            </p>
                          </div>
                        </td>
                        <td>
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium",
                              tx.status === "CONFIRMED" ||
                                tx.status === "RECEIVED"
                                ? "bg-fg-success-bg text-fg-success-text"
                                : tx.status === "OVERDUE" ||
                                    tx.status === "REFUNDED"
                                  ? "bg-fg-danger-bg text-fg-danger-text"
                                  : "bg-fg-warning-bg text-fg-warning-text"
                            )}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="tabular-nums font-medium">
                          {formatCurrencyBrl(tx.grossAmount)}
                        </td>
                        <td className="tabular-nums font-semibold text-accent-text">
                          {formatCurrencyBrl(tx.platformSplitFee)}
                        </td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(tx.netPhotographerAmount)}
                        </td>
                        <td>
                          {new Date(tx.createdAt).toLocaleDateString("pt-BR")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <div
          id="panel-fin-payouts"
          role="tabpanel"
          aria-labelledby="tab-fin-payouts"
        >
          <Card className="border-border bg-card overflow-hidden">
            <div
              className="table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Solicitações de saque dos fotógrafos"
            >
              <table
                className="fotogem-table"
                style={
                  {
                    "--label-2": "'Valor'",
                    "--label-3": "'Status'",
                    "--label-4": "'Chave Pix'",
                    "--label-5": "'Solicitado em'",
                    "--label-6": "'Ações'",
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th>Estúdio</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Chave Pix</th>
                    <th>Solicitado em</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payouts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Nenhuma solicitação de saque registrada.
                      </td>
                    </tr>
                  ) : (
                    data.payouts.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <Link
                            href={adminHref(`/tenants/${p.photographerId}`)}
                            className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold text-foreground hover:text-accent-text hover:underline"
                          >
                            {p.studioDisplay}
                          </Link>
                        </td>
                        <td className="tabular-nums font-semibold">
                          {formatCurrencyBrl(p.amount)}
                        </td>
                        <td>
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium",
                              p.status === "DONE"
                                ? "bg-fg-success-bg text-fg-success-text"
                                : p.status === "FAILED"
                                  ? "bg-fg-danger-bg text-fg-danger-text"
                                  : "bg-fg-warning-bg text-fg-warning-text"
                            )}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="font-mono">{p.destinationPixKeyMasked}</td>
                        <td>
                          {new Date(p.requestedAt).toLocaleString("pt-BR")}
                        </td>
                        <td>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReviewingPayout(p);
                              setPayoutAction(
                                p.status === "FAILED" ? "retry_processing" : "mark_done"
                              );
                              setFailureReason(p.failureReason ?? "");
                              setPayoutModalError(null);
                            }}
                            className="min-h-11 sm:min-h-9 cursor-pointer"
                          >
                            Revisar Saque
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

      {/* Modal Revisão de Saque */}
      <Dialog
        open={Boolean(reviewingPayout)}
        onOpenChange={(open) => {
          if (!open) setReviewingPayout(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Contingência de Saque Pix
            </DialogTitle>
            <DialogDescription>
              Estúdio:{" "}
              <strong>{reviewingPayout?.studioDisplay}</strong> · Valor:{" "}
              <strong>
                {reviewingPayout
                  ? formatCurrencyBrl(reviewingPayout.amount)
                  : "—"}
              </strong>
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePayoutSubmit} className="space-y-4">
            {payoutModalError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
              >
                <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
                <p>{payoutModalError}</p>
              </div>
            )}

            {reviewingPayout?.failureReason && (
              <div className="rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 text-sm text-muted-foreground">
                <strong className="text-foreground">Última falha registrada:</strong>{" "}
                {reviewingPayout.failureReason}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="payout-action">Decisão administrativa</Label>
              <select
                id="payout-action"
                value={payoutAction}
                onChange={(e) => {
                  setPayoutAction(
                    e.target.value as
                      | "mark_done"
                      | "mark_failed"
                      | "retry_processing"
                  );
                  setPayoutModalError(null);
                }}
                className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="mark_done">Marcar como Concluído (DONE)</option>
                <option value="retry_processing">
                  Reprocessar transferência Pix no Asaas
                </option>
                <option value="mark_failed">
                  Marcar como Falha (FAILED)
                </option>
              </select>
              {payoutAction === "retry_processing" && (
                <p className="text-sm text-muted-foreground">
                  Consulta o ID no Asaas (se existir) para evitar duplicidade e,
                  caso tenha falhado, envia nova transferência Pix na subconta do
                  estúdio.
                </p>
              )}
            </div>

            {payoutAction === "mark_failed" && (
              <div className="space-y-1.5">
                <Label htmlFor="payout-fail-reason">
                  Motivo registrado para o fotógrafo
                </Label>
                <Textarea
                  id="payout-fail-reason"
                  rows={2}
                  value={failureReason}
                  onChange={(e) => setFailureReason(e.target.value)}
                  placeholder="Ex: Chave Pix divergente do titular CPF/CNPJ."
                />
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReviewingPayout(null)}
                className="min-h-11 cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isUpdatingPayout}
                className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
              >
                {isUpdatingPayout ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Aplicando...
                  </>
                ) : (
                  "Confirmar Status"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

