import type { EntryPaymentType } from "@prisma/client";
import { formatCpfCnpj } from "@/lib/validators";
import { formatPaymentSummary } from "@/services/pricing.service";

export interface ContractVariableMeta {
  key: keyof ContractParserVariables;
  token: string;
  label: string;
  description: string;
  sampleValue: string;
}

export interface ContractParserVariables {
  cliente_nome: string;
  cliente_cpf?: string | null;
  cliente_endereco?: string | null;
  pacote_nome: string;
  qtd_fotos_inclusas: number | string;
  valor_foto_extra: number | string;
  valor_total: number | string;
  forma_pagamento: string;
  data_evento?: Date | string | null;
}

export const CONTRACT_VARIABLES: ContractVariableMeta[] = [
  {
    key: "cliente_nome",
    token: "{{cliente_nome}}",
    label: "Nome do Cliente",
    description: "Nome completo do contratante",
    sampleValue: "Mariana Albuquerque Silva",
  },
  {
    key: "cliente_cpf",
    token: "{{cliente_cpf}}",
    label: "CPF do Cliente",
    description: "CPF formatado do contratante",
    sampleValue: "390.533.447-05",
  },
  {
    key: "cliente_endereco",
    token: "{{cliente_endereco}}",
    label: "Endereço Completo",
    description: "Logradouro, cidade, estado e CEP",
    sampleValue: "Rua das Palmeiras, 420 — Jardins, São Paulo/SP, CEP 01425-001",
  },
  {
    key: "pacote_nome",
    token: "{{pacote_nome}}",
    label: "Nome do Pacote",
    description: "Pacote selecionado ou título da proposta",
    sampleValue: "Ensaio Gestante Ouro",
  },
  {
    key: "qtd_fotos_inclusas",
    token: "{{qtd_fotos_inclusas}}",
    label: "Fotos Inclusas",
    description: "Quantidade de fotos incluídas na franquia",
    sampleValue: "20",
  },
  {
    key: "valor_foto_extra",
    token: "{{valor_foto_extra}}",
    label: "Valor Foto Extra",
    description: "Preço unitário por foto adicional",
    sampleValue: "R$ 35,00",
  },
  {
    key: "valor_total",
    token: "{{valor_total}}",
    label: "Valor Total",
    description: "Valor global do contrato",
    sampleValue: "R$ 1.850,00",
  },
  {
    key: "forma_pagamento",
    token: "{{forma_pagamento}}",
    label: "Forma de Pagamento",
    description: "Condição de entrada e saldo configurada",
    sampleValue: "Entrada de 30% (R$ 555,00) via Pix e restante em 2x de R$ 647,50",
  },
  {
    key: "data_evento",
    token: "{{data_evento}}",
    label: "Data do Ensaio/Evento",
    description: "Data prevista para realização",
    sampleValue: "18/12/2026",
  },
];

export const SAMPLE_CONTRACT_DATA: ContractParserVariables = {
  cliente_nome: "Mariana Albuquerque Silva",
  cliente_cpf: "390.533.447-05",
  cliente_endereco: "Rua das Palmeiras, 420 — Jardins, São Paulo/SP, CEP 01425-001",
  pacote_nome: "Ensaio Gestante Ouro",
  qtd_fotos_inclusas: 20,
  valor_foto_extra: 35,
  valor_total: 1850,
  forma_pagamento: "Entrada de 30% (R$ 555,00) via Pix e restante em 2x de R$ 647,50",
  data_evento: "18/12/2026",
};

export const SAMPLE_CONTRACT_TEMPLATE_BODY = `# CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS

Pelo presente instrumento particular, **{{cliente_nome}}**, inscrito(a) no CPF sob o nº **{{cliente_cpf}}**, residente em **{{cliente_endereco}}**, doravante denominado(a) **CONTRATANTE**, contrata os serviços fotográficos referentes ao pacote **{{pacote_nome}}**.

## 1. OBJETO E DATA DO SERVIÇO
O objeto deste contrato compreende a realização da sessão/cobertura fotográfica agendada para o dia **{{data_evento}}**, incluindo o tratamento artístico e entrega digital de **{{qtd_fotos_inclusas}} fotografias** em alta resolução.

## 2. FOTOS EXTRAS
Caso o(a) CONTRATANTE deseje adquirir fotografias além das **{{qtd_fotos_inclusas}}** já inclusas no pacote, cada foto adicional será cobrada pelo valor unitário base de **{{valor_foto_extra}}** (sujeito a eventuais faixas de desconto progressivo exibidas na galeria).

## 3. INVESTIMENTO E FORMA DE PAGAMENTO
Pelo serviço contratado, o(a) CONTRATANTE pagará o valor total de **{{valor_total}}**, nas seguintes condições: **{{forma_pagamento}}**.

## 4. ENTREGA E DIREITOS AUTORAIS
A entrega das fotos tratadas ocorrerá exclusivamente por meio de galeria digital protegida após a seleção e quitação dos valores devidos. As imagens originais brutas (RAW) não integram o objeto deste contrato.

## 5. ASSINATURA ELETRÔNICA
As partes reconhecem a plena validade jurídica da assinatura eletrônica realizada na plataforma, registrada com endereço IP, data/hora UTC e hash criptográfico SHA-256 de integridade do texto.`;

function formatMoneyValue(value: number | string): string {
  if (typeof value === "number") {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }
  const trimmed = value.trim();
  if (/^r\$/i.test(trimmed)) return trimmed;
  const numeric = Number(trimmed.replace(",", "."));
  if (Number.isFinite(numeric)) {
    return numeric.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }
  return trimmed || "R$ 0,00";
}

function formatDateValue(value: Date | string | null | undefined): string {
  if (!value) return "A definir";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? "A definir"
      : value.toLocaleDateString("pt-BR", { timeZone: "UTC" });
  }
  const trimmed = value.trim();
  if (!trimmed) return "A definir";
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const dt = new Date(trimmed);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("pt-BR", { timeZone: "UTC" });
    }
  }
  return trimmed;
}

/**
 * Substitui todas as variáveis {{...}} do template pelos valores do contrato.
 */
export function parseContractTemplate(
  bodyMarkdown: string,
  variables: ContractParserVariables
): string {
  const replacementMap: Record<string, string> = {
    cliente_nome: variables.cliente_nome.trim() || "Não informado",
    cliente_cpf: variables.cliente_cpf?.trim() || "Não informado",
    cliente_endereco: variables.cliente_endereco?.trim() || "Não informado",
    pacote_nome: variables.pacote_nome.trim() || "Pacote Personalizado",
    qtd_fotos_inclusas: String(variables.qtd_fotos_inclusas ?? 0),
    valor_foto_extra: formatMoneyValue(variables.valor_foto_extra),
    valor_total: formatMoneyValue(variables.valor_total),
    forma_pagamento: variables.forma_pagamento.trim() || "À combinar",
    data_evento: formatDateValue(variables.data_evento),
  };

  return bodyMarkdown.replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (fullMatch, rawKey: string) => {
      const key = rawKey.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(replacementMap, key)) {
        return replacementMap[key] ?? fullMatch;
      }
      return fullMatch;
    }
  );
}

/**
 * Formata o endereço completo padronizado para preencher {{cliente_endereco}} no contrato.
 */
export function formatClientAddressForContract(input: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
}): string {
  const street = input.address?.trim();
  const city = input.city?.trim();
  const uf = input.state?.trim().toUpperCase();
  const zipDigits = (input.zipCode ?? "").replace(/\D/g, "");
  const formattedZip =
    zipDigits.length === 8
      ? `${zipDigits.slice(0, 5)}-${zipDigits.slice(5)}`
      : input.zipCode?.trim();

  const cityState =
    city && uf ? `${city}/${uf}` : city || uf || "";

  const parts = [
    street || "",
    cityState,
    formattedZip ? `CEP ${formattedZip}` : "",
  ].filter(Boolean);

  return parts.join(" — ");
}

/**
 * Monta variáveis preenchidas para prévia/assinatura de contrato sem depender de módulos de servidor.
 */
export function buildContractVariablesForProposal(params: {
  clientName: string;
  clientCpf?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  proposalTitle: string;
  includedPhotosCount: number;
  extraPhotoUnitPrice: number;
  totalAmount: number;
  entryPaymentType: EntryPaymentType;
  entryValueConfig: number;
  remainingInstallments: number;
  allowCreditCard: boolean;
  maxCardInstallments: number;
  eventDate?: Date | string | null;
}): ContractParserVariables {
  const formattedCpf = params.clientCpf
    ? formatCpfCnpj(params.clientCpf)
    : undefined;
  const fullAddress = formatClientAddressForContract({
    address: params.address,
    city: params.city,
    state: params.state,
    zipCode: params.zipCode,
  });

  const formaPagamento = formatPaymentSummary({
    totalAmount: params.totalAmount,
    entryPaymentType: params.entryPaymentType,
    entryValueConfig: params.entryValueConfig,
    remainingInstallments: params.remainingInstallments,
    allowCreditCard: params.allowCreditCard,
    maxCardInstallments: params.maxCardInstallments,
  });

  return {
    cliente_nome: params.clientName,
    cliente_cpf: formattedCpf,
    cliente_endereco: fullAddress,
    pacote_nome: params.proposalTitle,
    qtd_fotos_inclusas: params.includedPhotosCount,
    valor_foto_extra: params.extraPhotoUnitPrice,
    valor_total: params.totalAmount,
    forma_pagamento: formaPagamento,
    data_evento: params.eventDate ?? null,
  };
}

