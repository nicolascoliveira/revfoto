"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Camera,
  Copy,
  Loader2,
  Package,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
} from "lucide-react";
import {
  createServicePackageAction,
  deleteServicePackageAction,
  duplicateServicePackageAction,
  toggleServicePackageActiveAction,
  updateServicePackageAction,
  type ProposalClientOption,
  type ProposalTemplateOption,
  type SerializedProposal,
  type SerializedServicePackage,
} from "@/app/(dashboard)/proposals/actions";
import { OptionalAddonsEditor } from "@/components/proposals/optional-addons-editor";
import { ProposalsManager } from "@/components/proposals/proposals-manager";
import type { ProposalAddonItem } from "@/lib/addons";
import type { StudioBlockedDateItem } from "@/lib/calendar-ics";
import { formatCurrencyBrl } from "@/lib/utils";
import { servicePackageSchema } from "@/lib/validators";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

interface PackageFormState {
  name: string;
  description: string;
  basePrice: string;
  includedPhotosCount: string;
  defaultExtraPhotoPrice: string;
  optionalAddons: ProposalAddonItem[];
  active: boolean;
}

const EMPTY_PACKAGE_FORM: PackageFormState = {
  name: "",
  description: "",
  basePrice: "",
  includedPhotosCount: "20",
  defaultExtraPhotoPrice: "35",
  optionalAddons: [],
  active: true,
};

function toPackageForm(pkg: SerializedServicePackage): PackageFormState {
  return {
    name: pkg.name,
    description: pkg.description ?? "",
    basePrice: String(pkg.basePrice),
    includedPhotosCount: String(pkg.includedPhotosCount),
    defaultExtraPhotoPrice: String(pkg.defaultExtraPhotoPrice),
    optionalAddons: pkg.optionalAddons ?? [],
    active: pkg.active,
  };
}

export function PackagesManager({
  initialPackages,
  initialProposals,
  clients,
  templates,
  defaultTab = "proposals",
  initialCreateProposalOpen = false,
  initialNewProposalClientId = null,
  initialNewProposalDate = null,
  blockedDates = [],
  bookedEventDates = [],
}: {
  initialPackages: SerializedServicePackage[];
  initialProposals: SerializedProposal[];
  clients: ProposalClientOption[];
  templates: ProposalTemplateOption[];
  defaultTab?: "packages" | "proposals";
  initialCreateProposalOpen?: boolean;
  initialNewProposalClientId?: string | null;
  initialNewProposalDate?: string | null;
  blockedDates?: StudioBlockedDateItem[];
  bookedEventDates?: string[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"packages" | "proposals">(
    initialCreateProposalOpen ? "proposals" : defaultTab
  );
  const [proposalDialogOpen, setProposalDialogOpen] = useState(
    Boolean(initialCreateProposalOpen)
  );
  const [editingProposal, setEditingProposal] =
    useState<SerializedProposal | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<SerializedServicePackage | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] =
    useState<SerializedServicePackage | null>(null);

  const [form, setForm] = useState<PackageFormState>(EMPTY_PACKAGE_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [packageActionError, setPackageActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const activeCount = initialPackages.filter((p) => p.active).length;

  function openCreateDialog() {
    setEditingPkg(null);
    setForm(EMPTY_PACKAGE_FORM);
    setFieldErrors({});
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(pkg: SerializedServicePackage) {
    setEditingPkg(pkg);
    setForm(toPackageForm(pkg));
    setFieldErrors({});
    setFormError(null);
    setDialogOpen(true);
  }

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsed = servicePackageSchema.safeParse({
      name: form.name,
      description: form.description,
      basePrice: form.basePrice.replace(",", "."),
      includedPhotosCount: form.includedPhotosCount,
      defaultExtraPhotoPrice: form.defaultExtraPhotoPrice.replace(",", "."),
      optionalAddons: form.optionalAddons,
      active: form.active,
    });

    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const mapped: Record<string, string> = {};
      for (const [k, msgs] of Object.entries(flat)) {
        if (msgs?.[0]) mapped[k] = msgs[0];
      }
      setFieldErrors(mapped);
      setFormError("Revise os campos do pacote antes de salvar.");
      return;
    }

    startTransition(async () => {
      const result = editingPkg
        ? await updateServicePackageAction(editingPkg.id, parsed.data)
        : await createServicePackageAction(parsed.data);

      if (!result.success) {
        setFormError(result.error ?? "Não foi possível salvar o pacote.");
        return;
      }

      setDialogOpen(false);
      setEditingPkg(null);
      setForm(EMPTY_PACKAGE_FORM);
    });
  }

  function handleToggleActive(pkg: SerializedServicePackage, next: boolean) {
    setPackageActionError(null);
    startTransition(async () => {
      const res = await toggleServicePackageActiveAction(pkg.id, next);
      if (!res.success) {
        setPackageActionError(
          res.error ?? "Não foi possível alterar o status do pacote."
        );
      }
    });
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    startTransition(async () => {
      const res = await deleteServicePackageAction(deleteTarget.id);
      if (!res.success) {
        setDeleteError(res.error ?? "Não foi possível excluir o pacote.");
        return;
      }
      setDeleteTarget(null);
    });
  }

  function handleDuplicatePackage(pkg: SerializedServicePackage) {
    setPackageActionError(null);
    startTransition(async () => {
      const res = await duplicateServicePackageAction(pkg.id);
      if (!res.success) {
        setPackageActionError(
          res.error ?? "Não foi possível duplicar o pacote."
        );
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-border pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
            Comercial & Catálogo
          </p>
          <h2 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
            Pacotes de Serviço & Orçamentos
          </h2>
          <p className="text-base text-muted-foreground leading-relaxed">
            Estruture seu catálogo de pacotes com preço base, franquia de fotos
            inclusas e valor padrão de foto adicional para usar nos orçamentos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Button asChild variant="outline">
            <Link href="/contracts">Templates de Contrato</Link>
          </Button>
          <Button type="button" variant="outline" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" />
            Novo Pacote
          </Button>
          <Button
            type="button"
            variant="accent"
            onClick={() => {
              setActiveTab("proposals");
              setEditingProposal(null);
              setProposalDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Novo Orçamento
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value === "packages" ? "packages" : "proposals")
        }
      >
        <TabsList>
          <TabsTrigger value="proposals">
            <ReceiptText className="h-4 w-4" />
            Orçamentos Emitidos ({initialProposals.length})
          </TabsTrigger>
          <TabsTrigger value="packages">
            <Package className="h-4 w-4" />
            Catálogo de Pacotes ({initialPackages.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="packages" className="space-y-5">
          {packageActionError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-3 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{packageActionError}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <p>
              <strong className="text-foreground tabular-nums">
                {activeCount}
              </strong>{" "}
              pacote(s) ativo(s) disponíveis para novas propostas.
            </p>
          </div>

          {initialPackages.length === 0 ? (
            <Card className="border-dashed">
              <CardHeader className="text-center max-w-lg mx-auto py-12 space-y-3">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
                  <Camera className="h-6 w-6" />
                </span>
                <CardTitle className="font-serif text-2xl font-medium">
                  Monte seu catálogo de pacotes
                </CardTitle>
                <CardDescription className="text-base">
                  Cadastre pacotes como &ldquo;Ensaio Gestante Ouro&rdquo; ou
                  &ldquo;Cobertura Completa&rdquo; definindo fotos inclusas e o
                  preço padrão por foto extra.
                </CardDescription>
                <div className="pt-2">
                  <Button
                    type="button"
                    variant="accent"
                    onClick={openCreateDialog}
                  >
                    <Plus className="h-4 w-4" />
                    Criar primeiro pacote
                  </Button>
                </div>
              </CardHeader>
            </Card>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {initialPackages.map((pkg) => (
                <Card
                  key={pkg.id}
                  className="flex flex-col justify-between transition-colors hover:border-foreground/25"
                >
                  <CardHeader className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <CardTitle className="truncate">{pkg.name}</CardTitle>
                        <Badge variant={pkg.active ? "success" : "secondary"}>
                          {pkg.active ? "Ativo no catálogo" : "Pausado"}
                        </Badge>
                      </div>
                      <Switch
                        checked={pkg.active}
                        aria-label={`Alternar status do pacote ${pkg.name}`}
                        onCheckedChange={(checked) =>
                          handleToggleActive(pkg, checked)
                        }
                        disabled={isPending}
                      />
                    </div>

                    <p className="font-serif text-3xl font-medium text-foreground tabular-nums">
                      {formatCurrencyBrl(pkg.basePrice)}
                    </p>
                  </CardHeader>

                  <CardContent className="space-y-3 flex-1">
                    {pkg.description && (
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {pkg.description}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-background p-3.5 text-sm">
                      <div>
                        <p className="text-muted-foreground">Fotos inclusas</p>
                        <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {pkg.includedPhotosCount} fotos
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Foto extra</p>
                        <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {formatCurrencyBrl(pkg.defaultExtraPhotoPrice)}
                        </p>
                      </div>
                    </div>

                    {pkg.optionalAddons.length > 0 && (
                      <p className="text-sm text-muted-foreground">
                        + {pkg.optionalAddons.length} opcional(is) disponível(is) para upsell no orçamento
                      </p>
                    )}
                  </CardContent>

                  <CardFooter className="gap-2 pt-3 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => openEditDialog(pkg)}
                    >
                      <Pencil className="h-4 w-4" />
                      Editar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleDuplicatePackage(pkg)}
                    >
                      <Copy className="h-4 w-4" />
                      Duplicar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Excluir ${pkg.name}`}
                      className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(pkg);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="proposals">
          <ProposalsManager
            proposals={initialProposals}
            clients={clients}
            packages={initialPackages}
            templates={templates}
            dialogOpen={proposalDialogOpen}
            onDialogOpenChange={setProposalDialogOpen}
            editingProposal={editingProposal}
            onEditProposal={setEditingProposal}
            initialClientId={initialNewProposalClientId}
            initialEventDate={initialNewProposalDate}
            blockedDates={blockedDates}
            bookedEventDates={bookedEventDates}
          />
        </TabsContent>
      </Tabs>

      {/* Dialog Criar / Editar Pacote */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingPkg ? "Editar Pacote de Serviço" : "Novo Pacote de Serviço"}
            </DialogTitle>
            <DialogDescription>
              Defina o valor base, a quantidade de fotos inclusas na franquia e
              o preço padrão por foto adicional.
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
            <div className="space-y-1.5">
              <Label htmlFor="pkg-name">Nome do pacote *</Label>
              <Input
                id="pkg-name"
                value={form.name}
                placeholder="Ex.: Ensaio Gestante Ouro"
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((prev) => ({ ...prev, name: val }));
                  if (fieldErrors.name && val.trim().length >= 2) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.name;
                      return next;
                    });
                  }
                }}
                disabled={isPending}
              />
              {fieldErrors.name && (
                <p className="text-sm text-destructive">{fieldErrors.name}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-description">
                Descrição e entregáveis{" "}
                <span className="text-muted-foreground font-normal">
                  (opcional)
                </span>
              </Label>
              <Textarea
                id="pkg-description"
                className="min-h-[92px]"
                value={form.description}
                placeholder="Ex.: 2h de cobertura em locação externa, 2 trocas de figurino e galeria online em alta resolução."
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                disabled={isPending}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="pkg-price">Preço base (R$) *</Label>
                <Input
                  id="pkg-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.basePrice}
                  placeholder="1850.00"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, basePrice: e.target.value }))
                  }
                  disabled={isPending}
                />
                {fieldErrors.basePrice && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.basePrice}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pkg-photos">Fotos inclusas *</Label>
                <Input
                  id="pkg-photos"
                  type="number"
                  step="1"
                  min="0"
                  value={form.includedPhotosCount}
                  placeholder="20"
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      includedPhotosCount: e.target.value,
                    }))
                  }
                  disabled={isPending}
                />
                {fieldErrors.includedPhotosCount && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.includedPhotosCount}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pkg-extra">Foto extra (R$) *</Label>
                <Input
                  id="pkg-extra"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.defaultExtraPhotoPrice}
                  placeholder="35.00"
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      defaultExtraPhotoPrice: e.target.value,
                    }))
                  }
                  disabled={isPending}
                />
                {fieldErrors.defaultExtraPhotoPrice && (
                  <p className="text-sm text-destructive">
                    {fieldErrors.defaultExtraPhotoPrice}
                  </p>
                )}
              </div>
            </div>

            <OptionalAddonsEditor
              addons={form.optionalAddons}
              onChange={(next) =>
                setForm((prev) => ({ ...prev, optionalAddons: next }))
              }
              disabled={isPending}
              idPrefix="pkg-addon"
            />

            <div className="flex items-center justify-between rounded-lg border border-border bg-background px-4 py-3">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Pacote ativo no catálogo
                </p>
                <p className="text-sm text-muted-foreground">
                  Disponível para seleção rápida ao criar orçamentos.
                </p>
              </div>
              <Switch
                checked={form.active}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, active: checked }))
                }
                disabled={isPending}
              />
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
                ) : editingPkg ? (
                  "Salvar alterações"
                ) : (
                  "Criar pacote"
                )}
              </Button>
            </DialogFooter>
          </form>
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
            <DialogTitle>Excluir pacote?</DialogTitle>
            <DialogDescription>
              Deseja remover o pacote{" "}
              <strong className="text-foreground">{deleteTarget?.name}</strong>?
              Orçamentos já emitidos anteriormente não são afetados.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{deleteError}</p>
            </div>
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
              onClick={confirmDelete}
              disabled={isPending}
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Excluindo...
                </>
              ) : (
                "Excluir pacote"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

