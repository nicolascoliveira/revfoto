"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Camera,
  FolderOpen,
  HardDrive,
  Images,
  Layers,
  Lock,
  Plus,
  Search,
  Settings2,
  Shield,
  Trash2,
  Upload,
} from "lucide-react";
import type { GalleryMode, GalleryStatus } from "@prisma/client";
import {
  deleteGalleryAction,
  type GalleryClientOption,
  type GalleryContractOption,
  type SerializedGallery,
} from "@/app/(dashboard)/galleries/actions";
import {
  GALLERY_MODE_META,
  GALLERY_STATUS_META,
} from "@/lib/gallery-constants";
import { formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";
import { GalleryFormDialog } from "@/components/galleries/gallery-form-dialog";
import { WatermarkSettingsPanel } from "@/components/galleries/watermark-settings-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { CopyButton } from "@/components/ui/copy-button";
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
import { NativeSelect } from "@/components/ui/native-select";

export function GalleriesManager({
  initialGalleries,
  clients,
  contracts,
  storageUsedBytes,
  storageLimitBytes,
  storageMode,
  initialWatermarkUrl,
  initialWatermarkOpacity,
  studioLabel,
  baseUrl,
  initialCreateOpen = false,
  initialContractId = null,
}: {
  initialGalleries: SerializedGallery[];
  clients: GalleryClientOption[];
  contracts: GalleryContractOption[];
  storageUsedBytes: number;
  storageLimitBytes: number;
  storageMode: "r2" | "local-r2";
  initialWatermarkUrl: string | null;
  initialWatermarkOpacity: number;
  studioLabel: string;
  baseUrl: string;
  initialCreateOpen?: boolean;
  initialContractId?: string | null;
}) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<"ALL" | GalleryMode>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | GalleryStatus>("ALL");

  const [formOpen, setFormOpen] = useState(Boolean(initialCreateOpen));
  const [editingGallery, setEditingGallery] =
    useState<SerializedGallery | null>(null);
  const [watermarkDialogOpen, setWatermarkDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SerializedGallery | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const filteredGalleries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return initialGalleries.filter((g) => {
      if (modeFilter !== "ALL" && g.mode !== modeFilter) return false;
      if (statusFilter !== "ALL" && g.status !== statusFilter) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.clientName.toLowerCase().includes(q) ||
        g.publicToken.toLowerCase().includes(q)
      );
    });
  }, [initialGalleries, searchQuery, modeFilter, statusFilter]);

  const usedGb = formatBytesToGb(storageUsedBytes);
  const limitGb = formatBytesToGb(storageLimitBytes);

  function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setActionError(null);
    startTransition(async () => {
      const res = await deleteGalleryAction(deleteTarget.id);
      if (!res.ok) {
        setDeleteError(res.error ?? "Não foi possível excluir a galeria.");
        return;
      }
      setDeleteTarget(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho Editorial */}
      <div className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Galerias
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Organize provas, seleções e entregas de fotos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setWatermarkDialogOpen(true)}
          >
            <Shield className="h-4 w-4 text-accent-text" />
            Marca d&apos;água
          </Button>
          <Button
            type="button"
            variant="accent"
            onClick={() => {
              setEditingGallery(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Nova galeria
          </Button>
        </div>
      </div>

      {/* Abas de modo/status acima da grade (frame 12:367) */}
      <div role="tablist" aria-label="Filtrar galerias por etapa" className="inline-flex flex-wrap gap-2">
        {[
          {
            key: "all",
            label: `Todas (${initialGalleries.length})`,
            active: modeFilter === "ALL" && statusFilter === "ALL",
            onClick: () => {
              setModeFilter("ALL");
              setStatusFilter("ALL");
            },
          },
          {
            key: "selection",
            label: "Seleção",
            active: modeFilter === "PROOFING_FIRST" && statusFilter !== "ARCHIVED",
            onClick: () => {
              setModeFilter("PROOFING_FIRST");
              setStatusFilter("ALL");
            },
          },
          {
            key: "download",
            label: "Download",
            active: modeFilter === "READY_TO_DOWNLOAD" && statusFilter !== "ARCHIVED",
            onClick: () => {
              setModeFilter("READY_TO_DOWNLOAD");
              setStatusFilter("ALL");
            },
          },
          {
            key: "archived",
            label: "Arquivadas",
            active: statusFilter === "ARCHIVED",
            onClick: () => {
              setModeFilter("ALL");
              setStatusFilter("ARCHIVED");
            },
          },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={tab.active}
            onClick={tab.onClick}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {actionError && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {/* Filtros e Busca */}
      <search>
        <form
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="w-full sm:max-w-xs relative">
              <Label htmlFor="gal-search" className="sr-only">
                Buscar galerias
              </Label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="gal-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por álbum ou cliente..."
                className="pl-9"
              />
            </div>

            <div className="w-full sm:w-48">
              <Label htmlFor="gal-mode-filter" className="sr-only">
                Filtrar por modo
              </Label>
              <NativeSelect
                id="gal-mode-filter"
                value={modeFilter}
                onChange={(e) =>
                  setModeFilter(e.target.value as "ALL" | GalleryMode)
                }
              >
                <option value="ALL">Todos os modos</option>
                <option value="PROOFING_FIRST">Modo A (Seleção 1º)</option>
                <option value="READY_TO_DOWNLOAD">Modo B (Prontas)</option>
              </NativeSelect>
            </div>

            <div className="w-full sm:w-48">
              <Label htmlFor="gal-status-filter" className="sr-only">
                Filtrar por status
              </Label>
              <NativeSelect
                id="gal-status-filter"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "ALL" | GalleryStatus)
                }
              >
                <option value="ALL">Todos os status</option>
                <option value="DRAFT">Rascunho (Upload)</option>
                <option value="AWAITING_SELECTION">Aguardando seleção</option>
                <option value="IN_POST_PRODUCTION">Em tratamento</option>
                <option value="DELIVERED">Entregue</option>
                <option value="ARCHIVED">Arquivada</option>
              </NativeSelect>
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            Exibindo{" "}
            <strong className="text-foreground tabular-nums">
              {filteredGalleries.length}
            </strong>{" "}
            de {initialGalleries.length} galeria(s)
          </p>
        </form>
      </search>

      {/* Lista de Galerias */}
      {initialGalleries.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="text-center max-w-xl mx-auto py-12 space-y-3">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
              <Images className="h-6 w-6" />
            </span>
            <CardTitle className="font-serif text-2xl font-medium">
              Crie sua primeira galeria protegida
            </CardTitle>
            <CardDescription className="text-base">
              Configure a franquia inclusa, faixas progressivas de foto extra e
              suba suas fotos direto para o bucket privado com marca d&apos;água automática em WebP.
            </CardDescription>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              {clients.length === 0 ? (
                <Button asChild variant="accent">
                  <Link href="/clients">Cadastrar primeiro cliente</Link>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="accent"
                  onClick={() => {
                    setEditingGallery(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Criar primeira galeria
                </Button>
              )}
            </div>
          </CardHeader>
        </Card>
      ) : filteredGalleries.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <p className="text-base font-medium text-foreground">
              Nenhuma galeria corresponde aos filtros aplicados.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setModeFilter("ALL");
                setStatusFilter("ALL");
              }}
            >
              Limpar filtros
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="desktop-studio-galleries grid gap-5 lg:grid-cols-2">
          {filteredGalleries.map((gallery, idx) => {
            const modeMeta = GALLERY_MODE_META[gallery.mode];
            const statusMeta = GALLERY_STATUS_META[gallery.status];
            const publicUrl = `${baseUrl}/g/${gallery.publicToken}`;

            return (
              <Card key={gallery.id} className="overflow-hidden flex flex-col">
                <div className="desktop-studio-gallery-card grid sm:grid-cols-[170px_1fr] flex-1">
                  {/* Capa WebP 500px */}
                  <div className="desktop-studio-gallery-cover relative bg-secondary/45 min-h-[150px] sm:min-h-full flex items-center justify-center border-b sm:border-b-0 sm:border-r border-border">
                    {gallery.coverThumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={gallery.coverThumbUrl}
                        alt={`Capa da galeria ${gallery.title}`}
                        fetchPriority={idx < 2 ? "high" : undefined}
                        loading={idx < 2 ? undefined : "lazy"}
                        className="h-full w-full max-h-[220px] sm:max-h-full object-cover"
                      />
                    ) : (
                      <div className="p-4 text-center space-y-1.5 text-muted-foreground">
                        <Camera className="h-6 w-6 mx-auto text-accent-text" />
                        <p className="text-sm font-medium">Sem fotos ainda</p>
                      </div>
                    )}
                    <Badge
                      variant="secondary"
                      className="absolute top-2.5 left-2.5 shadow-xs"
                    >
                      {modeMeta.code}
                    </Badge>
                  </div>

                  {/* Detalhes */}
                  <div className="flex flex-col justify-between p-5 space-y-4">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-serif text-xl font-medium text-foreground leading-snug">
                            {gallery.title}
                          </h3>
                          <p className="text-sm text-muted-foreground mt-0.5">
                            Cliente:{" "}
                            <strong className="font-medium text-foreground">
                              {gallery.clientName}
                            </strong>
                          </p>
                        </div>
                        <Badge variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-secondary/35 p-3 text-sm">
                        <div>
                          <p className="text-muted-foreground">Arquivos</p>
                          <p className="font-semibold text-foreground tabular-nums">
                            {gallery.photosCount} foto(s)
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Franquia</p>
                          <p className="font-semibold text-foreground tabular-nums">
                            {gallery.includedPhotosLimit} inclusas
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Foto extra base</p>
                          <p className="font-semibold text-accent-text tabular-nums">
                            {formatCurrencyBrl(gallery.baseExtraPhotoPrice)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Faixas / Proteção</p>
                          <p className="font-medium text-foreground inline-flex items-center gap-1">
                            <Layers className="h-3.5 w-3.5 text-accent-text" />
                            {gallery.pricingTiers.length} faixa(s)
                            {gallery.accessPin && (
                              <Lock
                                className="h-3.5 w-3.5 text-muted-foreground ml-1"
                                aria-label="Protegida com PIN"
                              />
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/50 pt-3.5 pb-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="accent" size="sm">
                      <Link href={`/galleries/${gallery.id}`}>
                        {gallery.photosCount === 0 ? (
                          <Upload className="h-4 w-4" />
                        ) : (
                          <FolderOpen className="h-4 w-4" />
                        )}
                        {gallery.photosCount === 0
                          ? "Subir fotos (R2)"
                          : "Gerenciar fotos"}
                      </Link>
                    </Button>

                    <CopyButton
                      text={publicUrl}
                      label="Copiar link"
                      copiedLabel="Link copiado"
                      ariaLabel={`Copiar link da galeria ${gallery.title}`}
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingGallery(gallery);
                        setFormOpen(true);
                      }}
                    >
                      <Settings2 className="h-4 w-4" />
                      Regras
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Excluir ${gallery.title}`}
                      className="text-destructive hover:text-destructive hover:bg-fg-danger-bg"
                      onClick={() => setDeleteTarget(gallery)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* Painel de configurações abaixo da grade (frame 12:367) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-serif text-xl font-medium">
            Configurações das galerias
          </CardTitle>
          <CardDescription>
            Armazenamento Cloudflare R2, proteção por marca d&apos;água e regras de entrega.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-border bg-background p-4 flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-foreground inline-flex items-center gap-2">
                <HardDrive className="h-4 w-4" />
                Armazenamento R2
              </p>
              <p className="text-sm text-muted-foreground tabular-nums mt-0.5">
                {usedGb} / {limitGb} GB em uso ({storageMode === "r2" ? "Cloudflare R2" : "Sandbox local"})
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/settings">Ver plano</Link>
            </Button>
          </div>
          <div className="rounded-xl border border-border bg-background p-4 flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-foreground inline-flex items-center gap-2">
                <Shield className="h-4 w-4" />
                Marca d&apos;água do estúdio
              </p>
              <p className="text-sm text-muted-foreground mt-0.5">
                Opacidade atual: {initialWatermarkOpacity}% nas provas WebP 1600px.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setWatermarkDialogOpen(true)}
            >
              Configurar
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Modal Criar/Editar Galeria */}
      <GalleryFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingGallery={editingGallery}
        clients={clients}
        contracts={contracts}
        initialContractId={editingGallery ? null : initialContractId}
        onSaved={(galleryId, isEdit) => {
          if (!isEdit) {
            router.push(`/galleries/${galleryId}`);
          }
        }}
      />

      {/* Modal Configurar Marca d'Água do Estúdio */}
      <Dialog open={watermarkDialogOpen} onOpenChange={setWatermarkDialogOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Marca d&apos;Água Oficial do Estúdio</DialogTitle>
            <DialogDescription>
              Enviada como PNG e sobreposta automaticamente nas imagens de prova
              1600px geradas pelo Sharp.
            </DialogDescription>
          </DialogHeader>
          <WatermarkSettingsPanel
            initialWatermarkUrl={initialWatermarkUrl}
            initialOpacity={initialWatermarkOpacity}
            studioLabel={studioLabel}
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

      {/* Modal Confirmar Exclusão */}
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
            <DialogTitle>Excluir galeria e arquivos no R2?</DialogTitle>
            <DialogDescription>
              Deseja remover{" "}
              <strong className="text-foreground">{deleteTarget?.title}</strong> e
              apagar permanentemente os originais e WebPs associados?
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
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
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isPending}
            >
              {isPending ? "Excluindo..." : "Excluir galeria"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

