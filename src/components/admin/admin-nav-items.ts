export interface AdminNavItemConfig {
  href: string;
  label: string;
  description: string;
  iconName:
    | "LayoutDashboard"
    | "Building2"
    | "Layers"
    | "Landmark"
    | "HardDrive"
    | "ShieldCheck";
}

export const ADMIN_NAV_ITEMS: AdminNavItemConfig[] = [
  {
    href: "/admin",
    label: "Visão Global",
    description: "MRR, GMV, split SaaS e saúde das integrações",
    iconName: "LayoutDashboard",
  },
  {
    href: "/admin/tenants",
    label: "Estúdios (Tenants)",
    description: "Assinaturas, cotas R2, suspensão e raio-X",
    iconName: "Building2",
  },
  {
    href: "/admin/plans",
    label: "Planos & Governança",
    description: "Preços, comissão padrão e chaves globais",
    iconName: "Layers",
  },
  {
    href: "/admin/finance",
    label: "Financeiro & Split",
    description: "Transações, split Asaas e contingência de saques",
    iconName: "Landmark",
  },
  {
    href: "/admin/infrastructure",
    label: "R2, Filas & Mensageria",
    description: "Ranking de storage, BullMQ, WhatsApp e logs",
    iconName: "HardDrive",
  },
  {
    href: "/admin/audit",
    label: "Segurança & Auditoria",
    description: "2FA TOTP, equipe Super Admin e logs imutáveis",
    iconName: "ShieldCheck",
  },
];

