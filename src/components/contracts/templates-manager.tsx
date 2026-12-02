"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ContractStatus } from "@prisma/client";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSignature,
  FileText,
  Images,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import {
  createContractTemplateAction,
  deleteContractTemplateAction,
  duplicateContractTemplateAction,
  previewContractHashAction,
  setDefaultContractTemplateAction,
  updateContractStatusAction,
  updateContractTemplateAction,
  type SerializedContractRecord,
  type SerializedContractTemplate,
} from "@/app/(dashboard)/contracts/actions";
import {
  CONTRACT_VARIABLES,
  SAMPLE_CONTRACT_DATA,
  SAMPLE_CONTRACT_TEMPLATE_BODY,
  parseContractTemplate,
} from "@/lib/contract-variables";
import { formatCurrencyBrl } from "@/lib/utils";
import { contractTemplateSchema, formatCpfCnpj } from "@/lib/validators";
import { ContractMarkdownView } from "@/components/public-proposal/contract-markdown-view";
import { CopyButton } from "@/components/ui/copy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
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
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

async function computeBrowserSha256(text: string): Promise<string> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    return "";
  }
  const encoded = new TextEncoder().encode(text);
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", encoded);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

const CONTRACT_STATUS_INFO: Record<
  ContractStatus,
  { label: string; variant: "default" | "secondary" | "outline" | "success" | "warning" | "destructive" }
> = {
  PENDING_SIGNATURE: { label: "Aguardando assinatura", variant: "secondary" },
  AWAITING_ENTRY_PAYMENT: { label: "Aguardando entrada", variant: "warning" },
  ACTIVE: { label: "Ativo", variant: "success" },
  COMPLETED: { label: "Concluído", variant: "success" },
  CANCELED: { label: "Cancelado", variant: "destructive" },
};

export interface ContractPreviewPackageOption {
  id: string;
  name: string;
  basePrice: number;
  includedPhotosCount: number;
  defaultExtraPhotoPrice: number;
  active: boolean;
}

export function TemplatesManager({
  initialTemplates,
  initialContracts,
  previewPackages = [],
  defaultTab = "contracts",
}: {
  initialTemplates: SerializedContractTemplate[];
  initialContracts: SerializedContractRecord[];
  previewPackages?: ContractPreviewPackageOption[];
  defaultTab?: "templates" | "contracts";
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"templates" | "contracts">(
    defaultTab
  );
  const [contractSearch, setContractSearch] = useState("");
  const filteredContracts = useMemo(() => {
    const q = contractSearch.trim().toLowerCase();
    if (!q) return initialContracts;
    return initialContracts.filter(
      (c) =>
        c.proposalTitle.toLowerCase().includes(q) ||
        c.clientName.toLowerCase().includes(q) ||
        (c.clientCpf ?? "").includes(q)
    );
  }, [initialContracts, contractSearch]);
  const [viewingContract, setViewingContract] =
    useState<SerializedContractRecord | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<SerializedContractTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<SerializedContractTemplate | null>(null);
  const [contractActionTarget, setContractActionTarget] = useState<{
    contract: SerializedContractRecord;
    nextStatus: "CANCELED" | "COMPLETED";
  } | null>(null);
  const [contractActionError, setContractActionError] = useState<string | null>(
    null
  );

  const [title, setTitle] = useState("");
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  const [previewHash, setPreviewHash] = useState<string>("");
  const [serverVerifiedHash, setServerVerifiedHash] = useState<string | null>(
    null
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [selectedPreviewPackageId, setSelectedPreviewPackageId] = useState<string>(
    () =>
      previewPackages.find((p) => p.active)?.id ??
      previewPackages[0]?.id ??
      ""
  );

  const selectedPreviewPackage = useMemo(
    () =>
      previewPackages.find((p) => p.id === selectedPreviewPackageId) ?? null,
    [previewPackages, selectedPreviewPackageId]
  );

  const previewVariables = useMemo(() => {
    if (!selectedPreviewPackage) {
      return SAMPLE_CONTRACT_DATA;
    }
    const entry = Number((selectedPreviewPackage.basePrice * 0.3).toFixed(2));
    const remaining = Number(
      (selectedPreviewPackage.basePrice - entry).toFixed(2)
    );
    const half = Number((remaining / 2).toFixed(2));
    return {
      ...SAMPLE_CONTRACT_DATA,
      pacote_nome: selectedPreviewPackage.name,
      qtd_fotos_inclusas: selectedPreviewPackage.includedPhotosCount,
      valor_foto_extra: selectedPreviewPackage.defaultExtraPhotoPrice,
      valor_total: selectedPreviewPackage.basePrice,
      forma_pagamento: `Entrada de 30% (${formatCurrencyBrl(entry)}) via Pix e restante em 2x de ${formatCurrencyBrl(half)}`,
    };
  }, [selectedPreviewPackage]);

  const renderedPreview = useMemo(
    () => parseContractTemplate(bodyMarkdown, previewVariables),
    [bodyMarkdown, previewVariables]
  );

  useEffect(() => {
    let active = true;
    if (!renderedPreview) {
      setPreviewHash("");
      return;
    }
    computeBrowserSha256(renderedPreview).then((digest) => {
      if (active) setPreviewHash(digest);
    });
    return () => {
      active = false;
    };
  }, [renderedPreview]);

  function openNewEditor() {
    setEditingTemplate(null);
    setTitle("");
    setBodyMarkdown(SAMPLE_CONTRACT_TEMPLATE_BODY);
    setIsDefault(initialTemplates.length === 0);
    setFieldErrors({});
    setFormError(null);
    setServerVerifiedHash(null);
    setEditorOpen(true);
  }

  function openEditEditor(template: SerializedContractTemplate) {
    setEditingTemplate(template);
    setTitle(template.title);
    setBodyMarkdown(template.bodyMarkdown);
    setIsDefault(template.isDefault);
    setFieldErrors({});
    setFormError(null);
    setServerVerifiedHash(null);
    setEditorOpen(true);
  }

  function insertVariableAtCursor(token: string) {
    const textarea = textareaRef.current;
    if (!textarea) {
      setBodyMarkdown((prev) => `${prev}${prev ? " " : ""}${token}`);
      return;
    }

    const start = textarea.selectionStart ?? bodyMarkdown.length;
    const end = textarea.selectionEnd ?? bodyMarkdown.length;
    const nextValue =
      bodyMarkdown.slice(0, start) + token + bodyMarkdown.slice(end);

    setBodyMarkdown(nextValue);
    setServerVerifiedHash(null);

    requestAnimationFrame(() => {
      textarea.focus();
      const cursorPos = start + token.length;
      textarea.setSelectionRange(cursorPos, cursorPos);
    });
  }

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsed = contractTemplateSchema.safeParse({
      title,
      bodyMarkdown,
      isDefault,
    });

    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const mapped: Record<string, string> = {};
      for (const [k, msgs] of Object.entries(flat)) {
        if (msgs?.[0]) mapped[k] = msgs[0];
      }
      setFieldErrors(mapped);
      setFormError("Revise o título e o texto do contrato antes de salvar.");
      return;
    }

    startTransition(async () => {
      const result = editingTemplate
        ? await updateContractTemplateAction(editingTemplate.id, parsed.data)
        : await createContractTemplateAction(parsed.data);

      if (!result.success) {
        setFormError(result.error ?? "Não foi possível salvar o template.");
        return;
      }

      setEditorOpen(false);
      setEditingTemplate(null);
    });
  }

  function handleVerifyServerHash() {
    startTransition(async () => {
      const res = await previewContractHashAction(bodyMarkdown);
      setServerVerifiedHash(res.contentHashSha256);
    });
  }

  function handleSetDefault(templateId: string) {
    startTransition(async () => {
      await setDefaultContractTemplateAction(templateId);
    });
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    startTransition(async () => {
      await deleteContractTemplateAction(deleteTarget.id);
      setDeleteTarget(null);
    });
  }

  function handleDuplicateTemplate(templateId: string) {
    startTransition(async () => {
      const res = await duplicateContractTemplateAction(templateId);
      if (res.success) {
        router.refresh();
      }
    });
  }

  if (editorOpen) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
          <div className="space-y-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 mb-1"
              onClick={() => setEditorOpen(false)}
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar para templates
            </Button>
            <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground">
              {editingTemplate
                ? "Editar Template de Contrato"
                : "Novo Template de Contrato"}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setBodyMarkdown(SAMPLE_CONTRACT_TEMPLATE_BODY);
                setServerVerifiedHash(null);
              }}
            >
              <Sparkles className="h-4 w-4 text-accent-text" />
              Carregar modelo padrão
            </Button>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
          >
            <AlertCircle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
            <p>{formError}</p>
          </div>
        )}

        <form onSubmit={handleSave} noValidate className="space-y-6">
          {/* Metadados do Template */}
          <Card>
            <CardContent className="pt-6 grid gap-5 lg:grid-cols-12 lg:items-end">
              <div className="space-y-1.5 lg:col-span-7">
                <Label htmlFor="tpl-title">Título do template *</Label>
                <Input
                  id="tpl-title"
                  value={title}
                  placeholder="Ex.: Contrato Padrão — Ensaios e Eventos"
                  onChange={(e) => {
                    const val = e.target.value;
                    setTitle(val);
                    if (fieldErrors.title && val.trim().length >= 3) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.title;
                        return next;
                      });
                    }
                  }}
                  disabled={isPending}
                />
                {fieldErrors.title && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.title}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-background px-4 py-2.5 lg:col-span-5">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Template padrão do estúdio
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Pré-selecionado em novos orçamentos.
                  </p>
                </div>
                <Switch
                  checked={isDefault}
                  onCheckedChange={setIsDefault}
                  disabled={isPending}
                />
              </div>
            </CardContent>
          </Card>

          {/* Barra de Variáveis Dinâmicas */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Variáveis dinâmicas (clique para inserir no texto)
              </CardTitle>
              <CardDescription>
                Todas as chaves abaixo são substituídas automaticamente pelo
                serviço{" "}
                <code className="rounded bg-secondary px-1.5 py-0.5 text-sm text-foreground">
                  contract-parser.ts
                </code>{" "}
                antes do cliente assinar.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {CONTRACT_VARIABLES.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => insertVariableAtCursor(v.token)}
                  title={`${v.label}: ${v.description}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-primary dark:hover:border-accent hover:bg-secondary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Plus className="h-3.5 w-3.5 text-accent-text" />
                  <code>{v.token}</code>
                </button>
              ))}
            </CardContent>
          </Card>

          {/* Editor + Pré-visualização com Hash SHA-256 */}
          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="flex flex-col">
              <CardHeader className="pb-3">
                <CardTitle className="inline-flex items-center gap-2 text-base">
                  <FileText className="h-4.5 w-4.5 text-accent-text" />
                  Corpo do Contrato (Markdown)
                </CardTitle>
                <CardDescription>
                  Edite as cláusulas livremente mantendo as variáveis entre
                  chaves duplas.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 flex flex-col space-y-2">
                <Textarea
                  ref={textareaRef}
                  id="tpl-body"
                  value={bodyMarkdown}
                  onChange={(e) => {
                    setBodyMarkdown(e.target.value);
                    setServerVerifiedHash(null);
                    if (
                      fieldErrors.bodyMarkdown &&
                      e.target.value.trim().length >= 20
                    ) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.bodyMarkdown;
                        return next;
                      });
                    }
                  }}
                  placeholder="Escreva as cláusulas do contrato com as variáveis {{cliente_nome}}, {{valor_total}}..."
                  className="min-h-[420px] flex-1 font-mono text-sm leading-relaxed"
                  disabled={isPending}
                />
                {fieldErrors.bodyMarkdown && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.bodyMarkdown}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="inline-flex items-center gap-2 text-base">
                    <Eye className="h-4.5 w-4.5 text-accent-text" />
                    Prévia Renderizada (Dados de Exemplo)
                  </CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleVerifyServerHash}
                    disabled={isPending || !bodyMarkdown.trim()}
                  >
                    <ShieldCheck className="h-4 w-4 text-accent-text" />
                    Validar SHA-256 no Servidor
                  </Button>
                </div>
                <CardDescription>
                  {selectedPreviewPackage
                    ? `Simulação em tempo real com pacote real "${selectedPreviewPackage.name}" (${formatCurrencyBrl(selectedPreviewPackage.basePrice)}).`
                    : "Simulação em tempo real com dados de exemplo do estúdio."}
                </CardDescription>
                {previewPackages.length > 0 && (
                  <div className="pt-2">
                    <Label
                      htmlFor="tpl-preview-pkg"
                      className="text-sm font-medium text-foreground mb-1 block"
                    >
                      Pacote do estúdio para simulação:
                    </Label>
                    <select
                      id="tpl-preview-pkg"
                      value={selectedPreviewPackageId}
                      onChange={(e) => setSelectedPreviewPackageId(e.target.value)}
                      className="flex h-10 w-full rounded-xl border border-input bg-card px-3 py-1.5 text-sm text-foreground"
                    >
                      {previewPackages.map((pkg) => (
                        <option key={pkg.id} value={pkg.id}>
                          {pkg.name} — {formatCurrencyBrl(pkg.basePrice)} (
                          {pkg.includedPhotosCount} fotos)
                        </option>
                      ))}
                      <option value="">Usar modelo genérico de exemplo</option>
                    </select>
                  </div>
                )}
              </CardHeader>

              <CardContent className="flex-1 flex flex-col gap-4">
                <div className="flex-1 max-h-[360px] overflow-y-auto rounded-lg border border-border bg-background p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
                  {renderedPreview ||
                    "Digite o texto do contrato ao lado para visualizar as variáveis preenchidas."}
                </div>

                <div className="rounded-lg border border-border bg-secondary/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <ShieldCheck className="h-4 w-4 text-accent-text" />
                      Hash SHA-256 de Integridade
                    </span>
                    {serverVerifiedHash && (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirmado pelo servidor
                      </Badge>
                    )}
                  </div>
                  <p className="font-mono text-sm text-muted-foreground break-all">
                    {serverVerifiedHash ||
                      previewHash ||
                      "Aguardando conteúdo do contrato"}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditorOpen(false)}
              disabled={isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="accent" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Salvando template...
                </>
              ) : editingTemplate ? (
                "Salvar alterações do template"
              ) : (
                "Criar template de contrato"
              )}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-border pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Contratos
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Gerencie modelos e acompanhe assinaturas.
          </p>
        </div>

        <div className="shrink-0">
          <Button type="button" variant="accent" onClick={openNewEditor}>
            <Plus className="h-4 w-4" />
            Novo modelo
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value === "templates" ? "templates" : "contracts")
        }
      >
        <TabsList>
          <TabsTrigger value="contracts">
            <FileSignature className="h-4 w-4" />
            Contratos ({initialContracts.length})
          </TabsTrigger>
          <TabsTrigger value="templates">
            <FileText className="h-4 w-4" />
            Modelos ({initialTemplates.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="templates" className="space-y-5">
          {initialTemplates.length === 0 ? (
            <Card className="border-dashed">
              <CardHeader className="text-center max-w-lg mx-auto py-12 space-y-3">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
                  <FileSignature className="h-6 w-6" />
                </span>
                <CardTitle className="font-serif text-2xl font-medium">
                  Nenhum template de contrato criado
                </CardTitle>
                <CardDescription className="text-base">
                  Comece a partir do nosso modelo padrão de fotografia com todas
                  as variáveis dinâmicas configuradas e hash SHA-256.
                </CardDescription>
                <div className="pt-2">
                  <Button
                    type="button"
                    variant="accent"
                    onClick={openNewEditor}
                  >
                    <Plus className="h-4 w-4" />
                    Criar primeiro template
                  </Button>
                </div>
              </CardHeader>
            </Card>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {initialTemplates.map((tpl) => (
                <Card
                  key={tpl.id}
                  className="flex flex-col justify-between transition-colors hover:border-foreground/25"
                >
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <CardTitle className="truncate">{tpl.title}</CardTitle>
                        <div className="flex flex-wrap items-center gap-2">
                          {tpl.isDefault ? (
                            <Badge variant="accent">
                              <Star className="h-3.5 w-3.5" />
                              Padrão do estúdio
                            </Badge>
                          ) : (
                            <Badge variant="secondary">Modelo auxiliar</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3 flex-1">
                    <p className="rounded-lg border border-border bg-background p-3.5 text-sm text-muted-foreground line-clamp-4 whitespace-pre-wrap">
                      {tpl.bodyMarkdown}
                    </p>
                  </CardContent>

                  <CardFooter className="flex-wrap gap-2 pt-3 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditEditor(tpl)}
                    >
                      <Pencil className="h-4 w-4" />
                      Editar & Variáveis
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleDuplicateTemplate(tpl.id)}
                    >
                      <Copy className="h-4 w-4" />
                      Duplicar
                    </Button>
                    {!tpl.isDefault && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleSetDefault(tpl.id)}
                        disabled={isPending}
                      >
                        <Star className="h-4 w-4 text-accent-text" />
                        Definir padrão
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Excluir ${tpl.title}`}
                      className="ml-auto text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                      onClick={() => setDeleteTarget(tpl)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="contracts" className="space-y-5">
          {initialContracts.length === 0 ? (
            <Card className="border-dashed">
              <CardHeader className="text-center max-w-lg mx-auto py-12 space-y-3">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
                  <ShieldCheck className="h-6 w-6" />
                </span>
                <CardTitle className="font-serif text-2xl font-medium">
                  Nenhum contrato assinado ainda
                </CardTitle>
                <CardDescription className="text-base">
                  Assim que um cliente aprovar seu orçamento em{" "}
                  <code className="rounded bg-secondary px-1.5 py-0.5 text-sm">
                    /p/[token]
                  </code>
                  , o contrato renderizado e a trilha de auditoria (IP,
                  User-Agent, UTC e hash SHA-256) serão registrados aqui.
                </CardDescription>
                <div className="pt-2">
                  <Button asChild variant="accent">
                    <Link href="/proposals">Ir para Orçamentos</Link>
                  </Button>
                </div>
              </CardHeader>
            </Card>
          ) : (
            <>
              {/* Busca rápida de contratos */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative w-full sm:max-w-md">
                  <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="search"
                    value={contractSearch}
                    onChange={(e) => setContractSearch(e.target.value)}
                    placeholder="Buscar contrato ou cliente..."
                    aria-label="Buscar contratos"
                    className="pl-10"
                  />
                </div>
                <p className="text-sm text-muted-foreground">
                  Exibindo{" "}
                  <strong className="text-foreground tabular-nums">
                    {filteredContracts.length}
                  </strong>{" "}
                  de {initialContracts.length} contrato(s)
                </p>
              </div>

              {filteredContracts.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center space-y-2">
                    <p className="text-base font-medium text-foreground">
                      Nenhum contrato corresponde à busca &ldquo;{contractSearch}&rdquo;.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setContractSearch("")}
                    >
                      Limpar busca
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <>
                  {/* Tabela Desktop (frame 12:287) */}
                  <Card className="hidden md:block overflow-hidden">
                    <Table className="text-left">
                      <TableHeader>
                        <TableRow className="bg-secondary/50 hover:bg-secondary/50">
                          <TableHead className="py-3.5 px-5 text-foreground">Contrato</TableHead>
                          <TableHead className="py-3.5 px-4 text-foreground">Cliente</TableHead>
                          <TableHead className="py-3.5 px-4 text-foreground">Data</TableHead>
                          <TableHead className="py-3.5 px-4 text-foreground">Status</TableHead>
                          <TableHead className="py-3.5 px-5 text-right text-foreground">Ações</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="divide-y divide-border">
                        {filteredContracts.map((contract) => {
                          const badge = CONTRACT_STATUS_INFO[contract.status];
                          const dateStr = contract.signedAt
                            ? new Date(contract.signedAt).toLocaleDateString("pt-BR")
                            : new Date(contract.createdAt).toLocaleDateString("pt-BR");
                          return (
                            <TableRow key={contract.id} className="hover:bg-secondary/25">
                              <TableCell className="py-4 px-5 align-top">
                                <p className="font-semibold text-base text-foreground">
                                  {contract.proposalTitle}
                                </p>
                                <p className="text-sm text-muted-foreground tabular-nums mt-0.5">
                                  Total: {formatCurrencyBrl(contract.totalAmount)} · Pago:{" "}
                                  {formatCurrencyBrl(contract.paidAmount)}
                                </p>
                              </TableCell>
                              <TableCell className="py-4 px-4 align-top">
                                <p className="font-medium text-foreground">
                                  {contract.clientName}
                                </p>
                                <p className="text-sm text-muted-foreground tabular-nums">
                                  {contract.clientCpf
                                    ? `CPF ${formatCpfCnpj(contract.clientCpf)}`
                                    : contract.clientEmail || "Sem CPF"}
                                </p>
                              </TableCell>
                              <TableCell className="py-4 px-4 align-top whitespace-nowrap tabular-nums text-foreground">
                                {dateStr}
                              </TableCell>
                              <TableCell className="py-4 px-4 align-top">
                                <Badge variant={badge.variant}>{badge.label}</Badge>
                              </TableCell>
                              <TableCell className="py-4 px-5 align-top text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setViewingContract(contract)}
                                  >
                                    <Eye className="h-4 w-4" />
                                    Ver contrato
                                  </Button>
                                  <Button asChild variant="accent" size="sm">
                                    <a href={`/api/contracts/${contract.id}/pdf`} download>
                                      <Download className="h-4 w-4" />
                                      PDF
                                    </a>
                                  </Button>
                                  {contract.status !== "CANCELED" && (
                                    <Button asChild variant="outline" size="sm">
                                      <Link href={`/galleries?new=1&contractId=${contract.id}`}>
                                        <Images className="h-4 w-4" />
                                        Galeria
                                      </Link>
                                    </Button>
                                  )}
                                  {contract.status === "ACTIVE" &&
                                    contract.paidAmount + 0.01 >= contract.totalAmount && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setContractActionError(null);
                                          setContractActionTarget({
                                            contract,
                                            nextStatus: "COMPLETED",
                                          });
                                        }}
                                      >
                                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                        Concluir
                                      </Button>
                                    )}
                                  {(contract.status === "PENDING_SIGNATURE" ||
                                    contract.status === "AWAITING_ENTRY_PAYMENT" ||
                                    contract.status === "ACTIVE") && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Cancelar ${contract.proposalTitle}`}
                                      className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                                      onClick={() => {
                                        setContractActionError(null);
                                        setContractActionTarget({
                                          contract,
                                          nextStatus: "CANCELED",
                                        });
                                      }}
                                    >
                                      <Ban className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </Card>

                  {/* Painel Gerenciamento abaixo da tabela (frame 12:287) */}
                  <Card className="hidden md:block">
                    <CardHeader className="pb-3">
                      <CardTitle className="font-serif text-xl font-medium">
                        Gerenciamento
                      </CardTitle>
                      <CardDescription>
                        Modelos com variáveis dinâmicas e certificação SHA-256 dos contratos assinados.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-border bg-background p-4 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-foreground">Modelos de contrato</p>
                          <p className="text-sm text-muted-foreground">
                            {initialTemplates.length} modelo(s) cadastrados na aba Modelos.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setActiveTab("templates")}
                        >
                          Abrir modelos
                        </Button>
                      </div>
                      <div className="rounded-xl border border-border bg-background p-4 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-foreground">PDF e assinatura</p>
                          <p className="text-sm text-muted-foreground">
                            Cada contrato mantém via em PDF, IP, UTC e hash criptográfico SHA-256.
                          </p>
                        </div>
                        <Button type="button" variant="outline" size="sm" onClick={openNewEditor}>
                          Novo modelo
                        </Button>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Cards Mobile (< md) */}
                  <div className="grid gap-5 md:hidden">
                    {filteredContracts.map((contract) => {
                const badge = CONTRACT_STATUS_INFO[contract.status];
                return (
                  <Card
                    key={contract.id}
                    className="flex flex-col justify-between transition-colors hover:border-foreground/25"
                  >
                    <CardHeader className="space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <CardTitle className="font-serif text-xl">
                            {contract.proposalTitle}
                          </CardTitle>
                          <CardDescription className="text-sm">
                            Contratante:{" "}
                            <strong className="font-semibold text-foreground">
                              {contract.clientName}
                            </strong>
                            {contract.clientCpf
                              ? ` · CPF ${formatCpfCnpj(contract.clientCpf)}`
                              : ""}
                          </CardDescription>
                        </div>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3.5">
                      <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-background p-3.5 text-sm">
                        <div>
                          <p className="text-muted-foreground">Valor total</p>
                          <p className="text-base font-semibold text-foreground tabular-nums">
                            {formatCurrencyBrl(contract.totalAmount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Valor pago</p>
                          <p className="text-base font-semibold text-foreground tabular-nums">
                            {formatCurrencyBrl(contract.paidAmount)}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-lg border border-border bg-secondary/35 p-3.5 space-y-2 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            <ShieldCheck className="h-4 w-4 text-accent-text" />
                            Certificado de Assinatura Eletrônica
                          </span>
                          <CopyButton
                            text={contract.contentHashSha256}
                            label="Copiar SHA-256"
                            copiedLabel="Hash copiado"
                            ariaLabel={`Copiar SHA-256 do contrato ${contract.proposalTitle}`}
                          />
                        </div>
                        <p className="text-muted-foreground">
                          <strong className="text-foreground">Data UTC:</strong>{" "}
                          {contract.signedAt ?? "Não registrada"}
                        </p>
                        <p className="text-muted-foreground">
                          <strong className="text-foreground">IP:</strong>{" "}
                          <code className="rounded bg-card px-1.5 py-0.5 text-foreground">
                            {contract.signerIp ?? "Não registrado"}
                          </code>
                        </p>
                        <p className="text-muted-foreground break-all">
                          <strong className="text-foreground">SHA-256:</strong>{" "}
                          <code className="rounded bg-card px-1.5 py-0.5 text-foreground">
                            {contract.contentHashSha256}
                          </code>
                        </p>
                      </div>
                    </CardContent>

                    <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setViewingContract(contract)}
                        >
                          <Eye className="h-4 w-4" />
                          Ver contrato completo
                        </Button>
                        <Button asChild variant="accent" size="sm">
                          <a
                            href={`/api/contracts/${contract.id}/pdf`}
                            download
                          >
                            <Download className="h-4 w-4" />
                            Baixar PDF
                          </a>
                        </Button>
                        {contract.status !== "CANCELED" && (
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/galleries?new=1&contractId=${contract.id}`}>
                              <Images className="h-4 w-4 text-accent-text" />
                              Criar Galeria
                            </Link>
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {contract.status === "ACTIVE" &&
                          contract.paidAmount + 0.01 >= contract.totalAmount && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setContractActionError(null);
                                setContractActionTarget({
                                  contract,
                                  nextStatus: "COMPLETED",
                                });
                              }}
                            >
                              <CheckCircle2 className="h-4 w-4 text-fg-success-text" aria-hidden="true" />
                              Concluir
                            </Button>
                          )}
                        {(contract.status === "PENDING_SIGNATURE" ||
                          contract.status === "AWAITING_ENTRY_PAYMENT" ||
                          contract.status === "ACTIVE") && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                            onClick={() => {
                              setContractActionError(null);
                              setContractActionTarget({
                                contract,
                                nextStatus: "CANCELED",
                              });
                            }}
                          >
                            <Ban className="h-4 w-4" />
                            Cancelar
                          </Button>
                        )}
                        <Button asChild variant="ghost" size="sm">
                          <Link
                            href={`/p/${contract.proposalToken}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <ExternalLink className="h-4 w-4" />
                            Página do cliente
                          </Link>
                        </Button>
                      </div>
                    </CardFooter>
                  </Card>
                );
              })}
                  </div>
                </>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Dialog Visualizar Contrato Assinado Completo */}
      <Dialog
        open={Boolean(viewingContract)}
        onOpenChange={(open) => {
          if (!open) setViewingContract(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewingContract?.proposalTitle}</DialogTitle>
            <DialogDescription>
              Via imutável assinada por{" "}
              <strong className="text-foreground">
                {viewingContract?.clientName}
              </strong>
            </DialogDescription>
          </DialogHeader>

          {viewingContract && (
            <div className="space-y-4">
              <div className="rounded-lg border border-border bg-secondary/40 p-4 space-y-1.5 text-sm">
                <p>
                  <strong>Timestamp UTC:</strong>{" "}
                  {viewingContract.signedAt ?? "—"}
                </p>
                <p>
                  <strong>IP do Signatário:</strong>{" "}
                  {viewingContract.signerIp ?? "—"}
                </p>
                <p className="break-all">
                  <strong>User-Agent:</strong>{" "}
                  {viewingContract.signerUserAgent ?? "—"}
                </p>
                <p className="break-all">
                  <strong>SHA-256:</strong>{" "}
                  <code className="rounded bg-card px-1.5 py-0.5">
                    {viewingContract.contentHashSha256}
                  </code>
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background p-5 max-h-[50vh] overflow-y-auto">
                <ContractMarkdownView content={viewingContract.renderedContent} />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            {viewingContract && (
              <Button asChild variant="accent">
                <a href={`/api/contracts/${viewingContract.id}/pdf`} download>
                  <Download className="h-4 w-4" />
                  Baixar PDF Assinado
                </a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => setViewingContract(null)}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Confirmar Exclusão */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir template?</DialogTitle>
            <DialogDescription>
              Deseja excluir o template{" "}
              <strong className="text-foreground">{deleteTarget?.title}</strong>
              ? Contratos já assinados preservam uma cópia imutável do texto.
            </DialogDescription>
          </DialogHeader>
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
                "Excluir template"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Confirmar Cancelamento ou Conclusão de Contrato */}
      <Dialog
        open={Boolean(contractActionTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setContractActionTarget(null);
            setContractActionError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {contractActionTarget?.nextStatus === "CANCELED"
                ? "Cancelar contrato?"
                : "Concluir contrato manualmente?"}
            </DialogTitle>
            <DialogDescription>
              {contractActionTarget?.nextStatus === "CANCELED" ? (
                <>
                  Deseja cancelar{" "}
                  <strong className="text-foreground">
                    {contractActionTarget.contract.proposalTitle}
                  </strong>
                  ? Todas as cobranças em aberto vinculadas serão encerradas.
                </>
              ) : (
                <>
                  Confirmar a conclusão do contrato{" "}
                  <strong className="text-foreground">
                    {contractActionTarget?.contract.proposalTitle}
                  </strong>{" "}
                  para fins de histórico?
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {contractActionError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{contractActionError}</p>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => {
                setContractActionTarget(null);
                setContractActionError(null);
              }}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant={
                contractActionTarget?.nextStatus === "CANCELED"
                  ? "destructive"
                  : "accent"
              }
              disabled={isPending}
              onClick={() => {
                if (!contractActionTarget) return;
                setContractActionError(null);
                startTransition(async () => {
                  const res = await updateContractStatusAction(
                    contractActionTarget.contract.id,
                    contractActionTarget.nextStatus
                  );
                  if (!res.success) {
                    setContractActionError(
                      res.error ?? "Não foi possível atualizar o contrato."
                    );
                    return;
                  }
                  setContractActionTarget(null);
                });
              }}
            >
              {isPending
                ? "Processando..."
                : contractActionTarget?.nextStatus === "CANCELED"
                  ? "Confirmar cancelamento"
                  : "Concluir contrato"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

