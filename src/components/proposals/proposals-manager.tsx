"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ContractStatus, EntryPaymentType, ProposalStatus } from "@prisma/client";
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSignature,
  MapPin,
  Pencil,
  Plus,
  ReceiptText,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  cancelProposalAction,
  createProposalAction,
  deleteProposalAction,
  duplicateProposalAction,
  resendProposalNotificationAction,
  updateProposalAction,
  type ProposalClientOption,
  type ProposalTemplateOption,
  type SerializedProposal,
  type SerializedServicePackage,
} from "@/app/(dashboard)/proposals/actions";
import { OptionalAddonsEditor } from "@/components/proposals/optional-addons-editor";
import type { ProposalAddonItem } from "@/lib/addons";
import type { StudioBlockedDateItem } from "@/lib/calendar-ics";
import { formatCurrencyBrl } from "@/lib/utils";
import { formatBrazilPhoneFromE164, proposalSchema } from "@/lib/validators";
import {
  calculateProposalEntry,
  calculateRemainingSchedule,
  formatPaymentSummary,
} from "@/services/pricing.service";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { DatePicker } from "@/components/ui/date-picker";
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
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface ProposalFormState {
  clientId: string;
  packageId: string;
  title: string;
  eventDate: string;
  eventLocation: string;
  validUntil: string;
  totalAmount: string;
  includedPhotosCount: string;
  extraPhotoUnitPrice: string;
  entryPaymentType: EntryPaymentType;
  entryValueConfig: string;
  remainingInstallments: string;
  allowCreditCard: boolean;
  maxCardInstallments: string;
  optionalAddons: ProposalAddonItem[];
  contractTemplateId: string;
}

const PROPOSAL_STATUS_META: Record<
  ProposalStatus,
  { label: string; variant: "default" | "secondary" | "outline" | "success" | "warning" | "destructive" }
> = {
  DRAFT: { label: "Rascunho", variant: "secondary" },
  SENT: { label: "Enviada", variant: "outline" },
  VIEWED: { label: "Visualizada", variant: "warning" },
  ACCEPTED: { label: "Assinada", variant: "success" },
  EXPIRED: { label: "Expirada", variant: "destructive" },
  CANCELED: { label: "Cancelada", variant: "secondary" },
};

const CONTRACT_STATUS_META: Record<
  ContractStatus,
  { label: string; variant: "default" | "secondary" | "outline" | "success" | "warning" | "destructive" }
> = {
  PENDING_SIGNATURE: { label: "Aguardando assinatura", variant: "secondary" },
  AWAITING_ENTRY_PAYMENT: { label: "Aguardando entrada", variant: "warning" },
  ACTIVE: { label: "Contrato ativo", variant: "success" },
  COMPLETED: { label: "Concluído", variant: "success" },
  CANCELED: { label: "Cancelado", variant: "destructive" },
};

const ENTRY_MODE_OPTIONS: {
  value: EntryPaymentType;
  title: string;
  subtitle: string;
}[] = [
  {
    value: "FULL_AMOUNT",
    title: "100% no fechamento",
    subtitle: "Cliente quita tudo na assinatura (Pix ou Cartão)",
  },
  {
    value: "FIXED_VALUE",
    title: "Entrada fixa (R$)",
    subtitle: "Você estipula um sinal fixo e parcela o restante",
  },
  {
    value: "PERCENTAGE",
    title: "Entrada percentual (%)",
    subtitle: "Ex.: 30% no ato da assinatura + saldo parcelado",
  },
];

function getDefaultValidUntil(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + 7);
  return dt.toISOString().slice(0, 10);
}

function formatBrDate(isoDate: string | null): string {
  if (!isoDate) return "A definir";
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function buildEmptyForm(
  clients: ProposalClientOption[],
  packages: SerializedServicePackage[],
  templates: ProposalTemplateOption[],
  preferredClientId?: string | null,
  preferredEventDate?: string | null
): ProposalFormState {
  const activePkg = packages.find((p) => p.active);
  const defaultTpl = templates.find((t) => t.isDefault) ?? templates[0];
  const resolvedClient =
    (preferredClientId && clients.find((c) => c.id === preferredClientId)?.id) ||
    clients[0]?.id ||
    "";

  return {
    clientId: resolvedClient,
    packageId: activePkg?.id ?? "",
    title: activePkg ? activePkg.name : "",
    eventDate: preferredEventDate ?? "",
    eventLocation: "",
    validUntil: getDefaultValidUntil(),
    totalAmount: activePkg ? String(activePkg.basePrice) : "1850",
    includedPhotosCount: activePkg ? String(activePkg.includedPhotosCount) : "20",
    extraPhotoUnitPrice: activePkg ? String(activePkg.defaultExtraPhotoPrice) : "35",
    entryPaymentType: "PERCENTAGE",
    entryValueConfig: "30",
    remainingInstallments: "2",
    allowCreditCard: true,
    maxCardInstallments: "12",
    optionalAddons: activePkg ? activePkg.optionalAddons : [],
    contractTemplateId: defaultTpl?.id ?? "",
  };
}

function toProposalForm(proposal: SerializedProposal): ProposalFormState {
  return {
    clientId: proposal.clientId,
    packageId: "",
    title: proposal.title,
    eventDate: proposal.eventDate ? proposal.eventDate.slice(0, 10) : "",
    eventLocation: proposal.eventLocation ?? "",
    validUntil: proposal.validUntil.slice(0, 10),
    totalAmount: String(proposal.totalAmount),
    includedPhotosCount: String(proposal.includedPhotosCount),
    extraPhotoUnitPrice: String(proposal.extraPhotoUnitPrice),
    entryPaymentType: proposal.entryPaymentType,
    entryValueConfig: String(proposal.entryValueConfig),
    remainingInstallments: String(proposal.remainingInstallments),
    allowCreditCard: proposal.allowCreditCard,
    maxCardInstallments: String(proposal.maxCardInstallments),
    optionalAddons: proposal.optionalAddons ?? [],
    contractTemplateId: proposal.contractTemplateId ?? "",
  };
}

export function ProposalsManager({
  proposals,
  clients,
  packages,
  templates,
  dialogOpen,
  onDialogOpenChange,
  editingProposal,
  onEditProposal,
  initialClientId = null,
  initialEventDate = null,
  blockedDates = [],
  bookedEventDates = [],
}: {
  proposals: SerializedProposal[];
  clients: ProposalClientOption[];
  packages: SerializedServicePackage[];
  templates: ProposalTemplateOption[];
  dialogOpen: boolean;
  onDialogOpenChange: (open: boolean) => void;
  editingProposal: SerializedProposal | null;
  onEditProposal: (proposal: SerializedProposal | null) => void;
  initialClientId?: string | null;
  initialEventDate?: string | null;
  blockedDates?: StudioBlockedDateItem[];
  bookedEventDates?: string[];
}) {
  const router = useRouter();
  const [form, setForm] = useState<ProposalFormState>(() =>
    buildEmptyForm(clients, packages, templates, initialClientId, initialEventDate)
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<SerializedProposal | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [origin, setOrigin] = useState<string>("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!dialogOpen) return;
    setFieldErrors({});
    setFormError(null);
    if (editingProposal) {
      setForm(toProposalForm(editingProposal));
    } else {
      setForm(
        buildEmptyForm(
          clients,
          packages,
          templates,
          initialClientId,
          initialEventDate
        )
      );
    }
  }, [
    dialogOpen,
    editingProposal,
    clients,
    packages,
    templates,
    initialClientId,
    initialEventDate,
  ]);

  function handleSelectPackage(packageId: string) {
    const pkg = packages.find((p) => p.id === packageId);
    if (!pkg) {
      setForm((prev) => ({ ...prev, packageId: "" }));
      return;
    }

    setForm((prev) => ({
      ...prev,
      packageId,
      title: pkg.name,
      totalAmount: String(pkg.basePrice),
      includedPhotosCount: String(pkg.includedPhotosCount),
      extraPhotoUnitPrice: String(pkg.defaultExtraPhotoPrice),
      optionalAddons: pkg.optionalAddons ?? [],
    }));
  }

  function handleEntryTypeChange(nextType: EntryPaymentType) {
    setForm((prev) => {
      let nextValue = prev.entryValueConfig;
      if (nextType === "FULL_AMOUNT") {
        nextValue = "100";
      } else if (nextType === "PERCENTAGE" && prev.entryPaymentType !== "PERCENTAGE") {
        nextValue = "30";
      } else if (nextType === "FIXED_VALUE" && prev.entryPaymentType !== "FIXED_VALUE") {
        const total = Number(prev.totalAmount.replace(",", ".")) || 1000;
        nextValue = String(Math.min(300, Math.max(50, Math.round(total * 0.3))));
      }
      return {
        ...prev,
        entryPaymentType: nextType,
        entryValueConfig: nextValue,
      };
    });
  }

  const liveSummary = useMemo(() => {
    const total = Number(form.totalAmount.replace(",", ".")) || 0;
    const configVal = Number(form.entryValueConfig.replace(",", ".")) || 0;
    const remCount = Number(form.remainingInstallments) || 1;
    const maxCard = Number(form.maxCardInstallments) || 1;

    const { entryAmount, remainingAmount } = calculateProposalEntry(
      total,
      form.entryPaymentType,
      configVal
    );
    const schedule = calculateRemainingSchedule(remainingAmount, remCount);
    const description = formatPaymentSummary({
      totalAmount: total,
      entryPaymentType: form.entryPaymentType,
      entryValueConfig: configVal,
      remainingInstallments: remCount,
      allowCreditCard: form.allowCreditCard,
      maxCardInstallments: maxCard,
    });

    return { entryAmount, remainingAmount, schedule, description };
  }, [form]);

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const payload = {
      clientId: form.clientId,
      title: form.title,
      eventDate: form.eventDate,
      eventLocation: form.eventLocation,
      validUntil: form.validUntil,
      totalAmount: form.totalAmount.replace(",", "."),
      includedPhotosCount: form.includedPhotosCount,
      extraPhotoUnitPrice: form.extraPhotoUnitPrice.replace(",", "."),
      entryPaymentType: form.entryPaymentType,
      entryValueConfig: form.entryValueConfig.replace(",", "."),
      remainingInstallments:
        form.entryPaymentType === "FULL_AMOUNT" ? 1 : form.remainingInstallments,
      allowCreditCard: form.allowCreditCard,
      maxCardInstallments: form.allowCreditCard ? form.maxCardInstallments : 1,
      optionalAddons: form.optionalAddons,
      contractTemplateId: form.contractTemplateId || null,
    };

    const parsed = proposalSchema.safeParse(payload);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const mapped: Record<string, string> = {};
      for (const [k, msgs] of Object.entries(flat)) {
        if (msgs?.[0]) mapped[k] = msgs[0];
      }
      setFieldErrors(mapped);
      setFormError("Revise os campos destacados antes de emitir o orçamento.");
      return;
    }

    startTransition(async () => {
      const result = editingProposal
        ? await updateProposalAction(editingProposal.id, parsed.data)
        : await createProposalAction(parsed.data);

      if (!result.success) {
        if (result.fieldErrors) {
          const mapped: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(result.fieldErrors)) {
            if (msgs?.[0]) mapped[k] = msgs[0];
          }
          setFieldErrors(mapped);
        }
        setFormError(result.error ?? "Não foi possível salvar o orçamento.");
        return;
      }

      onDialogOpenChange(false);
      onEditProposal(null);
    });
  }

  function handleCancelProposal(proposal: SerializedProposal) {
    setActionError(null);
    setActionSuccess(null);
    startTransition(async () => {
      const res = await cancelProposalAction(proposal.id);
      if (!res.success && res.error) {
        setActionError(res.error);
      }
    });
  }

  function handleResendProposal(proposal: SerializedProposal) {
    setActionError(null);
    setActionSuccess(null);
    setResendingId(proposal.id);
    startTransition(async () => {
      try {
        const res = await resendProposalNotificationAction(proposal.id);
        if (!res.success) {
          setActionError(
            res.error ?? "Não foi possível reenviar a proposta ao cliente."
          );
          return;
        }
        setActionSuccess(
          `Notificação da proposta "${proposal.title}" reenviada para ${proposal.clientName}.`
        );
      } finally {
        setResendingId(null);
      }
    });
  }

  function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setActionError(null);
    startTransition(async () => {
      const res = await deleteProposalAction(deleteTarget.id);
      if (!res.success) {
        setDeleteError(res.error ?? "Não foi possível excluir o orçamento.");
        return;
      }
      setDeleteTarget(null);
    });
  }

  function handleDuplicateProposal(proposal: SerializedProposal) {
    setActionError(null);
    setActionSuccess(null);
    startTransition(async () => {
      const res = await duplicateProposalAction(proposal.id);
      if (!res.success) {
        setActionError(
          res.error ?? "Não foi possível duplicar o orçamento."
        );
        return;
      }
      setActionSuccess(
        `Cópia do orçamento "${proposal.title}" criada com validade de 7 dias.`
      );
      router.refresh();
    });
  }

  const viewedAwaitingCount = useMemo(
    () => proposals.filter((p) => p.status === "VIEWED").length,
    [proposals]
  );

  const filteredProposals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return proposals.filter((p) => {
      const matchesStatus = statusFilter === "ALL" || p.status === statusFilter;
      const matchesQuery =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.publicToken.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [proposals, statusFilter, searchQuery]);

  const activePackages = useMemo(
    () => packages.filter((p) => p.active),
    [packages]
  );

  return (
    <div className="space-y-5">
      {actionError && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {actionSuccess && (
        <Alert variant="success" role="status">
          <CheckCircle2 aria-hidden="true" />
          <AlertDescription>{actionSuccess}</AlertDescription>
        </Alert>
      )}

      {/* Filtros e Busca */}
      <search>
        <form
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="w-full sm:max-w-xs">
              <Label htmlFor="proposal-search" className="sr-only">
                Buscar orçamentos
              </Label>
              <Input
                id="proposal-search"
                type="search"
                placeholder="Buscar por cliente, título ou token..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="w-full sm:w-52">
              <Label htmlFor="proposal-status-filter" className="sr-only">
                Filtrar por status
              </Label>
              <NativeSelect
                id="proposal-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">Todos os status</option>
                <option value="SENT">Enviadas</option>
                <option value="VIEWED">Visualizadas</option>
                <option value="ACCEPTED">Assinadas</option>
                <option value="EXPIRED">Expiradas</option>
                <option value="CANCELED">Canceladas</option>
              </NativeSelect>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {viewedAwaitingCount > 0 && (
              <Button
                type="button"
                variant={statusFilter === "VIEWED" ? "accent" : "outline"}
                size="sm"
                onClick={() =>
                  setStatusFilter((prev) =>
                    prev === "VIEWED" ? "ALL" : "VIEWED"
                  )
                }
              >
                Visualizadas sem resposta ({viewedAwaitingCount})
              </Button>
            )}
            <p className="text-sm text-muted-foreground">
              Exibindo{" "}
              <strong className="text-foreground tabular-nums">
                {filteredProposals.length}
              </strong>{" "}
              de {proposals.length} orçamento(s)
            </p>
          </div>
        </form>
      </search>

      {/* Lista de Orçamentos */}
      {proposals.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="text-center max-w-lg mx-auto py-12 space-y-3">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
              <ReceiptText className="h-6 w-6" />
            </span>
            <CardTitle className="font-serif text-2xl font-medium">
              Emita seu primeiro orçamento interativo
            </CardTitle>
            <CardDescription className="text-base">
              Selecione um cliente, escolha entre entrada 100%, valor fixo (R$)
              ou percentual (%) e envie o link público{" "}
              <code className="rounded bg-secondary px-1.5 py-0.5 text-sm">
                /p/[token]
              </code>{" "}
              com assinatura digital e cálculo automático de parcelas.
            </CardDescription>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              {clients.length === 0 ? (
                <Button asChild variant="accent">
                  <Link href="/clients">Cadastrar primeiro cliente</Link>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="accent"
                  onClick={() => {
                    onEditProposal(null);
                    onDialogOpenChange(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Criar primeiro orçamento
                </Button>
              )}
            </div>
          </CardHeader>
        </Card>
      ) : filteredProposals.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <p className="text-base font-medium text-foreground">
              Nenhum orçamento corresponde aos filtros aplicados.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("ALL");
              }}
            >
              Limpar filtros
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tabela Desktop (frame 12:207) */}
          <Card className="hidden md:block overflow-hidden">
            <Table className="text-left">
              <TableHeader>
                <TableRow className="bg-secondary/50 hover:bg-secondary/50">
                  <TableHead className="py-3.5 px-5 text-foreground">Proposta</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">Cliente</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">Validade</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">Total</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">Status</TableHead>
                  <TableHead className="py-3.5 px-5 text-right text-foreground">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border">
                {filteredProposals.map((proposal) => {
                  const statusMeta = PROPOSAL_STATUS_META[proposal.status];
                  const contractMeta = proposal.contractStatus
                    ? CONTRACT_STATUS_META[proposal.contractStatus]
                    : null;
                  const publicUrl = origin
                    ? `${origin}/p/${proposal.publicToken}`
                    : `/p/${proposal.publicToken}`;

                  return (
                    <TableRow key={proposal.id} className="hover:bg-secondary/25">
                      <TableCell className="py-4 px-5 align-top">
                        <p className="font-semibold text-base text-foreground">
                          {proposal.title}
                        </p>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          Ensaio: {formatBrDate(proposal.eventDate)} · {proposal.includedPhotosCount} fotos
                        </p>
                      </TableCell>
                      <TableCell className="py-4 px-4 align-top">
                        <p className="font-medium text-foreground">{proposal.clientName}</p>
                        <p className="text-sm text-muted-foreground tabular-nums">
                          {formatBrazilPhoneFromE164(proposal.clientPhone)}
                        </p>
                      </TableCell>
                      <TableCell className="py-4 px-4 align-top whitespace-nowrap tabular-nums text-foreground">
                        {formatBrDate(proposal.validUntil)}
                      </TableCell>
                      <TableCell className="py-4 px-4 align-top whitespace-nowrap">
                        <p className="font-semibold text-foreground tabular-nums">
                          {formatCurrencyBrl(proposal.totalAmount)}
                        </p>
                        <p className="text-sm text-muted-foreground tabular-nums">
                          Entrada: {formatCurrencyBrl(proposal.calculatedEntryAmount)}
                        </p>
                      </TableCell>
                      <TableCell className="py-4 px-4 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                          {contractMeta && (
                            <Badge variant={contractMeta.variant}>{contractMeta.label}</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-4 px-5 align-top text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <CopyButton
                            text={publicUrl}
                            label="Link"
                            copiedLabel="Copiado"
                            ariaLabel={`Copiar link da proposta ${proposal.title}`}
                          />
                          <Button asChild variant="outline" size="sm">
                            <Link
                              href={`/p/${proposal.publicToken}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="h-4 w-4" />
                              Abrir
                            </Link>
                          </Button>
                          {proposal.contractId ? (
                            <Button asChild variant="secondary" size="sm">
                              <Link href="/contracts?tab=contracts">
                                <FileSignature className="h-4 w-4" />
                                Contrato
                              </Link>
                            </Button>
                          ) : (
                            <>
                              {proposal.status !== "CANCELED" &&
                                proposal.status !== "ACCEPTED" &&
                                proposal.status !== "EXPIRED" && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Reenviar notificação da proposta ${proposal.title}`}
                                    disabled={isPending || resendingId === proposal.id}
                                    onClick={() => handleResendProposal(proposal)}
                                  >
                                    <Send className="h-4 w-4" />
                                  </Button>
                                )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Editar ${proposal.title}`}
                                onClick={() => {
                                  onEditProposal(proposal);
                                  onDialogOpenChange(true);
                                }}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              {proposal.status !== "CANCELED" && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Cancelar ${proposal.title}`}
                                  onClick={() => handleCancelProposal(proposal)}
                                  disabled={isPending}
                                >
                                  <Ban className="h-4 w-4" />
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Excluir ${proposal.title}`}
                                className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(proposal);
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Duplicar ${proposal.title}`}
                            disabled={isPending}
                            onClick={() => handleDuplicateProposal(proposal)}
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>

          {/* Painel Gerenciamento abaixo da tabela (frame 12:207) */}
          <Card className="hidden md:block">
            <CardHeader className="pb-3">
              <CardTitle className="font-serif text-xl font-medium">
                Gerenciamento
              </CardTitle>
              <CardDescription>
                Pacotes e adicionais configurados para agilizar a emissão de novas propostas.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-background p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-foreground">Pacotes de serviço</p>
                  <p className="text-sm text-muted-foreground">
                    {packages.filter((p) => p.active).length} pacote(s) ativo(s) disponíveis na aba Pacotes.
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href="/proposals?tab=packages">Abrir pacotes</Link>
                </Button>
              </div>
              <div className="rounded-xl border border-border bg-background p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-foreground">Adicionais opcionais</p>
                  <p className="text-sm text-muted-foreground">
                    Álbuns, impressões e fotos extras vinculados aos pacotes.
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href="/contracts?tab=templates">Ver contratos</Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Cards Mobile (< md) */}
          <div className="grid gap-5 md:hidden">
          {filteredProposals.map((proposal) => {
            const statusMeta = PROPOSAL_STATUS_META[proposal.status];
            const contractMeta = proposal.contractStatus
              ? CONTRACT_STATUS_META[proposal.contractStatus]
              : null;
            const remaining = Math.max(
              0,
              Number((proposal.totalAmount - proposal.calculatedEntryAmount).toFixed(2))
            );
            const schedule = calculateRemainingSchedule(
              remaining,
              proposal.remainingInstallments
            );
            const publicUrl = origin
              ? `${origin}/p/${proposal.publicToken}`
              : `/p/${proposal.publicToken}`;

            return (
              <Card
                key={proposal.id}
                className="flex flex-col justify-between transition-colors hover:border-foreground/25"
              >
                <CardHeader className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <CardTitle className="font-serif text-xl leading-snug">
                        {proposal.title}
                      </CardTitle>
                      <CardDescription className="text-sm">
                        Cliente:{" "}
                        <strong className="font-semibold text-foreground">
                          {proposal.clientName}
                        </strong>{" "}
                        · {formatBrazilPhoneFromE164(proposal.clientPhone)}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Badge variant={statusMeta.variant}>
                        {statusMeta.label}
                      </Badge>
                      {contractMeta && (
                        <Badge variant={contractMeta.variant}>
                          {contractMeta.label}
                        </Badge>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {/* Valores e Condição */}
                  <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-background p-3.5">
                    <div>
                      <p className="text-sm text-muted-foreground">Valor total</p>
                      <p className="text-lg font-semibold text-foreground tabular-nums">
                        {formatCurrencyBrl(proposal.totalAmount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">
                        Entrada na assinatura
                      </p>
                      <p className="text-lg font-semibold text-accent-text tabular-nums">
                        {formatCurrencyBrl(proposal.calculatedEntryAmount)}
                        {proposal.entryPaymentType === "PERCENTAGE" && (
                          <span className="ml-1 text-sm font-medium text-muted-foreground">
                            ({proposal.entryValueConfig}%)
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="col-span-2 border-t border-border pt-2.5 text-sm text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {remaining <= 0
                          ? "Pagamento 100% integral na assinatura"
                          : `Saldo restante: ${formatCurrencyBrl(remaining)} (${schedule.installmentsCount}x de ${formatCurrencyBrl(schedule.perInstallmentAmount)})`}
                      </span>
                      <span className="text-foreground font-medium">
                        {proposal.includedPhotosCount} fotos +{" "}
                        {formatCurrencyBrl(proposal.extraPhotoUnitPrice)}/extra
                      </span>
                    </div>
                  </div>

                  {/* Datas e Local */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-4 w-4 text-accent-text" />
                      Ensaio: {formatBrDate(proposal.eventDate)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
                      Válida até {formatBrDate(proposal.validUntil)}
                    </span>
                    {proposal.eventLocation && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-4 w-4 text-muted-foreground" />
                        {proposal.eventLocation}
                      </span>
                    )}
                  </div>
                </CardContent>

                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <CopyButton
                      text={publicUrl}
                      label="Copiar link"
                      copiedLabel="Link copiado"
                      ariaLabel={`Copiar link da proposta ${proposal.title}`}
                    />
                    <Button asChild variant="outline" size="sm">
                      <Link
                        href={`/p/${proposal.publicToken}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="h-4 w-4" />
                        Abrir proposta
                      </Link>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleDuplicateProposal(proposal)}
                    >
                      <Copy className="h-4 w-4" />
                      Duplicar
                    </Button>
                    {proposal.contractId ? (
                      <Button asChild variant="secondary" size="sm">
                        <Link href="/contracts?tab=contracts">
                          <FileSignature className="h-4 w-4 text-accent-text" />
                          Ver contrato
                        </Link>
                      </Button>
                    ) : (
                      <>
                        {proposal.status !== "CANCELED" &&
                          proposal.status !== "ACCEPTED" &&
                          proposal.status !== "EXPIRED" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Reenviar notificação da proposta ${proposal.title}`}
                              disabled={isPending || resendingId === proposal.id}
                              onClick={() => handleResendProposal(proposal)}
                            >
                              <Send className="h-4 w-4" />
                              Reenviar
                            </Button>
                          )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            onEditProposal(proposal);
                            onDialogOpenChange(true);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                          Editar
                        </Button>
                        {proposal.status !== "CANCELED" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Cancelar ${proposal.title}`}
                            onClick={() => handleCancelProposal(proposal)}
                            disabled={isPending}
                          >
                            <Ban className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Excluir ${proposal.title}`}
                          className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(proposal);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </CardFooter>
              </Card>
            );
          })}
          </div>
        </>
      )}

      {/* Dialog Criar / Editar Orçamento */}
      <Dialog open={dialogOpen} onOpenChange={onDialogOpenChange}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingProposal
                ? "Editar Orçamento"
                : "Novo Orçamento Interativo"}
            </DialogTitle>
            <DialogDescription>
              Configure o serviço, escolha como cobrar a entrada (100%, valor
              fixo ou percentual) e defina o parcelamento do saldo.
            </DialogDescription>
          </DialogHeader>

          {clients.length === 0 ? (
            <div className="rounded-lg border border-border bg-secondary/40 p-5 text-center space-y-3">
              <p className="text-base font-medium text-foreground">
                Você ainda não possui clientes cadastrados.
              </p>
              <p className="text-sm text-muted-foreground">
                Cadastre um cliente no CRM primeiro para vincular o orçamento e
                gerar o link de assinatura digital.
              </p>
              <Button asChild variant="accent">
                <Link href="/clients">Ir para Clientes</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSave} noValidate className="space-y-6">
              {formError && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prop-client">Cliente *</Label>
                  <NativeSelect
                    id="prop-client"
                    value={form.clientId}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, clientId: e.target.value }))
                    }
                    aria-invalid={Boolean(fieldErrors.clientId)}
                    aria-describedby={fieldErrors.clientId ? "prop-client-error" : undefined}
                  >
                    <option value="">Selecione um cliente</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({formatBrazilPhoneFromE164(c.phone)})
                      </option>
                    ))}
                  </NativeSelect>
                  {fieldErrors.clientId && (
                    <p id="prop-client-error" className="text-sm text-destructive">
                      {fieldErrors.clientId}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prop-package">
                    Preencher a partir de pacote (opcional)
                  </Label>
                  <NativeSelect
                    id="prop-package"
                    value={form.packageId}
                    onChange={(e) => handleSelectPackage(e.target.value)}
                  >
                    <option value="">Valores personalizados manualmente</option>
                    {activePackages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} — {formatCurrencyBrl(pkg.basePrice)} (
                        {pkg.includedPhotosCount} fotos)
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="prop-title">Título da proposta *</Label>
                  <Input
                    id="prop-title"
                    value={form.title}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, title: e.target.value }))
                    }
                    placeholder="Ex.: Ensaio Gestante Ouro — Mariana Silva"
                    aria-invalid={Boolean(fieldErrors.title)}
                    aria-describedby={fieldErrors.title ? "prop-title-error" : undefined}
                  />
                  {fieldErrors.title && (
                    <p id="prop-title-error" className="text-sm text-destructive">{fieldErrors.title}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prop-event-date">Data prevista do evento</Label>
                  <DatePicker
                    id="prop-event-date"
                    value={form.eventDate}
                    onChange={(nextIso) =>
                      setForm((prev) => ({ ...prev, eventDate: nextIso }))
                    }
                    placeholder="Selecionar data do ensaio"
                    blockedDates={blockedDates}
                    disableBlockedDates
                    busyDates={bookedEventDates}
                    ariaInvalid={Boolean(fieldErrors.eventDate)}
                    ariaDescribedBy={
                      fieldErrors.eventDate ? "prop-event-date-error" : undefined
                    }
                  />
                  {fieldErrors.eventDate && (
                    <p id="prop-event-date-error" className="text-sm text-destructive">
                      {fieldErrors.eventDate}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prop-valid-until">Validade da proposta *</Label>
                  <DatePicker
                    id="prop-valid-until"
                    value={form.validUntil}
                    allowClear={false}
                    onChange={(nextIso) =>
                      setForm((prev) => ({ ...prev, validUntil: nextIso }))
                    }
                    placeholder="Selecionar data de validade"
                    ariaInvalid={Boolean(fieldErrors.validUntil)}
                    ariaDescribedBy={
                      fieldErrors.validUntil ? "prop-valid-until-error" : undefined
                    }
                  />
                  {fieldErrors.validUntil && (
                    <p id="prop-valid-until-error" className="text-sm text-destructive">
                      {fieldErrors.validUntil}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="prop-location">Local previsto (opcional)</Label>
                  <Input
                    id="prop-location"
                    value={form.eventLocation}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        eventLocation: e.target.value,
                      }))
                    }
                    placeholder="Ex.: Estúdio Atelier Jardins ou Parque Ibirapuera"
                  />
                </div>
              </div>

              {/* Valores e Franquia */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="prop-total">Valor total (R$) *</Label>
                  <Input
                    id="prop-total"
                    type="number"
                    min="1"
                    step="0.01"
                    value={form.totalAmount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, totalAmount: e.target.value }))
                    }
                    aria-invalid={Boolean(fieldErrors.totalAmount)}
                    aria-describedby={fieldErrors.totalAmount ? "prop-total-error" : undefined}
                  />
                  {fieldErrors.totalAmount && (
                    <p id="prop-total-error" className="text-sm text-destructive">
                      {fieldErrors.totalAmount}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prop-photos">Fotos inclusas *</Label>
                  <Input
                    id="prop-photos"
                    type="number"
                    min="0"
                    step="1"
                    value={form.includedPhotosCount}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        includedPhotosCount: e.target.value,
                      }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prop-extra-price">Foto extra (R$) *</Label>
                  <Input
                    id="prop-extra-price"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.extraPhotoUnitPrice}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        extraPhotoUnitPrice: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>

              {/* Regra Flexível de Entrada */}
              <fieldset className="space-y-3 rounded-lg border border-border bg-secondary/20 p-4">
                <legend className="px-1.5 text-sm font-semibold text-foreground">
                  Modalidade de Entrada e Parcelamento
                </legend>

                <div className="grid gap-3 sm:grid-cols-3">
                  {ENTRY_MODE_OPTIONS.map((option) => {
                    const checked = form.entryPaymentType === option.value;
                    const radioId = `entry-mode-${option.value}`;
                    return (
                      <label
                        key={option.value}
                        htmlFor={radioId}
                        className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-3.5 transition-colors ${
                          checked
                            ? "border-2 border-primary bg-fg-surface-highlight/60 dark:border-accent shadow-xs"
                            : "border-border bg-background hover:bg-secondary/40"
                        }`}
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <input
                            id={radioId}
                            type="radio"
                            name="entryPaymentType"
                            value={option.value}
                            checked={checked}
                            onChange={() => handleEntryTypeChange(option.value)}
                            className="h-4 w-4 accent-primary dark:accent-accent"
                          />
                          {option.title}
                        </span>
                        <span className="text-sm text-muted-foreground leading-snug">
                          {option.subtitle}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {form.entryPaymentType !== "FULL_AMOUNT" && (
                  <div className="grid gap-4 pt-2 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="prop-entry-value">
                        {form.entryPaymentType === "PERCENTAGE"
                          ? "Percentual de entrada (%)"
                          : "Valor fixo da entrada (R$)"}
                      </Label>
                      <Input
                        id="prop-entry-value"
                        type="number"
                        step={
                          form.entryPaymentType === "PERCENTAGE" ? "1" : "0.01"
                        }
                        min={form.entryPaymentType === "PERCENTAGE" ? "1" : "1"}
                        max={
                          form.entryPaymentType === "PERCENTAGE"
                            ? "100"
                            : undefined
                        }
                        value={form.entryValueConfig}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            entryValueConfig: e.target.value,
                          }))
                        }
                        aria-invalid={Boolean(fieldErrors.entryValueConfig)}
                        aria-describedby={fieldErrors.entryValueConfig ? "prop-entry-config-error" : undefined}
                      />
                      {form.entryPaymentType === "PERCENTAGE" && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {["20", "30", "40", "50"].map((pct) => (
                            <Button
                              key={pct}
                              type="button"
                              variant={
                                form.entryValueConfig === pct
                                  ? "accent"
                                  : "outline"
                              }
                              size="sm"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  entryValueConfig: pct,
                                }))
                              }
                            >
                              {pct}%
                            </Button>
                          ))}
                        </div>
                      )}
                      {fieldErrors.entryValueConfig && (
                        <p id="prop-entry-config-error" className="text-sm text-destructive">
                          {fieldErrors.entryValueConfig}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="prop-remaining-installments">
                        Parcelas do saldo restante
                      </Label>
                      <Input
                        id="prop-remaining-installments"
                        type="number"
                        min="1"
                        max="36"
                        step="1"
                        value={form.remainingInstallments}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            remainingInstallments: e.target.value,
                          }))
                        }
                        aria-invalid={Boolean(fieldErrors.remainingInstallments)}
                        aria-describedby={
                          fieldErrors.remainingInstallments
                            ? "prop-remaining-installments-hint prop-remaining-installments-error"
                            : "prop-remaining-installments-hint"
                        }
                      />
                      <p id="prop-remaining-installments-hint" className="text-sm text-muted-foreground">
                        Informe em quantas vezes o saldo pós-entrada será dividido.
                      </p>
                      {fieldErrors.remainingInstallments && (
                        <p id="prop-remaining-installments-error" className="text-sm text-destructive">
                          {fieldErrors.remainingInstallments}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Meios de Cartão e Template de Contrato */}
                <div className="grid gap-4 pt-2 sm:grid-cols-2 sm:items-end">
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                    <div className="space-y-0.5">
                      <Label
                        htmlFor="prop-allow-card"
                        className="text-sm font-medium"
                      >
                        Aceitar Cartão de Crédito
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Habilita parcelamento no checkout além do Pix.
                      </p>
                    </div>
                    <Switch
                      id="prop-allow-card"
                      checked={form.allowCreditCard}
                      onCheckedChange={(checked) =>
                        setForm((prev) => ({
                          ...prev,
                          allowCreditCard: checked,
                        }))
                      }
                    />
                  </div>

                  {form.allowCreditCard && (
                    <div className="space-y-1.5">
                      <Label htmlFor="prop-max-card">
                        Máximo de parcelas no cartão
                      </Label>
                      <Input
                        id="prop-max-card"
                        type="number"
                        min="1"
                        max="24"
                        step="1"
                        value={form.maxCardInstallments}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            maxCardInstallments: e.target.value,
                          }))
                        }
                      />
                    </div>
                  )}
                </div>

                {/* Simulação em Tempo Real */}
                <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-accent-text">
                    <Sparkles className="h-4 w-4" />
                    Cálculo automático da entrada e contrato
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-sm text-muted-foreground">
                        Entrada imediata na assinatura
                      </p>
                      <p className="text-xl font-semibold text-foreground tabular-nums">
                        {formatCurrencyBrl(liveSummary.entryAmount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">
                        Saldo restante agendado
                      </p>
                      <p className="text-xl font-semibold text-foreground tabular-nums">
                        {liveSummary.remainingAmount <= 0
                          ? "R$ 0,00 (Quitado na entrada)"
                          : `${formatCurrencyBrl(liveSummary.remainingAmount)} (${liveSummary.schedule.installmentsCount}x de ${formatCurrencyBrl(liveSummary.schedule.perInstallmentAmount)})`}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground border-t border-border pt-2">
                    Texto gerado em{" "}
                    <code className="rounded bg-secondary px-1 py-0.5 text-sm text-foreground">
                      {"{{forma_pagamento}}"}
                    </code>
                    : <strong className="text-foreground">{liveSummary.description}</strong>
                  </p>
                </div>
              </fieldset>

              <OptionalAddonsEditor
                addons={form.optionalAddons}
                onChange={(next) =>
                  setForm((prev) => ({ ...prev, optionalAddons: next }))
                }
                disabled={isPending}
                idPrefix="prop-addon"
              />

              <div className="space-y-1.5">
                <Label htmlFor="prop-template">Template de contrato</Label>
                <NativeSelect
                  id="prop-template"
                  value={form.contractTemplateId}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      contractTemplateId: e.target.value,
                    }))
                  }
                >
                  <option value="">
                    Usar template padrão do estúdio automaticamente
                  </option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.title}
                      {tpl.isDefault ? " (Padrão)" : ""}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onDialogOpenChange(false)}
                  disabled={isPending}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="accent" disabled={isPending}>
                  {isPending
                    ? "Salvando..."
                    : editingProposal
                      ? "Atualizar Orçamento"
                      : "Emitir Orçamento e Gerar Link"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Confirmar Exclusão */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir orçamento?</DialogTitle>
            <DialogDescription>
              Deseja remover{" "}
              <strong className="text-foreground">{deleteTarget?.title}</strong>?
              O link público deixará de funcionar imediatamente.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              disabled={isPending}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isPending}
            >
              Excluir orçamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

