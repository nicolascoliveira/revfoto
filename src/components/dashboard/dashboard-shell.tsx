"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  FileCheck2,
  FileSignature,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Images,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  LogOut,
  Menu,
  Plus,
  ReceiptText,
  Search,
  Settings,
  SlidersHorizontal,
  Users,
  Wallet,
} from "lucide-react";
import { logoutPhotographerAction } from "@/app/(auth)/actions";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  DASHBOARD_NAV_ITEMS,
  type NavItemConfig,
} from "@/components/dashboard/nav-items";
import { StudioNotificationBell } from "@/components/dashboard/studio-notification-bell";
import { StudioToastProvider } from "@/components/dashboard/studio-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn, formatBytesToGb } from "@/lib/utils";
import type {
  GatewayConnectionStatus,
  PaymentProvider,
  PlanTier,
} from "@prisma/client";

export interface DashboardPhotographerProps {
  photographerId: string;
  name: string;
  studioName: string | null;
  logoUrl?: string | null;
  email: string;
  planTier: PlanTier;
  storageUsedBytes: number;
  storageLimitBytes: number;
  activePaymentProvider?: PaymentProvider | null;
  activeGatewayStatus?: GatewayConnectionStatus | null;
  asaasOnboardingStatus: string;
  evolutionConnected: boolean;
  unreadNotificationsCount?: number;
}

const ICONS = {
  LayoutDashboard,
  Calendar,
  Users,
  ReceiptText,
  FileSignature,
  Images,
  Wallet,
  Settings,
} as const;

const DESK_ICONS = {
  LayoutDashboard: LayoutGrid,
  Calendar,
  Users,
  ReceiptText: FileText,
  FileSignature: FileCheck2,
  Images: ImageIcon,
  Wallet,
  Settings: SlidersHorizontal,
} as const;

const DESK_LABELS: Record<string, string> = {
  "/dashboard": "Visão geral",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "RV";
  if (parts.length === 1) return (parts[0] ?? "RV").slice(0, 2).toUpperCase();
  const first = parts[0]?.[0] ?? "R";
  const last = parts[parts.length - 1]?.[0] ?? "V";
  return `${first}${last}`.toUpperCase();
}

function isNavPathMatch(currentPath: string, targetHref: string): boolean {
  const cleanTarget = targetHref.split("?")[0] ?? targetHref;
  return (
    currentPath === cleanTarget || currentPath.startsWith(`${cleanTarget}/`)
  );
}

function NavLinkPendingIndicator({
  href,
  onPendingChange,
}: {
  href: string;
  onPendingChange?: (href: string, pending: boolean) => void;
}) {
  const { pending } = useLinkStatus();

  useEffect(() => {
    onPendingChange?.(href, pending);
    return () => {
      onPendingChange?.(href, false);
    };
  }, [href, pending, onPendingChange]);

  if (!pending) return null;

  return (
    <Loader2
      className="ml-auto h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground"
      aria-hidden="true"
    />
  );
}

function NavLinkItem({
  item,
  active,
  onNavigate,
  onStartNavigate,
  onLinkPendingChange,
  onIntentPrefetch,
  onCancelIntentPrefetch,
}: {
  item: NavItemConfig;
  active: boolean;
  onNavigate?: () => void;
  onStartNavigate?: (href: string) => void;
  onLinkPendingChange?: (href: string, pending: boolean) => void;
  onIntentPrefetch?: (href: string) => void;
  onCancelIntentPrefetch?: () => void;
}) {
  const Icon = ICONS[item.iconName];

  return (
    <Link
      href={item.href}
      prefetch={true}
      onMouseEnter={() => onIntentPrefetch?.(item.href)}
      onFocus={() => onIntentPrefetch?.(item.href)}
      onMouseLeave={onCancelIntentPrefetch}
      onClick={() => {
        onStartNavigate?.(item.href);
        onNavigate?.();
      }}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex min-h-11 lg:min-h-9 items-center gap-2.5 rounded-full px-2 py-1 text-sm font-medium transition-[color,background-color,border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-card text-foreground border border-border shadow-xs font-semibold"
          : "text-muted-foreground hover:bg-card/75 hover:text-foreground border border-transparent"
      )}
    >
      <span
        className={cn(
          "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors",
          active
            ? "bg-accent text-accent-foreground"
            : "bg-secondary/80 text-muted-foreground group-hover:bg-secondary group-hover:text-foreground"
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="truncate">{item.label}</span>
      <NavLinkPendingIndicator
        href={item.href}
        onPendingChange={onLinkPendingChange}
      />
    </Link>
  );
}

function SidebarContent({
  photographer,
  activePath,
  onNavigate,
  onStartNavigate,
  onLinkPendingChange,
  onIntentPrefetch,
  onCancelIntentPrefetch,
  onLogout,
  isLoggingOut,
}: {
  photographer: DashboardPhotographerProps;
  activePath: string;
  onNavigate?: () => void;
  onStartNavigate?: (href: string) => void;
  onLinkPendingChange?: (href: string, pending: boolean) => void;
  onIntentPrefetch?: (href: string) => void;
  onCancelIntentPrefetch?: () => void;
  onLogout: () => void;
  isLoggingOut: boolean;
}) {
  const usedGb = formatBytesToGb(photographer.storageUsedBytes);
  const limitGb = formatBytesToGb(photographer.storageLimitBytes);
  const storagePercent =
    photographer.storageLimitBytes > 0
      ? Math.min(
          100,
          Math.round(
            (photographer.storageUsedBytes / photographer.storageLimitBytes) *
              100
          )
        )
      : 0;
  const gatewayConnected =
    photographer.activeGatewayStatus === "APPROVED";

  return (
    <div className="flex h-full flex-col bg-sidebar">
      {/* Cabeçalho do Estúdio */}
      <div className="px-3.5 pt-3 pb-1.5">
        <div className="px-1">
          <BrandLogo href="/dashboard" tone="dark" />
        </div>
        <div className="mt-2 rounded-2xl border border-border bg-card px-3 py-2 shadow-[var(--fg-shadow-card)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {photographer.logoUrl && (
                <Image
                  src={photographer.logoUrl}
                  alt={`Logo ${photographer.studioName || photographer.name}`}
                  width={26}
                  height={26}
                  unoptimized
                  className="h-6.5 w-6.5 rounded-full object-cover border border-border shrink-0"
                />
              )}
              <p className="text-sm font-semibold text-foreground truncate">
                {photographer.studioName || photographer.name}
              </p>
            </div>
            <Badge variant="info" className="shrink-0 px-2 py-0.5">
              {photographer.planTier}
            </Badge>
          </div>
          {photographer.studioName && (
            <p className="mt-0.5 text-sm text-muted-foreground truncate">
              {photographer.name}
            </p>
          )}
        </div>
      </div>

      {/* Navegação Principal */}
      <nav
        aria-label="Navegação do estúdio"
        className="flex-1 overflow-y-auto px-3 py-1 space-y-0.5"
      >
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const isActive = isNavPathMatch(activePath, item.href);
          return (
            <NavLinkItem
              key={item.href}
              item={item}
              active={isActive}
              onNavigate={onNavigate}
              onStartNavigate={onStartNavigate}
              onLinkPendingChange={onLinkPendingChange}
              onIntentPrefetch={onIntentPrefetch}
              onCancelIntentPrefetch={onCancelIntentPrefetch}
            />
          );
        })}
      </nav>

      {/* Rodapé: Cota R2 + Card Darkroom + Sair */}
      <div className="p-2.5 space-y-2 border-t border-border">
        <div className="rounded-2xl border border-border bg-card px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <HardDrive className="h-4 w-4 text-accent-text shrink-0" />
              Nuvem R2
            </span>
            <span className="text-sm font-semibold text-foreground fg-tabular">
              {usedGb}/{limitGb} GB
            </span>
          </div>
          <Progress
            value={Math.max(storagePercent, 2)}
            aria-label="Uso de armazenamento na nuvem R2"
          />
        </div>

        <div className="rounded-2xl bg-fg-pine px-3 py-2.5 text-fg-cream space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold truncate">
              {photographer.evolutionConnected && gatewayConnected
                ? "Estúdio Conectado"
                : "Ative Automação"}
            </span>
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full shrink-0",
                photographer.evolutionConnected && gatewayConnected
                  ? "bg-accent"
                  : "bg-fg-warning-border"
              )}
              aria-hidden="true"
            />
          </div>
          <Link
            href={photographer.evolutionConnected ? "/finance" : "/settings"}
            onClick={onNavigate}
            className="inline-flex h-8.5 w-full items-center justify-center rounded-full bg-accent px-3 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {photographer.evolutionConnected ? "Ver Recebimentos" : "Configurar Agora"}
          </Link>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onLogout}
          disabled={isLoggingOut}
          className="w-full justify-start gap-2.5 h-9 text-sm bg-card"
        >
          <LogOut className="h-4 w-4 text-muted-foreground" />
          {isLoggingOut ? "Saindo..." : "Sair da conta"}
        </Button>
      </div>
    </div>
  );
}

function ProductionDeskSidebar({
  photographer,
  activePath,
  onNavigate,
  onStartNavigate,
  onLinkPendingChange,
  onIntentPrefetch,
  onCancelIntentPrefetch,
  onOpenCommand,
  onLogout,
  isLoggingOut,
}: {
  photographer: DashboardPhotographerProps;
  activePath: string;
  onNavigate?: () => void;
  onStartNavigate?: (href: string) => void;
  onLinkPendingChange?: (href: string, pending: boolean) => void;
  onIntentPrefetch?: (href: string) => void;
  onCancelIntentPrefetch?: () => void;
  onOpenCommand: () => void;
  onLogout: () => void;
  isLoggingOut: boolean;
}) {
  return (
    <div className="flex h-full flex-col bg-[#F8F8F8] text-[#111111]">
      {/* Marca Fotogem */}
      <div className="px-[19px] pt-[23px]">
        <Link
          href="/dashboard"
          onClick={() => {
            onStartNavigate?.("/dashboard");
            onNavigate?.();
          }}
          className="inline-flex items-center gap-[10px] pl-[4px] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-[#111111] text-[23px] font-bold leading-none text-white"
          >
            f
          </span>
          <span className="text-[23px] font-bold leading-none tracking-[-0.01em] text-[#111111]">
            Fotogem
          </span>
        </Link>

        <div className="mt-[25px] h-px w-full bg-[#DDDDDD]" />

        {/* Bloco do Estúdio (abre menu da conta/logout sob demanda) */}
        <div className="mt-[20px] px-[4px]">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Menu da conta ${photographer.studioName || photographer.name}`}
                className="group w-full cursor-pointer rounded-xl py-0.5 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <p className="truncate text-[16px] font-bold leading-snug text-[#111111]">
                  {photographer.studioName || photographer.name}
                </p>
                <p className="mt-[2px] truncate text-[13px] font-normal leading-normal text-[#5B5B5B]">
                  Área do fotógrafo
                </p>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-0.5">
                  <p className="truncate text-sm font-semibold text-[#111111]">
                    {photographer.name}
                  </p>
                  <p className="truncate text-sm text-[#5B5B5B]">
                    {photographer.email}
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onOpenCommand}>
                <Search className="h-4 w-4 text-[#5B5B5B]" />
                Navegação rápida (Ctrl+K)
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <Settings className="h-4 w-4 text-[#5B5B5B]" />
                  Configurações do estúdio
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/finance">
                  <Wallet className="h-4 w-4 text-[#5B5B5B]" />
                  Carteira e saques
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={onLogout}
                disabled={isLoggingOut}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="h-4 w-4" />
                {isLoggingOut ? "Saindo..." : "Sair da conta"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Navegação Principal */}
      <nav
        aria-label="Navegação do Fotogem"
        className="mt-[28px] flex-1 space-y-[6px] overflow-y-auto px-[15px]"
      >
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const isActive = isNavPathMatch(activePath, item.href);
          const DeskIcon = DESK_ICONS[item.iconName];
          const label = DESK_LABELS[item.href] ?? item.label;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              onMouseEnter={() => onIntentPrefetch?.(item.href)}
              onFocus={() => onIntentPrefetch?.(item.href)}
              onMouseLeave={onCancelIntentPrefetch}
              onClick={() => {
                onStartNavigate?.(item.href);
                onNavigate?.();
              }}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex h-[40px] items-center gap-[10px] rounded-full px-[12px] text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]",
                isActive
                  ? "bg-[#111111] text-white"
                  : "text-[#111111] hover:bg-[#ECECEC]"
              )}
            >
              <DeskIcon
                className="h-[20px] w-[20px] shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="truncate">{label}</span>
              <NavLinkPendingIndicator
                href={item.href}
                onPendingChange={onLinkPendingChange}
              />
            </Link>
          );
        })}
      </nav>

      {/* Rodapé: Status WhatsApp + Revisar disparos */}
      <div className="mt-auto px-[19px] pb-[24px] pt-4">
        <div className="mb-[18px] h-px w-full bg-[#DDDDDD]" />
        <div className="px-[4px]">
          <p className="truncate text-[14px] font-semibold leading-snug text-[#111111]">
            {photographer.evolutionConnected
              ? "WhatsApp conectado"
              : "WhatsApp desconectado"}
          </p>
          <Link
            href="/settings"
            onClick={() => {
              onStartNavigate?.("/settings");
              onNavigate?.();
            }}
            className="mt-[4px] inline-flex items-center gap-1 rounded text-[13px] font-normal text-[#5B5B5B] transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <span>Revisar disparos</span>
            <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

interface QuickCommandItem {
  label: string;
  hint: string;
  href: string;
  group: "Navegação" | "Ação rápida";
  iconName: keyof typeof ICONS | "Plus" | "ArrowRight";
}

const QUICK_COMMANDS: QuickCommandItem[] = [
  ...DASHBOARD_NAV_ITEMS.map((nav) => ({
    label: nav.label,
    hint: nav.href,
    href: nav.href,
    group: "Navegação" as const,
    iconName: nav.iconName,
  })),
  {
    label: "Novo Orçamento",
    hint: "Criar proposta com contrato",
    href: "/proposals?new=1",
    group: "Ação rápida",
    iconName: "Plus",
  },
  {
    label: "Conectar Gateway de Pagamento",
    hint: "Mercado Pago / Recebimentos",
    href: "/finance/onboarding",
    group: "Ação rápida",
    iconName: "ArrowRight",
  },
];

export function DashboardShell({
  photographer,
  children,
}: {
  photographer: DashboardPhotographerProps;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [linkPendingMap, setLinkPendingMap] = useState<Record<string, boolean>>(
    {}
  );
  const [isLoggingOut, startLogout] = useTransition();
  const prefetchedAtRef = useRef<Map<string, number>>(new Map());
  const hoverPrefetchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPendingHref(null);
    setLinkPendingMap({});
  }, [pathname]);

  useEffect(() => {
    return () => {
      if (hoverPrefetchTimerRef.current !== null) {
        window.clearTimeout(hoverPrefetchTimerRef.current);
        hoverPrefetchTimerRef.current = null;
      }
    };
  }, []);

  const handleCancelIntentPrefetch = useCallback(() => {
    if (hoverPrefetchTimerRef.current !== null) {
      window.clearTimeout(hoverPrefetchTimerRef.current);
      hoverPrefetchTimerRef.current = null;
    }
  }, []);

  const handleIntentPrefetch = useCallback(
    (targetHref: string) => {
      const cleanTarget = targetHref.split("?")[0] ?? targetHref;
      if (!cleanTarget || cleanTarget === pathname) return;

      const now = Date.now();
      const lastPrefetchedAt = prefetchedAtRef.current.get(cleanTarget) ?? 0;
      if (now - lastPrefetchedAt < 25_000) return;

      if (hoverPrefetchTimerRef.current !== null) {
        window.clearTimeout(hoverPrefetchTimerRef.current);
      }

      hoverPrefetchTimerRef.current = window.setTimeout(() => {
        hoverPrefetchTimerRef.current = null;
        prefetchedAtRef.current.set(cleanTarget, Date.now());
        router.prefetch(cleanTarget);
      }, 100);
    },
    [pathname, router]
  );

  useEffect(() => {
    if (!pendingHref) return;
    const timer = window.setTimeout(() => {
      setPendingHref(null);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [pendingHref]);

  const handleStartNavigate = useCallback(
    (targetHref: string) => {
      const cleanTarget = targetHref.split("?")[0] ?? targetHref;
      if (cleanTarget === pathname) return;
      setPendingHref(cleanTarget);
    },
    [pathname]
  );

  const handleLinkPendingChange = useCallback(
    (href: string, pending: boolean) => {
      setLinkPendingMap((prev) => {
        if (Boolean(prev[href]) === pending) return prev;
        return { ...prev, [href]: pending };
      });
    },
    []
  );

  const isAnyLinkPending = useMemo(
    () => Object.values(linkPendingMap).some(Boolean),
    [linkPendingMap]
  );
  const isNavigating = Boolean(pendingHref) || isAnyLinkPending;
  const effectiveActivePath = pendingHref ?? pathname;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandQuery("");
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filteredCommands = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return QUICK_COMMANDS;
    return QUICK_COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [commandQuery]);

  const currentNavItem =
    DASHBOARD_NAV_ITEMS.find((item) =>
      isNavPathMatch(effectiveActivePath, item.href)
    ) ?? DASHBOARD_NAV_ITEMS[0];

  // Todas as rotas do painel do fotógrafo usam a Mesa de Produção no desktop (>= 1024px).
  // Mobile (Fase 2) mantém o Drawer e Topbar originais via `lg:hidden`.
  const isProductionDesk = true;

  function handleLogout() {
    startLogout(async () => {
      await logoutPhotographerAction();
    });
  }

  return (
    <StudioToastProvider>
      <div
        className={cn(
          "min-h-screen flex",
          isProductionDesk
            ? "fg-mesa-desk bg-[#F1F1F1] text-[#111111]"
            : "bg-background text-foreground"
        )}
      >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-foreground"
      >
        Pular para o conteúdo principal
      </a>
      {/* Sidebar Desktop Fixa */}
      <aside
        className={cn(
          "hidden lg:block shrink-0 border-r",
          isProductionDesk
            ? "w-[232px] border-[#DDDDDD] bg-[#F8F8F8]"
            : "w-[272px] border-border"
        )}
      >
        <div className="sticky top-0 h-screen">
          {isProductionDesk ? (
            <ProductionDeskSidebar
              photographer={photographer}
              activePath={effectiveActivePath}
              onStartNavigate={handleStartNavigate}
              onLinkPendingChange={handleLinkPendingChange}
              onIntentPrefetch={handleIntentPrefetch}
              onCancelIntentPrefetch={handleCancelIntentPrefetch}
              onOpenCommand={() => {
                setCommandQuery("");
                setCommandOpen(true);
              }}
              onLogout={handleLogout}
              isLoggingOut={isLoggingOut}
            />
          ) : (
            <SidebarContent
              photographer={photographer}
              activePath={effectiveActivePath}
              onStartNavigate={handleStartNavigate}
              onLinkPendingChange={handleLinkPendingChange}
              onIntentPrefetch={handleIntentPrefetch}
              onCancelIntentPrefetch={handleCancelIntentPrefetch}
              onLogout={handleLogout}
              isLoggingOut={isLoggingOut}
            />
          )}
        </div>
      </aside>

      {/* Área Principal */}
      <div className="flex-1 min-w-0 flex flex-col relative">
        {isProductionDesk && isNavigating && (
          <progress
            aria-label="Carregando página"
            className="enquadra-nav-progress fixed inset-x-0 top-0 z-40"
          />
        )}
        {/* Topbar (oculta no desktop em /dashboard conforme Mesa de Produção 5:2) */}
        <header
          className={cn(
            "sticky top-0 z-30 h-16 border-b border-border bg-card/90 backdrop-blur-sm px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3",
            isProductionDesk && "lg:hidden"
          )}
        >
          {isNavigating && (
            <progress
              aria-label="Carregando página"
              className="enquadra-nav-progress absolute inset-x-0 top-0 z-40"
            />
          )}
          <div className="flex items-center gap-3 min-w-0">
            {/* Botão Drawer Mobile */}
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Abrir menu lateral"
                  className="lg:hidden shrink-0 h-11 w-11"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="p-0 w-72">
                <SheetTitle className="sr-only">
                  Menu de navegação do estúdio
                </SheetTitle>
                <SidebarContent
                  photographer={photographer}
                  activePath={effectiveActivePath}
                  onNavigate={() => setMobileMenuOpen(false)}
                  onStartNavigate={handleStartNavigate}
                  onLinkPendingChange={handleLinkPendingChange}
                  onIntentPrefetch={handleIntentPrefetch}
                  onCancelIntentPrefetch={handleCancelIntentPrefetch}
                  onLogout={handleLogout}
                  isLoggingOut={isLoggingOut}
                />
              </SheetContent>
            </Sheet>

            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-foreground truncate">
                {currentNavItem?.label ?? "Visão Geral"}
              </h1>
            </div>
          </div>

          {/* Status Operacionais + Navegação Rápida + Menu do Fotógrafo */}
          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Abrir navegação rápida (Ctrl+K)"
              onClick={() => {
                setCommandQuery("");
                setCommandOpen(true);
              }}
              className="h-10 min-w-10 px-2.5 sm:px-3.5 text-muted-foreground hover:text-foreground"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline text-sm">Ir para...</span>
              <kbd className="hidden xl:inline-flex items-center rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-sm leading-none text-foreground">
                Ctrl K
              </kbd>
            </Button>
            {(() => {
              const isApproved =
                photographer.activeGatewayStatus === "APPROVED";
              const pillLabel = isApproved
                ? "Mercado Pago: Conectado"
                : "Mercado Pago: Pendente";

              return (
                <Link
                  href="/finance/onboarding"
                  className="hidden md:inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-2 w-2 rounded-full",
                      isApproved
                        ? "bg-fg-success-text"
                        : "bg-fg-warning-text"
                    )}
                  />
                  {pillLabel}
                </Link>
              );
            })()}

            <Link
              href="/settings"
              className="hidden md:inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-2 rounded-full",
                  photographer.evolutionConnected
                    ? "bg-fg-success-text"
                    : "bg-muted-foreground/60"
                )}
              />
              WhatsApp:{" "}
              {photographer.evolutionConnected ? "Conectado" : "Offline"}
            </Link>

            <Separator orientation="vertical" className="hidden md:block h-6" />

            <StudioNotificationBell
              initialUnreadCount={photographer.unreadNotificationsCount ?? 0}
            />

            <ThemeToggle />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-2.5 rounded-full border border-border bg-card p-1 pr-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <Avatar className="h-8 w-8">
                    <AvatarFallback>
                      {getInitials(photographer.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden sm:inline max-w-[140px] truncate">
                    {photographer.name.split(" ")[0]}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {photographer.name}
                    </p>
                    <p className="text-sm text-muted-foreground truncate">
                      {photographer.email}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings">
                    <Settings className="h-4 w-4 text-muted-foreground" />
                    Configurações do Estúdio
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/finance">
                    <Wallet className="h-4 w-4 text-muted-foreground" />
                    Carteira & Saques
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  {isLoggingOut ? "Saindo..." : "Sair da conta"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Conteúdo da Rota */}
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            isProductionDesk
              ? "flex-1 w-full max-w-[1208px] mx-auto px-4 py-6 sm:px-6 lg:px-7 lg:pt-[29px] lg:pb-12 focus:outline-none transition-opacity duration-150"
              : "flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto focus:outline-none transition-opacity duration-150",
            isNavigating && "opacity-75"
          )}
        >
          {children}
        </main>
      </div>

      {/* Paleta de Navegação Rápida (Ctrl+K / Cmd+K) */}
      <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          <DialogHeader className="border-b border-border px-5 pt-5 pb-3">
            <DialogTitle>Navegação rápida</DialogTitle>
            <DialogDescription>
              Salte entre módulos ou crie um novo orçamento em segundos.
            </DialogDescription>
          </DialogHeader>
          <div className="p-4 space-y-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                autoFocus
                type="search"
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filteredCommands[0]) {
                    e.preventDefault();
                    const first = filteredCommands[0];
                    setCommandOpen(false);
                    handleStartNavigate(first.href);
                    router.push(first.href);
                  }
                }}
                placeholder="Digite cliente, galeria, orçamento, financeiro..."
                className="pl-10"
              />
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
              {filteredCommands.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Nenhum atalho encontrado para &ldquo;{commandQuery}&rdquo;.
                </p>
              ) : (
                filteredCommands.map((cmd) => {
                  const Icon =
                    cmd.iconName === "Plus"
                      ? Plus
                      : cmd.iconName === "ArrowRight"
                        ? ArrowRight
                        : ICONS[cmd.iconName];
                  return (
                    <button
                      key={`${cmd.group}-${cmd.href}`}
                      type="button"
                      onClick={() => {
                        setCommandOpen(false);
                        handleStartNavigate(cmd.href);
                        router.push(cmd.href);
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block font-semibold text-foreground truncate">
                            {cmd.label}
                          </span>
                          <span className="block text-sm text-muted-foreground truncate">
                            {cmd.hint}
                          </span>
                        </span>
                      </span>
                      <Badge variant="outline" className="shrink-0">
                        {cmd.group}
                      </Badge>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
      </div>
    </StudioToastProvider>
  );
}

