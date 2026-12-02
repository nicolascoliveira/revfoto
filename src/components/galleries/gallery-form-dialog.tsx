"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { GalleryMode } from "@prisma/client";
import {
  createGalleryAction,
  updateGalleryAction,
  type GalleryClientOption,
  type GalleryContractOption,
  type SerializedGallery,
} from "@/app/(dashboard)/galleries/actions";
import { GALLERY_MODE_META } from "@/lib/gallery-constants";
import { calculateExtraPhotosOrder } from "@/services/pricing.service";
import { formatCurrencyBrl } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";

interface TierRowState {
  minExtraCount: string;
  maxExtraCount: string;
  pricePerPhoto: string;
}

interface GalleryFormState {
  clientId: string;
  contractId: string;
  title: string;
  mode: GalleryMode;
  accessPin: string;
  selectionDeadline: string;
  includedPhotosLimit: string;
  baseExtraPhotoPrice: string;
  requireContractPaidToDownload: boolean;
  applyWatermark: boolean;
  pricingTiers: TierRowState[];
}

function buildDefaultState(
  clients: GalleryClientOption[],
  contracts: GalleryContractOption[],
  initialContractId?: string | null
): GalleryFormState {
  const matchedContract = initialContractId
    ? contracts.find((c) => c.id === initialContractId) ?? null
    : null;

  return {
    clientId: matchedContract?.clientId ?? clients[0]?.id ?? "",
    contractId: matchedContract?.id ?? "",
    title: matchedContract?.title ?? "",
    mode: "PROOFING_FIRST",
    accessPin: "",
    selectionDeadline: "",
    includedPhotosLimit: matchedContract
      ? String(matchedContract.includedPhotosCount)
      : "20",
    baseExtraPhotoPrice: matchedContract
      ? String(matchedContract.extraPhotoUnitPrice)
      : "35",
    requireContractPaidToDownload: true,
    applyWatermark: true,
    pricingTiers: [],
  };
}

function toGalleryForm(gallery: SerializedGallery): GalleryFormState {
  return {
    clientId: gallery.clientId,
    contractId: gallery.contractId ?? "",
    title: gallery.title,
    mode: gallery.mode,
    accessPin: gallery.accessPin ?? "",
    selectionDeadline: gallery.selectionDeadline
      ? gallery.selectionDeadline.slice(0, 10)
      : "",
    includedPhotosLimit: String(gallery.includedPhotosLimit),
    baseExtraPhotoPrice: String(gallery.baseExtraPhotoPrice),
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    applyWatermark: gallery.applyWatermark,
    pricingTiers: gallery.pricingTiers.map((t) => ({
      minExtraCount: String(t.minExtraCount),
      maxExtraCount: t.maxExtraCount !== null ? String(t.maxExtraCount) : "",
      pricePerPhoto: String(t.pricePerPhoto),
    })),
  };
}

export function GalleryFormDialog({
  open,
  onOpenChange,
  editingGallery,
  clients,
  contracts,
  initialContractId = null,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingGallery: SerializedGallery | null;
  clients: GalleryClientOption[];
  contracts: GalleryContractOption[];
  initialContractId?: string | null;
  onSaved?: (galleryId: string, isEdit: boolean) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<GalleryFormState>(() =>
    editingGallery
      ? toGalleryForm(editingGallery)
      : buildDefaultState(clients, contracts, initialContractId)
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [simExtraQty, setSimExtraQty] = useState<number>(8);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    setFormError(null);
    setForm(
      editingGallery
        ? toGalleryForm(editingGallery)
        : buildDefaultState(clients, contracts, initialContractId)
    );
  }, [open, editingGallery, clients, contracts, initialContractId]);

  const clientContracts = contracts.filter(
    (c) => !form.clientId || c.clientId === form.clientId
  );

  function handleSelectContract(contractId: string) {
    const selected = contracts.find((c) => c.id === contractId);
    setForm((prev) => ({
      ...prev,
      contractId,
      ...(selected && !editingGallery
        ? {
            title: prev.title.trim() ? prev.title : selected.title,
            includedPhotosLimit: String(selected.includedPhotosCount),
            baseExtraPhotoPrice: String(selected.extraPhotoUnitPrice),
          }
        : {}),
    }));
  }

  function addTierRow() {
    const lastTier = form.pricingTiers[form.pricingTiers.length - 1];
    const nextMin =
      lastTier && Number(lastTier.maxExtraCount) > 0
        ? Number(lastTier.maxExtraCount) + 1
        : lastTier
          ? Number(lastTier.minExtraCount || 1) + 5
          : 1;
    const basePrice = Math.max(1, Number(form.baseExtraPhotoPrice) || 35);
    const suggestedPrice = Math.max(
      1,
      Number((basePrice * (form.pricingTiers.length === 0 ? 1 : 0.8)).toFixed(2))
    );

    setForm((prev) => ({
      ...prev,
      pricingTiers: [
        ...prev.pricingTiers,
        {
          minExtraCount: String(nextMin),
          maxExtraCount: "",
          pricePerPhoto: String(suggestedPrice),
        },
      ],
    }));
  }

  function applySuggestedTiers() {
    const basePrice = Math.max(5, Number(form.baseExtraPhotoPrice) || 35);
    setForm((prev) => ({
      ...prev,
      pricingTiers: [
        {
          minExtraCount: "1",
          maxExtraCount: "5",
          pricePerPhoto: String(Number(basePrice.toFixed(2))),
        },
        {
          minExtraCount: "6",
          maxExtraCount: "15",
          pricePerPhoto: String(Number((basePrice * 0.8).toFixed(2))),
        },
        {
          minExtraCount: "16",
          maxExtraCount: "",
          pricePerPhoto: String(Number((basePrice * 0.65).toFixed(2))),
        },
      ],
    }));
  }

  function updateTierRow(
    idx: number,
    patch: Partial<TierRowState>
  ) {
    setForm((prev) => ({
      ...prev,
      pricingTiers: prev.pricingTiers.map((row, i) =>
        i === idx ? { ...row, ...patch } : row
      ),
    }));
  }

  function removeTierRow(idx: number) {
    setForm((prev) => ({
      ...prev,
      pricingTiers: prev.pricingTiers.filter((_, i) => i !== idx),
    }));
  }

  // Simulador ao vivo da regra de fotos extras configurada
  const parsedIncluded = Math.max(0, Number(form.includedPhotosLimit) || 0);
  const parsedBaseExtra = Math.max(0, Number(form.baseExtraPhotoPrice) || 0);
  const previewTiers = form.pricingTiers
    .map((t) => ({
      minExtraCount: Number(t.minExtraCount) || 0,
      maxExtraCount: t.maxExtraCount.trim() ? Number(t.maxExtraCount) : null,
      pricePerPhoto: Number(t.pricePerPhoto) || 0,
    }))
    .filter((t) => t.minExtraCount > 0);

  const simulation = calculateExtraPhotosOrder(
    parsedIncluded + Math.max(1, simExtraQty),
    parsedIncluded,
    parsedBaseExtra,
    previewTiers
  );

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const payload = {
      clientId: form.clientId,
      contractId: form.contractId || "",
      title: form.title,
      mode: form.mode,
      accessPin: form.accessPin,
      selectionDeadline: form.selectionDeadline,
      includedPhotosLimit: Number(form.includedPhotosLimit),
      baseExtraPhotoPrice: Number(form.baseExtraPhotoPrice),
      requireContractPaidToDownload: form.requireContractPaidToDownload,
      applyWatermark: form.applyWatermark,
      pricingTiers: form.pricingTiers.map((t) => ({
        minExtraCount: Number(t.minExtraCount),
        maxExtraCount: t.maxExtraCount.trim() === "" ? null : Number(t.maxExtraCount),
        pricePerPhoto: Number(t.pricePerPhoto),
      })),
    };

    startTransition(async () => {
      const res = editingGallery
        ? await updateGalleryAction(editingGallery.id, payload)
        : await createGalleryAction(payload);

      if (!res.ok || !res.id) {
        setFieldErrors(res.fieldErrors ?? {});
        setFormError(res.error ?? "Não foi possível salvar a galeria.");
        return;
      }

      onOpenChange(false);
      router.refresh();
      onSaved?.(res.id, Boolean(editingGallery));
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingGallery
              ? "Configurar Galeria & Faixas Extras"
              : "Nova Galeria de Fotos"}
          </DialogTitle>
          <DialogDescription>
            Defina se o cliente seleciona antes do tratamento (Modo A) ou se
            baixa na hora (Modo B), a franquia inclusa e os descontos progressivos.
          </DialogDescription>
        </DialogHeader>

        {clients.length === 0 ? (
          <div className="rounded-lg border border-border bg-secondary/40 p-5 text-center space-y-3">
            <p className="text-base font-medium text-foreground">
              Cadastre primeiro um cliente antes de criar a galeria.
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

            {/* Cliente & Contrato */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="gal-client">Cliente *</Label>
                <NativeSelect
                  id="gal-client"
                  value={form.clientId}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      clientId: e.target.value,
                      contractId: "",
                    }))
                  }
                  aria-invalid={Boolean(fieldErrors.clientId)}
                  aria-describedby={fieldErrors.clientId ? "gal-client-error" : undefined}
                >
                  <option value="">Selecione um cliente</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
                {fieldErrors.clientId && (
                  <p id="gal-client-error" className="text-sm text-destructive">
                    {fieldErrors.clientId}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gal-contract">
                  Vincular contrato (opcional)
                </Label>
                <NativeSelect
                  id="gal-contract"
                  value={form.contractId}
                  onChange={(e) => handleSelectContract(e.target.value)}
                >
                  <option value="">Sem vínculo com contrato</option>
                  {clientContracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.includedPhotosCount} fotos)
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            {/* Título, PIN, Prazo */}
            <div className="grid gap-4 sm:grid-cols-6">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="gal-title">Título da galeria *</Label>
                <Input
                  id="gal-title"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Ex.: Ensaio Gestante Helena · Parque Ibirapuera"
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={fieldErrors.title ? "gal-title-error" : undefined}
                />
                {fieldErrors.title && (
                  <p id="gal-title-error" className="text-sm text-destructive">
                    {fieldErrors.title}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-1">
                <Label htmlFor="gal-pin">PIN (opcional)</Label>
                <Input
                  id="gal-pin"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.accessPin}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      accessPin: e.target.value.replace(/\D/g, "").slice(0, 6),
                    }))
                  }
                  placeholder="4-6 díg."
                  aria-invalid={Boolean(fieldErrors.accessPin)}
                  aria-describedby={fieldErrors.accessPin ? "gal-pin-error" : undefined}
                />
                {fieldErrors.accessPin && (
                  <p id="gal-pin-error" className="text-sm text-destructive">
                    {fieldErrors.accessPin}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="gal-deadline">Prazo seleção (opcional)</Label>
                <DatePicker
                  id="gal-deadline"
                  value={form.selectionDeadline}
                  onChange={(nextIso) =>
                    setForm((prev) => ({
                      ...prev,
                      selectionDeadline: nextIso,
                    }))
                  }
                  placeholder="Escolher data limite de seleção"
                  ariaInvalid={Boolean(fieldErrors.selectionDeadline)}
                  ariaDescribedBy={
                    fieldErrors.selectionDeadline ? "gal-deadline-error" : undefined
                  }
                />
                {fieldErrors.selectionDeadline && (
                  <p id="gal-deadline-error" className="text-sm text-destructive">
                    {fieldErrors.selectionDeadline}
                  </p>
                )}
              </div>
            </div>

            {/* Modo A vs Modo B (Rádio visível conforme forms) */}
            <fieldset className="space-y-3 rounded-lg border border-border bg-secondary/25 p-4">
              <legend className="px-1.5 text-sm font-semibold text-foreground">
                Modo de Operação da Galeria *
              </legend>

              <div className="grid gap-3 sm:grid-cols-2">
                {(["PROOFING_FIRST", "READY_TO_DOWNLOAD"] as const).map(
                  (modeKey) => {
                    const meta = GALLERY_MODE_META[modeKey];
                    const checked = form.mode === modeKey;
                    const radioId = `gallery-mode-${modeKey}`;

                    return (
                      <label
                        key={modeKey}
                        htmlFor={radioId}
                        className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-4 transition-colors ${
                          checked
                            ? "border-2 border-primary bg-fg-surface-highlight/60 dark:border-accent shadow-xs"
                            : "border-border bg-background hover:bg-secondary/40"
                        }`}
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <input
                            id={radioId}
                            type="radio"
                            name="galleryMode"
                            value={modeKey}
                            checked={checked}
                            onChange={() =>
                              setForm((prev) => ({ ...prev, mode: modeKey }))
                            }
                            className="h-4 w-4 accent-primary dark:accent-accent"
                          />
                          {meta.title}
                        </span>
                        <span className="text-sm text-muted-foreground leading-relaxed">
                          {meta.subtitle}
                        </span>
                      </label>
                    );
                  }
                )}
              </div>
            </fieldset>

            {/* Franquia & Faixas de Desconto Progressivo */}
            <div className="space-y-4 rounded-lg border border-border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-foreground inline-flex items-center gap-2">
                    <Layers className="h-4 w-4 text-accent-text" />
                    Franquia & Tabela de Fotos Extras
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Quantidade inclusa sem custo adicional e descontos por volume.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={applySuggestedTiers}
                  >
                    <Sparkles className="h-4 w-4 text-accent-text" />
                    Sugerir faixas
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={addTierRow}
                  >
                    <Plus className="h-4 w-4" />
                    Adicionar faixa
                  </Button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="gal-included">
                    Franquia de fotos inclusas *
                  </Label>
                  <Input
                    id="gal-included"
                    type="number"
                    min="0"
                    step="1"
                    value={form.includedPhotosLimit}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        includedPhotosLimit: e.target.value,
                      }))
                    }
                    aria-invalid={Boolean(fieldErrors.includedPhotosLimit)}
                    aria-describedby={fieldErrors.includedPhotosLimit ? "gal-included-error" : undefined}
                  />
                  {fieldErrors.includedPhotosLimit && (
                    <p id="gal-included-error" className="text-sm text-destructive">
                      {fieldErrors.includedPhotosLimit}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="gal-extra-price">
                    Preço base da foto extra (R$) *
                  </Label>
                  <Input
                    id="gal-extra-price"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.baseExtraPhotoPrice}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        baseExtraPhotoPrice: e.target.value,
                      }))
                    }
                    aria-invalid={Boolean(fieldErrors.baseExtraPhotoPrice)}
                    aria-describedby={fieldErrors.baseExtraPhotoPrice ? "gal-extra-price-error" : undefined}
                  />
                  {fieldErrors.baseExtraPhotoPrice && (
                    <p id="gal-extra-price-error" className="text-sm text-destructive">
                      {fieldErrors.baseExtraPhotoPrice}
                    </p>
                  )}
                </div>
              </div>

              {/* Lista de Faixas Progressivas */}
              {form.pricingTiers.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <p className="text-sm font-medium text-foreground">
                    Faixas de Desconto Progressivo ({form.pricingTiers.length})
                  </p>
                  {fieldErrors.pricingTiers && (
                    <p className="text-sm text-destructive">
                      {fieldErrors.pricingTiers}
                    </p>
                  )}

                  <div className="space-y-2.5">
                    {form.pricingTiers.map((tier, idx) => (
                      <div
                        key={idx}
                        className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] items-end rounded-md border border-border bg-secondary/25 p-3"
                      >
                        <div className="space-y-1">
                          <Label htmlFor={`tier-min-${idx}`}>Mín. extras</Label>
                          <Input
                            id={`tier-min-${idx}`}
                            type="number"
                            min="1"
                            step="1"
                            value={tier.minExtraCount}
                            onChange={(e) =>
                              updateTierRow(idx, {
                                minExtraCount: e.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`tier-max-${idx}`}>
                            Máx. (vazio = sem teto)
                          </Label>
                          <Input
                            id={`tier-max-${idx}`}
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Sem limite"
                            value={tier.maxExtraCount}
                            onChange={(e) =>
                              updateTierRow(idx, {
                                maxExtraCount: e.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`tier-price-${idx}`}>
                            Valor unit. (R$)
                          </Label>
                          <Input
                            id={`tier-price-${idx}`}
                            type="number"
                            min="0"
                            step="0.01"
                            value={tier.pricePerPhoto}
                            onChange={(e) =>
                              updateTierRow(idx, {
                                pricePerPhoto: e.target.value,
                              })
                            }
                          />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remover faixa ${idx + 1}`}
                          className="text-destructive hover:text-destructive"
                          onClick={() => removeTierRow(idx)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Simulador instantâneo */}
              <div className="rounded-2xl border border-fg-success-border bg-fg-surface-highlight/60 p-3.5 text-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    Simulador de Upsell ao Vivo
                  </span>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="gal-sim-extras">Extras:</Label>
                    <Input
                      id="gal-sim-extras"
                      type="number"
                      min="1"
                      max="200"
                      className="h-9 w-20"
                      value={simExtraQty}
                      onChange={(e) =>
                        setSimExtraQty(Math.max(1, Number(e.target.value) || 1))
                      }
                    />
                  </div>
                </div>
                <p className="text-muted-foreground">
                  Com{" "}
                  <strong className="text-foreground fg-tabular">
                    {simulation.extraCount}
                  </strong>{" "}
                  foto(s) extra(s), o unitário cai para{" "}
                  <strong className="text-accent-text fg-tabular">
                    {formatCurrencyBrl(simulation.appliedUnitPrice)}
                  </strong>{" "}
                  (subtotal{" "}
                  <strong className="text-foreground fg-tabular">
                    {formatCurrencyBrl(simulation.extraTotalAmount)}
                  </strong>
                  ).
                </p>
                {simulation.nextTierHint && (
                  <p className="text-accent-text font-medium">
                    Gamificação: {simulation.nextTierHint}
                  </p>
                )}
              </div>
            </div>

            {/* Opções de Marca d'Água e Adimplência */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3.5">
                <div>
                  <Label
                    htmlFor="gal-watermark"
                    className="text-sm font-semibold"
                  >
                    Aplicar marca d&apos;água
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Sobrepõe PNG nas provas WebP 1600px.
                  </p>
                </div>
                <Switch
                  id="gal-watermark"
                  checked={form.applyWatermark}
                  onCheckedChange={(checked) =>
                    setForm((prev) => ({ ...prev, applyWatermark: checked }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3.5">
                <div>
                  <Label
                    htmlFor="gal-require-paid"
                    className="text-sm font-semibold"
                  >
                    Exigir contrato quitado
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Bloqueia download se houver parcela aberta.
                  </p>
                </div>
                <Switch
                  id="gal-require-paid"
                  checked={form.requireContractPaidToDownload}
                  onCheckedChange={(checked) =>
                    setForm((prev) => ({
                      ...prev,
                      requireContractPaidToDownload: checked,
                    }))
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isPending}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="accent" disabled={isPending}>
                {isPending
                  ? "Salvando..."
                  : editingGallery
                    ? "Salvar Configurações"
                    : "Criar Galeria e Abrir Upload"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

