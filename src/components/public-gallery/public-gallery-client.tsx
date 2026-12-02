"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Download,
  Heart,
  LayoutGrid,
  ListChecks,
  Loader2,
  MessageSquareText,
  Rows3,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import type { PhotoSelectionState } from "@prisma/client";
import type {
  SerializedPublicGallery,
  SerializedPublicPhoto,
} from "@/lib/public-gallery";
import { GALLERY_MODE_META } from "@/lib/gallery-constants";
import { calculateExtraPhotosOrder } from "@/services/pricing.service";
import { formatCurrencyBrl } from "@/lib/utils";
import { ExtraPhotosCheckoutDialog } from "@/components/public-gallery/extra-photos-checkout-dialog";
import { GalleryCompareDialog } from "@/components/public-gallery/gallery-compare-dialog";
import { GalleryLightboxDialog } from "@/components/public-gallery/gallery-lightbox";
import { GalleryPinGate } from "@/components/public-gallery/gallery-pin-gate";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

type GalleryFilter = "all" | "selected" | "unselected" | "extra" | "commented";
type GalleryViewMode = "masonry" | "grid";
type GalleryDensity = "comfortable" | "compact";

function recomputeClientPhotosOptimistically(
  photos: SerializedPublicPhoto[],
  includedLimit: number
): SerializedPublicPhoto[] {
  const selected = photos
    .filter((p) => p.selectionState !== "UNSELECTED")
    .sort((a, b) => {
      const ta = a.selectedAt ? Date.parse(a.selectedAt) : Number.MAX_SAFE_INTEGER;
      const tb = b.selectedAt ? Date.parse(b.selectedAt) : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });

  const stateById = new Map<string, PhotoSelectionState>();
  selected.forEach((p, idx) => {
    stateById.set(
      p.id,
      idx < includedLimit ? "SELECTED_INCLUDED" : "SELECTED_EXTRA"
    );
  });

  return photos.map((p) => ({
    ...p,
    selectionState: stateById.get(p.id) ?? "UNSELECTED",
  }));
}

function getJourneySteps(gallery: SerializedPublicGallery, extraCount: number) {
  const isProofing = gallery.mode === "PROOFING_FIRST";
  const status = gallery.status;

  let activeStep = 1;
  if (status === "PENDING_EXTRA_PAY") activeStep = 2;
  else if (status === "IN_POST_PRODUCTION") activeStep = 3;
  else if (status === "DELIVERED" || status === "ARCHIVED") {
    activeStep = gallery.contractSettled ? 4 : 3;
  } else if (status === "AWAITING_SELECTION" && extraCount > 0) {
    activeStep = 1;
  }

  return [
    {
      num: 1,
      label: "Seleção",
      done: activeStep > 1,
      current: activeStep === 1,
    },
    {
      num: 2,
      label: "Revisão",
      done: activeStep > 2,
      current: activeStep === 2,
    },
    {
      num: 3,
      label: isProofing ? "Edição" : "Liberação",
      done: activeStep > 3,
      current: activeStep === 3,
    },
    {
      num: 4,
      label: "Download",
      done: status === "DELIVERED" && gallery.contractSettled,
      current: activeStep === 4,
    },
  ];
}

export function PublicGalleryClient({
  gallery,
}: {
  gallery: SerializedPublicGallery;
}) {
  const router = useRouter();
  const [photos, setPhotos] = useState<SerializedPublicPhoto[]>(gallery.photos);
  useEffect(() => {
    setPhotos(gallery.photos);
  }, [gallery.photos]);

  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<GalleryViewMode>("masonry");
  const [density, setDensity] = useState<GalleryDensity>("comfortable");
  const [tiersExpanded, setTiersExpanded] = useState(false);

  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareDialogOpen, setCompareDialogOpen] = useState(false);

  const [reviewDrawerOpen, setReviewDrawerOpen] = useState(false);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [savingCommentId, setSavingCommentId] = useState<string | null>(null);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);

  const selectedPhotos = useMemo(
    () => photos.filter((p) => p.selectionState !== "UNSELECTED"),
    [photos]
  );

  const totalSelectedCount = selectedPhotos.length;
  const commentedCount = useMemo(
    () => photos.filter((p) => Boolean(p.clientComment?.trim())).length,
    [photos]
  );

  const summary = useMemo(
    () =>
      calculateExtraPhotosOrder(
        totalSelectedCount,
        gallery.includedPhotosLimit,
        gallery.baseExtraPhotoPrice,
        gallery.pricingTiers
      ),
    [
      totalSelectedCount,
      gallery.includedPhotosLimit,
      gallery.baseExtraPhotoPrice,
      gallery.pricingTiers,
    ]
  );

  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return photos.filter((p) => {
      if (q && !p.originalFilename.toLowerCase().includes(q)) {
        return false;
      }
      switch (filter) {
        case "selected":
          return p.selectionState !== "UNSELECTED";
        case "unselected":
          return p.selectionState === "UNSELECTED";
        case "extra":
          return p.selectionState === "SELECTED_EXTRA";
        case "commented":
          return Boolean(p.clientComment?.trim());
        default:
          return true;
      }
    });
  }, [photos, filter, searchQuery]);

  const activeLightboxIndex = useMemo(() => {
    if (!lightboxPhotoId) return -1;
    return filteredPhotos.findIndex((p) => p.id === lightboxPhotoId);
  }, [filteredPhotos, lightboxPhotoId]);

  const activeLightboxPhoto =
    activeLightboxIndex >= 0
      ? (filteredPhotos[activeLightboxIndex] ?? null)
      : null;

  const selectedFilenames = useMemo(
    () => selectedPhotos.map((p) => p.originalFilename),
    [selectedPhotos]
  );

  const unlockedCount = useMemo(
    () => photos.filter((p) => p.isUnlockedForDownload).length,
    [photos]
  );

  const compareLeftPhoto = useMemo(
    () => photos.find((p) => p.id === compareIds[0]) ?? null,
    [photos, compareIds]
  );
  const compareRightPhoto = useMemo(
    () => photos.find((p) => p.id === compareIds[1]) ?? null,
    [photos, compareIds]
  );

  if (gallery.requiresPin && !gallery.isPinAuthorized) {
    return (
      <GalleryPinGate
        publicToken={gallery.publicToken}
        galleryTitle={gallery.title}
        studioDisplayName={gallery.studioDisplayName}
        clientName={gallery.clientName}
      />
    );
  }

  const canEditSelection =
    gallery.status === "AWAITING_SELECTION" && !gallery.isSelectionExpired;
  const showBottomSelectionBar =
    canEditSelection || gallery.status === "PENDING_EXTRA_PAY";

  async function handleToggleSelect(photoId: string, nextSelected: boolean) {
    if (!canEditSelection) return;
    setErrorBanner(null);

    const snapshot = photos;
    const nowIso = new Date().toISOString();
    const optimistic = recomputeClientPhotosOptimistically(
      photos.map((p) =>
        p.id === photoId
          ? {
              ...p,
              selectionState: nextSelected ? "SELECTED_INCLUDED" : "UNSELECTED",
              selectedAt: nextSelected ? (p.selectedAt ?? nowIso) : null,
            }
          : p
      ),
      gallery.includedPhotosLimit
    );
    setPhotos(optimistic);

    try {
      const res = await fetch(`/api/g/${gallery.publicToken}/selection`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId, selected: nextSelected }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPhotos(snapshot);
        setErrorBanner(data?.error || "Não foi possível salvar a seleção.");
        return;
      }

      if (Array.isArray(data.photoStates)) {
        const map = new Map<
          string,
          {
            selectionState: PhotoSelectionState;
            clientComment: string | null;
            selectedAt: string | null;
            isUnlockedForDownload: boolean;
          }
        >(
          data.photoStates.map(
            (st: {
              id: string;
              selectionState: PhotoSelectionState;
              clientComment: string | null;
              selectedAt: string | null;
              isUnlockedForDownload: boolean;
            }) => [st.id, st]
          )
        );
        setPhotos((prev) =>
          prev.map((p) => {
            const serverState = map.get(p.id);
            return serverState ? { ...p, ...serverState } : p;
          })
        );
      }
    } catch {
      setPhotos(snapshot);
      setErrorBanner("Erro de conexão ao atualizar seleção.");
    }
  }

  async function handleChooseWinner(winnerId: string, loserId: string) {
    if (!canEditSelection) return;
    const winner = photos.find((p) => p.id === winnerId);
    const loser = photos.find((p) => p.id === loserId);
    if (winner && winner.selectionState === "UNSELECTED") {
      await handleToggleSelect(winnerId, true);
    }
    if (loser && loser.selectionState !== "UNSELECTED") {
      await handleToggleSelect(loserId, false);
    }
  }

  function handleToggleCompareCandidate(photoId: string) {
    setCompareIds((prev) => {
      if (prev.includes(photoId)) {
        return prev.filter((id) => id !== photoId);
      }
      if (prev.length >= 2) {
        const next = [prev[1]!, photoId];
        setCompareDialogOpen(true);
        return next;
      }
      const next = [...prev, photoId];
      if (next.length === 2) {
        setCompareDialogOpen(true);
      }
      return next;
    });
  }

  async function handleSaveComment(
    photoId: string,
    comment: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!canEditSelection) {
      return {
        ok: false,
        error: gallery.isSelectionExpired
          ? "O prazo de seleção desta galeria expirou."
          : "Esta galeria não aceita mais alterações na seleção.",
      };
    }
    setErrorBanner(null);
    setSavingCommentId(photoId);

    try {
      const res = await fetch(`/api/g/${gallery.publicToken}/selection`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId, comment }),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          error: data?.error || "Não foi possível salvar o comentário.",
        };
      }

      const trimmed = comment.trim() || null;
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...p, clientComment: trimmed } : p))
      );
      return { ok: true };
    } catch {
      return { ok: false, error: "Falha ao enviar comentário da foto." };
    } finally {
      setSavingCommentId(null);
    }
  }

  async function handleDownloadOriginal(photoId: string) {
    const target = photos.find((p) => p.id === photoId);
    setErrorBanner(null);
    setDownloadingPhotoId(photoId);
    try {
      const res = await fetch(
        `/api/g/${gallery.publicToken}/photos/${photoId}/download`
      );
      const data = await res.json();
      if (!res.ok || !data?.downloadUrl) {
        setErrorBanner(
          data?.error || "Download bloqueado ou temporariamente indisponível."
        );
        return;
      }

      const link = document.createElement("a");
      link.href = data.downloadUrl;
      link.download = target?.originalFilename || "foto-enquadra.jpg";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setErrorBanner("Não foi possível gerar o link seguro de download.");
    } finally {
      setDownloadingPhotoId(null);
    }
  }

  async function handleDownloadAllZip() {
    setErrorBanner(null);
    setIsDownloadingZip(true);
    try {
      const prepRes = await fetch(`/api/g/${gallery.publicToken}/download-zip`, {
        method: "POST",
        cache: "no-store",
      });
      if (!prepRes.ok) {
        const prepErr = await prepRes.json().catch(() => null);
        setErrorBanner(
          prepErr?.error || "Não foi possível preparar o pacote ZIP das fotos."
        );
        return;
      }

      const res = await fetch(`/api/g/${gallery.publicToken}/download-zip`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        setErrorBanner(
          errData?.error || "Não foi possível gerar o pacote ZIP das fotos."
        );
        return;
      }

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${gallery.title.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "galeria-enquadra"}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setErrorBanner("Falha de conexão ao compactar o álbum em ZIP.");
    } finally {
      setIsDownloadingZip(false);
    }
  }

  const modeMeta = GALLERY_MODE_META[gallery.mode];
  const sortedTiers = [...gallery.pricingTiers].sort(
    (a, b) => a.minExtraCount - b.minExtraCount
  );
  const journeySteps = getJourneySteps(gallery, summary.extraCount);
  const franchisePercent =
    gallery.includedPhotosLimit > 0
      ? Math.min(
          100,
          Math.round((summary.includedCount / gallery.includedPhotosLimit) * 100)
        )
      : 0;

  const renderPhotoCard = (
    photo: SerializedPublicPhoto,
    globalIndex: number,
    isMasonry: boolean
  ) => {
    const isSelected = photo.selectionState !== "UNSELECTED";
    const canDownloadThis =
      gallery.contractSettled && photo.isUnlockedForDownload;
    const compareIdx = compareIds.indexOf(photo.id);
    const ratioStyle =
      isMasonry && photo.width && photo.height
        ? { aspectRatio: `${photo.width} / ${photo.height}` }
        : undefined;

    return (
      <article
        key={photo.id}
        className={`gallery-photo-card group rounded-[20px] border bg-card overflow-hidden flex flex-col shadow-[var(--fg-shadow-card)] transition-[border-color,box-shadow] ${
          isMasonry ? "break-inside-avoid mb-4" : ""
        } ${
          photo.selectionState === "SELECTED_INCLUDED"
            ? "border-primary ring-[2px] ring-primary dark:border-foreground dark:ring-foreground"
            : photo.selectionState === "SELECTED_EXTRA"
              ? "border-fg-success-text ring-[2px] ring-fg-success-text"
              : "border-border"
        }`}
      >
        <div
          className={`relative bg-secondary/40 overflow-hidden ${
            isMasonry ? "w-full" : "aspect-[4/3]"
          }`}
          style={ratioStyle}
        >
          <button
            type="button"
            onClick={() =>
              compareMode
                ? handleToggleCompareCandidate(photo.id)
                : setLightboxPhotoId(photo.id)
            }
            aria-label={
              compareMode
                ? `Comparar foto ${photo.originalFilename}`
                : `Ampliar foto ${photo.originalFilename}`
            }
            className="block h-full w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.thumbUrl}
              alt={photo.originalFilename}
              width={photo.width ?? 500}
              height={photo.height ?? 375}
              fetchPriority={globalIndex < 3 ? "high" : undefined}
              loading={globalIndex < 3 ? undefined : "lazy"}
              draggable={false}
              onContextMenu={(e) => {
                if (!canDownloadThis) e.preventDefault();
              }}
              className="h-full w-full select-none object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
            {!compareMode && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center justify-center rounded-full bg-fg-darkroom/85 p-2 text-fg-cream opacity-0 transition-opacity group-hover:opacity-100"
              >
                <ZoomIn className="h-4 w-4" />
              </span>
            )}
          </button>

          {/* Badges de estado minimalistas */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
            {photo.selectionState === "SELECTED_INCLUDED" && (
              <Badge variant="default" className="shadow-xs">
                Inclusa
              </Badge>
            )}
            {photo.selectionState === "SELECTED_EXTRA" && (
              <Badge variant="success" className="shadow-xs">
                + Extra
              </Badge>
            )}
            {canDownloadThis && (
              <Badge variant="secondary" className="shadow-xs">
                Liberada
              </Badge>
            )}
            {compareIdx >= 0 && (
              <Badge variant="accent" className="shadow-xs">
                {compareIdx === 0 ? "Comparar A" : "Comparar B"}
              </Badge>
            )}
          </div>
        </div>

        <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p
                className="font-mono text-sm font-semibold text-foreground truncate"
                title={photo.originalFilename}
              >
                {photo.originalFilename}
              </p>
              {photo.clientComment && (
                <p className="mt-1 inline-flex items-start gap-1.5 text-sm text-muted-foreground line-clamp-2">
                  <MessageSquareText
                    className="h-4 w-4 shrink-0 mt-0.5 text-foreground"
                    aria-hidden="true"
                  />
                  <span>{photo.clientComment}</span>
                </p>
              )}
            </div>

            {canEditSelection && !compareMode && (
              <Button
                type="button"
                variant={isSelected ? "accent" : "outline"}
                size="sm"
                aria-pressed={isSelected}
                aria-label={
                  isSelected
                    ? `Remover seleção da foto ${photo.originalFilename}`
                    : `Selecionar foto ${photo.originalFilename}`
                }
                onClick={() => handleToggleSelect(photo.id, !isSelected)}
                className="shrink-0"
              >
                <Heart
                  className={`h-4 w-4 ${isSelected ? "fill-current" : ""}`}
                  aria-hidden="true"
                />
                <span className="sr-only sm:not-sr-only">
                  {isSelected ? "Selecionada" : "Selecionar"}
                </span>
              </Button>
            )}

            {compareMode && (
              <Button
                type="button"
                variant={compareIdx >= 0 ? "accent" : "outline"}
                size="sm"
                aria-pressed={compareIdx >= 0}
                onClick={() => handleToggleCompareCandidate(photo.id)}
                className="shrink-0"
              >
                <Columns2 className="h-4 w-4" aria-hidden="true" />
                <span>{compareIdx >= 0 ? (compareIdx === 0 ? "A" : "B") : "Comparar"}</span>
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setLightboxPhotoId(photo.id)}
            >
              <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              {canEditSelection
                ? photo.clientComment
                  ? "Editar obs."
                  : "Ampliar / Obs."
                : "Ampliar prova"}
            </Button>

            {canDownloadThis && (
              <Button
                type="button"
                variant="accent"
                size="sm"
                disabled={downloadingPhotoId === photo.id}
                onClick={() => handleDownloadOriginal(photo.id)}
              >
                {downloadingPhotoId === photo.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                Baixar
              </Button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div
      className={`gallery-client-shell space-y-6 ${showBottomSelectionBar ? "pb-44 sm:pb-36" : "pb-10"}`}
    >
      {/* 1. Hero Editorial Imersivo (com Capa Full-Bleed ou Cabeçalho Limpo) */}
      <section className="space-y-5">
        {gallery.coverBannerUrl ? (
          <div className="fg-darkroom-surface relative overflow-hidden rounded-[24px] border border-border bg-fg-darkroom min-h-[270px] sm:min-h-[340px] flex flex-col justify-end">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={gallery.coverBannerUrl}
              alt={`Capa editorial da galeria ${gallery.title}`}
              fetchPriority="high"
              loading="eager"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/20"
            />

            <div className="relative z-10 p-6 sm:p-9 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-2.5 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full border border-white/25 bg-black/55 px-3 py-1 text-sm font-medium text-fg-cream backdrop-blur-sm">
                    {modeMeta.code}
                  </span>
                  {gallery.selectionDeadline && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/55 px-3 py-1 text-sm font-medium text-fg-cream backdrop-blur-sm">
                      <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {gallery.isSelectionExpired ? "Prazo encerrado em: " : "Prazo: "}
                      {new Date(gallery.selectionDeadline).toLocaleDateString("pt-BR")}
                    </span>
                  )}
                </div>

                <h1 className="font-serif text-3xl sm:text-5xl font-medium tracking-tight text-white">
                  {gallery.title}
                </h1>
                <p className="text-base text-fg-cream-subtle max-w-xl">
                  Olá, <strong className="text-white">{gallery.clientName}</strong> ·{" "}
                  {gallery.mode === "PROOFING_FIRST"
                    ? "Escolha suas favoritas para editarmos com exclusividade."
                    : "Escolha suas fotos favoritas para liberar o download imediato."}
                </p>
                {gallery.welcomeMessage && (
                  <blockquote className="mt-2 border-l-2 border-white/60 pl-4 text-base text-fg-cream/90 italic">
                    {gallery.welcomeMessage}
                  </blockquote>
                )}
              </div>

              {photos.length > 0 && (
                <Button asChild variant="accent" className="shrink-0 self-start sm:self-end">
                  <a href="#galeria-toolbar">
                    Explorar fotos ({photos.length})
                  </a>
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="gallery-intro border-b border-border pb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2 max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                {gallery.studioDisplayName}
              </p>
              <h1 className="font-serif text-3xl sm:text-5xl font-medium tracking-tight text-foreground">
                {gallery.title}
              </h1>
              <p className="text-base text-muted-foreground">
                Olá, <strong className="text-foreground">{gallery.clientName}</strong> ·{" "}
                {gallery.mode === "PROOFING_FIRST"
                  ? "Escolha suas favoritas para editarmos especialmente para você."
                  : "Escolha suas fotos favoritas para liberar o download em alta."}
              </p>
              {gallery.welcomeMessage && (
                <blockquote className="mt-2 border-l-2 border-primary pl-4 text-base text-foreground/90 italic">
                  {gallery.welcomeMessage}
                </blockquote>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{modeMeta.code}</Badge>
              {gallery.selectionDeadline && (
                <Badge
                  variant={gallery.isSelectionExpired ? "destructive" : "secondary"}
                  className="gap-1.5"
                >
                  <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {gallery.isSelectionExpired ? "Encerrado em: " : "Prazo: "}
                  {new Date(gallery.selectionDeadline).toLocaleDateString("pt-BR")}
                </Badge>
              )}
            </div>
          </div>
        )}

        {/* 2. Trilha Visual de Jornada em 4 Etapas */}
        <nav
          aria-label="Etapas da entrega da galeria"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {journeySteps.map((step) => (
            <div
              key={step.num}
              aria-current={step.current ? "step" : undefined}
              className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 text-sm transition-colors ${
                step.current
                  ? "border-primary bg-card font-semibold text-foreground shadow-xs"
                  : step.done
                    ? "border-border bg-secondary/45 text-foreground"
                    : "border-border/70 bg-card/60 text-muted-foreground"
              }`}
            >
              <span
                aria-hidden="true"
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                  step.done
                    ? "bg-primary text-primary-foreground"
                    : step.current
                      ? "border-2 border-primary text-foreground"
                      : "bg-secondary text-muted-foreground"
                }`}
              >
                {step.done ? <Check className="h-4 w-4" /> : step.num}
              </span>
              <span className="truncate">{step.label}</span>
            </div>
          ))}
        </nav>

        {gallery.status === "AWAITING_SELECTION" && gallery.isSelectionExpired && (
          <Alert variant="warning">
            <CalendarClock aria-hidden="true" />
            <AlertDescription>
              O prazo limite para seleção desta galeria encerrou em{" "}
              <strong>
                {new Date(gallery.selectionDeadline!).toLocaleDateString("pt-BR")}
              </strong>
              . Caso precise concluir ou ajustar suas escolhas, entre em contato
              com o estúdio {gallery.studioDisplayName}.
            </AlertDescription>
          </Alert>
        )}

        {/* 3. Régua Compacta de Franquia & Descontos Progressivos */}
        <div className="rounded-[20px] border border-border bg-card px-4 py-3.5 shadow-[var(--fg-shadow-card)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Franquia:{" "}
                <strong className="text-foreground fg-tabular">
                  {summary.includedCount} / {gallery.includedPhotosLimit} inclusa(s)
                </strong>
              </span>
              <span className="text-muted-foreground">·</span>
              <span>
                Foto extra base:{" "}
                <strong className="text-foreground fg-tabular">
                  {formatCurrencyBrl(gallery.baseExtraPhotoPrice)}/un
                </strong>
              </span>
            </div>

            {sortedTiers.length > 0 && (
              <button
                type="button"
                aria-expanded={tiersExpanded}
                onClick={() => setTiersExpanded((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <span>Descontos por volume ({sortedTiers.length})</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${tiersExpanded ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>

          <Progress
            value={franchisePercent}
            aria-label="Progresso da franquia inclusa"
          />

          {tiersExpanded && sortedTiers.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-2.5">
              {sortedTiers.map((tier) => (
                <Badge key={tier.id} variant="outline">
                  {tier.maxExtraCount !== null
                    ? `${tier.minExtraCount}–${tier.maxExtraCount} extras`
                    : `${tier.minExtraCount}+ extras`}
                  : {formatCurrencyBrl(tier.pricePerPhoto)}/un
                </Badge>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Banners por Estado da Galeria */}
      {gallery.status === "DRAFT" && (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-serif text-2xl">
              <Camera className="h-5 w-5 text-accent-text" aria-hidden="true" />
              Galeria em preparação
            </CardTitle>
            <CardDescription className="text-base">
              O estúdio ainda está subindo as fotografias deste ensaio. Em breve você
              receberá a confirmação para iniciar a seleção.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {gallery.status === "PENDING_EXTRA_PAY" && (
        <Card className="border-fg-warning-border bg-fg-warning-bg/70 text-fg-warning-text">
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="font-serif text-2xl text-foreground">
                  Aguardando Pagamento das Fotos Extras
                </CardTitle>
                <CardDescription className="text-base text-foreground/85">
                  Você escolheu {gallery.totalSelectedCount} fotos ({gallery.extraSelectedCount}{" "}
                  extra(s) por {formatCurrencyBrl(gallery.extraPhotosTotalAmount)}). Conclua o
                  pagamento para enviar ao estúdio.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="accent"
                onClick={() => setCheckoutOpen(true)}
              >
                Pagar Fotos Extras Agora
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

      {gallery.status === "IN_POST_PRODUCTION" && (
        <Card className="border-fg-success-border bg-fg-success-bg/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-serif text-2xl">
              <CheckCircle2
                className="h-6 w-6 text-fg-success-text"
                aria-hidden="true"
              />
              Seleção Enviada para Tratamento (Modo A)
            </CardTitle>
            <CardDescription className="text-base text-foreground/85">
              O estúdio {gallery.studioDisplayName} já recebeu a lista com suas{" "}
              <strong>{totalSelectedCount} foto(s)</strong> escolhida(s) e observações para
              edição final. Assim que ficarem prontas, o download em alta resolução será
              liberado por este link.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {gallery.status === "DELIVERED" && (
        <Card
          className={
            gallery.contractSettled
              ? "border-fg-success-border bg-fg-success-bg/70"
              : "border-fg-warning-border bg-fg-warning-bg/70"
          }
        >
          <CardHeader>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <CardTitle className="flex items-center gap-2 font-serif text-2xl">
                  {gallery.contractSettled ? (
                    <>
                      <Download
                        className="h-6 w-6 text-fg-success-text"
                        aria-hidden="true"
                      />
                      Fotos Liberadas para Download ({unlockedCount})
                    </>
                  ) : (
                    <>
                      <ShieldAlert
                        className="h-6 w-6 text-fg-warning-text"
                        aria-hidden="true"
                      />
                      Download Aguardando Quitação do Contrato
                    </>
                  )}
                </CardTitle>
                <CardDescription className="text-base text-foreground/85">
                  {gallery.contractSettled ? (
                    <span>
                      Baixe foto por foto em alta resolução ou faça o download de
                      todo o álbum selecionado em um único arquivo .ZIP.
                      {gallery.highResExpiresAt
                        ? ` Arquivos em alta resolução disponíveis até ${new Date(
                            gallery.highResExpiresAt
                          ).toLocaleDateString("pt-BR", {
                            timeZone: "UTC",
                          })}. Depois dessa data, este link continua ativo para rever e compartilhar seu álbum em WebP.`
                        : ""}
                    </span>
                  ) : (
                    gallery.contractBlockingReason ||
                    "Existem parcelas em aberto no contrato vinculado. O download em alta resolução será liberado assim que o contrato estiver quitado."
                  )}
                </CardDescription>
              </div>
              {gallery.contractSettled && unlockedCount > 0 && (
                <Button
                  type="button"
                  variant="accent"
                  disabled={isDownloadingZip}
                  onClick={() => void handleDownloadAllZip()}
                  className="shrink-0 min-h-11"
                >
                  {isDownloadingZip ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Compactando .ZIP...
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" aria-hidden="true" />
                      Baixar todas em .ZIP ({unlockedCount})
                    </>
                  )}
                </Button>
              )}
            </div>
          </CardHeader>
        </Card>
      )}

      {gallery.status === "ARCHIVED" && (
        <Card className="border-border bg-secondary/35">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-serif text-2xl">
              <Camera className="h-5 w-5 text-accent-text" aria-hidden="true" />
              Álbum Online Permanente
            </CardTitle>
            <CardDescription className="text-base text-foreground/85">
              A janela de download em alta resolução foi concluída pelo estúdio{" "}
              {gallery.studioDisplayName}. Suas fotos continuam no ar neste
              mesmo link em qualidade WebP para rever e compartilhar sempre que
              quiser.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {errorBanner && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{errorBanner}</AlertDescription>
        </Alert>
      )}

      {/* 4. Toolbar Completa: Busca, Filtros, Masonry/Grade, Densidade & Comparação */}
      {gallery.status !== "DRAFT" && photos.length > 0 && (
        <section
          id="galeria-toolbar"
          aria-label="Controles de visualização e filtro das fotos"
          className="space-y-3 rounded-[20px] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--fg-shadow-card)]"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Busca por número/arquivo */}
            <div className="relative w-full lg:max-w-xs">
              <Label htmlFor="gallery-photo-search" className="sr-only">
                Buscar foto por código ou nome do arquivo
              </Label>
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="gallery-photo-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por código (ex.: 0452)..."
                className="pl-10 pr-10"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Limpar busca"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Controles de Visualização e Comparação */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Formato de exibição"
                className="inline-flex items-center rounded-full border border-border bg-background p-1"
              >
                <button
                  type="button"
                  onClick={() => setViewMode("masonry")}
                  aria-pressed={viewMode === "masonry"}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    viewMode === "masonry"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Rows3 className="h-4 w-4" aria-hidden="true" />
                  Masonry
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  aria-pressed={viewMode === "grid"}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    viewMode === "grid"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                  Grade
                </button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={density === "compact"}
                onClick={() =>
                  setDensity((d) =>
                    d === "comfortable" ? "compact" : "comfortable"
                  )
                }
              >
                {density === "compact" ? "Visão Ampla" : "Visão Compacta"}
              </Button>

              <Button
                type="button"
                variant={compareMode ? "accent" : "outline"}
                size="sm"
                aria-pressed={compareMode}
                onClick={() => {
                  setCompareMode((prev) => {
                    if (prev) setCompareIds([]);
                    return !prev;
                  });
                }}
              >
                <Columns2 className="h-4 w-4" aria-hidden="true" />
                {compareMode
                  ? `Comparar (${compareIds.length}/2)`
                  : "Comparar"}
              </Button>
            </div>
          </div>

          {/* Filtros Rápidos */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: "all", label: `Todas (${photos.length})` },
                  { id: "selected", label: `Selecionadas (${totalSelectedCount})` },
                  {
                    id: "unselected",
                    label: `Restantes (${photos.length - totalSelectedCount})`,
                  },
                  ...(summary.extraCount > 0
                    ? [{ id: "extra" as const, label: `Extras (${summary.extraCount})` }]
                    : []),
                  {
                    id: "commented",
                    label: `Com obs. (${commentedCount})`,
                  },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  variant={filter === tab.id ? "accent" : "outline"}
                  size="sm"
                  onClick={() => setFilter(tab.id)}
                >
                  {tab.label}
                </Button>
              ))}
            </div>

            {compareMode && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  Toque em 2 fotos para comparar lado a lado.
                </span>
                {compareIds.length === 2 && (
                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    onClick={() => setCompareDialogOpen(true)}
                  >
                    Abrir comparação (2)
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5. Grade / Masonry Sem Cortes */}
      {gallery.status !== "DRAFT" && (
        <>
          {filteredPhotos.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-12 text-center space-y-3">
                <p className="text-base text-muted-foreground">
                  Nenhuma foto corresponde a este filtro ou busca no momento.
                </p>
                {(filter !== "all" || searchQuery) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setFilter("all");
                      setSearchQuery("");
                    }}
                  >
                    Limpar filtros
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : viewMode === "masonry" ? (
            <div
              className={
                density === "compact"
                  ? "columns-2 sm:columns-3 lg:columns-4 gap-3 sm:gap-4"
                  : "columns-1 sm:columns-2 lg:columns-3 gap-4"
              }
            >
              {filteredPhotos.map((photo, index) =>
                renderPhotoCard(photo, index, true)
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {Array.from(
                { length: Math.ceil(filteredPhotos.length / 16) },
                (_, chunkIdx) => {
                  const chunkPhotos = filteredPhotos.slice(
                    chunkIdx * 16,
                    (chunkIdx + 1) * 16
                  );
                  return (
                    <div
                      key={chunkIdx}
                      className={`gallery-photo-grid-chunk grid ${
                        density === "compact"
                          ? "gap-3 sm:gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
                          : "gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
                      }`}
                    >
                      {chunkPhotos.map((photo, indexInChunk) =>
                        renderPhotoCard(photo, chunkIdx * 16 + indexInChunk, false)
                      )}
                    </div>
                  );
                }
              )}
            </div>
          )}
        </>
      )}

      {/* 6. Dock Flutuante Inferior Monocromático + Revisão Rápida */}
      {showBottomSelectionBar && (
        <aside
          aria-label="Resumo da seleção de fotos"
          className="gallery-bottom-bar fixed inset-x-0 bottom-0 border-t border-fg-pine-border bg-fg-darkroom/95 text-fg-cream backdrop-blur-md shadow-[var(--fg-shadow-float)] pt-2.5 sm:pt-3.5"
        >
          <div className="mx-auto max-w-6xl flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5 min-w-0 flex-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base">
                <span className="font-semibold text-fg-cream fg-tabular">
                  {summary.includedCount} / {gallery.includedPhotosLimit} inclusa(s)
                </span>

                {summary.extraCount > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-white/25 bg-white/12 px-3 py-0.5 text-sm font-semibold text-white fg-tabular">
                    +{summary.extraCount} extra(s) ·{" "}
                    {formatCurrencyBrl(summary.appliedUnitPrice)}/un ={" "}
                    {formatCurrencyBrl(summary.extraTotalAmount)}
                  </span>
                ) : (
                  <span className="text-sm text-fg-cream-muted fg-tabular">
                    {Math.max(0, gallery.includedPhotosLimit - totalSelectedCount)} foto(s)
                    restante(s)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="w-full max-w-xs">
                  <Progress
                    value={franchisePercent}
                    className="h-1.5 bg-white/20"
                    aria-label="Percentual da franquia selecionada"
                  />
                </div>
                {summary.nextTierHint && (
                  <p className="hidden md:inline-flex items-center gap-1.5 text-sm font-medium text-fg-cream-subtle truncate">
                    <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{summary.nextTierHint}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {totalSelectedCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReviewDrawerOpen(true)}
                  className="border-white/25 text-fg-cream hover:bg-white/10"
                >
                  <ListChecks className="h-4 w-4" aria-hidden="true" />
                  Revisar ({totalSelectedCount})
                </Button>
              )}

              <Button
                type="button"
                variant="accent"
                disabled={
                  gallery.status === "AWAITING_SELECTION" &&
                  totalSelectedCount === 0
                }
                onClick={() => setCheckoutOpen(true)}
                className="flex-1 sm:flex-initial"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {gallery.status === "PENDING_EXTRA_PAY"
                  ? `Pagar Extras (${formatCurrencyBrl(summary.extraTotalAmount)})`
                  : summary.extraCount > 0
                    ? `Finalizar (${formatCurrencyBrl(summary.extraTotalAmount)})`
                    : "Finalizar Seleção"}
              </Button>
            </div>
          </div>
        </aside>
      )}

      {/* Drawer de Revisão Rápida das Selecionadas */}
      <Sheet open={reviewDrawerOpen} onOpenChange={setReviewDrawerOpen}>
        <SheetContent side="right" className="flex flex-col p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-6 py-5 text-left">
            <SheetTitle className="font-serif text-2xl font-medium">
              Fotos Selecionadas ({totalSelectedCount})
            </SheetTitle>
            <SheetDescription>
              {summary.extraCount > 0
                ? `${summary.includedCount} inclusas + ${summary.extraCount} extra(s) (${formatCurrencyBrl(summary.extraTotalAmount)}).`
                : `${summary.includedCount} de ${gallery.includedPhotosLimit} foto(s) inclusa(s) no pacote.`}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {selectedPhotos.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-2xl border border-border bg-card p-2.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setReviewDrawerOpen(false);
                    setFilter("all");
                    setSearchQuery("");
                    setLightboxPhotoId(item.id);
                  }}
                  aria-label={`Ampliar ${item.originalFilename}`}
                  className="h-14 w-16 shrink-0 overflow-hidden rounded-xl border border-border bg-secondary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.thumbUrl}
                    alt={item.originalFilename}
                    className="h-full w-full object-cover"
                  />
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="font-mono text-sm font-semibold text-foreground truncate">
                      {item.originalFilename}
                    </p>
                    <Badge
                      variant={
                        item.selectionState === "SELECTED_EXTRA"
                          ? "success"
                          : "default"
                      }
                    >
                      {item.selectionState === "SELECTED_EXTRA"
                        ? "Extra"
                        : "Inclusa"}
                    </Badge>
                  </div>
                  {item.clientComment && (
                    <p className="text-sm text-muted-foreground truncate">
                      {item.clientComment}
                    </p>
                  )}
                </div>

                {canEditSelection && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remover ${item.originalFilename} da seleção`}
                    onClick={() => handleToggleSelect(item.id, false)}
                    className="text-muted-foreground hover:text-destructive shrink-0"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-border p-4 bg-card flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReviewDrawerOpen(false)}
              className="flex-1"
            >
              Continuar escolhendo
            </Button>
            {showBottomSelectionBar && (
              <Button
                type="button"
                variant="accent"
                disabled={
                  gallery.status === "AWAITING_SELECTION" &&
                  totalSelectedCount === 0
                }
                onClick={() => {
                  setReviewDrawerOpen(false);
                  setCheckoutOpen(true);
                }}
                className="flex-1"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Finalizar
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Comparador Lado a Lado */}
      <GalleryCompareDialog
        leftPhoto={compareDialogOpen ? compareLeftPhoto : null}
        rightPhoto={compareDialogOpen ? compareRightPhoto : null}
        canEditSelection={canEditSelection}
        onClose={() => setCompareDialogOpen(false)}
        onToggleSelect={handleToggleSelect}
        onChooseWinner={handleChooseWinner}
      />

      {/* Lightbox Darkroom com Filmstrip */}
      <GalleryLightboxDialog
        photo={activeLightboxPhoto}
        photos={filteredPhotos}
        currentIndex={activeLightboxIndex}
        totalCount={filteredPhotos.length}
        canEditSelection={canEditSelection}
        canDownload={gallery.contractSettled}
        isSavingComment={savingCommentId === activeLightboxPhoto?.id}
        isDownloading={downloadingPhotoId === activeLightboxPhoto?.id}
        onClose={() => setLightboxPhotoId(null)}
        onNavigate={(dir) => {
          const nextIdx = activeLightboxIndex + dir;
          const next = filteredPhotos[nextIdx];
          if (next) setLightboxPhotoId(next.id);
        }}
        onSelectPhotoById={(photoId) => setLightboxPhotoId(photoId)}
        onToggleSelect={handleToggleSelect}
        onSaveComment={handleSaveComment}
        onDownload={handleDownloadOriginal}
      />

      {/* Checkout / Finalização <dialog> */}
      <ExtraPhotosCheckoutDialog
        open={checkoutOpen}
        mode={gallery.mode}
        galleryToken={gallery.publicToken}
        totalSelectedCount={totalSelectedCount}
        includedPhotosLimit={gallery.includedPhotosLimit}
        extraCount={summary.extraCount}
        appliedUnitPrice={summary.appliedUnitPrice}
        extraTotalAmount={summary.extraTotalAmount}
        nextTierHint={summary.nextTierHint}
        selectedFilenames={selectedFilenames}
        existingOrder={gallery.activeOrder}
        onClose={() => setCheckoutOpen(false)}
        onCompleted={() => router.refresh()}
      />
    </div>
  );
}
