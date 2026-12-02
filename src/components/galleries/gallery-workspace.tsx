"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Send,
  Settings2,
  Shield,
  ShieldCheck,
  Square,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { GalleryStatus, PlanTier } from "@prisma/client";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { computeHighResExpirationDate } from "@/lib/plan-retention";
import {
  archiveDeliveredGalleryAction,
  deleteGalleryPhotoAction,
  deleteGalleryPhotosBatchAction,
  updateGalleryEditorialAction,
  updateGalleryStatusAction,
  type GalleryClientOption,
  type GalleryContractOption,
  type SerializedGallery,
  type SerializedGalleryPhoto,
} from "@/app/(dashboard)/galleries/actions";
import {
  GALLERY_MODE_META,
  GALLERY_STATUS_META,
  getAllowedNextGalleryStatuses,
} from "@/lib/gallery-constants";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_PHOTO_FILE_BYTES,
} from "@/lib/validators";
import { formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";
import { GalleryFormDialog } from "@/components/galleries/gallery-form-dialog";
import { GalleryFinalsPanel } from "@/components/galleries/gallery-finals-panel";
import { WatermarkSettingsPanel } from "@/components/galleries/watermark-settings-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type QueueItemStage =
  | "queued"
  | "presigning"
  | "uploading"
  | "processing"
  | "done"
  | "error";

interface UploadQueueItem {
  localId: string;
  filename: string;
  sizeBytes: number;
  progress: number;
  stage: QueueItemStage;
  error?: string;
}

interface PresignedUploadDescriptor {
  photoId: string;
  originalKey: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  putUrl: string;
  requiredHeaders: Record<string, string>;
}

const CONCURRENT_UPLOADS = 5;

function uploadFileWithProgress(
  putUrl: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", putUrl, true);
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Falha no upload direto (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Erro de rede durante envio direto ao bucket."));
    };

    xhr.send(file);
  });
}

function formatFileSizeMb(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GalleryWorkspace({
  gallery,
  initialPhotos,
  clients,
  contracts,
  storageUsedBytes,
  storageLimitBytes,
  storageMode,
  initialWatermarkUrl,
  initialWatermarkOpacity,
  initialWatermarkPatternMode = "PLATFORM_TILED",
  initialWatermarkScale = 100,
  studioLabel,
  baseUrl,
  contractSettled = true,
  contractBlockingReason = null,
  photographerPlanTier = "START",
}: {
  gallery: SerializedGallery;
  initialPhotos: SerializedGalleryPhoto[];
  clients: GalleryClientOption[];
  contracts: GalleryContractOption[];
  storageUsedBytes: number;
  storageLimitBytes: number;
  storageMode: "r2" | "local-r2";
  initialWatermarkUrl: string | null;
  initialWatermarkOpacity: number;
  initialWatermarkPatternMode?: string;
  initialWatermarkScale?: number;
  studioLabel: string;
  baseUrl: string;
  contractSettled?: boolean;
  contractBlockingReason?: string | null;
  photographerPlanTier?: PlanTier;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [photos, setPhotos] =
    useState<SerializedGalleryPhoto[]>(initialPhotos);
  const [activeTab, setActiveTab] = useState<string>(
    gallery.mode === "PROOFING_FIRST" && gallery.status === "IN_POST_PRODUCTION"
      ? "finals"
      : "proofs"
  );
  const [queueItems, setQueueItems] = useState<UploadQueueItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [batchAnnouncement, setBatchAnnouncement] = useState<string>("");

  const [previewPhoto, setPreviewPhoto] =
    useState<SerializedGalleryPhoto | null>(null);
  const [deletePhotoTarget, setDeletePhotoTarget] =
    useState<SerializedGalleryPhoto | null>(null);
  const [deletePhotoError, setDeletePhotoError] = useState<string | null>(null);
  const [photoFilter, setPhotoFilter] = useState<
    "ALL" | "SELECTED" | "EXTRA" | "COMMENTED"
  >("ALL");
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleteError, setBatchDeleteError] = useState<string | null>(null);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(
    null
  );
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [watermarkDialogOpen, setWatermarkDialogOpen] = useState(false);
  const [editorialDialogOpen, setEditorialDialogOpen] = useState(false);
  const [coverPhotoIdState, setCoverPhotoIdState] = useState<string>(
    gallery.coverPhotoId ?? ""
  );
  const [welcomeMessageState, setWelcomeMessageState] = useState<string>(
    gallery.welcomeMessage ?? ""
  );
  const [editorialError, setEditorialError] = useState<string | null>(null);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveBanner, setArchiveBanner] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isMutating, startTransition] = useTransition();

  const modeMeta = GALLERY_MODE_META[gallery.mode];
  const statusMeta = GALLERY_STATUS_META[gallery.status];
  const allowedNextStatuses = getAllowedNextGalleryStatuses(
    gallery.mode,
    gallery.status
  );
  const publicUrl = `${baseUrl}/g/${gallery.publicToken}`;

  function updateQueueItem(localId: string, patch: Partial<UploadQueueItem>) {
    setQueueItems((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item))
    );
  }

  async function processFilesBatch(rawFiles: File[]) {
    setUploadError(null);
    setStatusError(null);
    setBatchAnnouncement("");

    const validFiles: File[] = [];
    const rejectedNames: string[] = [];

    for (const file of rawFiles) {
      const mimeOk = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
        file.type.toLowerCase()
      );
      if (!mimeOk || file.size <= 0 || file.size > MAX_PHOTO_FILE_BYTES) {
        rejectedNames.push(file.name);
      } else {
        validFiles.push(file);
      }
    }

    if (rejectedNames.length > 0) {
      setUploadError(
        `Arquivos ignorados (use JPG, PNG ou WebP até 50 MB): ${rejectedNames.slice(0, 4).join(", ")}${rejectedNames.length > 4 ? "..." : ""}`
      );
    }

    if (validFiles.length === 0) return;

    const batchItems: UploadQueueItem[] = validFiles.map((file, idx) => ({
      localId: `${Date.now()}_${idx}_${file.name}`,
      filename: file.name,
      sizeBytes: file.size,
      progress: 0,
      stage: "presigning",
    }));

    setQueueItems(batchItems);
    setIsUploading(true);

    try {
      // Etapa 1: Solicita Presigned PUT URLs enviando apenas metadados
      const descriptorsByIndex: PresignedUploadDescriptor[] = [];

      for (let offset = 0; offset < validFiles.length; offset += 100) {
        const chunkFiles = validFiles.slice(offset, offset + 100);
        const res = await fetchWithSessionGuard(
          `/api/galleries/${gallery.id}/upload-urls`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              files: chunkFiles.map((f) => ({
                filename: f.name,
                contentType: f.type,
                sizeBytes: f.size,
              })),
            }),
          },
          "photographer"
        );

        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data?.error || "Não foi possível gerar as Presigned URLs no R2."
          );
        }

        descriptorsByIndex.push(...(data.uploads as PresignedUploadDescriptor[]));
      }

      // Etapa 2: Pool paralelo de 5 uploads diretos + confirmação para pipeline Sharp
      let cursor = 0;
      let successCount = 0;
      let failCount = 0;

      async function workerLoop() {
        while (cursor < validFiles.length) {
          const currentIdx = cursor;
          cursor += 1;

          const file = validFiles[currentIdx];
          const item = batchItems[currentIdx];
          const descriptor = descriptorsByIndex[currentIdx];

          if (!file || !item || !descriptor) {
            continue;
          }

          try {
            updateQueueItem(item.localId, { stage: "uploading", progress: 5 });

            await uploadFileWithProgress(
              descriptor.putUrl,
              descriptor.requiredHeaders,
              file,
              (pct) => {
                updateQueueItem(item.localId, {
                  stage: "uploading",
                  progress: Math.round(pct * 0.75),
                });
              }
            );

            updateQueueItem(item.localId, {
              stage: "processing",
              progress: 82,
            });

            const confirmRes = await fetchWithSessionGuard(
              `/api/galleries/${gallery.id}/photos/confirm`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  photoId: descriptor.photoId,
                  originalKey: descriptor.originalKey,
                  originalFilename: descriptor.originalFilename,
                  fileSizeBytes: descriptor.sizeBytes,
                }),
              },
              "photographer"
            );

            const confirmData = await confirmRes.json();
            if (!confirmRes.ok) {
              throw new Error(
                confirmData?.error || "Erro ao gerar miniatura WebP via Sharp."
              );
            }

            const newPhoto = confirmData.photo as SerializedGalleryPhoto;
            setPhotos((prev) => [...prev, newPhoto]);
            updateQueueItem(item.localId, { stage: "done", progress: 100 });
            successCount += 1;
          } catch (err) {
            failCount += 1;
            updateQueueItem(item.localId, {
              stage: "error",
              error:
                err instanceof Error ? err.message : "Erro ao processar foto.",
            });
          }
        }
      }

      const poolSize = Math.min(CONCURRENT_UPLOADS, validFiles.length);
      await Promise.all(Array.from({ length: poolSize }, () => workerLoop()));

      setBatchAnnouncement(
        failCount === 0
          ? `${successCount} foto(s) processada(s) em WebP (500px e prova 1600px) com sucesso.`
          : `${successCount} foto(s) processada(s) e ${failCount} com falha.`
      );
      router.refresh();
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Falha ao iniciar o lote de upload."
      );
    } finally {
      setIsUploading(false);
    }
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = "";
    void processFilesBatch(files);
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    if (isUploading) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      void processFilesBatch(files);
    }
  }

  function handleChangeStatus(nextStatus: GalleryStatus) {
    setStatusError(null);
    startTransition(async () => {
      const res = await updateGalleryStatusAction(gallery.id, nextStatus);
      if (!res.ok) {
        setStatusError(
          res.error ?? "Não foi possível atualizar o status da galeria."
        );
        return;
      }
      router.refresh();
    });
  }

  function handleSaveEditorial(e: React.FormEvent) {
    e.preventDefault();
    setEditorialError(null);
    startTransition(async () => {
      const res = await updateGalleryEditorialAction(gallery.id, {
        coverPhotoId: coverPhotoIdState || null,
        welcomeMessage: welcomeMessageState,
      });
      if (!res.ok) {
        setEditorialError(
          res.error ?? "Não foi possível salvar a apresentação editorial."
        );
        return;
      }
      setEditorialDialogOpen(false);
      router.refresh();
    });
  }

  function handleConfirmArchiveGallery() {
    setArchiveError(null);
    setStatusError(null);
    startTransition(async () => {
      const res = await archiveDeliveredGalleryAction(gallery.id);
      if (!res.ok) {
        setArchiveError(
          res.error ?? "Não foi possível arquivar esta galeria."
        );
        return;
      }
      setArchiveDialogOpen(false);
      setArchiveBanner(
        `Galeria arquivada! ${res.removedFilesCount ?? 0} arquivo(s) em alta resolução removidos do bucket privado (${formatBytesToGb(res.freedBytes ?? 0)} GB liberados).`
      );
      router.refresh();
    });
  }

  function handleConfirmDeletePhoto() {
    if (!deletePhotoTarget) return;
    setDeletePhotoError(null);
    setStatusError(null);
    const targetId = deletePhotoTarget.id;

    startTransition(async () => {
      const res = await deleteGalleryPhotoAction(gallery.id, targetId);
      if (!res.ok) {
        setDeletePhotoError(res.error ?? "Não foi possível remover a foto.");
        return;
      }
      setPhotos((prev) => prev.filter((p) => p.id !== targetId));
      setSelectedBatchIds((prev) => prev.filter((id) => id !== targetId));
      setDeletePhotoTarget(null);
      router.refresh();
    });
  }

  function handleToggleBatchSelect(photoId: string) {
    setSelectedBatchIds((prev) =>
      prev.includes(photoId)
        ? prev.filter((id) => id !== photoId)
        : [...prev, photoId]
    );
  }

  function handleConfirmBatchDelete() {
    if (selectedBatchIds.length === 0) return;
    setBatchDeleteError(null);
    setStatusError(null);
    const targets = [...selectedBatchIds];

    startTransition(async () => {
      const res = await deleteGalleryPhotosBatchAction(gallery.id, targets);
      if (!res.ok) {
        setBatchDeleteError(
          res.error ?? "Não foi possível excluir as fotos selecionadas."
        );
        return;
      }
      const deletedSet = new Set(targets);
      setPhotos((prev) => prev.filter((p) => !deletedSet.has(p.id)));
      setSelectedBatchIds([]);
      setBatchDeleteOpen(false);
      router.refresh();
    });
  }

  async function handleDownloadOriginal(photo: SerializedGalleryPhoto) {
    setStatusError(null);
    setDownloadingPhotoId(photo.id);
    try {
      const res = await fetchWithSessionGuard(
        `/api/galleries/${gallery.id}/photos/${photo.id}/download`,
        { cache: "no-store" },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok || !data?.downloadUrl) {
        setStatusError(
          data?.error ||
            "Não foi possível gerar o link temporário do arquivo original."
        );
        return;
      }

      const link = document.createElement("a");
      link.href = data.downloadUrl;
      link.download = photo.originalFilename || "foto-original.jpg";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setStatusError("Falha de rede ao solicitar o download do original.");
    } finally {
      setDownloadingPhotoId(null);
    }
  }

  const totalQueueCount = queueItems.length;
  const overallProgress =
    totalQueueCount === 0
      ? 0
      : Math.round(
          queueItems.reduce((sum, item) => sum + item.progress, 0) /
            totalQueueCount
        );
  const doneCount = queueItems.filter((i) => i.stage === "done").length;

  const sortedTiers = [...gallery.pricingTiers].sort(
    (a, b) => a.minExtraCount - b.minExtraCount
  );

  const selectedPhotosCount = photos.filter(
    (p) => p.selectionState !== "UNSELECTED"
  ).length;
  const extraPhotosCount = photos.filter(
    (p) => p.selectionState === "SELECTED_EXTRA"
  ).length;
  const commentedPhotosCount = photos.filter((p) =>
    Boolean(p.clientComment?.trim())
  ).length;

  const filteredPhotos = useMemo(() => {
    if (photoFilter === "SELECTED") {
      return photos.filter((p) => p.selectionState !== "UNSELECTED");
    }
    if (photoFilter === "EXTRA") {
      return photos.filter((p) => p.selectionState === "SELECTED_EXTRA");
    }
    if (photoFilter === "COMMENTED") {
      return photos.filter((p) => Boolean(p.clientComment?.trim()));
    }
    return photos;
  }, [photos, photoFilter]);

  const lightroomBriefingPhotos = useMemo(
    () =>
      photos.filter(
        (p) =>
          p.selectionState !== "UNSELECTED" || Boolean(p.clientComment?.trim())
      ),
    [photos]
  );

  const lightroomCopyCodes = useMemo(
    () =>
      lightroomBriefingPhotos
        .map((p) => {
          const dot = p.originalFilename.lastIndexOf(".");
          return (dot > 0 ? p.originalFilename.slice(0, dot) : p.originalFilename).trim();
        })
        .filter(Boolean)
        .join(", "),
    [lightroomBriefingPhotos]
  );

  function handleDownloadBriefingCsv() {
    if (lightroomBriefingPhotos.length === 0) return;
    const esc = (val: string) => {
      const safe = /^[=+\-@]/.test(val) ? `'${val}` : val;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = "Arquivo Original;Status Seleção;Observação do Cliente";
    const lines = lightroomBriefingPhotos.map((p) => {
      const statusLabel =
        p.selectionState === "SELECTED_EXTRA"
          ? "Extra"
          : p.selectionState === "SELECTED_INCLUDED"
            ? "Inclusa"
            : "Não selecionada";
      return [
        esc(p.originalFilename),
        esc(statusLabel),
        esc(p.clientComment?.trim() ?? ""),
      ].join(";");
    });
    const csvContent = `\uFEFF${[header, ...lines].join("\r\n")}`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `briefing-${gallery.publicToken}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const isModoA = gallery.mode === "PROOFING_FIRST";
  const isFinalsTabEnabled =
    isModoA &&
    (gallery.status === "IN_POST_PRODUCTION" ||
      gallery.status === "DELIVERED" ||
      selectedPhotosCount > 0);
  const treatedFinalsCount = photos.filter(
    (p) => p.selectionState !== "UNSELECTED" && p.hasFinalTreated
  ).length;

  function handlePhotoFinalUploaded(photoId: string, unlocked: boolean) {
    setPhotos((prev) =>
      prev.map((p) =>
        p.id === photoId
          ? {
              ...p,
              hasFinalTreated: true,
              ...(unlocked ? { isUnlockedForDownload: true } : {}),
            }
          : p
      )
    );
  }

  return (
    <div className="space-y-6">
      {/* Navegação & Cabeçalho */}
      <div className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2.5 max-w-2xl">
          <Link
            href="/galleries"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para Galerias
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{modeMeta.code}</Badge>
            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            {gallery.accessPin && (
              <Badge variant="outline" className="gap-1">
                <Lock className="h-3.5 w-3.5 text-accent-text" />
                PIN: {gallery.accessPin}
              </Badge>
            )}
          </div>

          <h2 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
            {gallery.title}
          </h2>
          <p className="text-base text-muted-foreground">
            Cliente:{" "}
            <strong className="font-medium text-foreground">
              {gallery.clientName}
            </strong>{" "}
            · {modeMeta.title}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <CopyButton
            text={publicUrl}
            label="Copiar link do cliente"
            copiedLabel="Link copiado"
            ariaLabel={`Copiar link público da galeria ${gallery.title}`}
          />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWatermarkDialogOpen(true)}
          >
            <Shield className="h-4 w-4 text-accent-text" />
            Marca d&apos;Água ({initialWatermarkOpacity}%)
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setEditorialError(null);
              setEditorialDialogOpen(true);
            }}
          >
            <ImageIcon className="h-4 w-4 text-accent-text" />
            Capa &amp; Boas-vindas
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditDialogOpen(true)}
          >
            <Settings2 className="h-4 w-4" />
            Regras &amp; Faixas
          </Button>

          {gallery.status === "DELIVERED" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={() => {
                setArchiveError(null);
                setArchiveDialogOpen(true);
              }}
            >
              <Archive className="h-4 w-4 text-accent-text" />
              Arquivar &amp; Liberar R2
            </Button>
          )}

          {allowedNextStatuses.includes("AWAITING_SELECTION") && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              disabled={isMutating}
              onClick={() => handleChangeStatus("AWAITING_SELECTION")}
            >
              <Send className="h-4 w-4" />
              Liberar para Seleção
            </Button>
          )}
        </div>
      </div>

      {gallery.status === "DELIVERED" && gallery.deliveredAt && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/35 px-4 py-3 text-sm text-foreground"
        >
          <p className="inline-flex items-center gap-2">
            <Archive className="h-4 w-4 text-accent-text shrink-0" aria-hidden="true" />
            <span>
              <strong>Janela em alta resolução até{" "}
              {computeHighResExpirationDate(
                gallery.deliveredAt,
                photographerPlanTier
              ).toLocaleDateString("pt-BR", { timeZone: "UTC" })}
              :</strong>{" "}
              após esse prazo, os arquivos de alta resolução são reciclados
              automaticamente para liberar sua cota no R2 e o álbum WebP do
              cliente segue online para sempre.
            </span>
          </p>
        </div>
      )}

      {archiveBanner && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-4 py-3 text-sm text-fg-success-text"
        >
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-fg-success-text mt-0.5" aria-hidden="true" />
          <p>{archiveBanner}</p>
        </div>
      )}

      {statusError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
        >
          <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
          <p>{statusError}</p>
        </div>
      )}

      {/* Resumo das Regras Configuradas */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Franquia Inclusa</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {gallery.includedPhotosLimit} foto(s)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Incluídas no pacote contratado.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Foto Extra Base</CardDescription>
            <CardTitle className="text-2xl text-accent-text tabular-nums">
              {formatCurrencyBrl(gallery.baseExtraPhotoPrice)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground inline-flex items-center gap-1">
              <Layers className="h-4 w-4 text-accent-text" />
              {sortedTiers.length === 0
                ? "Sem faixas progressivas"
                : `${sortedTiers.length} faixa(s) configurada(s)`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Proteção &amp; Marca d&apos;Água</CardDescription>
            <CardTitle className="text-xl">
              {gallery.applyWatermark ? "Ativa (Foto Toda)" : "Desativada"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {gallery.requireContractPaidToDownload
                ? "Exige contrato quitado para baixar"
                : "Download independente do contrato"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Cota de Armazenamento</CardDescription>
            <CardTitle className="text-xl tabular-nums inline-flex items-center gap-2">
              <HardDrive className="h-5 w-5 text-accent-text" />
              {formatBytesToGb(storageUsedBytes)} /{" "}
              {formatBytesToGb(storageLimitBytes)} GB
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {storageMode === "r2"
                ? "Bucket Cloudflare R2"
                : "Sandbox Local Presigned R2"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Faixas de Desconto Progressivo */}
      {sortedTiers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/35 px-4 py-3 text-sm">
          <span className="font-semibold text-foreground mr-1">
            Desconto progressivo:
          </span>
          {sortedTiers.map((tier) => (
            <Badge key={tier.id} variant="outline" className="text-sm py-1 px-2.5">
              {tier.maxExtraCount !== null
                ? `${tier.minExtraCount} a ${tier.maxExtraCount} extras`
                : `A partir de ${tier.minExtraCount} extras`}
              : {formatCurrencyBrl(tier.pricePerPhoto)}/un
            </Badge>
          ))}
        </div>
      )}

      {/* Briefing de Edição & Códigos Lightroom (Modo A e Modo B) */}
      {lightroomBriefingPhotos.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">
              Filtro Lightroom &amp; Briefing de Edição (
              {lightroomBriefingPhotos.length} foto(s))
            </p>
            <p className="text-sm text-muted-foreground truncate">
              Códigos para filtro no Lightroom:{" "}
              <span className="font-mono text-foreground">
                {lightroomCopyCodes}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <CopyButton
              text={lightroomCopyCodes}
              label="Copiar Lightroom"
              copiedLabel="Códigos copiados"
              ariaLabel="Copiar códigos das fotos selecionadas para Lightroom"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadBriefingCsv}
            >
              <FileSpreadsheet className="h-4 w-4 text-accent-text" />
              Exportar Briefing (.CSV)
            </Button>
          </div>
        </div>
      )}

      {/* Abas Modo A vs Visualização Única Modo B */}
      <Tabs
        value={isModoA ? activeTab : "proofs"}
        onValueChange={setActiveTab}
        className="space-y-6"
      >
        {isModoA && (
          <TabsList>
            <TabsTrigger value="proofs">
              Provas &amp; Upload ({photos.length})
            </TabsTrigger>
            <TabsTrigger value="finals" disabled={!isFinalsTabEnabled}>
              Fotos Finais Tratadas
              {selectedPhotosCount > 0
                ? ` (${treatedFinalsCount}/${selectedPhotosCount})`
                : " (após seleção)"}
            </TabsTrigger>
          </TabsList>
        )}

        <TabsContent value="proofs" className="space-y-6 mt-0">
          {/* Etapa 1 & 2: Dropzone Upload Direto via Presigned URLs + Sharp WebP */}
          <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-accent-text" />
                {gallery.mode === "PROOFING_FIRST"
                  ? "Upload de Provas em Lote (Fora da Cota)"
                  : "Upload em Lote para Bucket Privado R2"}
              </CardTitle>
              <CardDescription>
                {gallery.mode === "PROOFING_FIRST"
                  ? "As provas sobem direto de 5 em 5 e são otimizadas em WebP (500px e 1600px) com perfil ICC preservado — sem descontar da sua cota ativa. Somente as fotos finais tratadas contam no seu espaço."
                  : "As fotos sobem direto do navegador de 5 em 5 via Presigned PUT URLs. O Sharp processa cada arquivo em miniatura WebP (500px) e prova protegida (1600px) com perfil ICC preservado; só o original entra na cota."}
              </CardDescription>
            </div>
            <Badge variant="outline">
              {gallery.mode === "PROOFING_FIRST"
                ? "Provas WebP · 0 GB da cota"
                : "Originais nunca públicos"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{uploadError}</p>
            </div>
          )}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isUploading) setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`rounded-[20px] border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
              isDragOver
                ? "border-primary bg-fg-surface-highlight/65 dark:border-accent"
                : "border-border bg-background/60 hover:bg-secondary/25"
            }`}
          >
            <input
              ref={fileInputRef}
              id="gallery-photo-upload-input"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileInputChange}
              disabled={isUploading}
              className="sr-only"
            />
            <div className="mx-auto max-w-md space-y-3">
              <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
                <ImagePlus className="h-6 w-6" />
              </span>
              <p className="text-base font-medium text-foreground">
                Arraste suas fotos JPG, PNG ou WebP aqui
              </p>
              <p className="text-sm text-muted-foreground">
                Lotes paralelos de até 5 envios simultâneos · máximo 50 MB por foto.
              </p>
              <div className="pt-1">
                <Button
                  type="button"
                  variant="accent"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Enviando e processando...
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-4 w-4" />
                      Selecionar fotos para upload
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>

          {/* Barra de Progresso Acessível Nativa */}
          {queueItems.length > 0 && (
            <div className="space-y-3 rounded-lg border border-border bg-secondary/25 p-4">
              <div className="flex items-center justify-between gap-2 text-sm">
                <label
                  htmlFor="batch-upload-progress"
                  className="font-semibold text-foreground"
                >
                  Progresso do lote ({doneCount} de {totalQueueCount} concluída(s))
                </label>
                <span className="font-semibold tabular-nums text-accent-text">
                  {overallProgress}%
                </span>
              </div>
              <progress
                id="batch-upload-progress"
                className="fotogem-progress h-2.5 w-full"
                max={100}
                value={overallProgress}
              />

              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {queueItems.map((item) => (
                  <li
                    key={item.localId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground truncate">
                        {item.filename}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatFileSizeMb(item.sizeBytes)} ·{" "}
                        {item.stage === "presigning" && "Gerando Presigned URL..."}
                        {item.stage === "uploading" && "Enviando ao bucket privado..."}
                        {item.stage === "processing" &&
                          "Sharp gerando WebP 500px + prova 1600px..."}
                        {item.stage === "done" && "Processada em WebP"}
                        {item.stage === "error" && (item.error || "Erro no upload")}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-sm">
                      {item.stage === "done" ? (
                        <CheckCircle2
                          className="h-4.5 w-4.5 text-fg-success-text"
                          aria-label="Concluída"
                        />
                      ) : item.stage === "error" ? (
                        <AlertCircle
                          className="h-4.5 w-4.5 text-destructive"
                          aria-label="Erro"
                        />
                      ) : (
                        `${item.progress}%`
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Região viva educada anunciando conclusão do lote */}
          <p role="status" className="text-sm text-fg-success-text font-medium min-h-5">
            {batchAnnouncement}
          </p>
        </CardContent>
      </Card>

      {/* Grade de Miniaturas WebP (500px) */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="font-serif text-2xl font-medium text-foreground">
              Fotos Processadas ({photos.length})
            </h3>
            <p className="text-sm text-muted-foreground">
              Exibindo miniaturas WebP (500px). Clique em qualquer imagem para
              inspecionar a prova WebP (1600px) com marca d&apos;água.
            </p>
          </div>

          {photos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const visibleIds = filteredPhotos.map((p) => p.id);
                  const allVisibleSelected =
                    visibleIds.length > 0 &&
                    visibleIds.every((id) => selectedBatchIds.includes(id));
                  setSelectedBatchIds(
                    allVisibleSelected
                      ? selectedBatchIds.filter(
                          (id) => !visibleIds.includes(id)
                        )
                      : Array.from(
                          new Set([...selectedBatchIds, ...visibleIds])
                        )
                  );
                }}
              >
                <CheckSquare className="h-4 w-4 text-accent-text" />
                {filteredPhotos.length > 0 &&
                filteredPhotos.every((p) => selectedBatchIds.includes(p.id))
                  ? "Desmarcar visíveis"
                  : "Selecionar visíveis"}
              </Button>
              {selectedBatchIds.length > 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setBatchDeleteError(null);
                    setBatchDeleteOpen(true);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                  Excluir selecionadas ({selectedBatchIds.length})
                </Button>
              )}
            </div>
          )}
        </div>

        {photos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "ALL", label: `Todas (${photos.length})` },
                {
                  key: "SELECTED",
                  label: `Selecionadas (${selectedPhotosCount})`,
                },
                { key: "EXTRA", label: `Extras (${extraPhotosCount})` },
                {
                  key: "COMMENTED",
                  label: `Com comentários (${commentedPhotosCount})`,
                },
              ] as const
            ).map((item) => (
              <Button
                key={item.key}
                type="button"
                size="sm"
                variant={photoFilter === item.key ? "accent" : "outline"}
                onClick={() => setPhotoFilter(item.key)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        )}

        {photos.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center text-base text-muted-foreground">
              Nenhuma foto enviada nesta galeria ainda. Utilize o painel de
              upload acima para enviar o primeiro lote.
            </CardContent>
          </Card>
        ) : filteredPhotos.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center space-y-2">
              <p className="text-base font-medium text-foreground">
                Nenhuma foto corresponde ao filtro selecionado.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPhotoFilter("ALL")}
              >
                Mostrar todas as fotos
              </Button>
            </CardContent>
          </Card>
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
                    className="gallery-photo-grid-chunk grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  >
                    {chunkPhotos.map((photo, indexInChunk) => {
                      const globalIndex = chunkIdx * 16 + indexInChunk;
                      const isBatchChecked = selectedBatchIds.includes(photo.id);
                      return (
                        <article
                          key={photo.id}
                          className={`gallery-photo-card group rounded-[20px] border bg-card overflow-hidden flex flex-col shadow-[var(--fg-shadow-card)] ${
                            isBatchChecked
                              ? "border-primary ring-[3px] ring-primary dark:border-accent dark:ring-accent"
                              : "border-border"
                          }`}
                        >
                          <div className="relative aspect-[4/3] bg-secondary/45 overflow-hidden">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={photo.thumbUrl}
                              alt={`Miniatura de prova ${photo.originalFilename}`}
                              width={500}
                              height={375}
                              fetchPriority={globalIndex < 2 ? "high" : undefined}
                              loading={globalIndex < 2 ? undefined : "lazy"}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                            <button
                              type="button"
                              aria-label={
                                isBatchChecked
                                  ? `Desmarcar foto ${photo.originalFilename}`
                                  : `Selecionar foto ${photo.originalFilename} para ação em lote`
                              }
                              aria-pressed={isBatchChecked}
                              onClick={() => handleToggleBatchSelect(photo.id)}
                              className="absolute top-2.5 right-2.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card/90 text-foreground shadow-xs hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {isBatchChecked ? (
                                <CheckSquare className="h-4 w-4 text-accent-text" />
                              ) : (
                                <Square className="h-4 w-4 text-muted-foreground" />
                              )}
                            </button>
                            <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
                              <Badge variant="secondary" className="shadow-xs">
                                {photo.isUnlockedForDownload ? "Liberada" : "Protegida"}
                              </Badge>
                              {photo.selectionState === "SELECTED_INCLUDED" && (
                                <Badge variant="success" className="shadow-xs">
                                  Selecionada
                                </Badge>
                              )}
                              {photo.selectionState === "SELECTED_EXTRA" && (
                                <Badge variant="warning" className="shadow-xs">
                                  Extra
                                </Badge>
                              )}
                              {photo.hasFinalTreated && (
                                <Badge variant="outline" className="bg-card/90 shadow-xs">
                                  Tratada
                                </Badge>
                              )}
                            </div>
                          </div>

                          <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                            <div>
                              <p
                                className="text-sm font-semibold text-foreground truncate"
                                title={photo.originalFilename}
                              >
                                {photo.originalFilename}
                              </p>
                              <p className="text-sm text-muted-foreground tabular-nums mt-0.5">
                                {photo.width && photo.height
                                  ? `${photo.width}×${photo.height}px`
                                  : "Dimensões pendentes"}{" "}
                                · {formatFileSizeMb(photo.fileSizeBytes)}
                              </p>
                              {photo.clientComment && (
                                <p className="text-sm text-accent-text mt-1.5 line-clamp-2">
                                  Obs.: {photo.clientComment}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setPreviewPhoto(photo)}
                                >
                                  <Eye className="h-4 w-4" />
                                  Ver prova
                                </Button>
                                {photo.isUnlockedForDownload && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={downloadingPhotoId === photo.id}
                                    onClick={() => void handleDownloadOriginal(photo)}
                                  >
                                    {downloadingPhotoId === photo.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <Download className="h-4 w-4" />
                                    )}
                                    Baixar original
                                  </Button>
                                )}
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Excluir foto ${photo.originalFilename}`}
                                className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                                onClick={() => {
                                  setDeletePhotoError(null);
                                  setDeletePhotoTarget(photo);
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                );
              }
            )}
          </div>
        )}
          </section>
        </TabsContent>

        {isModoA && (
          <TabsContent value="finals" className="mt-0">
            <GalleryFinalsPanel
              galleryId={gallery.id}
              galleryTitle={gallery.title}
              galleryStatus={gallery.status}
              photos={photos}
              contractSettled={contractSettled}
              contractBlockingReason={contractBlockingReason}
              onPhotoFinalUploaded={handlePhotoFinalUploaded}
            />
          </TabsContent>
        )}
      </Tabs>

      {/* Modal Inspecionar Prova WebP 1600px com Marca d'Água */}
      <Dialog
        open={Boolean(previewPhoto)}
        onOpenChange={(open) => {
          if (!open) setPreviewPhoto(null);
        }}
      >
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{previewPhoto?.originalFilename}</DialogTitle>
            <DialogDescription className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-accent-text" />
              Prova WebP (máx. 1600px) — original em alta resolução permanece
              isolado no bucket privado R2.
            </DialogDescription>
          </DialogHeader>

          {previewPhoto && (
            <div className="rounded-lg border border-border bg-fg-darkroom overflow-hidden flex items-center justify-center p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewPhoto.previewWatermarkUrl}
                alt={`Prova com marca d'água de ${previewPhoto.originalFilename}`}
                fetchPriority="high"
                loading="eager"
                decoding="async"
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
          )}

          <DialogFooter>
            {previewPhoto?.isUnlockedForDownload && (
              <Button
                type="button"
                variant="accent"
                disabled={downloadingPhotoId === previewPhoto.id}
                onClick={() => void handleDownloadOriginal(previewPhoto)}
              >
                {downloadingPhotoId === previewPhoto.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Baixar original (R2)
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => setPreviewPhoto(null)}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmar Exclusão de Foto */}
      <Dialog
        open={Boolean(deletePhotoTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeletePhotoTarget(null);
            setDeletePhotoError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Remover foto da galeria?</DialogTitle>
            <DialogDescription>
              A foto{" "}
              <strong className="text-foreground">
                {deletePhotoTarget?.originalFilename}
              </strong>{" "}
              e seus WebPs derivados serão removidos do armazenamento.
            </DialogDescription>
          </DialogHeader>
          {deletePhotoError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{deletePhotoError}</p>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeletePhotoTarget(null);
                setDeletePhotoError(null);
              }}
              disabled={isMutating}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeletePhoto}
              disabled={isMutating}
            >
              {isMutating ? "Removendo..." : "Remover foto"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmar Exclusão em Lote */}
      <Dialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) {
            setBatchDeleteOpen(false);
            setBatchDeleteError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Remover {selectedBatchIds.length} foto(s) em lote?
            </DialogTitle>
            <DialogDescription>
              As fotos selecionadas e seus derivados WebP serão apagados do
              armazenamento R2, liberando cota do estúdio.
            </DialogDescription>
          </DialogHeader>
          {batchDeleteError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{batchDeleteError}</p>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setBatchDeleteOpen(false);
                setBatchDeleteError(null);
              }}
              disabled={isMutating}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmBatchDelete}
              disabled={isMutating}
            >
              {isMutating ? "Removendo..." : "Excluir selecionadas"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Editar Regras e Faixas Progressivas */}
      <GalleryFormDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        editingGallery={gallery}
        clients={clients}
        contracts={contracts}
      />

      {/* Modal Configurar Marca d'Água */}
      <Dialog open={watermarkDialogOpen} onOpenChange={setWatermarkDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Marca d&apos;Água Enquadra &amp; Proteção de Provas</DialogTitle>
            <DialogDescription>
              Escolha o padrão repetido por toda a foto (provas 1600px e
              miniaturas 500px), ajuste opacidade/escala ou reaplique nas fotos
              já enviadas desta galeria.
            </DialogDescription>
          </DialogHeader>
          <WatermarkSettingsPanel
            initialWatermarkUrl={initialWatermarkUrl}
            initialOpacity={initialWatermarkOpacity}
            initialPatternMode={initialWatermarkPatternMode}
            initialScale={initialWatermarkScale}
            studioLabel={studioLabel}
            galleryId={gallery.id}
            galleryPhotosCount={photos.length}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setWatermarkDialogOpen(false)}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Capa Editorial & Boas-vindas */}
      <Dialog open={editorialDialogOpen} onOpenChange={setEditorialDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Capa Editorial &amp; Mensagem ao Cliente</DialogTitle>
            <DialogDescription>
              Personalize a fotografia de destaque exibida no topo da galeria pública e
              adicione uma mensagem de boas-vindas do estúdio.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEditorial} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="editorial-cover-photo"
                className="block text-sm font-medium text-foreground"
              >
                Foto de capa editorial
              </label>
              <select
                id="editorial-cover-photo"
                value={coverPhotoIdState}
                onChange={(e) => setCoverPhotoIdState(e.target.value)}
                className="flex min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="">Usar primeira foto da galeria automaticamente</option>
                {photos.map((photo) => (
                  <option key={photo.id} value={photo.id}>
                    {photo.originalFilename}
                  </option>
                ))}
              </select>
              {coverPhotoIdState && (() => {
                const chosen = photos.find((p) => p.id === coverPhotoIdState);
                return chosen ? (
                  <div className="mt-2 overflow-hidden rounded-lg border border-border bg-fg-darkroom max-h-40">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={chosen.previewWatermarkUrl || chosen.thumbUrl}
                      alt={chosen.originalFilename}
                      loading="lazy"
                      decoding="async"
                      className="h-40 w-full object-cover"
                    />
                  </div>
                ) : null;
              })()}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="editorial-welcome-msg"
                className="block text-sm font-medium text-foreground"
              >
                Mensagem de boas-vindas (opcional, até 500 caracteres)
              </label>
              <textarea
                id="editorial-welcome-msg"
                maxLength={500}
                value={welcomeMessageState}
                onChange={(e) => setWelcomeMessageState(e.target.value)}
                placeholder="Ex.: Que alegria registrar esse momento! Escolham com carinho suas favoritas."
                className="flex min-h-[100px] w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            {editorialError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
                <p>{editorialError}</p>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditorialDialogOpen(false)}
                disabled={isMutating}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="accent" disabled={isMutating}>
                {isMutating ? "Salvando..." : "Salvar apresentação"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Arquivar Galeria Entregue & Liberar R2 */}
      <Dialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Arquivar galeria e liberar espaço no R2?</DialogTitle>
            <DialogDescription>
              Os arquivos originais em alta resolução, fotos finais tratadas e o pacote .ZIP
              em cache desta galeria serão removidos do bucket privado R2, liberando sua cota
              de armazenamento ativa. O álbum online em WebP (500px/1600px) continua no ar
              neste mesmo link permanentemente para o cliente. Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          {archiveError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{archiveError}</p>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setArchiveDialogOpen(false)}
              disabled={isMutating}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmArchiveGallery}
              disabled={isMutating}
            >
              {isMutating ? "Arquivando..." : "Confirmar arquivamento R2"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

