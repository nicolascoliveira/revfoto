export interface StudioMessageTemplateDef {
  event:
    | "PROPOSAL_SENT"
    | "PROPOSAL_EXPIRING"
    | "CONTRACT_SIGNED"
    | "CONTRACT_SIGNED_PENDING_ENTRY"
    | "CONTRACT_ENTRY_PAID"
    | "INSTALLMENT_PAID"
    | "INSTALLMENT_DUE_REMINDER"
    | "EVENT_REMINDER"
    | "GALLERY_PUBLISHED"
    | "SELECTION_DEADLINE_WARNING"
    | "GALLERY_SELECTION_COMPLETED"
    | "EXTRA_PHOTOS_PAID"
    | "FINAL_PHOTOS_READY"
    | "GALLERY_HIGHRES_EXPIRING";
  label: string;
  description: string;
  variablesHint: string;
  defaultTemplate: string;
}

export const NOTIFICATION_TRIGGER_LABELS: Record<string, string> = {
  PROPOSAL_SENT: "Orçamento enviado",
  PROPOSAL_VIEWED: "Orçamento visualizado",
  PROPOSAL_EXPIRING: "Proposta prestes a vencer",
  PROPOSAL_EXPIRED: "Proposta expirada",
  CONTRACT_SIGNED: "Contrato assinado",
  CONTRACT_SIGNED_PENDING_ENTRY: "Lembrete de entrada do contrato",
  CONTRACT_ENTRY_PAID: "Entrada confirmada",
  INSTALLMENT_PAID: "Parcela confirmada",
  CONTRACT_COMPLETED: "Contrato 100% quitado",
  INSTALLMENT_DUE_REMINDER: "Lembrete de vencimento de parcela",
  PAYMENT_OVERDUE: "Cobrança vencida",
  EVENT_REMINDER: "Lembrete do ensaio/evento",
  GALLERY_PUBLISHED: "Galeria liberada",
  SELECTION_DEADLINE_WARNING: "Prazo de seleção encerrando",
  GALLERY_SELECTION_COMPLETED: "Seleção concluída",
  EXTRA_PHOTOS_ORDER_CREATED: "Checkout de fotos extras iniciado",
  EXTRA_PHOTOS_PAID: "Fotos extras pagas",
  FINAL_PHOTOS_READY: "Fotos finais prontas",
  GALLERY_DOWNLOADED: "Fotos baixadas pelo cliente",
  GALLERY_HIGHRES_EXPIRING: "Alta resolução prestes a arquivar",
  GALLERY_HIGHRES_ARCHIVED: "Alta resolução arquivada (álbum WebP mantido)",
  PAYOUT_DONE: "Saque Pix concluído",
  PAYOUT_FAILED: "Falha no saque Pix",
  WHATSAPP_TEST: "Teste de conexão",
  PASSWORD_RESET_REQUEST: "Solicitação de redefinição de senha",
  PASSWORD_RESET_COMPLETED: "Senha redefinida",
};

export const EDITABLE_MESSAGE_TEMPLATES: StudioMessageTemplateDef[] = [
  {
    event: "PROPOSAL_SENT",
    label: "Orçamento enviado",
    description: "Disparado ao criar ou reenviar uma proposta para o cliente.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_total}}, {{valor_entrada}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Preparei sua proposta comercial "{{titulo}}" em *{{estudio_nome}}* (Total: {{valor_total}} | Entrada: {{valor_entrada}}). Veja todos os detalhes e assine seu contrato digital aqui: {{link}}',
  },
  {
    event: "PROPOSAL_EXPIRING",
    label: "Proposta prestes a vencer (48h)",
    description: "Lembrete agendado antes da data limite de validade.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_total}}, {{data}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Lembrete de *{{estudio_nome}}*: sua proposta "{{titulo}}" ({{valor_total}}) vence em {{data}}. Acesse para revisar e assinar: {{link}}',
  },
  {
    event: "CONTRACT_SIGNED",
    label: "Contrato assinado",
    description: "Confirma a assinatura digital e orienta o pagamento da entrada.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_entrada}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Recebemos sua assinatura digital do contrato "{{titulo}}" com *{{estudio_nome}}*. Para garantir sua data na agenda, finalize o pagamento da entrada ({{valor_entrada}}) no mesmo link: {{link}}',
  },
  {
    event: "CONTRACT_SIGNED_PENDING_ENTRY",
    label: "Entrada pendente após assinatura (>24h)",
    description: "Lembrete agendado se o cliente assinou e não quitou a entrada.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_entrada}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Seu contrato "{{titulo}}" com *{{estudio_nome}}* já está assinado e aguarda o pagamento da entrada ({{valor_entrada}}) para confirmar a reserva. Conclua em: {{link}}',
  },
  {
    event: "CONTRACT_ENTRY_PAID",
    label: "Entrada confirmada",
    description: "Enviado automaticamente após confirmação do pagamento da entrada.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_entrada}}",
    defaultTemplate:
      'Pagamento da entrada ({{valor_entrada}}) confirmado para "{{titulo}}" em *{{estudio_nome}}*! Seu contrato está ativo e a data garantida na agenda.',
  },
  {
    event: "INSTALLMENT_DUE_REMINDER",
    label: "Lembrete de parcela a vencer (72h)",
    description: "Aviso automático de vencimento próximo das parcelas.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_parcela}}, {{data}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Lembrete de *{{estudio_nome}}*: sua parcela do contrato "{{titulo}}" no valor de {{valor_parcela}} vence em {{data}}. Acesse para pagar: {{link}}',
  },
  {
    event: "INSTALLMENT_PAID",
    label: "Parcela confirmada",
    description: "Recibo automático de parcela paga via webhook.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{valor_parcela}}",
    defaultTemplate:
      'Confirmamos o pagamento da sua parcela ({{valor_parcela}}) para o contrato "{{titulo}}" ({{estudio_nome}}). Obrigado!',
  },
  {
    event: "EVENT_REMINDER",
    label: "Lembrete de ensaio/evento (48h)",
    description: "Enviado antes da data confirmada no contrato.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{data}}, {{local}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Tudo pronto em *{{estudio_nome}}* para "{{titulo}}" em {{data}}{{local}}. Em caso de dúvida, responda por aqui.',
  },
  {
    event: "GALLERY_PUBLISHED",
    label: "Galeria liberada para seleção",
    description: "Envia o link da galeria e PIN de acesso (se houver).",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{fotos}}, {{link}}, {{pin}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Sua galeria "{{titulo}}" em *{{estudio_nome}}* já está aberta para seleção ({{fotos}} fotos inclusas). Acesse por este link: {{link}}{{pin}}',
  },
  {
    event: "SELECTION_DEADLINE_WARNING",
    label: "Prazo de seleção encerrando (48h)",
    description: "Alerta antes do encerramento do prazo da galeria.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{data}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! A seleção da galeria "{{titulo}}" em *{{estudio_nome}}* encerra em {{data}}. Garanta suas escolhas pelo link: {{link}}',
  },
  {
    event: "GALLERY_SELECTION_COMPLETED",
    label: "Seleção de fotos recebida",
    description: "Confirma ao cliente quando a seleção foi enviada ao estúdio.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{fotos}}",
    defaultTemplate:
      'Recebemos sua seleção de {{fotos}} foto(s) na galeria "{{titulo}}" ({{estudio_nome}})! Em breve avançaremos para a próxima etapa.',
  },
  {
    event: "EXTRA_PHOTOS_PAID",
    label: "Fotos extras pagas",
    description: "Confirma pagamento do pedido de fotos adicionais.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{fotos}}",
    defaultTemplate:
      'Pagamento das fotos extras confirmado na galeria "{{titulo}}" ({{estudio_nome}}) para {{fotos}} foto(s) escolhida(s)!',
  },
  {
    event: "FINAL_PHOTOS_READY",
    label: "Fotos finais tratadas liberadas",
    description: "Envia aviso quando as fotos tratadas do Modo A estão prontas.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{fotos}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! {{fotos}} foto(s) tratada(s) em alta resolução da galeria "{{titulo}}" ({{estudio_nome}}) já estão disponíveis: {{link}}',
  },
  {
    event: "GALLERY_HIGHRES_EXPIRING",
    label: "Aviso de reciclagem de alta resolução (7 dias)",
    description:
      "Lembra o cliente antes da limpeza automática dos arquivos pesados em R2, reforçando que o álbum WebP segue no ar.",
    variablesHint: "{{cliente_nome}}, {{estudio_nome}}, {{titulo}}, {{data}}, {{link}}",
    defaultTemplate:
      'Olá {{cliente_nome}}! Lembrete de *{{estudio_nome}}*: os arquivos originais em alta resolução da galeria "{{titulo}}" ficam disponíveis para download até {{data}}. Depois dessa data, seu álbum online em WebP continua no ar para sempre para rever e compartilhar: {{link}}',
  },
];

export type EditableNotificationEvent =
  (typeof EDITABLE_MESSAGE_TEMPLATES)[number]["event"];

export const EDITABLE_NOTIFICATION_EVENT_SET = new Set<string>(
  EDITABLE_MESSAGE_TEMPLATES.map((t) => t.event)
);

export type StudioMessageTemplateVars = Record<
  string,
  string | number | null | undefined
>;

export function parseNotificationTemplatesJson(
  raw: string | null | undefined
): Record<string, string> {
  if (!raw || raw.trim() === "") return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (
        EDITABLE_NOTIFICATION_EVENT_SET.has(key) &&
        typeof val === "string" &&
        val.trim().length > 0
      ) {
        clean[key] = val.trim().slice(0, 1000);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function renderStudioMessageTemplate(
  template: string,
  vars: StudioMessageTemplateVars
): string {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (match, rawKey) => {
    const key = String(rawKey).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(vars, key)) return match;
    const val = vars[key];
    return val === null || val === undefined ? "" : String(val);
  });
}
