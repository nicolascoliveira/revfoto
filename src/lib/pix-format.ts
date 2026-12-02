export const PIX_KEY_TYPE_OPTIONS = [
  {
    value: "CPF",
    label: "CPF",
    placeholder: "000.000.000-00",
    hint: "Informe os 11 dígitos do CPF do titular da conta.",
  },
  {
    value: "CNPJ",
    label: "CNPJ",
    placeholder: "00.000.000/0000-00",
    hint: "Informe os 14 dígitos do CNPJ do estúdio.",
  },
  {
    value: "EMAIL",
    label: "E-mail",
    placeholder: "financeiro@seuestudio.com.br",
    hint: "E-mail exato cadastrado como chave Pix no seu banco.",
  },
  {
    value: "PHONE",
    label: "Celular",
    placeholder: "(11) 99999-8888",
    hint: "Número com DDD vinculado ao Pix (ex: 11 99999-8888).",
  },
  {
    value: "EVP",
    label: "Aleatória",
    placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    hint: "Chave aleatória (EVP) copiada do aplicativo do banco.",
  },
] as const;

export type PixKeyTypeOption = (typeof PIX_KEY_TYPE_OPTIONS)[number]["value"];

/**
 * Gera string BR Code (EMV) determinística para exibição de Pix Copia e Cola e QR Code em sandbox/fallback.
 */
export function buildEmvPixFallbackPayload(params: {
  pixKey: string | null | undefined;
  studioName: string;
  amount: number;
  referenceId: string;
}): string {
  const key = (params.pixKey || "sandbox@enquadra.local").trim();
  const formattedAmt = Math.max(0.01, params.amount).toFixed(2);
  const merchant =
    params.studioName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9 ]/g, "")
      .slice(0, 22)
      .toUpperCase() || "ENQUADRA STUDIO";
  const txid =
    params.referenceId
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(-16)
      .toUpperCase() || "ENQUADRATX";

  return `00020126580014br.gov.bcb.pix0136${key.slice(0, 36)}5204000053039865406${formattedAmt}5802BR5918${merchant}6009SAOPAULO62200516${txid}6304F070`;
}

/**
 * Converte a string base64 crua retornada pelo Asaas (`encodedImage`) em `data:image/png;base64,...` pronta para `<img>`.
 */
export function toQrCodeImageSrc(
  encodedImage: string | null | undefined
): string | null {
  if (!encodedImage) return null;
  const trimmed = encodedImage.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }
  return `data:image/png;base64,${trimmed}`;
}

