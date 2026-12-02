"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ProposalAddonItem } from "@/lib/addons";
import { formatCurrencyBrl } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function OptionalAddonsEditor({
  addons,
  onChange,
  disabled = false,
  idPrefix = "addon",
}: {
  addons: ProposalAddonItem[];
  onChange: (next: ProposalAddonItem[]) => void;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const [titleDraft, setTitleDraft] = useState("");
  const [descDraft, setDescDraft] = useState("");
  const [priceDraft, setPriceDraft] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);

  function handleAddItem() {
    setDraftError(null);
    const cleanTitle = titleDraft.trim();
    const numericPrice = Number(priceDraft.replace(",", "."));
    if (cleanTitle.length < 2) {
      setDraftError("Informe um nome válido para o item opcional.");
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setDraftError("Informe um valor positivo para o opcional.");
      return;
    }

    const nextItem: ProposalAddonItem = {
      id: `opt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle.slice(0, 120),
      ...(descDraft.trim()
        ? { description: descDraft.trim().slice(0, 240) }
        : {}),
      price: Number(numericPrice.toFixed(2)),
    };

    onChange([...addons, nextItem].slice(0, 20));
    setTitleDraft("");
    setDescDraft("");
    setPriceDraft("");
  }

  function handleRemove(id: string) {
    onChange(addons.filter((item) => item.id !== id));
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4">
      <div className="space-y-0.5">
        <Label className="text-sm font-semibold text-foreground">
          Itens Opcionais Avulsos (upsell para o cliente marcar)
        </Label>
        <p className="text-sm text-muted-foreground">
          Adicionais como álbum impresso, making-of ou horas extras que o
          cliente poderá selecionar na página da proposta.
        </p>
      </div>

      {addons.length > 0 && (
        <ul className="space-y-2">
          {addons.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-foreground truncate">
                  {item.title}{" "}
                  <span className="font-semibold text-accent-text tabular-nums">
                    (+{formatCurrencyBrl(item.price)})
                  </span>
                </p>
                {item.description && (
                  <p className="text-sm text-muted-foreground truncate">
                    {item.description}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={`Remover opcional ${item.title}`}
                className="text-destructive hover:text-destructive shrink-0"
                onClick={() => handleRemove(item.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-2.5 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-5 space-y-1">
          <Label htmlFor={`${idPrefix}-title`} className="text-sm">
            Nome do adicional
          </Label>
          <Input
            id={`${idPrefix}-title`}
            value={titleDraft}
            disabled={disabled}
            placeholder="Ex.: Álbum Impresso 20x30"
            onChange={(e) => {
              setTitleDraft(e.target.value);
              setDraftError(null);
            }}
          />
        </div>

        <div className="sm:col-span-4 space-y-1">
          <Label htmlFor={`${idPrefix}-desc`} className="text-sm">
            Detalhe (opcional)
          </Label>
          <Input
            id={`${idPrefix}-desc`}
            value={descDraft}
            disabled={disabled}
            placeholder="Ex.: Capa em linho, 30 páginas"
            onChange={(e) => setDescDraft(e.target.value)}
          />
        </div>

        <div className="sm:col-span-3 flex gap-2 items-end">
          <div className="flex-1 space-y-1">
            <Label htmlFor={`${idPrefix}-price`} className="text-sm">
              Preço (R$)
            </Label>
            <Input
              id={`${idPrefix}-price`}
              type="number"
              step="0.01"
              min="0.01"
              value={priceDraft}
              disabled={disabled}
              placeholder="450.00"
              onChange={(e) => {
                setPriceDraft(e.target.value);
                setDraftError(null);
              }}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || addons.length >= 20}
            onClick={handleAddItem}
            className="min-h-10 shrink-0"
          >
            <Plus className="h-4 w-4" />
            Adicionar
          </Button>
        </div>
      </div>

      {draftError && (
        <p className="text-sm text-destructive" role="alert">
          {draftError}
        </p>
      )}
    </div>
  );
}
