export interface NavItemConfig {
  label: string;
  href: string;
  description: string;
  iconName:
    | "LayoutDashboard"
    | "Calendar"
    | "Users"
    | "ReceiptText"
    | "FileSignature"
    | "Images"
    | "Wallet"
    | "Settings";
}

export const DASHBOARD_NAV_ITEMS: NavItemConfig[] = [
  {
    label: "Visão Geral",
    href: "/dashboard",
    description: "Indicadores do estúdio, contratos ativos e status operacional.",
    iconName: "LayoutDashboard",
  },
  {
    label: "Agenda",
    href: "/agenda",
    description: "Calendário de ensaios, prazos, bloqueios e feed .ics.",
    iconName: "Calendar",
  },
  {
    label: "Clientes",
    href: "/clients",
    description: "CRM de contratantes, histórico de ensaios e pacotes.",
    iconName: "Users",
  },
  {
    label: "Orçamentos",
    href: "/proposals",
    description: "Propostas interativas com 100% no ato ou entrada flexível.",
    iconName: "ReceiptText",
  },
  {
    label: "Contratos",
    href: "/contracts",
    description: "Templates dinâmicos e assinatura eletrônica com hash SHA-256.",
    iconName: "FileSignature",
  },
  {
    label: "Galerias",
    href: "/galleries",
    description: "Álbuns em Modo A (prova) e Modo B (download imediato).",
    iconName: "Images",
  },
  {
    label: "Financeiro",
    href: "/finance",
    description: "Gateways (Asaas / Mercado Pago), parcelas, extras, despesas e saques Pix.",
    iconName: "Wallet",
  },
  {
    label: "Configurações",
    href: "/settings",
    description: "Dados do estúdio, logo, marca d'água, WhatsApp e modelos de mensagem.",
    iconName: "Settings",
  },
];

