import type { GalleryMode, GalleryStatus } from "@prisma/client";

export const GALLERY_MODE_META: Record<
  GalleryMode,
  {
    code: "Modo A" | "Modo B";
    title: string;
    subtitle: string;
    workflowHint: string;
  }
> = {
  PROOFING_FIRST: {
    code: "Modo A",
    title: "Modo A · Seleção primeiro, tratamento depois",
    subtitle:
      "Cliente escolhe suas favoritas com marca d'água, paga extras se exceder a franquia e você trata somente as selecionadas antes do upload final.",
    workflowHint:
      "Após a seleção finalizada, o status muda para IN_POST_PRODUCTION e você envia os arquivos tratados.",
  },
  READY_TO_DOWNLOAD: {
    code: "Modo B",
    title: "Modo B · Fotos já tratadas (download imediato)",
    subtitle:
      "Originais em alta resolução já sobem prontos em bucket privado. O cliente escolhe e baixa imediatamente após quitar eventuais extras.",
    workflowHint:
      "Assim que selecionar dentro da franquia ou pagar fotos extras, a entrega (DELIVERED) libera Presigned GET URLs.",
  },
};

export const GALLERY_STATUS_META: Record<
  GalleryStatus,
  {
    label: string;
    variant:
      | "default"
      | "secondary"
      | "outline"
      | "success"
      | "warning"
      | "destructive";
  }
> = {
  DRAFT: { label: "Rascunho (Upload)", variant: "secondary" },
  AWAITING_SELECTION: { label: "Aguardando seleção", variant: "outline" },
  PENDING_EXTRA_PAY: { label: "Extras pendentes", variant: "warning" },
  IN_POST_PRODUCTION: { label: "Em tratamento (Modo A)", variant: "warning" },
  DELIVERED: { label: "Entregue (Liberada)", variant: "success" },
  ARCHIVED: { label: "Arquivada", variant: "secondary" },
};

export function getAllowedNextGalleryStatuses(
  mode: GalleryMode,
  current: GalleryStatus
): GalleryStatus[] {
  if (current === "DRAFT") {
    return ["AWAITING_SELECTION", "ARCHIVED"];
  }
  if (current === "AWAITING_SELECTION") {
    return mode === "READY_TO_DOWNLOAD"
      ? ["DRAFT", "DELIVERED", "ARCHIVED"]
      : ["DRAFT", "IN_POST_PRODUCTION", "ARCHIVED"];
  }
  if (current === "PENDING_EXTRA_PAY") {
    return ["AWAITING_SELECTION", "ARCHIVED"];
  }
  if (current === "IN_POST_PRODUCTION") {
    return ["DELIVERED", "AWAITING_SELECTION", "ARCHIVED"];
  }
  if (current === "DELIVERED") {
    return ["AWAITING_SELECTION", "ARCHIVED"];
  }
  if (current === "ARCHIVED") {
    return ["DRAFT", "AWAITING_SELECTION"];
  }
  return ["AWAITING_SELECTION", "ARCHIVED"];
}

export function isGallerySelectionExpired(
  selectionDeadline: Date | string | null | undefined,
  now = new Date()
): boolean {
  if (!selectionDeadline) return false;
  const deadline =
    selectionDeadline instanceof Date
      ? selectionDeadline
      : new Date(selectionDeadline);
  if (Number.isNaN(deadline.getTime())) return false;
  return now.getTime() > deadline.getTime();
}

