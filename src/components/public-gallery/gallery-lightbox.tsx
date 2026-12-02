"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Loader2,
  MessageSquareText,
  ShieldCheck,
  X,
} from "lucide-react";
import type { SerializedPublicPhoto } from "@/lib/public-gallery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function GalleryLightboxDialog({
  photo,
  photos,
  currentIndex,
  totalCount,
  canEditSelection,
  canDownload,
  isSavingComment,
  isDownloading,
  onClose,
  onNavigate,
  onSelectPhotoById,
  onToggleSelect,
  onSaveComment,
  onDownload,
}: {
  photo: SerializedPublicPhoto | null;
  photos: SerializedPublicPhoto[];
  currentIndex: number;
  totalCount: number;
  canEditSelection: boolean;
  canDownload: boolean;
  isSavingComment: boolean;
  isDownloading: boolean;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onSelectPhotoById?: (photoId: string) => void;
  onToggleSelect: (photoId: string, nextSelected: boolean) => void;
  onSaveComment: (
    photoId: string,
    comment: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDownload: (photoId: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const commentRef = useRef<HTMLTextAreaElement | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const [commentDraft, setCommentDraft] = useState("");
  const [commentFeedback, setCommentFeedback] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);

  useEffect(() => {
    setCommentDraft(photo?.clientComment ?? "");
  }, [photo?.id, photo?.clientComment]);

  useEffect(() => {
    setCommentFeedback(null);
    setCommentError(null);
  }, [photo?.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (photo && !dialog.open) {
      dialog.showModal();
    } else if (!photo && dialog.open) {
      dialog.close();
    }
  }, [photo]);

  useEffect(() => {
    if (!photo?.id || !activeThumbRef.current) return;
    activeThumbRef.current.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [photo?.id]);

  // Fallback para light-dismiss fora da caixa quando HTMLDialogElement.closedBy não é suportado
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const isSelected = photo ? photo.selectionState !== "UNSELECTED" : false;

  useEffect(() => {
    if (!photo) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      if (activeTag === "textarea" || activeTag === "input") return;

      if (e.key === "ArrowLeft" && currentIndex > 0) {
        e.preventDefault();
        onNavigate(-1);
      } else if (e.key === "ArrowRight" && currentIndex < totalCount - 1) {
        e.preventDefault();
        onNavigate(1);
      } else if (
        canEditSelection &&
        (e.key.toLowerCase() === "f" || e.key.toLowerCase() === "s")
      ) {
        e.preventDefault();
        onToggleSelect(photo.id, !isSelected);
      } else if (canEditSelection && e.key.toLowerCase() === "c") {
        e.preventDefault();
        commentRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    photo,
    currentIndex,
    totalCount,
    canEditSelection,
    isSelected,
    onNavigate,
    onToggleSelect,
  ]);

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!photo || !canEditSelection) return;
    setCommentFeedback(null);
    setCommentError(null);
    const res = await onSaveComment(photo.id, commentDraft);
    if (res.ok) {
      setCommentFeedback("Observação salva para o estúdio.");
    } else {
      setCommentError(
        res.error || "Não foi possível salvar a observação nesta foto."
      );
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="lightbox-photo-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className="fotogem-lightbox fg-lightbox-darkroom m-auto w-[calc(100%-1rem)] max-w-6xl max-h-[95dvh] rounded-[24px] p-0 overflow-hidden"
    >
      {photo && (
        <div className="flex h-[92dvh] flex-col">
          {/* Barra Superior do Lightbox (Darkroom Monocromático) */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-sidebar px-4 py-3 sm:px-6">
            <div className="min-w-0 flex flex-wrap items-center gap-2">
              <h2
                id="lightbox-photo-title"
                className="font-mono text-base font-semibold text-foreground"
              >
                {photo.originalFilename}
              </h2>
              <span className="text-sm text-muted-foreground fg-tabular">
                ({currentIndex + 1} de {totalCount})
              </span>
              {photo.selectionState === "SELECTED_INCLUDED" && (
                <Badge variant="success">Inclusa</Badge>
              )}
              {photo.selectionState === "SELECTED_EXTRA" && (
                <Badge variant="accent">Extra</Badge>
              )}
              {photo.isUnlockedForDownload && (
                <Badge variant="outline">Alta resolução liberada</Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEditSelection && (
                <Button
                  type="button"
                  variant={isSelected ? "accent" : "outline"}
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
              )}

              {canDownload && photo.isUnlockedForDownload && (
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  disabled={isDownloading}
                  onClick={() => onDownload(photo.id)}
                >
                  {isDownloading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                  Baixar original
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                autoFocus
                aria-label="Fechar visualização ampliada"
                onClick={() => dialogRef.current?.close()}
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Fechar
              </Button>
            </div>
          </div>

          {/* Palco Principal da Prova com Suporte a Gestos Swipe */}
          <div
            className="relative flex-1 min-h-0 overflow-hidden bg-background flex flex-col items-center justify-between gap-2.5 p-2.5 sm:p-4"
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const start = touchStartRef.current;
              touchStartRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
                if (dx > 0 && currentIndex > 0) onNavigate(-1);
                if (dx < 0 && currentIndex < totalCount - 1) onNavigate(1);
              }
            }}
          >
            <div className="relative flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                disabled={currentIndex <= 0}
                aria-label="Foto anterior"
                onClick={() => onNavigate(-1)}
                className="absolute left-1 sm:left-2 z-10 rounded-full border border-border bg-card/95 text-foreground shadow-lg hover:bg-secondary"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </Button>

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={photo.id}
                src={photo.previewWatermarkUrl || photo.thumbUrl}
                alt={`Prova ampliada ${photo.originalFilename}`}
                fetchPriority="high"
                loading="eager"
                decoding="async"
                draggable={false}
                onContextMenu={(e) => {
                  if (!canDownload) e.preventDefault();
                }}
                className="max-h-full max-w-full w-auto h-auto select-none rounded-xl object-contain"
              />

              <Button
                type="button"
                variant="secondary"
                size="icon"
                disabled={currentIndex >= totalCount - 1}
                aria-label="Próxima foto"
                onClick={() => onNavigate(1)}
                className="absolute right-1 sm:right-2 z-10 rounded-full border border-border bg-card/95 text-foreground shadow-lg hover:bg-secondary"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>

            <div className="shrink-0 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-fg-cream-muted">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-foreground shrink-0" aria-hidden="true" />
                Prova em WebP 1600px · original preservado sem marca d&apos;água
              </span>
              {canEditSelection && (
                <span className="hidden md:inline text-muted-foreground">
                  Atalhos: ← → navegar · F selecionar · C comentar
                </span>
              )}
            </div>

            {/* Tira de Miniaturas Interativa (Filmstrip) */}
            {photos.length > 1 && (
              <div
                aria-label="Navegação rápida por miniaturas"
                className="shrink-0 flex h-[68px] w-full max-w-4xl items-center gap-2 overflow-x-auto overflow-y-hidden rounded-xl border border-border bg-sidebar/80 px-2.5"
              >
                {photos.map((item) => {
                  const isActive = item.id === photo.id;
                  const itemSelected = item.selectionState !== "UNSELECTED";
                  return (
                    <button
                      key={item.id}
                      ref={isActive ? activeThumbRef : undefined}
                      type="button"
                      onClick={() => onSelectPhotoById?.(item.id)}
                      aria-label={`Ver foto ${item.originalFilename}`}
                      aria-current={isActive ? "true" : undefined}
                      className={`relative h-12 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition-[border-color,opacity] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isActive
                          ? "border-accent opacity-100"
                          : "border-transparent opacity-55 hover:opacity-90"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.thumbUrl}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                      {itemSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-1 right-1 h-2.5 w-2.5 rounded-full border border-black/40 bg-accent"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Painel de Comentário por Foto */}
          <div className="shrink-0 border-t border-border bg-sidebar px-4 py-3.5 sm:px-6">
            {canEditSelection ? (
              <form
                onSubmit={handleCommentSubmit}
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
              >
                <div className="flex-1 space-y-1.5">
                  <Label
                    htmlFor="lightbox-comment-input"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground"
                  >
                    <MessageSquareText
                      className="h-4 w-4 text-accent-text"
                      aria-hidden="true"
                    />
                    Observação para tratamento desta foto (opcional)
                  </Label>
                  <Textarea
                    ref={commentRef}
                    id="lightbox-comment-input"
                    rows={2}
                    maxLength={400}
                    value={commentDraft}
                    onChange={(e) => {
                      setCommentDraft(e.target.value);
                      setCommentFeedback(null);
                      setCommentError(null);
                    }}
                    placeholder="Ex.: Deixar em P&B, remover objeto ao fundo ou suavizar pele..."
                    className="min-h-14 text-base"
                  />
                </div>
                <div className="flex flex-col items-start sm:items-end gap-1.5 shrink-0">
                  {commentFeedback && (
                    <span role="status" className="text-sm font-medium text-accent-text">
                      {commentFeedback}
                    </span>
                  )}
                  {commentError && (
                    <span role="alert" className="text-sm font-medium text-fg-danger-text">
                      {commentError}
                    </span>
                  )}
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={isSavingComment}
                    className="border-input text-foreground hover:bg-secondary"
                  >
                    {isSavingComment ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Salvando...
                      </>
                    ) : (
                      "Salvar observação"
                    )}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="text-sm text-muted-foreground">
                {photo.clientComment ? (
                  <p>
                    <strong className="text-foreground">Sua observação enviada:</strong>{" "}
                    {photo.clientComment}
                  </p>
                ) : (
                  <p>Seleção encerrada — edição de observações indisponível.</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
