"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { formatCurrencyBrl } from "@/lib/utils";
import type { ExpenseCategoryValue } from "@/lib/validators";
import type {
  ContractProfitabilitySummary,
  SerializedEventExpense,
} from "@/modules/dashboard/api";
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
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface EventExpensesManagerProps {
  initialExpenses: SerializedEventExpense[];
  contracts: ContractProfitabilitySummary[];
  totalNetRevenue: number;
}

const CATEGORY_OPTIONS: Array<{
  value: ExpenseCategoryValue;
  label: string;
}> = [
  { value: "STAFF", label: "Equipe / 2º Fotógrafo" },
  { value: "ALBUM", label: "Impressão de Álbum" },
  { value: "TRANSPORT", label: "Transporte / Viagem" },
  { value: "EQUIPMENT", label: "Equipamento / Locação" },
  { value: "OTHER", label: "Outros Custos" },
];

function getCategoryLabel(category: ExpenseCategoryValue): string {
  return (
    CATEGORY_OPTIONS.find((item) => item.value === category)?.label ?? "Outros"
  );
}

function formatIsoDatePt(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function EventExpensesManager({
  initialExpenses,
  contracts,
  totalNetRevenue,
}: EventExpensesManagerProps) {
  const router = useRouter();
  const [expenses, setExpenses] =
    useState<SerializedEventExpense[]>(initialExpenses);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [contractFilter, setContractFilter] = useState<string>("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] =
    useState<SerializedEventExpense | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<SerializedEventExpense | null>(null);

  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ExpenseCategoryValue>("STAFF");
  const [amount, setAmount] = useState("");
  const [incurredAt, setIncurredAt] = useState(getTodayIso());
  const [contractId, setContractId] = useState("");
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>(
    {}
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) {
        return false;
      }
      if (contractFilter === "UNLINKED") {
        return !item.contractId;
      }
      if (contractFilter !== "ALL" && item.contractId !== contractFilter) {
        return false;
      }
      return true;
    });
  }, [expenses, categoryFilter, contractFilter]);

  const totalExpensesSum = useMemo(
    () =>
      Math.round(expenses.reduce((acc, item) => acc + item.amount, 0) * 100) /
      100,
    [expenses]
  );

  const realNetProfit = Math.round((totalNetRevenue - totalExpensesSum) * 100) / 100;

  const contractRows = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of expenses) {
      if (!item.contractId) continue;
      map.set(
        item.contractId,
        Math.round(((map.get(item.contractId) ?? 0) + item.amount) * 100) / 100
      );
    }
    return contracts.map((contract) => {
      const exp = map.get(contract.id) ?? 0;
      return {
        ...contract,
        expensesTotal: exp,
        netProfit: Math.round((contract.paidAmount - exp) * 100) / 100,
      };
    });
  }, [contracts, expenses]);

  function openNewExpenseModal(preselectedContractId = "") {
    setEditingExpense(null);
    setDescription("");
    setCategory("STAFF");
    setAmount("");
    setIncurredAt(getTodayIso());
    setContractId(preselectedContractId);
    setTouchedFields({});
    setFormError(null);
    setModalOpen(true);
  }

  function openEditExpenseModal(item: SerializedEventExpense) {
    setEditingExpense(item);
    setDescription(item.description);
    setCategory(item.category);
    setAmount(item.amount.toFixed(2));
    setIncurredAt(item.incurredAt);
    setContractId(item.contractId ?? "");
    setTouchedFields({});
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);

    try {
      const endpoint = editingExpense
        ? `/api/expenses/${editingExpense.id}`
        : "/api/expenses";
      const method = editingExpense ? "PATCH" : "POST";

      const response = await fetchWithSessionGuard(
        endpoint,
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            description,
            category,
            amount,
            incurredAt,
            contractId,
          }),
        },
        "photographer"
      );

      const data = await response.json();
      if (!response.ok) {
        setFormError(data.error || "Não foi possível salvar a despesa.");
        return;
      }

      const saved = data.expense as SerializedEventExpense;
      if (editingExpense) {
        setExpenses((prev) =>
          prev.map((row) => (row.id === saved.id ? saved : row))
        );
      } else {
        setExpenses((prev) => [saved, ...prev]);
      }

      setModalOpen(false);
      router.refresh();
    } catch {
      setFormError("Erro de comunicação ao registrar a despesa.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetchWithSessionGuard(
        `/api/expenses/${deleteTarget.id}`,
        {
          method: "DELETE",
        },
        "photographer"
      );
      if (response.ok) {
        setExpenses((prev) =>
          prev.filter((row) => row.id !== deleteTarget.id)
        );
        setDeleteTarget(null);
        router.refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <CardTitle className="inline-flex items-center gap-2.5">
              <Receipt className="h-5 w-5 text-accent-text" />
              Controle de Despesas por Evento
            </CardTitle>
            <CardDescription>
              Lance custos operacionais por ensaio ou contrato (2º fotógrafo,
              impressão de álbum, deslocamento) para apurar o lucro real do
              estúdio.
            </CardDescription>
          </div>

          <Button
            type="button"
            variant="accent"
            onClick={() => openNewExpenseModal("")}
            className="min-h-[44px] shrink-0 self-start md:self-center"
          >
            <Plus className="h-4 w-4" />
            Nova Despesa
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-background p-3.5">
            <p className="text-sm text-muted-foreground">
              Receita líquida recebida
            </p>
            <p className="mt-1 font-serif text-2xl font-medium text-foreground tabular-nums">
              {formatCurrencyBrl(totalNetRevenue)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background p-3.5">
            <p className="text-sm text-muted-foreground">
              Total de despesas lançadas
            </p>
            <p className="mt-1 font-serif text-2xl font-medium text-foreground tabular-nums">
              {formatCurrencyBrl(totalExpensesSum)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background p-3.5">
            <p className="text-sm text-muted-foreground">
              Lucro líquido real apurado
            </p>
            <p
              className={`mt-1 font-serif text-2xl font-medium tabular-nums ${
                realNetProfit >= 0
                  ? "text-fg-success-text"
                  : "text-destructive"
              }`}
            >
              {formatCurrencyBrl(realNetProfit)}
            </p>
          </div>
        </div>

        <Tabs defaultValue="expenses">
          <TabsList>
            <TabsTrigger value="expenses" className="min-h-[44px]">
              Lançamentos ({filteredExpenses.length})
            </TabsTrigger>
            <TabsTrigger value="contracts" className="min-h-[44px]">
              Lucro por Evento ({contractRows.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="expenses" className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 min-w-0">
                <Label htmlFor="filter-expense-category" className="sr-only">
                  Filtrar por categoria
                </Label>
                <NativeSelect
                  id="filter-expense-category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="ALL">Todas as categorias</option>
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="flex-1 min-w-0">
                <Label htmlFor="filter-expense-contract" className="sr-only">
                  Filtrar por evento ou contrato
                </Label>
                <NativeSelect
                  id="filter-expense-contract"
                  value={contractFilter}
                  onChange={(e) => setContractFilter(e.target.value)}
                >
                  <option value="ALL">Todos os eventos e custos gerais</option>
                  <option value="UNLINKED">Somente despesas gerais do estúdio</option>
                  {contracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} · {c.clientName}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            {filteredExpenses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center space-y-2">
                <p className="text-base font-medium text-foreground">
                  Nenhuma despesa encontrada para este filtro.
                </p>
                <p className="text-sm text-muted-foreground">
                  Clique em &ldquo;Nova Despesa&rdquo; para registrar custos com
                  equipe, álbum ou deslocamento.
                </p>
              </div>
            ) : (
              <div className="table-wrapper">
                <table
                  className="fotogem-table"
                  style={
                    {
                      "--label-2": '"Categoria"',
                      "--label-3": '"Evento"',
                      "--label-4": '"Data"',
                      "--label-5": '"Valor"',
                      "--label-6": '"Ações"',
                    } as CSSProperties
                  }
                >
                  <thead>
                    <tr>
                      <th scope="col">Descrição</th>
                      <th scope="col">Categoria</th>
                      <th scope="col">Evento / Contrato</th>
                      <th scope="col">Data</th>
                      <th scope="col">Valor</th>
                      <th scope="col">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExpenses.map((item) => (
                      <tr key={item.id}>
                        <th scope="row">{item.description}</th>
                        <td>
                          <Badge variant="secondary">
                            {getCategoryLabel(item.category)}
                          </Badge>
                        </td>
                        <td>
                          {item.contractTitle ? (
                            <span>
                              {item.contractTitle}
                              {item.clientName ? ` · ${item.clientName}` : ""}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              Custo geral do estúdio
                            </span>
                          )}
                        </td>
                        <td className="tabular-nums">
                          {formatIsoDatePt(item.incurredAt)}
                        </td>
                        <td className="font-semibold tabular-nums">
                          {formatCurrencyBrl(item.amount)}
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEditExpenseModal(item)}
                              aria-label={`Editar despesa ${item.description}`}
                              className="min-h-[44px]"
                            >
                              <Pencil className="h-4 w-4" />
                              Editar
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`Excluir despesa ${item.description}`}
                              className="min-h-[44px] border-[#DDDDDD] bg-white text-[#111111] hover:border-[#111111] hover:bg-[#111111] hover:text-white focus-visible:ring-2 focus-visible:ring-[#111111]"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                              Excluir
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="contracts">
            {contractRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center">
                <p className="text-sm text-muted-foreground">
                  Assim que houver contratos assinados ou ativos, você verá a
                  rentabilidade líquida de cada evento aqui.
                </p>
              </div>
            ) : (
              <div className="table-wrapper">
                <table
                  className="fotogem-table"
                  style={
                    {
                      "--label-2": '"Cliente"',
                      "--label-3": '"Recebido"',
                      "--label-4": '"Despesas"',
                      "--label-5": '"Lucro Real"',
                      "--label-6": '"Ações"',
                    } as CSSProperties
                  }
                >
                  <thead>
                    <tr>
                      <th scope="col">Evento / Contrato</th>
                      <th scope="col">Cliente</th>
                      <th scope="col">Recebido</th>
                      <th scope="col">Despesas</th>
                      <th scope="col">Lucro Real</th>
                      <th scope="col">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contractRows.map((c) => (
                      <tr key={c.id}>
                        <th scope="row">{c.title}</th>
                        <td>{c.clientName}</td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(c.paidAmount)}
                        </td>
                        <td className="tabular-nums">
                          {formatCurrencyBrl(c.expensesTotal)}
                        </td>
                        <td
                          className={`font-semibold tabular-nums ${
                            c.netProfit >= 0
                              ? "text-fg-success-text"
                              : "text-destructive"
                          }`}
                        >
                          {formatCurrencyBrl(c.netProfit)}
                        </td>
                        <td>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openNewExpenseModal(c.id)}
                            className="min-h-[44px]"
                          >
                            <Plus className="h-4 w-4" />
                            Lançar Custo
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>

      {/* Modal Criar / Editar Despesa */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingExpense ? "Editar Despesa do Evento" : "Nova Despesa do Evento"}
            </DialogTitle>
            <DialogDescription>
              Registre custos ligados a um evento específico ou gastos gerais do
              seu estúdio.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveExpense} className="space-y-4">
            <fieldset className="space-y-4">
              <legend className="sr-only">Dados da despesa</legend>

              {formError && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <Label htmlFor="expense-description">Descrição da despesa</Label>
                <Input
                  id="expense-description"
                  required
                  minLength={2}
                  maxLength={160}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() =>
                    setTouchedFields((prev) => ({ ...prev, description: true }))
                  }
                  placeholder="Ex: Segundo fotógrafo, Impressão de álbum 30x30..."
                  className={`min-h-[44px] ${
                    touchedFields.description ? "fg-validated" : ""
                  }`}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="expense-category">Categoria</Label>
                  <NativeSelect
                    id="expense-category"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as ExpenseCategoryValue)
                    }
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expense-amount">Valor (R$)</Label>
                  <Input
                    id="expense-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    onBlur={() =>
                      setTouchedFields((prev) => ({ ...prev, amount: true }))
                    }
                    placeholder="350.00"
                    className={`min-h-[44px] ${
                      touchedFields.amount ? "fg-validated" : ""
                    }`}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="expense-date">Data do custo</Label>
                  <Input
                    id="expense-date"
                    type="date"
                    required
                    value={incurredAt}
                    onChange={(e) => setIncurredAt(e.target.value)}
                    onBlur={() =>
                      setTouchedFields((prev) => ({
                        ...prev,
                        incurredAt: true,
                      }))
                    }
                    className={`min-h-[44px] ${
                      touchedFields.incurredAt ? "fg-validated" : ""
                    }`}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expense-contract">
                    Evento / Contrato (opcional)
                  </Label>
                  <NativeSelect
                    id="expense-contract"
                    value={contractId}
                    onChange={(e) => setContractId(e.target.value)}
                  >
                    <option value="">Sem vínculo (custo geral)</option>
                    {contracts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} · {c.clientName}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </fieldset>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="min-h-[44px]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={saving}
                className="min-h-[44px]"
              >
                {saving
                  ? "Salvando..."
                  : editingExpense
                    ? "Salvar Alterações"
                    : "Registrar Despesa"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmação de Exclusão */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir Despesa</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja remover &ldquo;{deleteTarget?.description}
              &rdquo; ({deleteTarget ? formatCurrencyBrl(deleteTarget.amount) : ""}
              )? O lucro líquido do estúdio será recalculado imediatamente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              className="min-h-[44px]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="min-h-[44px] bg-[#111111] text-white hover:bg-[#262626] focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              {deleting ? "Excluindo..." : "Confirmar Exclusão"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

