"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GalleryStatus } from "@prisma/client";
import {
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  Loader2,
  MessageSquareText,
  Send,
  ShieldAlert,
  Upload,
  UploadCloud,
} from "lucide-react";
import {
  deliverFinalTreatedGalleryAction,
  type SerializedGalleryPhoto,
} from "@/app/(dashboard)/galleries/actions";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_PHOTO_FILE_BYTES,
} from "@/lib/validators";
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

function stripExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(0, dot) : name).trim().toLowerCase();
}

async function putFileDirect(
  putUrl: string,
  headers: Record<string, string>,
  file: File
): Promise<void> {
  const res = await fetch(putUrl, {
    method: "PUT",
    headers,
    body: file,
  });
  if (!res.ok) {
    throw new Error(`Falha no upload direto (HTTP ${res.status}).`);
  }
}

export function GalleryFinalsPanel({
  galleryId,
  galleryTitle,
  galleryStatus,
  photos,
  contractSettled,
  contractBlockingReason,
  onPhotoFinalUploaded,
}: {
  galleryId: string;
  galleryTitle: string;
  galleryStatus: GalleryStatus;
  photos: SerializedGalleryPhoto[];
  contractSettled: boolean;
  contractBlockingReason: string | null;
  onPhotoFinalUploaded: (photoId: string, unlocked: boolean) => void;
}) {
  const router = useRouter();
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const singleInputRef = useRef<HTMLInputElement | null>(null);
  const targetPhotoIdRef = useRef<string | null>(null);

  const [uploadingPhotoIds, setUploadingPhotoIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isDelivering, startDeliverTransition] = useTransition();

  const selectedPhotos = useMemo(
    () => photos.filter((p) => p.selectionState !== "UNSELECTED"),
    [photos]
  );

  const treatedCount = useMemo(
    () => selectedPhotos.filter((p) => p.hasFinalTreated).length,
    [selectedPhotos]
  );

  const lightroomCodeList = useMemo(
    () => selectedPhotos.map((p) => p.originalFilename).join(", "),
    [selectedPhotos]
  );

  const lightroomSearchQuery = useMemo(
    () =>
      selectedPhotos
        .map((p) => stripExtension(p.originalFilename))
        .filter(Boolean)
        .join(", "),
    [selectedPhotos]
  );

  async function uploadMatchedPairs(
    pairs: Array<{ photoId: string; file: File }>
  ) {
    if (pairs.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);

    const validPairs: Array<{ photoId: string; file: File }> = [];
    for (const pair of pairs) {
      const mimeOk = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
        pair.file.type.toLowerCase()
      );
      if (!mimeOk || pair.file.size <= 0 || pair.file.size > MAX_PHOTO_FILE_BYTES) {
        setErrorMsg(
          `Arquivo inválido (${pair.file.name}). Envie JPG, PNG ou WebP até 50 MB.`
        );
        return;
      }
      validPairs.push(pair);
    }

    const idsInFlight = validPairs.map((p) => p.photoId);
    setUploadingPhotoIds((prev) => Array.from(new Set([...prev, ...idsInFlight])));

    try {
      const urlRes = await fetchWithSessionGuard(
        `/api/galleries/${galleryId}/finals/upload-urls`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: validPairs.map((pair) => ({
              photoId: pair.photoId,
              filename: pair.file.name,
              contentType: pair.file.type,
              sizeBytes: pair.file.size,
            })),
          }),
        },
        "photographer"
      );

      const urlData = await urlRes.json();
      if (!urlRes.ok) {
        throw new Error(
          urlData?.error || "Erro ao gerar Presigned URLs das fotos tratadas."
        );
      }

      const descriptors = urlData.uploads as Array<{
        photoId: string;
        finalKey: string;
        putUrl: string;
        requiredHeaders: Record<string, string>;
      }>;

      let uploaded = 0;
      for (let i = 0; i < validPairs.length; i += 1) {
        const pair = validPairs[i];
        const desc = descriptors.find((d) => d.photoId === pair?.photoId);
        if (!pair || !desc) continue;

        await putFileDirect(desc.putUrl, desc.requiredHeaders, pair.file);

        const confirmRes = await fetchWithSessionGuard(
          `/api/galleries/${galleryId}/finals/confirm`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              photoId: desc.photoId,
              finalKey: desc.finalKey,
              fileSizeBytes: pair.file.size,
            }),
          },
          "photographer"
        );
        const confirmData = await confirmRes.json();
        if (!confirmRes.ok) {
          throw new Error(
            confirmData?.error || "Não foi possível confirmar arquivo final tratado."
          );
        }

        onPhotoFinalUploaded(
          desc.photoId,
          Boolean(confirmData.isUnlockedForDownload)
        );
        uploaded += 1;
      }

      setStatusMsg(
        `${uploaded} foto(s) final(is) tratada(s) salva(s) no bucket privado com segurança.`
      );
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Não foi possível concluir o envio das finais tratadas."
      );
    } finally {
      setUploadingPhotoIds((prev) =>
        prev.filter((id) => !idsInFlight.includes(id))
      );
    }
  }

  function handleBatchSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    const pairs: Array<{ photoId: string; file: File }> = [];
    const unmatched: string[] = [];

    for (const file of files) {
      const exactMatch = selectedPhotos.find(
        (p) => p.originalFilename.toLowerCase() === file.name.toLowerCase()
      );
      const baseMatch =
        exactMatch ??
        selectedPhotos.find((p) => {
          const base = stripExtension(p.originalFilename);
          const candidateBase = stripExtension(file.name);
          return candidateBase === base || candidateBase.startsWith(`${base}_`) || candidateBase.startsWith(`${base}-`);
        });

      if (baseMatch) {
        pairs.push({ photoId: baseMatch.id, file });
      } else {
        unmatched.push(file.name);
      }
    }

    if (unmatched.length > 0 && pairs.length === 0) {
      setErrorMsg(
        `Nenhum nome de arquivo correspondeu às selecionadas (${unmatched.join(", ")}). Use o botão individual na foto desejada ou renomeie com o código original.`
      );
      return;
    }

    if (unmatched.length > 0) {
      setStatusMsg(
        `Alguns arquivos não corresponderam automaticamente (${unmatched.join(", ")}). Use o botão individual abaixo para esses itens.`
      );
    }

    void uploadMatchedPairs(pairs);
  }

  function handleSingleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const targetId = targetPhotoIdRef.current;
    e.target.value = "";
    targetPhotoIdRef.current = null;
    if (!file || !targetId) return;
    void uploadMatchedPairs([{ photoId: targetId, file }]);
  }

  function handleDeliverGallery() {
    setErrorMsg(null);
    setStatusMsg(null);

    startDeliverTransition(async () => {
      const res = await deliverFinalTreatedGalleryAction(galleryId);
      if (!res.ok) {
        setErrorMsg(res.error ?? "Erro ao liberar downloads das finais.");
        return;
      }
      setStatusMsg(
        contractSettled
          ? "Entrega concluída! O cliente já pode baixar as versões tratadas em alta resolução."
          : "Finais tratadas salvas e galeria marcada como Entregue (downloads aguardando quitação do contrato)."
      );
      router.refresh();
    });
  }

  if (selectedPhotos.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="py-12 text-center space-y-2">
          <p className="text-base font-medium text-foreground">
            Nenhuma seleção enviada pelo cliente ainda.
          </p>
          <p className="text-sm text-muted-foreground">
            Assim que o cliente finalizar a escolha das favoritas em{" "}
            <strong className="text-foreground">{galleryTitle}</strong>, os códigos de
            arquivo para edição e o envio das finais aparecerão aqui.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {!contractSettled && contractBlockingReason && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-fg-warning-border bg-fg-warning-bg px-4 py-3 text-sm text-fg-warning-text"
        >
          <ShieldAlert className="h-5 w-5 shrink-0 text-fg-warning-text mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Bloqueio contratual ativo</p>
            <p>{contractBlockingReason}</p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
          <p>{errorMsg}</p>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-4 py-3 text-sm text-fg-success-text"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-fg-success-text mt-0.5" aria-hidden="true" />
          <p>{statusMsg}</p>
        </div>
      )}

      {/* Lista de códigos para Lightroom / Photoshop */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-accent-text" />
                Lista de Códigos Escolhidos ({selectedPhotos.length})
              </CardTitle>
              <CardDescription>
                Copie os códigos abaixo e cole no filtro de texto do Lightroom para localizar
                exatamente as fotos inclusas e extras pagas pelo cliente.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton
                text={lightroomSearchQuery}
                label="Copiar filtro Lightroom"
                copiedLabel="Filtro copiado"
                ariaLabel="Copiar nomes sem extensão para filtro do Lightroom"
              />
              <CopyButton
                text={lightroomCodeList}
                label="Copiar lista completa"
                copiedLabel="Lista copiada"
                ariaLabel="Copiar lista de arquivos selecionados"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-border bg-secondary/40 p-3.5 font-mono text-sm text-foreground break-words">
            {lightroomCodeList}
          </div>
        </CardContent>
      </Card>

      {/* Envio em lote + entrega */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-accent-text" />
                Upload das Fotos Finais Tratadas ({treatedCount} de{" "}
                {selectedPhotos.length})
              </CardTitle>
              <CardDescription>
                As versões finais substituem o acesso em alta resolução apenas das fotos escolhidas e
                permanecem protegidas no bucket privado R2 até a liberação.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={batchInputRef}
                id="finals-batch-input"
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onChange={handleBatchSelect}
                className="sr-only"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => batchInputRef.current?.click()}
                disabled={uploadingPhotoIds.length > 0}
              >
                <Upload className="h-4 w-4" />
                Vincular lote por nome
              </Button>

              <Button
                type="button"
                variant="accent"
                disabled={isDelivering || treatedCount === 0}
                onClick={handleDeliverGallery}
              >
                {isDelivering ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Liberando...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    {galleryStatus === "DELIVERED"
                      ? "Atualizar Entrega e Downloads"
                      : "Entregar Finais e Liberar Downloads"}
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <input
            ref={singleInputRef}
            id="finals-single-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleSingleFileSelect}
            className="sr-only"
          />

          <ul className="divide-y divide-border rounded-lg border border-border">
            {selectedPhotos.map((photo) => {
              const isUploadingThis = uploadingPhotoIds.includes(photo.id);
              return (
                <li
                  key={photo.id}
                  className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.thumbUrl}
                      alt={photo.originalFilename}
                      width={72}
                      height={54}
                      loading="lazy"
                      className="h-14 w-20 shrink-0 rounded-md border border-border object-cover"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-foreground truncate">
                          {photo.originalFilename}
                        </span>
                        <Badge
                          variant={
                            photo.selectionState === "SELECTED_EXTRA"
                              ? "warning"
                              : "secondary"
                          }
                        >
                          {photo.selectionState === "SELECTED_EXTRA"
                            ? "Foto extra"
                            : "Inclusa"}
                        </Badge>
                        {photo.hasFinalTreated ? (
                          <Badge variant="success">Tratada enviada</Badge>
                        ) : (
                          <Badge variant="outline">Pendente envio final</Badge>
                        )}
                        {photo.isUnlockedForDownload && (
                          <Badge variant="outline">Download liberado</Badge>
                        )}
                      </div>

                      {photo.clientComment ? (
                        <p className="inline-flex items-start gap-1.5 text-sm text-muted-foreground">
                          <MessageSquareText className="h-4 w-4 text-accent-text shrink-0 mt-0.5" />
                          <span>
                            <strong className="text-foreground font-medium">
                              Observação do cliente:
                            </strong>{" "}
                            {photo.clientComment}
                          </span>
                        </p>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Sem pedido de alteração específico.
                        </p>
                      )}
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant={photo.hasFinalTreated ? "outline" : "accent"}
                    size="sm"
                    disabled={isUploadingThis}
                    onClick={() => {
                      targetPhotoIdRef.current = photo.id;
                      singleInputRef.current?.click();
                    }}
                    className="shrink-0"
                  >
                    {isUploadingThis ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Enviando...
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        {photo.hasFinalTreated
                          ? "Substituir tratada"
                          : "Subir tratada"}
                      </>
                    )}
                  </Button>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

