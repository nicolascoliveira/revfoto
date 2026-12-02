"use client";

import { useEffect, useRef } from "react";
import { Check, Heart, Sparkles, X } from "lucide-react";
import type { SerializedPublicPhoto } from "@/lib/public-gallery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Modal Darkroom para comparar duas fotos lado a lado e escolher a favorita. */
export function GalleryCompareDialog({
  leftPhoto,
  rightPhoto,
  canEditSelection,
  onClose,
  onToggleSelect,
  onChooseWinner,
}: {
  leftPhoto: SerializedPublicPhoto | null;
  rightPhoto: SerializedPublicPhoto | null;
  canEditSelection: boolean;
  onClose: () => void;
  onToggleSelect: (photoId: string, nextSelected: boolean) => void;
  onChooseWinner: (winnerId: string, loserId: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const open = Boolean(leftPhoto && rightPhoto);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const pair = leftPhoto && rightPhoto ? [leftPhoto, rightPhoto] : [];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="compare-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className="fotogem-lightbox fg-lightbox-darkroom m-auto w-[calc(100%-1.5rem)] max-w-6xl max-h-[94dvh] rounded-[24px] p-0 overflow-hidden"
    >
      {pair.length === 2 && (
        <div className="flex flex-col max-h-[94dvh]">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-sidebar px-4 py-3.5 sm:px-6">
            <div className="space-y-0.5">
              <h2
                id="compare-dialog-title"
                className="font-serif text-xl sm:text-2xl font-medium text-foreground"
              >
                Comparação Lado a Lado
              </h2>
              <p className="text-sm text-muted-foreground">
                Compare detalhes de foco, expressão e enquadramento entre os dois
                cliques.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              autoFocus
              onClick={() => dialogRef.current?.close()}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Fechar
            </Button>
          </header>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {pair.map((photo, index) => {
                const other = pair[index === 0 ? 1 : 0]!;
                const isSelected = photo.selectionState !== "UNSELECTED";

                return (
                  <article
                    key={photo.id}
                    className={`flex flex-col rounded-2xl border bg-card overflow-hidden transition-[border-color,box-shadow] ${
                      isSelected
                        ? "border-accent ring-2 ring-accent/80"
                        : "border-border"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                      <span className="font-mono text-sm font-semibold text-foreground truncate">
                        {index === 0 ? "Foto A · " : "Foto B · "}
                        {photo.originalFilename}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {photo.selectionState === "SELECTED_INCLUDED" && (
                          <Badge variant="success">Inclusa</Badge>
                        )}
                        {photo.selectionState === "SELECTED_EXTRA" && (
                          <Badge variant="accent">Extra</Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-center bg-background p-3 sm:p-4 h-[42dvh] min-h-[240px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        key={photo.id}
                        src={photo.previewWatermarkUrl || photo.thumbUrl}
                        alt={`Comparação ${photo.originalFilename}`}
                        fetchPriority="high"
                        loading="eager"
                        decoding="async"
                        className="max-h-full max-w-full w-auto h-auto rounded-lg object-contain"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-4 bg-sidebar">
                      {canEditSelection ? (
                        <>
                          <Button
                            type="button"
                            variant={isSelected ? "secondary" : "outline"}
                            size="sm"
                            aria-pressed={isSelected}
                            onClick={() => onToggleSelect(photo.id, !isSelected)}
                          >
                            <Heart
                              className={`h-4 w-4 ${isSelected ? "fill-current" : ""}`}
                              aria-hidden="true"
                            />
                            {isSelected ? "Selecionada" : "Selecionar"}
                          </Button>

                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => {
                              onChooseWinner(photo.id, other.id);
                              dialogRef.current?.close();
                            }}
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                            Escolher só esta
                          </Button>
                        </>
                      ) : (
                        <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                          {isSelected
                            ? "Foto incluída na sua seleção"
                            : "Não incluída na seleção final"}
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
