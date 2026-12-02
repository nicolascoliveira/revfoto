export type StudioNotificationCategory =
  | "SALE"
  | "CONTRACT"
  | "PROPOSAL"
  | "GALLERY"
  | "FINANCE"
  | "SYSTEM";

export type PhotographerAlertEvent =
  | "CONTRACT_SIGNED"
  | "CONTRACT_ENTRY_PAID"
  | "INSTALLMENT_PAID"
  | "CONTRACT_COMPLETED"
  | "EXTRA_PHOTOS_PAID"
  | "EXTRA_PHOTOS_ORDER_CREATED"
  | "GALLERY_SELECTION_COMPLETED"
  | "GALLERY_DOWNLOADED"
  | "GALLERY_HIGHRES_ARCHIVED"
  | "PROPOSAL_VIEWED"
  | "PROPOSAL_EXPIRED"
  | "PAYMENT_OVERDUE"
  | "PAYOUT_DONE"
  | "PAYOUT_FAILED"
  | "EVENT_REMINDER";

export interface PhotographerAlertPreferenceDef {
  event: PhotographerAlertEvent;
  category: StudioNotificationCategory;
  label: string;
  description: string;
  defaultWhatsAppEnabled: boolean;
}

export const PHOTOGRAPHER_ALERT_PREF_DEFS: PhotographerAlertPreferenceDef[] = [
  {
    event: "CONTRACT_SIGNED",
    category: "CONTRACT",
    label: "Contrato assinado pelo cliente",
    description: "Aviso imediato assim que o cliente conclui a assinatura digital.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "CONTRACT_ENTRY_PAID",
    category: "SALE",
    label: "Entrada (sinal) paga — reserva confirmada",
    description: "Confirmação de venda da entrada via Pix, Cartão ou Boleto.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "INSTALLMENT_PAID",
    category: "SALE",
    label: "Parcela restante paga",
    description: "Notifica quando uma parcela futura do contrato é quitada.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "CONTRACT_COMPLETED",
    category: "SALE",
    label: "Contrato 100% quitado",
    description: "Venda totalmente finalizada e downloads pendentes liberados.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "EXTRA_PHOTOS_PAID",
    category: "SALE",
    label: "Venda de fotos extras confirmada",
    description: "Pagamento confirmado de fotos adicionais escolhidas na galeria.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "GALLERY_SELECTION_COMPLETED",
    category: "GALLERY",
    label: "Seleção de fotos finalizada (Modos A e B)",
    description: "Cliente concluiu a escolha das fotos e enviou a lista ao estúdio.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "EXTRA_PHOTOS_ORDER_CREATED",
    category: "GALLERY",
    label: "Checkout de fotos extras iniciado",
    description: "Cliente escolheu fotos extras e abriu a tela de pagamento.",
    defaultWhatsAppEnabled: false,
  },
  {
    event: "PROPOSAL_VIEWED",
    category: "PROPOSAL",
    label: "Orçamento visualizado pelo cliente",
    description: "Primeira abertura do link público da proposta pelo cliente.",
    defaultWhatsAppEnabled: false,
  },
  {
    event: "GALLERY_DOWNLOADED",
    category: "GALLERY",
    label: "Cliente baixou as fotos finais / ZIP",
    description: "Confirmação do primeiro download em alta resolução na galeria.",
    defaultWhatsAppEnabled: false,
  },
  {
    event: "GALLERY_HIGHRES_ARCHIVED",
    category: "GALLERY",
    label: "Reciclagem automática de alta resolução no R2",
    description:
      "Aviso quando uma galeria entregue conclui o ciclo do plano, libera espaço R2 e mantém o álbum WebP online.",
    defaultWhatsAppEnabled: false,
  },
  {
    event: "PAYOUT_DONE",
    category: "FINANCE",
    label: "Saque Pix concluído",
    description: "Transferência de saldo para sua conta bancária confirmada.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "PAYOUT_FAILED",
    category: "FINANCE",
    label: "Falha em solicitação de saque",
    description: "Alerta prioritário caso um saque Pix seja recusado pelo banco.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "PAYMENT_OVERDUE",
    category: "FINANCE",
    label: "Parcela entrou em atraso",
    description: "Aviso quando uma cobrança ultrapassa a data de vencimento.",
    defaultWhatsAppEnabled: true,
  },
  {
    event: "PROPOSAL_EXPIRED",
    category: "PROPOSAL",
    label: "Orçamento expirou sem assinatura",
    description: "Alerta para você fazer follow-up ou estender a validade.",
    defaultWhatsAppEnabled: false,
  },
  {
    event: "EVENT_REMINDER",
    category: "SYSTEM",
    label: "Lembrete de ensaio nas próximas 48h",
    description: "Resumo de agenda para ensaios confirmados se aproximando.",
    defaultWhatsAppEnabled: true,
  },
];

export type PhotographerNotificationPreferences = Record<
  PhotographerAlertEvent,
  boolean
>;

export const DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS: PhotographerNotificationPreferences =
  PHOTOGRAPHER_ALERT_PREF_DEFS.reduce((acc, def) => {
    acc[def.event] = def.defaultWhatsAppEnabled;
    return acc;
  }, {} as PhotographerNotificationPreferences);

export function parsePhotographerNotificationPreferences(
  raw: string | null | undefined
): PhotographerNotificationPreferences {
  const result: PhotographerNotificationPreferences = {
    ...DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS,
  };
  if (!raw || raw.trim() === "") return result;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return result;
    }
    const obj = parsed as Record<string, unknown>;
    for (const def of PHOTOGRAPHER_ALERT_PREF_DEFS) {
      if (typeof obj[def.event] === "boolean") {
        result[def.event] = obj[def.event] as boolean;
      }
    }
    return result;
  } catch {
    return result;
  }
}

export function serializePhotographerNotificationPreferences(
  prefs: Partial<Record<string, boolean>>
): string {
  const normalized: PhotographerNotificationPreferences = {
    ...DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS,
  };
  for (const def of PHOTOGRAPHER_ALERT_PREF_DEFS) {
    if (typeof prefs[def.event] === "boolean") {
      normalized[def.event] = prefs[def.event] as boolean;
    }
  }
  return JSON.stringify(normalized);
}

export function shouldSendPhotographerExternalAlert(
  prefs: PhotographerNotificationPreferences,
  event: PhotographerAlertEvent
): boolean {
  return prefs[event] ?? DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS[event] ?? true;
}

export const STUDIO_NOTIFICATION_CATEGORY_META: Record<
  StudioNotificationCategory,
  { label: string }
> = {
  SALE: { label: "Vendas" },
  CONTRACT: { label: "Contratos" },
  PROPOSAL: { label: "Orçamentos" },
  GALLERY: { label: "Galerias" },
  FINANCE: { label: "Financeiro" },
  SYSTEM: { label: "Agenda & Sistema" },
};
