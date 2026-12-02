"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Download,
  ExternalLink,
  Eye,
  FileSignature,
  Images,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { formatCurrencyBrl } from "@/lib/utils";
import {
  createClientAction,
  deleteClientAction,
  updateClientAction,
  type SerializedClient,
} from "@/app/(dashboard)/clients/actions";
import {
  clientSchema,
  formatBrazilPhoneFromE164,
  formatCep,
  formatCpfCnpj,
  formatPhoneBr,
  isValidCpf,
  normalizeDigits,
} from "@/lib/validators";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

interface ClientFormValues {
  name: string;
  email: string;
  phone: string;
  cpf: string;
  rg: string;
  zipCode: string;
  address: string;
  city: string;
  state: string;
  notes: string;
}

const EMPTY_FORM: ClientFormValues = {
  name: "",
  email: "",
  phone: "",
  cpf: "",
  rg: "",
  zipCode: "",
  address: "",
  city: "",
  state: "",
  notes: "",
};

function toFormValues(client: SerializedClient): ClientFormValues {
  return {
    name: client.name,
    email: client.email ?? "",
    phone: formatBrazilPhoneFromE164(client.phone),
    cpf: client.cpf ? formatCpfCnpj(client.cpf) : "",
    rg: client.rg ?? "",
    zipCode: client.zipCode ? formatCep(client.zipCode) : "",
    address: client.address ?? "",
    city: client.city ?? "",
    state: client.state ?? "",
    notes: client.notes ?? "",
  };
}

export function ClientsManager({
  initialClients,
}: {
  initialClients: SerializedClient[];
}) {
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<SerializedClient | null>(
    null
  );
  const [profileClient, setProfileClient] = useState<SerializedClient | null>(
    null
  );
  const [selectedClientId, setSelectedClientId] = useState<string | null>(
    initialClients[0]?.id ?? null
  );
  const [deleteTarget, setDeleteTarget] = useState<SerializedClient | null>(
    null
  );

  const [form, setForm] = useState<ClientFormValues>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [lgpdBusy, setLgpdBusy] = useState(false);
  const [lgpdStatusMsg, setLgpdStatusMsg] = useState<string | null>(null);
  const [lgpdConfirmOpen, setLgpdConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return initialClients;
    const qDigits = normalizeDigits(q);

    return initialClients.filter((c) => {
      return (
        c.name.toLowerCase().includes(q) ||
        (c.email?.toLowerCase().includes(q) ?? false) ||
        (c.city?.toLowerCase().includes(q) ?? false) ||
        (qDigits.length > 0 &&
          (c.phone.includes(qDigits) || (c.cpf?.includes(qDigits) ?? false)))
      );
    });
  }, [initialClients, search]);

  const selectedClient = useMemo(
    () =>
      filteredClients.find((c) => c.id === selectedClientId) ??
      filteredClients[0] ??
      null,
    [filteredClients, selectedClientId]
  );

  function openCreateDialog() {
    setEditingClient(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(client: SerializedClient) {
    setEditingClient(client);
    setForm(toFormValues(client));
    setFieldErrors({});
    setFormError(null);
    setDialogOpen(true);
  }

  function validateField(field: keyof ClientFormValues, value: string) {
    let errorMsg: string | null = null;

    if (field === "name" && value.trim().length < 2) {
      errorMsg = "Informe o nome do cliente (mínimo 2 caracteres).";
    } else if (
      field === "email" &&
      value.trim() !== "" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
    ) {
      errorMsg = "Digite um e-mail válido.";
    } else if (field === "phone") {
      const digits = normalizeDigits(value);
      if (digits.length !== 10 && digits.length !== 11) {
        errorMsg = "Informe um WhatsApp válido com DDD.";
      }
    } else if (field === "cpf" && value.trim() !== "" && !isValidCpf(value)) {
      errorMsg = "Informe um CPF válido com 11 dígitos.";
    } else if (
      field === "zipCode" &&
      value.trim() !== "" &&
      normalizeDigits(value).length !== 8
    ) {
      errorMsg = "Informe um CEP válido com 8 dígitos.";
    } else if (
      field === "state" &&
      value.trim() !== "" &&
      !/^[A-Za-z]{2}$/.test(value.trim())
    ) {
      errorMsg = "Informe a sigla da UF (ex.: SP).";
    }

    setFieldErrors((prev) => {
      const next = { ...prev };
      if (errorMsg) next[field] = errorMsg;
      else delete next[field];
      return next;
    });
  }

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsed = clientSchema.safeParse(form);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const mapped: Record<string, string> = {};
      for (const [k, msgs] of Object.entries(flat)) {
        if (msgs?.[0]) mapped[k] = msgs[0];
      }
      setFieldErrors(mapped);
      setFormError("Revise os campos destacados antes de salvar.");
      return;
    }

    startTransition(async () => {
      const result = editingClient
        ? await updateClientAction(editingClient.id, parsed.data)
        : await createClientAction(parsed.data);

      if (!result.success) {
        setFormError(result.error ?? "Não foi possível salvar o cliente.");
        if (result.fieldErrors) {
          const mapped: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(result.fieldErrors)) {
            if (msgs?.[0]) mapped[k] = msgs[0];
          }
          setFieldErrors(mapped);
        }
        return;
      }

      setDialogOpen(false);
      setEditingClient(null);
      setForm(EMPTY_FORM);
    });
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);

    startTransition(async () => {
      const result = await deleteClientAction(deleteTarget.id);
      if (!result.success) {
        setDeleteError(result.error ?? "Não foi possível excluir o cliente.");
        return;
      }
      setDeleteTarget(null);
    });
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-border pb-5">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Clientes
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Consulte contatos e os dados de cada cliente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Button asChild variant="outline">
            <Link href="/proposals?tab=packages">Pacotes de serviço</Link>
          </Button>
          <Button type="button" variant="accent" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" />
            Novo cliente
          </Button>
        </div>
      </div>

      {/* Aba única de identificação (frame 12:136) */}
      <div role="tablist" aria-label="Visão de clientes" className="inline-flex">
        <button type="button" role="tab" aria-selected={true}>
          Clientes ({initialClients.length})
        </button>
      </div>

      {/* Barra de Busca e Totalizador */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative w-full sm:max-w-md">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nome, CPF, WhatsApp ou cidade..."
            aria-label="Buscar clientes"
            className="pl-10"
          />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Users className="h-4 w-4 text-accent-text" />
          <span>
            Exibindo{" "}
            <strong className="text-foreground tabular-nums">
              {filteredClients.length}
            </strong>{" "}
            de{" "}
            <strong className="text-foreground tabular-nums">
              {initialClients.length}
            </strong>{" "}
            cliente(s)
          </span>
        </div>
      </div>

      {/* Lista ou Estado Vazio */}
      {initialClients.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="text-center max-w-lg mx-auto py-12 space-y-3">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
              <UserPlus className="h-6 w-6" />
            </span>
            <CardTitle className="font-serif text-2xl font-medium">
              Nenhum cliente cadastrado ainda
            </CardTitle>
            <CardDescription className="text-base">
              Adicione seu primeiro cliente para agilizar a emissão de propostas
              interativas e contratos eletrônicos.
            </CardDescription>
            <div className="pt-2">
              <Button type="button" variant="accent" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Cadastrar primeiro cliente
              </Button>
            </div>
          </CardHeader>
        </Card>
      ) : filteredClients.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <p className="text-base font-medium text-foreground">
              Nenhum cliente corresponde à busca &ldquo;{search}&rdquo;.
            </p>
            <p className="text-sm text-muted-foreground">
              Limpe o filtro para visualizar todos os contatos do estúdio.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tabela Desktop (md+) */}
          <Card className="hidden md:block overflow-hidden">
            <Table className="text-left">
              <TableHeader>
                <TableRow className="bg-secondary/50 hover:bg-secondary/50">
                  <TableHead className="py-3.5 px-5 text-foreground">Cliente</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">WhatsApp &amp; E-mail</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">CPF / Cidade</TableHead>
                  <TableHead className="py-3.5 px-4 text-foreground">LTV &amp; Vínculos</TableHead>
                  <TableHead className="py-3.5 px-5 text-right text-foreground">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border">
                {filteredClients.map((client) => {
                  const isSelected = selectedClient?.id === client.id;
                  return (
                  <TableRow
                    key={client.id}
                    onClick={() => setSelectedClientId(client.id)}
                    className={
                      isSelected
                        ? "bg-secondary/45 hover:bg-secondary/50 cursor-pointer"
                        : "hover:bg-secondary/25 cursor-pointer"
                    }
                  >
                    <TableCell className="py-4 px-5 align-top">
                      <p className="font-semibold text-base text-foreground">
                        {client.name}
                      </p>
                      {client.notes && (
                        <p className="mt-1 text-sm text-muted-foreground line-clamp-1 max-w-xs">
                          {client.notes}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="py-4 px-4 align-top space-y-1">
                      <p className="text-foreground font-medium tabular-nums">
                        {formatBrazilPhoneFromE164(client.phone)}
                      </p>
                      <p className="text-muted-foreground">
                        {client.email || "Sem e-mail"}
                      </p>
                    </TableCell>
                    <TableCell className="py-4 px-4 align-top space-y-1 whitespace-nowrap">
                      <p className="text-foreground fg-tabular">
                        {client.cpf
                          ? formatCpfCnpj(client.cpf)
                          : "CPF não informado"}
                      </p>
                      <p className="text-muted-foreground">
                        {client.city
                          ? `${client.city}${client.state ? `/${client.state}` : ""}`
                          : "Cidade não informada"}
                      </p>
                    </TableCell>
                    <TableCell className="py-4 px-4 align-top space-y-1.5">
                      <p className="font-semibold text-foreground tabular-nums">
                        {formatCurrencyBrl(client.totalLtvBrl)}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="secondary">
                          {client.proposalsCount} prop.
                        </Badge>
                        <Badge variant="secondary">
                          {client.galleriesCount} gal.
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="py-4 px-5 align-top text-right">
                      <div
                        className="inline-flex flex-nowrap items-center justify-end gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelectedClientId(client.id);
                            setProfileClient(client);
                          }}
                        >
                          <Eye className="h-4 w-4 text-accent-text" />
                          Ver detalhes
                        </Button>
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/proposals?new=1&clientId=${client.id}`}>
                            <ReceiptText className="h-4 w-4 text-accent-text" />
                            Orçar
                          </Link>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditDialog(client)}
                        >
                          <Pencil className="h-4 w-4" />
                          Editar
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Excluir ${client.name}`}
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(client);
                          }}
                          className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>

          {/* Painel Dados do cliente selecionado abaixo da tabela (frame 12:136) */}
          {selectedClient && (
            <Card className="hidden md:block">
              <CardHeader className="pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="font-serif text-2xl font-medium">
                      Dados do cliente · {selectedClient.name}
                    </CardTitle>
                    <CardDescription>
                      Cadastro completo e histórico de orçamentos, contratos e galerias.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(selectedClient)}
                    >
                      <Pencil className="h-4 w-4" />
                      Editar cadastro
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setProfileClient(selectedClient)}
                    >
                      <Eye className="h-4 w-4" />
                      Abrir Ficha 360° e LGPD
                    </Button>
                    <Button asChild variant="accent" size="sm">
                      <Link href={`/proposals?new=1&clientId=${selectedClient.id}`}>
                        <ReceiptText className="h-4 w-4" />
                        Novo orçamento
                      </Link>
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-border bg-background p-4 space-y-2 text-sm">
                    <p className="font-semibold text-foreground">Cadastro</p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-muted-foreground">
                      <div>
                        <span className="block text-foreground font-medium">WhatsApp</span>
                        <span className="tabular-nums">
                          {formatBrazilPhoneFromE164(selectedClient.phone)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-foreground font-medium">E-mail</span>
                        <span>{selectedClient.email || "Não informado"}</span>
                      </div>
                      <div>
                        <span className="block text-foreground font-medium">CPF / RG</span>
                        <span className="tabular-nums">
                          {selectedClient.cpf ? formatCpfCnpj(selectedClient.cpf) : "Não informado"}
                          {selectedClient.rg ? ` · RG ${selectedClient.rg}` : ""}
                        </span>
                      </div>
                      <div>
                        <span className="block text-foreground font-medium">Endereço</span>
                        <span>
                          {[
                            selectedClient.address,
                            selectedClient.city,
                            selectedClient.state,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Não informado"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-background p-4 space-y-2 text-sm">
                    <p className="font-semibold text-foreground">Histórico</p>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-lg border border-border bg-card p-3">
                        <span className="block text-muted-foreground">LTV acumulado</span>
                        <span className="text-lg font-bold text-foreground tabular-nums">
                          {formatCurrencyBrl(selectedClient.totalLtvBrl)}
                        </span>
                      </div>
                      <div className="rounded-lg border border-border bg-card p-3">
                        <span className="block text-muted-foreground">Orçamentos</span>
                        <span className="text-lg font-bold text-foreground tabular-nums">
                          {selectedClient.proposalsCount}
                        </span>
                      </div>
                      <div className="rounded-lg border border-border bg-card p-3">
                        <span className="block text-muted-foreground">Galerias</span>
                        <span className="text-lg font-bold text-foreground tabular-nums">
                          {selectedClient.galleriesCount}
                        </span>
                      </div>
                    </div>
                    {selectedClient.notes && (
                      <p className="text-muted-foreground pt-1">
                        Observações: {selectedClient.notes}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Cards Mobile (< md) */}
          <div className="grid gap-4 md:hidden">
            {filteredClients.map((client) => (
              <Card key={client.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle>{client.name}</CardTitle>
                    <Badge variant="secondary">
                      {client.proposalsCount} prop.
                    </Badge>
                  </div>
                  <CardDescription>
                    {client.email || "Sem e-mail cadastrado"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5 text-sm">
                    <p className="font-semibold text-foreground tabular-nums">
                      LTV: {formatCurrencyBrl(client.totalLtvBrl)}
                    </p>
                    <p className="inline-flex items-center gap-2 text-foreground font-medium tabular-nums">
                      <Phone className="h-4 w-4 text-accent-text shrink-0" />
                      {formatBrazilPhoneFromE164(client.phone)}
                    </p>
                    {(client.city || client.cpf) && (
                      <p className="flex items-center gap-2 text-muted-foreground">
                        <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span>
                          {client.cpf ? `${formatCpfCnpj(client.cpf)} · ` : ""}
                          {client.city
                            ? `${client.city}${client.state ? `/${client.state}` : ""}`
                            : "Endereço pendente"}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => setProfileClient(client)}
                    >
                      <Eye className="h-4 w-4 text-accent-text" />
                      Ficha 360°
                    </Button>
                    <Button asChild variant="outline" size="sm" className="flex-1">
                      <Link href={`/proposals?new=1&clientId=${client.id}`}>
                        <ReceiptText className="h-4 w-4 text-accent-text" />
                        Novo Orçamento
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(client)}
                    >
                      <Pencil className="h-4 w-4" />
                      Editar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(client);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      Excluir
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Modal Criar / Editar Cliente */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingClient ? "Editar Cliente" : "Novo Cliente"}
            </DialogTitle>
            <DialogDescription>
              Os campos de CPF, RG e endereço serão inseridos automaticamente nos
              contratos assinados pelo cliente.
            </DialogDescription>
          </DialogHeader>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-3 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{formError}</p>
            </div>
          )}

          <form onSubmit={handleSave} noValidate className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="client-name">Nome completo *</Label>
                <Input
                  id="client-name"
                  value={form.name}
                  placeholder="Ex.: Mariana Albuquerque"
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((prev) => ({ ...prev, name: val }));
                    if (fieldErrors.name) validateField("name", val);
                  }}
                  onBlur={(e) => validateField("name", e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.name && (
                  <p className="text-sm text-destructive">{fieldErrors.name}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-phone">WhatsApp com DDD *</Label>
                <Input
                  id="client-phone"
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  placeholder="(11) 99999-9999"
                  onChange={(e) => {
                    const formatted = formatPhoneBr(e.target.value);
                    setForm((prev) => ({ ...prev, phone: formatted }));
                    if (fieldErrors.phone) validateField("phone", formatted);
                  }}
                  onBlur={(e) => validateField("phone", e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.phone && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-email">E-mail</Label>
                <Input
                  id="client-email"
                  type="email"
                  value={form.email}
                  placeholder="mariana@email.com"
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((prev) => ({ ...prev, email: val }));
                    if (fieldErrors.email) validateField("email", val);
                  }}
                  onBlur={(e) => validateField("email", e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.email && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-cpf">CPF</Label>
                <Input
                  id="client-cpf"
                  inputMode="numeric"
                  value={form.cpf}
                  placeholder="000.000.000-00"
                  onChange={(e) => {
                    const digits = normalizeDigits(e.target.value).slice(0, 11);
                    const formatted = formatCpfCnpj(digits);
                    setForm((prev) => ({ ...prev, cpf: formatted }));
                    if (fieldErrors.cpf) validateField("cpf", formatted);
                  }}
                  onBlur={(e) => validateField("cpf", e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.cpf && (
                  <p className="text-sm text-destructive">{fieldErrors.cpf}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-rg">RG</Label>
                <Input
                  id="client-rg"
                  value={form.rg}
                  placeholder="00.000.000-0"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, rg: e.target.value }))
                  }
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-zip">CEP</Label>
                <Input
                  id="client-zip"
                  inputMode="numeric"
                  value={form.zipCode}
                  placeholder="00000-000"
                  onChange={(e) => {
                    const formatted = formatCep(e.target.value);
                    setForm((prev) => ({ ...prev, zipCode: formatted }));
                    if (fieldErrors.zipCode) {
                      validateField("zipCode", formatted);
                    }
                  }}
                  onBlur={(e) => validateField("zipCode", e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.zipCode && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.zipCode}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="client-address">Endereço (Rua, Nº, Bairro)</Label>
                <Input
                  id="client-address"
                  value={form.address}
                  placeholder="Rua das Palmeiras, 420 — Jardins"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, address: e.target.value }))
                  }
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-city">Cidade</Label>
                <Input
                  id="client-city"
                  value={form.city}
                  placeholder="São Paulo"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, city: e.target.value }))
                  }
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="client-state">UF</Label>
                <Input
                  id="client-state"
                  maxLength={2}
                  value={form.state}
                  placeholder="SP"
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    setForm((prev) => ({ ...prev, state: val }));
                    if (fieldErrors.state) validateField("state", val);
                  }}
                  onBlur={(e) => validateField("state", e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.state && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.state}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="client-notes">Observações internas</Label>
                <Textarea
                  id="client-notes"
                  className="min-h-[84px]"
                  value={form.notes}
                  placeholder="Preferências de horário, referências do ensaio..."
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  disabled={isPending}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={isPending}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="accent" disabled={isPending}>
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : editingClient ? (
                  "Salvar alterações"
                ) : (
                  "Cadastrar cliente"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Ficha 360° do Cliente */}
      <Dialog
        open={Boolean(profileClient)}
        onOpenChange={(open) => {
          if (!open) setProfileClient(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl">
              {profileClient?.name}
            </DialogTitle>
            <DialogDescription>
              Ficha 360° de relacionamento, receita acumulada (LTV) e histórico
              de propostas, contratos e galerias.
            </DialogDescription>
          </DialogHeader>

          {profileClient && (
            <div className="space-y-5 text-sm min-w-0">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="min-w-0 rounded-lg border border-border bg-background p-3.5">
                  <p className="text-muted-foreground">LTV Acumulado</p>
                  <p className="mt-1 font-serif text-2xl font-medium text-foreground tabular-nums">
                    {formatCurrencyBrl(profileClient.totalLtvBrl)}
                  </p>
                </div>
                <div className="min-w-0 rounded-lg border border-border bg-background p-3.5">
                  <p className="text-muted-foreground">Fotos Extras</p>
                  <p className="mt-1 font-serif text-2xl font-medium text-accent-text tabular-nums">
                    {formatCurrencyBrl(profileClient.extraPhotosRevenueBrl)}
                  </p>
                </div>
                <div className="min-w-0 rounded-lg border border-border bg-background p-3.5">
                  <p className="text-muted-foreground">Relacionamento</p>
                  <p className="mt-1 font-medium text-foreground">
                    {profileClient.proposalsCount} prop. ·{" "}
                    {profileClient.contractsCount} contr. ·{" "}
                    {profileClient.galleriesCount} gal.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-secondary/25 p-4 grid gap-2 sm:grid-cols-2 min-w-0">
                <p className="min-w-0 break-words">
                  <strong className="text-foreground">WhatsApp:</strong>{" "}
                  {formatBrazilPhoneFromE164(profileClient.phone)}
                </p>
                <p className="min-w-0 break-words">
                  <strong className="text-foreground">E-mail:</strong>{" "}
                  {profileClient.email || "Não informado"}
                </p>
                <p className="min-w-0 break-words">
                  <strong className="text-foreground">CPF:</strong>{" "}
                  {profileClient.cpf
                    ? formatCpfCnpj(profileClient.cpf)
                    : "Não informado"}
                </p>
                <p className="min-w-0 break-words">
                  <strong className="text-foreground">Endereço:</strong>{" "}
                  {profileClient.address
                    ? `${profileClient.address}${
                        profileClient.city ? `, ${profileClient.city}` : ""
                      }${profileClient.state ? `/${profileClient.state}` : ""}`
                    : "Não informado"}
                </p>
              </div>

              {/* Propostas */}
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-foreground inline-flex items-center gap-1.5">
                    <ReceiptText className="h-4 w-4 text-accent-text" />
                    Propostas Recentes
                  </h4>
                  <Button asChild variant="outline" size="sm" className="shrink-0">
                    <Link href={`/proposals?new=1&clientId=${profileClient.id}`}>
                      <Plus className="h-4 w-4" />
                      Novo Orçamento
                    </Link>
                  </Button>
                </div>
                {profileClient.proposalsHistory.length === 0 ? (
                  <p className="text-muted-foreground rounded-lg border border-dashed border-border p-3">
                    Nenhuma proposta emitida para este cliente ainda.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {profileClient.proposalsHistory.map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground truncate">
                            {p.title}
                          </p>
                          <p className="text-muted-foreground tabular-nums">
                            {formatCurrencyBrl(p.totalAmount)} · {p.status}
                          </p>
                        </div>
                        <Button asChild variant="ghost" size="sm" className="shrink-0">
                          <Link
                            href={`/p/${p.publicToken}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <ExternalLink className="h-4 w-4" />
                            Abrir
                          </Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Contratos */}
              <div className="space-y-2 min-w-0">
                <h4 className="font-semibold text-foreground inline-flex items-center gap-1.5">
                  <FileSignature className="h-4 w-4 text-accent-text" />
                  Contratos
                </h4>
                {profileClient.contractsHistory.length === 0 ? (
                  <p className="text-muted-foreground rounded-lg border border-dashed border-border p-3">
                    Nenhum contrato vinculado ainda.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {profileClient.contractsHistory.map((ctr) => (
                      <li
                        key={ctr.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground truncate">
                            {ctr.title}
                          </p>
                          <p className="text-muted-foreground tabular-nums">
                            Pago {formatCurrencyBrl(ctr.paidAmount)} de{" "}
                            {formatCurrencyBrl(ctr.totalAmount)} · {ctr.status}
                          </p>
                        </div>
                        <Button asChild variant="ghost" size="sm" className="shrink-0">
                          <Link href="/contracts?tab=contracts">Ver</Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Galerias */}
              <div className="space-y-2 min-w-0">
                <h4 className="font-semibold text-foreground inline-flex items-center gap-1.5">
                  <Images className="h-4 w-4 text-accent-text" />
                  Galerias Entregues / Em Seleção
                </h4>
                {profileClient.galleriesHistory.length === 0 ? (
                  <p className="text-muted-foreground rounded-lg border border-dashed border-border p-3">
                    Nenhuma galeria criada para este cliente ainda.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {profileClient.galleriesHistory.map((gal) => (
                      <li
                        key={gal.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground truncate">
                            {gal.title}
                          </p>
                          <p className="text-muted-foreground">
                            {gal.mode} · {gal.status}
                          </p>
                        </div>
                        <Button asChild variant="outline" size="sm" className="shrink-0">
                          <Link href={`/galleries/${gal.id}`}>Gerenciar</Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {profileClient && lgpdStatusMsg && (
            <div
              role="status"
              className="rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 text-sm text-foreground"
            >
              {lgpdStatusMsg}
            </div>
          )}

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            {profileClient ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={lgpdBusy}
                  onClick={() => {
                    window.open(
                      `/api/clients/${profileClient.id}/lgpd`,
                      "_blank",
                      "noopener,noreferrer"
                    );
                  }}
                >
                  <Download className="h-4 w-4 text-accent-text" />
                  Exportar JSON (LGPD)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={lgpdBusy}
                  onClick={() => {
                    setLgpdStatusMsg(null);
                    setLgpdConfirmOpen(true);
                  }}
                  className="text-destructive border-destructive/40 hover:bg-fg-danger-bg"
                >
                  <ShieldAlert className="h-4 w-4" />
                  Anonimizar Titular (LGPD)
                </Button>
              </div>
            ) : (
              <span />
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLgpdConfirmOpen(false);
                setLgpdStatusMsg(null);
                setProfileClient(null);
              }}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmar Anonimização LGPD */}
      <Dialog open={lgpdConfirmOpen} onOpenChange={setLgpdConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Anonimizar dados pessoais (LGPD)?</DialogTitle>
            <DialogDescription>
              Nome, e-mail, telefone, CPF, RG e endereço de{" "}
              <strong className="text-foreground">{profileClient?.name}</strong> serão
              anonimizados permanentemente para atender à solicitação do titular,
              mantendo o histórico fiscal e contábil de contratos preservado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={lgpdBusy}
              onClick={() => setLgpdConfirmOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={lgpdBusy}
              onClick={async () => {
                if (!profileClient) return;
                setLgpdBusy(true);
                setLgpdStatusMsg(null);
                try {
                  const res = await fetchWithSessionGuard(
                    `/api/clients/${profileClient.id}/lgpd`,
                    { method: "POST" },
                    "photographer"
                  );
                  const data = await res.json();
                  if (!res.ok) {
                    setLgpdStatusMsg(
                      data?.error || "Não foi possível anonimizar este titular."
                    );
                  } else {
                    setLgpdStatusMsg(
                      "Dados pessoais do titular anonimizados conforme LGPD."
                    );
                    setProfileClient((prev) =>
                      prev
                        ? {
                            ...prev,
                            name: "Titular Anonimizado (LGPD)",
                            email: null,
                            phone: "00000000000",
                            cpf: null,
                            address: null,
                            city: null,
                            state: null,
                          }
                        : null
                    );
                  }
                } catch {
                  setLgpdStatusMsg("Erro de rede ao anonimizar dados.");
                } finally {
                  setLgpdBusy(false);
                  setLgpdConfirmOpen(false);
                }
              }}
            >
              {lgpdBusy ? "Anonimizando..." : "Confirmar anonimização"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmar Exclusão */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir cliente?</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja remover{" "}
              <strong className="text-foreground">{deleteTarget?.name}</strong>?
              Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>

          {deleteError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-3 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{deleteError}</p>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isPending}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDelete}
              disabled={isPending}
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Excluindo...
                </>
              ) : (
                "Excluir cliente"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

