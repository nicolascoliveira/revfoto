"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Grid2x2,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { cn } from "@/lib/utils";
import type { WatermarkPatternMode } from "@/services/image-processing.service";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const PATTERN_OPTIONS: Array<{
  mode: WatermarkPatternMode;
  title: string;
  description: string;
  requiresCustomPng?: boolean;
}> = [
  {
    mode: "PLATFORM_TILED",
    title: "Padrão Oficial Enquadra (Repetida)",
    description:
      "Mosaico diagonal com emblema Enquadra e nome do estúdio cobrindo 100% da foto e das miniaturas.",
  },
  {
    mode: "STUDIO_TILED",
    title: "Logo do Estúdio Repetida",
    description:
      "Repete o seu PNG personalizado em malha diagonal por toda a imagem (usa padrão Enquadra se não houver PNG).",
  },
  {
    mode: "HYBRID_CENTER_PLUS_TILED",
    title: "Híbrida (Central + Malha Enquadra)",
    description:
      "Destaca sua logo PNG no centro e protege as bordas com malha diagonal discreta do Enquadra.",
  },
];

function normalizePattern(raw: string | null | undefined): WatermarkPatternMode {
  if (
    raw === "PLATFORM_TILED" ||
    raw === "STUDIO_TILED" ||
    raw === "HYBRID_CENTER_PLUS_TILED"
  ) {
    return raw;
  }
  return "PLATFORM_TILED";
}

export function WatermarkSettingsPanel({
  initialWatermarkUrl,
  initialOpacity,
  initialPatternMode = "PLATFORM_TILED",
  initialScale = 100,
  studioLabel,
  galleryId,
  galleryPhotosCount = 0,
  onUpdated,
}: {
  initialWatermarkUrl: string | null;
  initialOpacity: number;
  initialPatternMode?: string;
  initialScale?: number;
  studioLabel: string;
  galleryId?: string;
  galleryPhotosCount?: number;
  onUpdated?: (next: {
    watermarkImageUrl: string | null;
    watermarkOpacity: number;
    watermarkPatternMode: WatermarkPatternMode;
    watermarkScale: number;
  }) => void;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [watermarkUrl, setWatermarkUrl] = useState<string | null>(
    initialWatermarkUrl
  );
  const [opacity, setOpacity] = useState<number>(initialOpacity || 40);
  const [patternMode, setPatternMode] = useState<WatermarkPatternMode>(() =>
    normalizePattern(initialPatternMode)
  );
  const [scale, setScale] = useState<number>(
    Number.isFinite(initialScale) ? Math.min(150, Math.max(60, initialScale)) : 100
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isReapplying, setIsReapplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setIsSaving(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("opacity", String(opacity));
      formData.append("patternMode", patternMode);
      formData.append("scale", String(scale));

      const res = await fetchWithSessionGuard(
        "/api/photographer/watermark",
        {
          method: "POST",
          body: formData,
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          data?.error || "Não foi possível salvar a imagem de marca d'água."
        );
        return;
      }

      const nextMode = normalizePattern(data.watermarkPatternMode ?? patternMode);
      const nextScale = Number(data.watermarkScale ?? scale);
      setWatermarkUrl(data.watermarkImageUrl);
      setOpacity(data.watermarkOpacity);
      setPatternMode(nextMode);
      setScale(nextScale);
      setStatusMsg(
        `Marca d'água PNG salva (${data.width}×${data.height}px) e ativa para novas provas e miniaturas.`
      );
      onUpdated?.({
        watermarkImageUrl: data.watermarkImageUrl,
        watermarkOpacity: data.watermarkOpacity,
        watermarkPatternMode: nextMode,
        watermarkScale: nextScale,
      });
      router.refresh();
    } catch {
      setErrorMsg("Erro de conexão ao enviar marca d'água.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveSettings() {
    setErrorMsg(null);
    setStatusMsg(null);
    setIsSaving(true);

    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/watermark",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            watermarkOpacity: opacity,
            watermarkPatternMode: patternMode,
            watermarkScale: scale,
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          data?.error || "Não foi possível atualizar a configuração da marca d'água."
        );
        return;
      }
      const nextMode = normalizePattern(data.watermarkPatternMode ?? patternMode);
      const nextScale = Number(data.watermarkScale ?? scale);
      setPatternMode(nextMode);
      setScale(nextScale);
      setOpacity(data.watermarkOpacity);
      setStatusMsg(
        `Configurações salvas (opacidade ${data.watermarkOpacity}%, escala ${nextScale}%).`
      );
      onUpdated?.({
        watermarkImageUrl: watermarkUrl,
        watermarkOpacity: data.watermarkOpacity,
        watermarkPatternMode: nextMode,
        watermarkScale: nextScale,
      });
      router.refresh();
    } catch {
      setErrorMsg("Erro de conexão ao salvar configurações.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRemoveWatermark() {
    setErrorMsg(null);
    setStatusMsg(null);
    setIsSaving(true);

    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/watermark",
        {
          method: "DELETE",
        },
        "photographer"
      );
      if (!res.ok) {
        setErrorMsg("Não foi possível remover a marca d'água personalizada.");
        return;
      }
      setWatermarkUrl(null);
      setStatusMsg(
        `PNG personalizado removido. Provas usarão a marca oficial Enquadra repetida (${studioLabel}).`
      );
      onUpdated?.({
        watermarkImageUrl: null,
        watermarkOpacity: opacity,
        watermarkPatternMode: patternMode,
        watermarkScale: scale,
      });
      router.refresh();
    } catch {
      setErrorMsg("Erro ao remover marca d'água.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleReapplyGalleryWatermarks() {
    if (!galleryId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setIsReapplying(true);

    try {
      const res = await fetchWithSessionGuard(
        `/api/galleries/${galleryId}/reapply-watermark`,
        { method: "POST" },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          data?.error || "Não foi possível reaplicar a marca d'água nesta galeria."
        );
        return;
      }
      setStatusMsg(
        `Marca d'água reaplicada em ${data.reprocessedCount} de ${data.totalCount} foto(s) (provas 1600px e miniaturas 500px).`
      );
      router.refresh();
    } catch {
      setErrorMsg("Erro de conexão ao reprocessar marca d'água da galeria.");
    } finally {
      setIsReapplying(false);
    }
  }

  const showEnquadraMeshPreview =
    patternMode === "PLATFORM_TILED" ||
    patternMode === "HYBRID_CENTER_PLUS_TILED" ||
    !watermarkUrl;
  const showStudioTiledPreview =
    patternMode === "STUDIO_TILED" && Boolean(watermarkUrl);
  const showHybridCenterPreview =
    patternMode === "HYBRID_CENTER_PLUS_TILED" && Boolean(watermarkUrl);

  const previewTiles = Array.from({ length: 6 }, (_, i) => i);
  const tileOpacity =
    patternMode === "HYBRID_CENTER_PLUS_TILED"
      ? Math.max(0.14, (opacity / 100) * 0.55)
      : opacity / 100;

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
        >
          <AlertCircle
            className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5"
            aria-hidden="true"
          />
          <p>{errorMsg}</p>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-3.5 py-2.5 text-sm text-fg-success-text"
        >
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{statusMsg}</p>
        </div>
      )}

      {/* Prévia Mosaico Repetido (Simula Foto Clara + Escura lado a lado) */}
      <div className="rounded-xl border border-fg-pine-border bg-fg-darkroom p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-fg-cream-muted">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Grid2x2 className="h-4 w-4 text-fg-cream" aria-hidden="true" />
            Prévia em cobertura total ({opacity}% · escala {scale}%)
          </span>
          <span className="text-sm text-fg-cream-dim">
            Provas 1600px + Miniaturas 500px
          </span>
        </div>

        <div className="relative h-44 w-full overflow-hidden rounded-lg border border-fg-pine-border select-none">
          {/* Base bipartida (metade escura / metade clara) para conferir contraste */}
          <div className="absolute inset-0 grid grid-cols-2" aria-hidden="true">
            <div className="bg-[#18181D]" />
            <div className="bg-[#D4D4D8]" />
          </div>

          {/* Camada Mosaico Diagonal Repetido */}
          {showEnquadraMeshPreview && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-8 grid grid-cols-3 gap-5 items-center justify-items-center -rotate-24"
              style={{
                opacity: tileOpacity,
                transform: `rotate(-24deg) scale(${scale / 100})`,
              }}
            >
              {previewTiles.map((idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
                >
                  <svg
                    viewBox="0 0 64 64"
                    className="h-5 w-5 shrink-0"
                    fill="none"
                  >
                    <path
                      d="M8.5 20.5V8.5H20.5M43.5 8.5H55.5V20.5M55.5 43.5V55.5H43.5M20.5 55.5H8.5V43.5"
                      stroke="currentColor"
                      strokeWidth="4.2"
                      strokeLinecap="square"
                    />
                    <path
                      fillRule="evenodd"
                      clipRule="evenodd"
                      d="M20 18H34C39.6 18 43.4 21.4 43.4 26.2C43.4 30.2 40.7 33.1 36.6 34.0L44.2 46H39.4L32.1 34.4H24.2V46H20V18ZM24.2 21.8V30.6H33.7C37.0 30.6 39.1 28.9 39.1 26.2C39.1 23.5 37.0 21.8 33.7 21.8H24.2Z"
                      fill="currentColor"
                    />
                  </svg>
                  <div className="leading-tight">
                    <p className="text-sm font-bold tracking-[0.2em]">ENQUADRA</p>
                    <p className="text-sm font-medium uppercase tracking-[0.12em] opacity-90">
                      {patternMode === "PLATFORM_TILED"
                        ? `${studioLabel.slice(0, 14)} · PROVA`
                        : "PROVA PROTEGIDA"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showStudioTiledPreview && watermarkUrl && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 grid grid-cols-3 gap-6 items-center justify-items-center"
              style={{
                opacity: opacity / 100,
                transform: `rotate(-24deg) scale(${scale / 100})`,
              }}
            >
              {previewTiles.map((idx) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={idx}
                  src={watermarkUrl}
                  alt=""
                  className="max-h-10 max-w-24 object-contain"
                />
              ))}
            </div>
          )}

          {showHybridCenterPreview && watermarkUrl && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={watermarkUrl}
                alt="Marca d'água central do estúdio"
                className="max-h-20 max-w-[65%] object-contain transition-opacity"
                style={{ opacity: opacity / 100 }}
              />
            </div>
          )}
        </div>

        <p className="text-sm text-fg-cream-muted inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-fg-cream shrink-0" aria-hidden="true" />
          <span>
            Originais em alta resolução permanecem intactos no bucket privado sem
            marca d&apos;água.
          </span>
        </p>
      </div>

      {/* Seletor de Modo de Repetição */}
      <div className="space-y-2">
        <Label className="inline-flex items-center gap-1.5">
          <Layers className="h-4 w-4 text-accent-text" aria-hidden="true" />
          Estilo da marca d&apos;água
        </Label>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {PATTERN_OPTIONS.map((option) => {
            const active = patternMode === option.mode;
            return (
              <button
                key={option.mode}
                type="button"
                onClick={() => {
                  setStatusMsg(null);
                  setPatternMode(option.mode);
                }}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-1",
                  active
                    ? "border-foreground bg-secondary/70 ring-1 ring-foreground/20"
                    : "border-border bg-background hover:bg-secondary/40"
                )}
              >
                <p className="text-sm font-semibold text-foreground">
                  {option.title}
                </p>
                <p className="text-sm text-muted-foreground leading-snug">
                  {option.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Controles de Opacidade e Escala */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-border bg-background p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="watermark-opacity-range">Opacidade</Label>
            <span className="text-sm font-semibold tabular-nums text-foreground">
              {opacity}%
            </span>
          </div>
          <input
            id="watermark-opacity-range"
            type="range"
            min={10}
            max={100}
            step={5}
            value={opacity}
            onChange={(e) => {
              const val = Number(e.target.value);
              setOpacity(val);
              e.currentTarget.style.setProperty("--range-progress", `${val}%`);
            }}
            style={{ "--range-progress": `${opacity}%` } as React.CSSProperties}
            className="fotogem-range w-full cursor-pointer"
          />
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-background p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="watermark-scale-range">Tamanho / Densidade</Label>
            <span className="text-sm font-semibold tabular-nums text-foreground">
              {scale}%
            </span>
          </div>
          <input
            id="watermark-scale-range"
            type="range"
            min={60}
            max={150}
            step={10}
            value={scale}
            onChange={(e) => {
              const val = Number(e.target.value);
              setScale(val);
              const pct = Math.round(((val - 60) / 90) * 100);
              e.currentTarget.style.setProperty("--range-progress", `${pct}%`);
            }}
            style={
              {
                "--range-progress": `${Math.round(((scale - 60) / 90) * 100)}%`,
              } as React.CSSProperties
            }
            className="fotogem-range w-full cursor-pointer"
          />
        </div>
      </div>

      {/* Ações */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="accent"
          onClick={() => void handleSaveSettings()}
          disabled={isSaving || isReapplying}
          className="min-h-[44px]"
        >
          {isSaving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Salvando...
            </>
          ) : (
            "Salvar marca d'água"
          )}
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/webp,image/jpeg"
          onChange={handleFileSelect}
          className="sr-only"
          id="watermark-file-input"
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => fileInputRef.current?.click()}
          disabled={isSaving || isReapplying}
          className="min-h-[44px]"
        >
          <Upload className="h-4 w-4" />
          {watermarkUrl ? "Substituir PNG próprio" : "Enviar PNG do estúdio"}
        </Button>

        {watermarkUrl && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => void handleRemoveWatermark()}
            disabled={isSaving || isReapplying}
            className="min-h-[44px] text-destructive hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            Remover PNG
          </Button>
        )}

        {galleryId && galleryPhotosCount > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleReapplyGalleryWatermarks()}
            disabled={isSaving || isReapplying}
            className="min-h-[44px] ml-auto"
          >
            {isReapplying ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Reaplicando ({galleryPhotosCount})...
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                Reaplicar nas {galleryPhotosCount} foto(s) desta galeria
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
