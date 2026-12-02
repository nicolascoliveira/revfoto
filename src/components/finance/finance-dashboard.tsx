"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Clock,
  Download,
  ExternalLink,
  ImagePlus,
  Landmark,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type {
  PhotographerFinanceSnapshot,
  SerializedFinanceTransaction,
} from "@/services/payment.service";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { formatCurrencyBrl } from "@/lib/utils";
import { PaymentConnectionsManager } from "@/components/finance/payment-connections-manager";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ORIGIN_META: Record<
  SerializedFinanceTransaction["origin"],
  { label: string; variant: "accent" | "secondary" | "outline" }
> = {
  CONTRACT_ENTRY: { label: "Entrada", variant: "accent" },
  CONTRACT_INSTALLMENT: { label: "Parcela", variant: "secondary" },
  EXTRA_PHOTOS_ORDER: { label: "Fotos Extras", variant: "outline" },
};

const METHOD_LABELS: Record<SerializedFinanceTransaction["method"], string> = {
  PIX: "Pix",
  CREDIT_CARD: "Cartão",
  BOLETO: "Boleto",
};

const PAYMENT_STATUS_META: Record<
  SerializedFinanceTransaction["status"],
  {
    label: string;
    variant: "success" | "warning" | "destructive" | "secondary" | "outline";
  }
> = {
  RECEIVED: { label: "Recebido", variant: "success" },
  CONFIRMED: { label: "Confirmado", variant: "success" },
  PENDING: { label: "Pendente", variant: "warning" },
  OVERDUE: { label: "Em atraso", variant: "destructive" },
  REFUNDED: { label: "Estornado", variant: "secondary" },
  CANCELED: { label: "Cancelado", variant: "outline" },
};

function formatDateBr(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function FinanceDashboard({
  initialSnapshot,
}: {
  initialSnapshot: PhotographerFinanceSnapshot;
}) {
  const [snapshot, setSnapshot] =
    useState<PhotographerFinanceSnapshot>(initialSnapshot);
  const [activeTab, setActiveTab] = useState("extrato");
  const [searchQuery, setSearchQuery] = useState("");
  const [originFilter, setOriginFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const { photographer, gatewayOverview, kpis, transactions } = snapshot;
  const isMpConnected = gatewayOverview?.mercadopago.status === "APPROVED";
  const isMpSandbox = Boolean(gatewayOverview?.mercadopago.isSimulated);

  async function handleRefresh() {
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      const response = await fetchWithSessionGuard(
        "/api/finance/summary",
        {
          cache: "no-store",
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok || !data?.photographer) {
        setRefreshError(
          data?.error || "Não foi possível atualizar o resumo financeiro."
        );
        return;
      }
      setSnapshot(data as PhotographerFinanceSnapshot);
    } catch {
      setRefreshError("Erro de rede ao consultar saldo e extrato.");
    } finally {
      setIsRefreshing(false);
    }
  }

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((item) => {
      if (originFilter !== "ALL" && item.origin !== originFilter) return false;
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.clientName.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        (item.externalPaymentId ?? "").toLowerCase().includes(q) ||
        (item.asaasPaymentId ?? "").toLowerCase().includes(q)
      );
    });
  }, [transactions, searchQuery, originFilter, statusFilter]);

  const receivedCount = useMemo(
    () =>
      transactions.filter(
        (t) => t.status === "RECEIVED" || t.status === "CONFIRMED"
      ).length,
    [transactions]
  );

  const pendingCount = useMemo(
    () => transactions.filter((t) => t.status === "PENDING").length,
    [transactions]
  );

  const overdueCount = useMemo(
    () => transactions.filter((t) => t.status === "OVERDUE").length,
    [transactions]
  );

  function handleExportCsv() {
    if (filteredTransactions.length === 0) return;

    const escapeCsv = (raw: string) => {
      const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const fmtMoney = (val: number) => val.toFixed(2).replace(".", ",");

    const header = [
      "Data Criação",
      "Data Pagamento",
      "Vencimento",
      "Origem",
      "Meio",
      "Provedor",
      "Status",
      "Cliente",
      "Referência",
      "Valor Bruto (R$)",
      "Split Plataforma (R$)",
      "Taxa Gateway (R$)",
      "Valor Líquido (R$)",
    ].join(";");

    const rows = filteredTransactions.map((tx) =>
      [
        escapeCsv(formatDateBr(tx.createdAt)),
        escapeCsv(tx.paidAt ? formatDateBr(tx.paidAt) : ""),
        escapeCsv(formatDateBr(tx.dueDate)),
        escapeCsv(ORIGIN_META[tx.origin]?.label ?? tx.origin),
        escapeCsv(METHOD_LABELS[tx.method] ?? tx.method),
        escapeCsv(
          tx.gatewayProvider === "MERCADOPAGO" ? "Mercado Pago" : "Gateway"
        ),
        escapeCsv(PAYMENT_STATUS_META[tx.status]?.label ?? tx.status),
        escapeCsv(tx.clientName),
        escapeCsv(tx.title),
        fmtMoney(tx.grossAmount),
        fmtMoney(tx.platformSplitFee),
        fmtMoney(tx.gatewayFee),
        fmtMoney(tx.netPhotographerAmount),
      ].join(";")
    );

    const csv = `\uFEFF${[header, ...rows].join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `enquadra-extrato-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho editorial com ações principais */}
      <div className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-sm font-semibold text-accent-text">
              /Carteira Digital · Mercado Pago
            </p>
            <Badge variant={isMpConnected ? "success" : "warning"}>
              {isMpConnected
                ? isMpSandbox
                  ? "Mercado Pago Sandbox"
                  : "Mercado Pago Conectado"
                : "Mercado Pago Pendente"}
            </Badge>
            <Badge variant="outline">
              Split {photographer.platformFeePercent.toFixed(2)}% (repasse ao cliente)
            </Badge>
          </div>
          <h2 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
            Financeiro & Recebimentos
          </h2>
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
            Acompanhe entradas de contratos, parcelas restantes e vendas de
            fotos extras recebidas diretamente na sua conta Mercado Pago.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" asChild className="min-h-[44px]">
            <Link href="/finance/onboarding">
              <Wallet className="h-4 w-4" />
              Configurar Mercado Pago
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="min-h-[44px]"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Alertas de status ou onboarding */}
      {isMpConnected ? (
        <div className="flex flex-col gap-3 rounded-[20px] border border-fg-success-border bg-fg-surface-highlight/65 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-foreground">
                {isMpSandbox
                  ? "Mercado Pago Sandbox Local ativo para testes"
                  : "Recebimento direto na sua conta Mercado Pago ativo"}
              </p>
              <p className="text-muted-foreground">
                {isMpSandbox
                  ? "Ambiente de desenvolvimento pronto para simular cobranças e checkouts sem sair da máquina."
                  : `Novos pagamentos caem diretamente na sua conta Mercado Pago (${gatewayOverview?.mercadopago.externalEmail ?? "conectada"}), já com repasse exato de taxas ao comprador.`}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-[44px] shrink-0"
            onClick={() => setActiveTab("onboarding")}
          >
            Gerenciar Mercado Pago
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-fg-warning-border bg-fg-warning-bg/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-fg-warning-text" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-foreground">
                Conecte sua conta Mercado Pago para receber online
              </p>
              <p className="text-muted-foreground">
                Sem conta conectada, cobranças operam em modo demonstrativo
                local.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px]"
              onClick={() => setActiveTab("onboarding")}
            >
              Configurar aqui
            </Button>
            <Button asChild className="min-h-[44px]">
              <Link href="/finance/onboarding">Conectar agora</Link>
            </Button>
          </div>
        </div>
      )}

      {refreshError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{refreshError}</AlertDescription>
        </Alert>
      ) : null}

      {/* 4 KPIs obrigatórios da Seção 3.5 do PRD */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card tone="lime">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-sm font-semibold text-fg-cream-subtle">
                Saldo Disponível
              </CardDescription>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-fg-cream text-fg-darkroom shadow-xs">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <CardTitle className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-fg-cream fg-tabular">
              {formatCurrencyBrl(kpis.availableBalance)}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-fg-cream-muted">
            <p>
              {isMpConnected
                ? isMpSandbox
                  ? "Calculado pelo livro-razão local (Sandbox)."
                  : "Recebimento direto na sua conta Mercado Pago."
                : "Calculado pelo livro-razão local."}
            </p>
            {kpis.balanceError ? (
              <p className="rounded-xl bg-fg-warning-bg px-3 py-1.5 font-medium text-fg-warning-text">
                Aviso do gateway: {kpis.balanceError}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-sm font-medium text-muted-foreground">
                Saldo a Receber
              </CardDescription>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-accent-text">
                <Clock className="h-5 w-5" />
              </span>
            </div>
            <CardTitle className="font-serif text-3xl font-medium tracking-tight text-foreground fg-tabular">
              {formatCurrencyBrl(kpis.pendingBalance)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <p>
              {pendingCount}{" "}
              {pendingCount === 1
                ? "cobrança agendada ou em aberto"
                : "cobranças agendadas ou em aberto"}
              .
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-sm font-medium text-muted-foreground">
                Fotos Extras no Mês
              </CardDescription>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-accent-text">
                <ImagePlus className="h-5 w-5" />
              </span>
            </div>
            <CardTitle className="font-serif text-3xl font-medium tracking-tight text-foreground fg-tabular">
              {formatCurrencyBrl(kpis.monthlyExtraPhotosRevenue)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <p>
              Total líquido recebido ({receivedCount} liquidações):{" "}
              <span className="font-medium text-foreground fg-tabular">
                {formatCurrencyBrl(kpis.totalReceivedNet)}
              </span>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-sm font-medium text-muted-foreground">
                Inadimplência
              </CardDescription>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-secondary">
                <AlertCircle
                  className={`h-5 w-5 ${
                    kpis.overdueAmount > 0 ? "text-destructive" : "text-accent-text"
                  }`}
                />
              </span>
            </div>
            <CardTitle
              className={`font-serif text-3xl font-medium tracking-tight ${
                kpis.overdueAmount > 0 ? "text-destructive" : "text-foreground"
              }`}
            >
              {formatCurrencyBrl(kpis.overdueAmount)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <p>
              {overdueCount === 0
                ? "Nenhuma cobrança vencida no momento."
                : `${overdueCount} ${
                    overdueCount === 1
                      ? "parcela vencida aguardando pagamento"
                      : "parcelas vencidas aguardando pagamento"
                  }.`}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Resumo compacto da conta recebedora e split */}
      <Card>
        <CardContent className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Conta Recebedora</p>
            <p className="text-sm font-semibold text-foreground break-all">
              {gatewayOverview?.mercadopago.externalEmail ??
                (isMpConnected
                  ? isMpSandbox
                    ? "Sandbox Local (Dev)"
                    : "Conta Mercado Pago conectada"
                  : "Não conectada")}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              Seller ID Mercado Pago
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-sm text-foreground break-all">
                {gatewayOverview?.mercadopago.externalAccountId ??
                  "Aguardando conexão"}
              </p>
              {gatewayOverview?.mercadopago.externalAccountId ? (
                <CopyButton
                  text={gatewayOverview.mercadopago.externalAccountId}
                  label="Copiar"
                  ariaLabel="Copiar Seller ID Mercado Pago"
                />
              ) : null}
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              Split acumulado da plataforma
            </p>
            <p className="text-sm font-semibold text-foreground">
              {formatCurrencyBrl(kpis.totalPlatformSplit)} (
              {photographer.platformFeePercent.toFixed(1)}% por liquidação)
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Modo operacional</p>
            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
              <ShieldCheck className="h-4 w-4 text-accent-text" />
              {isMpConnected
                ? isMpSandbox
                  ? "Mercado Pago Sandbox Local"
                  : "Mercado Pago Conectado"
                : "Modo local / aguardando conexão"}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Abas: Extrato e Conexão Mercado Pago */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="extrato" className="min-h-[44px]">
            Extrato de Lançamentos ({transactions.length})
          </TabsTrigger>
          <TabsTrigger value="onboarding" className="min-h-[44px]">
            Conexão Mercado Pago
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Extrato */}
        <TabsContent value="extrato" className="space-y-4">
          <Card>
            <CardHeader className="pb-4">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="space-y-1">
                  <CardTitle className="font-serif text-2xl font-medium">
                    Extrato de Entradas, Parcelas & Fotos Extras
                  </CardTitle>
                  <CardDescription className="text-sm">
                    Valores líquidos já deduzem o split da plataforma.
                  </CardDescription>
                </div>

                <search
                  aria-label="Filtrar lançamentos financeiros"
                  className="grid gap-3 sm:grid-cols-3 lg:w-[620px]"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="finance-search">Buscar</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="finance-search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cliente, item ou ID..."
                        className="pl-9 min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="finance-origin-filter">Origem</Label>
                    <NativeSelect
                      id="finance-origin-filter"
                      value={originFilter}
                      onChange={(e) => setOriginFilter(e.target.value)}
                    >
                      <option value="ALL">Todas as origens</option>
                      <option value="CONTRACT_ENTRY">Entrada de contrato</option>
                      <option value="CONTRACT_INSTALLMENT">
                        Parcela agendada
                      </option>
                      <option value="EXTRA_PHOTOS_ORDER">Fotos extras</option>
                    </NativeSelect>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="finance-status-filter">Status</Label>
                    <NativeSelect
                      id="finance-status-filter"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                    >
                      <option value="ALL">Todos os status</option>
                      <option value="RECEIVED">Recebido</option>
                      <option value="CONFIRMED">Confirmado</option>
                      <option value="PENDING">Pendente</option>
                      <option value="OVERDUE">Em atraso</option>
                      <option value="REFUNDED">Estornado</option>
                      <option value="CANCELED">Cancelado</option>
                    </NativeSelect>
                  </div>
                </search>
                <div className="flex justify-end lg:self-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px]"
                    disabled={filteredTransactions.length === 0}
                    onClick={handleExportCsv}
                  >
                    <Download className="h-4 w-4 text-accent-text" />
                    Exportar CSV
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent>
              {filteredTransactions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-secondary/20 p-8 text-center">
                  <p className="text-base font-medium text-foreground">
                    Nenhum lançamento encontrado para os filtros aplicados.
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Assim que clientes assinarem propostas ou comprarem fotos
                    extras via Pix/Cartão, o histórico completo aparece aqui.
                  </p>
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="finance-transactions-caption"
                  className="table-wrapper"
                  style={{
                    ["--label-2" as string]: '"Origem"',
                    ["--label-3" as string]: '"Cliente / Referência"',
                    ["--label-4" as string]: '"Vencimento"',
                    ["--label-5" as string]: '"Bruto / Split"',
                    ["--label-6" as string]: '"Líquido"',
                    ["--label-7" as string]: '"Status"',
                  }}
                >
                  <table className="fotogem-table">
                    <caption
                      id="finance-transactions-caption"
                      className="visually-hidden"
                    >
                      Extrato de cobranças e recebimentos do estúdio
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Data / Meio</th>
                        <th scope="col">Origem</th>
                        <th scope="col">Cliente / Referência</th>
                        <th scope="col">Vencimento</th>
                        <th scope="col">Bruto / Split</th>
                        <th scope="col">Líquido</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTransactions.map((tx) => {
                        const originMeta = ORIGIN_META[tx.origin];
                        const statusMeta = PAYMENT_STATUS_META[tx.status];

                        return (
                          <tr key={tx.id}>
                            <th scope="row" className="text-left">
                              <div className="space-y-1">
                                <p className="text-sm font-semibold text-foreground">
                                  {tx.paidAt
                                    ? `Pago em ${formatDateBr(tx.paidAt)}`
                                    : formatDateBr(tx.createdAt)}
                                </p>
                                <p className="text-sm font-normal text-muted-foreground">
                                  {METHOD_LABELS[tx.method]} ·{" "}
                                  {tx.gatewayProvider === "MERCADOPAGO"
                                    ? "Mercado Pago"
                                    : "Gateway"}
                                </p>
                              </div>
                            </th>
                            <td>
                              <Badge variant={originMeta.variant} className="whitespace-nowrap">
                                {originMeta.label}
                              </Badge>
                            </td>
                            <td>
                              <div className="space-y-1">
                                <p className="text-sm font-semibold text-foreground">
                                  {tx.clientName}
                                </p>
                                {tx.contextHref ? (
                                  <Link
                                    href={tx.contextHref}
                                    className="inline-flex items-center gap-1 text-sm font-medium text-accent-text underline-offset-4 hover:underline"
                                  >
                                    {tx.title}
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </Link>
                                ) : (
                                  <p className="text-sm text-muted-foreground">
                                    {tx.title}
                                  </p>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className="text-sm text-foreground">
                                {formatDateBr(tx.dueDate)}
                              </span>
                            </td>
                            <td>
                              <div className="space-y-0.5 text-sm">
                                <p className="font-medium text-foreground">
                                  {formatCurrencyBrl(tx.grossAmount)}
                                </p>
                                <p className="whitespace-nowrap text-muted-foreground">
                                  Split:{" "}
                                  {formatCurrencyBrl(tx.platformSplitFee)}
                                </p>
                              </div>
                            </td>
                            <td>
                              <span className="text-sm font-semibold text-foreground">
                                {formatCurrencyBrl(tx.netPhotographerAmount)}
                              </span>
                            </td>
                            <td>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={statusMeta.variant}>
                                  {statusMeta.label}
                                </Badge>
                                {(() => {
                                  const linkHref =
                                    tx.checkoutUrl ?? tx.asaasInvoiceUrl;
                                  return linkHref ? (
                                    <a
                                      href={linkHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-sm font-medium text-accent-text underline-offset-4 hover:underline"
                                    >
                                      Fatura
                                      <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                  ) : null;
                                })()}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Conexão Mercado Pago */}
        <TabsContent value="onboarding">
          {gatewayOverview ? (
            <PaymentConnectionsManager
              initialOverview={gatewayOverview}
              onboardingPhotographer={photographer}
              onChanged={handleRefresh}
            />
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
