"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  HardDrive,
  Landmark,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { logoutAdminAction } from "@/app/(auth)/actions";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  ADMIN_NAV_ITEMS,
  type AdminNavItemConfig,
} from "@/components/admin/admin-nav-items";
import { AdminToastProvider } from "@/components/admin/admin-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export interface AdminShellProps {
  admin: {
    adminId: string;
    name: string;
    email: string;
    twoFactorEnabled: boolean;
  };
  platformStatus: {
    platformName: string;
    maintenanceMode: boolean;
    allowPublicSignups: boolean;
  };
  children: React.ReactNode;
}

const ICONS = {
  LayoutDashboard,
  Building2,
  Layers,
  Landmark,
  HardDrive,
  ShieldCheck,
} as const;

const ADMIN_DESK_LABELS: Record<string, string> = {
  "/admin": "Visão global",
  "/admin/tenants": "Estúdios",
  "/admin/plans": "Planos",
  "/admin/finance": "Financeiro",
  "/admin/infrastructure": "Infraestrutura",
  "/admin/audit": "Auditoria",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SA";
  if (parts.length === 1) return (parts[0] ?? "SA").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? "S"}${parts[parts.length - 1]?.[0] ?? "A"}`.toUpperCase();
}

function isNavActive(pathname: string, href: string): boolean {
  if (href === "/admin") {
    return pathname === "/admin";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function AdminNavLinkPendingIndicator({
  href,
  onPendingChange,
}: {
  href: string;
  onPendingChange: (href: string, pending: boolean) => void;
}) {
  const { pending } = useLinkStatus();

  useEffect(() => {
    onPendingChange(href, pending);
    return () => {
      onPendingChange(href, false);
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

function AdminNavLink({
  item,
  active,
  isPending,
  onNavigate,
  onPendingChange,
  onIntentPrefetch,
  onCancelIntentPrefetch,
}: {
  item: AdminNavItemConfig;
  active: boolean;
  isPending?: boolean;
  onNavigate?: (href: string) => void;
  onPendingChange: (href: string, pending: boolean) => void;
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
      onClick={() => onNavigate?.(item.href)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex min-h-11 items-center gap-3 rounded-full px-2.5 py-1.5 text-sm font-medium transition-[color,background-color,border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-card text-foreground border border-border shadow-xs font-semibold"
          : "text-muted-foreground hover:bg-card/75 hover:text-foreground border border-transparent",
        isPending && !active && "bg-card/75 text-foreground"
      )}
    >
      <span
        className={cn(
          "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors",
          active
            ? "bg-accent text-accent-foreground"
            : "bg-secondary/80 text-muted-foreground group-hover:bg-secondary group-hover:text-foreground"
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="truncate">{item.label}</span>
      <AdminNavLinkPendingIndicator
        href={item.href}
        onPendingChange={onPendingChange}
      />
    </Link>
  );
}

function AdminSidebar({
  admin,
  platformStatus,
  pathname,
  pendingHref,
  onPendingChange,
  onIntentPrefetch,
  onCancelIntentPrefetch,
  onNavigate,
  onLogout,
  isLoggingOut,
}: {
  admin: AdminShellProps["admin"];
  platformStatus: AdminShellProps["platformStatus"];
  pathname: string;
  pendingHref: string | null;
  onPendingChange: (href: string, pending: boolean) => void;
  onIntentPrefetch?: (href: string) => void;
  onCancelIntentPrefetch?: () => void;
  onNavigate?: (href: string) => void;
  onLogout: () => void;
  isLoggingOut: boolean;
}) {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-16 items-center justify-between gap-2 border-b border-border px-5">
        <BrandLogo href="/admin" />
        <span className="inline-flex items-center rounded-full bg-accent px-3 py-0.5 text-sm font-semibold text-accent-foreground">
          Admin
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-1">
        {ADMIN_NAV_ITEMS.map((item) => {
          const isRouteActive = isNavActive(pathname, item.href);
          const isTargetPending = pendingHref === item.href;
          const active = pendingHref ? isTargetPending : isRouteActive;
          return (
            <AdminNavLink
              key={item.href}
              item={item}
              active={active}
              isPending={isTargetPending}
              onNavigate={onNavigate}
              onPendingChange={onPendingChange}
              onIntentPrefetch={onIntentPrefetch}
              onCancelIntentPrefetch={onCancelIntentPrefetch}
            />
          );
        })}
      </div>

      <div className="border-t border-border p-3.5 space-y-2.5">
        <div className="rounded-[20px] bg-fg-pine p-4 text-fg-cream space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">
              Estado da Plataforma
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-semibold",
                platformStatus.maintenanceMode
                  ? "bg-fg-warning-bg text-fg-warning-text"
                  : "bg-accent text-accent-foreground"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-2 rounded-full",
                  platformStatus.maintenanceMode
                    ? "bg-fg-warning-text"
                    : "bg-accent-foreground"
                )}
              />
              {platformStatus.maintenanceMode ? "Manutenção" : "Operando"}
            </span>
          </div>
          <p className="text-sm text-fg-cream-muted">
            Cadastros públicos:{" "}
            <strong className="font-semibold text-fg-cream">
              {platformStatus.allowPublicSignups ? "Abertos" : "Fechados"}
            </strong>
          </p>
        </div>

        <Link
          href="/admin/audit"
          prefetch={true}
          onClick={() => onNavigate?.("/admin/audit")}
          className={cn(
            "flex min-h-11 items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-sm transition-colors",
            admin.twoFactorEnabled
              ? "border-fg-success-border bg-fg-success-bg text-fg-success-text"
              : "border-fg-warning-border bg-fg-warning-bg text-fg-warning-text"
          )}
        >
          <span className="flex items-center gap-2 font-semibold">
            {admin.twoFactorEnabled ? (
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {admin.twoFactorEnabled ? "2FA TOTP ativo" : "Ativar 2FA TOTP"}
          </span>
          <span className="text-sm underline">Gerir</span>
        </Link>

        <Button
          type="button"
          variant="outline"
          onClick={onLogout}
          disabled={isLoggingOut}
          className="min-h-11 w-full justify-start gap-2.5 text-sm bg-card cursor-pointer"
        >
          <LogOut className="h-4 w-4 text-muted-foreground" />
          {isLoggingOut ? "Encerrando sessão..." : "Sair do Super Admin"}
        </Button>
      </div>
    </div>
  );
}

function AdminProductionSidebar({
  admin,
  platformStatus,
  pathname,
  pendingHref,
  onPendingChange,
  onIntentPrefetch,
  onCancelIntentPrefetch,
  onNavigate,
  onLogout,
  isLoggingOut,
}: {
  admin: AdminShellProps["admin"];
  platformStatus: AdminShellProps["platformStatus"];
  pathname: string;
  pendingHref: string | null;
  onPendingChange: (href: string, pending: boolean) => void;
  onIntentPrefetch?: (href: string) => void;
  onCancelIntentPrefetch?: () => void;
  onNavigate?: (href: string) => void;
  onLogout: () => void;
  isLoggingOut: boolean;
}) {
  return (
    <div className="flex h-full flex-col bg-[#F8F8F8] text-[#111111]">
      {/* Marca Fotogem */}
      <div className="px-[19px] pt-[23px]">
        <Link
          href="/admin"
          onClick={() => onNavigate?.("/admin")}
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

        {/* Bloco Super Admin (abre menu da conta/logout) */}
        <div className="mt-[20px] px-[4px]">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Menu do administrador ${admin.name}`}
                className="group w-full cursor-pointer rounded-xl py-0.5 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <p className="truncate text-[16px] font-bold leading-snug text-[#111111]">
                  {admin.name}
                </p>
                <p className="mt-[2px] truncate text-[13px] font-normal leading-normal text-[#5B5B5B]">
                  Super Admin · Plataforma
                </p>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-0.5">
                  <p className="truncate text-sm font-semibold text-[#111111]">
                    {admin.name}
                  </p>
                  <p className="truncate text-sm text-[#5B5B5B]">{admin.email}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/admin/plans">
                  <Layers className="h-4 w-4 text-[#5B5B5B]" />
                  Planos e governança
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/admin/audit">
                  <ShieldCheck className="h-4 w-4 text-[#5B5B5B]" />
                  Segurança e 2FA TOTP
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={onLogout}
                disabled={isLoggingOut}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="h-4 w-4" />
                {isLoggingOut ? "Saindo..." : "Sair do Super Admin"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Navegação Administrativa */}
      <nav
        aria-label="Navegação administrativa do Fotogem"
        className="mt-[28px] flex-1 space-y-[6px] overflow-y-auto px-[15px]"
      >
        {ADMIN_NAV_ITEMS.map((item) => {
          const isRouteActive = isNavActive(pathname, item.href);
          const isTargetPending = pendingHref === item.href;
          const active = pendingHref ? isTargetPending : isRouteActive;
          const Icon = ICONS[item.iconName];
          const label = ADMIN_DESK_LABELS[item.href] ?? item.label;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              onMouseEnter={() => onIntentPrefetch?.(item.href)}
              onFocus={() => onIntentPrefetch?.(item.href)}
              onMouseLeave={onCancelIntentPrefetch}
              onClick={() => onNavigate?.(item.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-[40px] items-center gap-[10px] rounded-full px-[12px] text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]",
                active
                  ? "bg-[#111111] text-white"
                  : "text-[#111111] hover:bg-[#ECECEC]"
              )}
            >
              <Icon
                className="h-[20px] w-[20px] shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="truncate">{label}</span>
              <AdminNavLinkPendingIndicator
                href={item.href}
                onPendingChange={onPendingChange}
              />
            </Link>
          );
        })}
      </nav>

      {/* Rodapé: Status da Plataforma + 2FA */}
      <div className="mt-auto px-[19px] pb-[24px] pt-4">
        <div className="mb-[18px] h-px w-full bg-[#DDDDDD]" />
        <div className="px-[4px]">
          <p className="truncate text-[14px] font-semibold leading-snug text-[#111111]">
            {platformStatus.maintenanceMode
              ? "Modo manutenção"
              : "Plataforma operando"}
          </p>
          <Link
            href="/admin/audit"
            onClick={() => onNavigate?.("/admin/audit")}
            className="mt-[4px] inline-flex items-center gap-1 rounded text-[13px] font-normal text-[#5B5B5B] transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <span>
              {admin.twoFactorEnabled ? "2FA TOTP ativo" : "Ativar 2FA TOTP"}
            </span>
            <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

export function AdminShell({
  admin,
  platformStatus,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoggingOut, startLogout] = useTransition();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [linkPendingMap, setLinkPendingMap] = useState<Record<string, boolean>>({});
  const prefetchedAtRef = useRef<Map<string, number>>(new Map());
  const hoverPrefetchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPendingHref(null);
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

  const handlePendingChange = useCallback((href: string, pending: boolean) => {
    setLinkPendingMap((prev) => {
      if (Boolean(prev[href]) === pending) return prev;
      if (!pending) {
        const next = { ...prev };
        delete next[href];
        return next;
      }
      return { ...prev, [href]: true };
    });
  }, []);

  const handleStartNavigate = useCallback(
    (href: string) => {
      if (href !== pathname) {
        setPendingHref(href);
      }
    },
    [pathname]
  );

  const isNavigating = useMemo(
    () => Boolean(pendingHref) || Object.keys(linkPendingMap).length > 0,
    [pendingHref, linkPendingMap]
  );

  const currentNavItem =
    ADMIN_NAV_ITEMS.find((item) => isNavActive(pathname, item.href)) ??
    ADMIN_NAV_ITEMS[0];

  function handleLogout() {
    startLogout(async () => {
      await logoutAdminAction();
    });
  }

  return (
    <AdminToastProvider>
      <div className="fg-mesa-desk min-h-screen flex bg-[#F1F1F1] text-[#111111]">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[#111111] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
        >
          Pular para o conteúdo principal
        </a>
        {/* Sidebar Desktop Fixa (232px Mesa de Produção) */}
        <aside className="hidden lg:block w-[232px] shrink-0 border-r border-[#DDDDDD] bg-[#F8F8F8]">
          <div className="sticky top-0 h-screen">
            <AdminProductionSidebar
              admin={admin}
              platformStatus={platformStatus}
              pathname={pathname}
              pendingHref={pendingHref}
              onPendingChange={handlePendingChange}
              onIntentPrefetch={handleIntentPrefetch}
              onCancelIntentPrefetch={handleCancelIntentPrefetch}
              onNavigate={handleStartNavigate}
              onLogout={handleLogout}
              isLoggingOut={isLoggingOut}
            />
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col relative">
          {isNavigating && (
            <progress
              aria-label="Carregando página"
              className="enquadra-nav-progress fixed inset-x-0 top-0 z-40"
            />
          )}
          <header className="sticky top-0 z-30 h-16 border-b border-border bg-card/90 backdrop-blur-sm px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 lg:hidden">
            {isNavigating && (
              <progress
                aria-label="Carregando página"
                className="enquadra-nav-progress absolute inset-x-0 top-0 z-40"
              />
            )}
            <div className="flex items-center gap-3 min-w-0">
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Abrir navegação administrativa"
                    className="lg:hidden shrink-0 h-11 w-11"
                  >
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="p-0 w-72">
                  <SheetTitle className="sr-only">
                    Navegação do Super Admin
                  </SheetTitle>
                  <AdminSidebar
                    admin={admin}
                    platformStatus={platformStatus}
                    pathname={pathname}
                    pendingHref={pendingHref}
                    onPendingChange={handlePendingChange}
                    onIntentPrefetch={handleIntentPrefetch}
                    onCancelIntentPrefetch={handleCancelIntentPrefetch}
                    onNavigate={(href) => {
                      handleStartNavigate(href);
                      setMobileMenuOpen(false);
                    }}
                    onLogout={handleLogout}
                    isLoggingOut={isLoggingOut}
                  />
                </SheetContent>
              </Sheet>

              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-semibold text-foreground truncate">
                  {currentNavItem?.label ?? "Centro de Comando"}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {platformStatus.maintenanceMode && (
                <Link
                  href="/admin/plans"
                  className="hidden md:inline-flex min-h-10 items-center gap-2 rounded-full border border-fg-warning-border bg-fg-warning-bg px-3 py-1 text-sm font-medium text-fg-warning-text"
                >
                  <Wrench className="h-4 w-4" aria-hidden="true" />
                  Modo Manutenção
                </Link>
              )}

              <Link
                href="/admin/audit"
                className="hidden md:inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1 text-sm font-medium text-foreground hover:bg-secondary transition-colors"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2 w-2 rounded-full",
                    admin.twoFactorEnabled
                      ? "bg-fg-success-text"
                      : "bg-fg-warning-text"
                  )}
                />
                {admin.twoFactorEnabled ? "2FA Ativo" : "2FA Desativado"}
              </Link>

              <Separator orientation="vertical" className="hidden md:block h-6" />

              <ThemeToggle />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center gap-2.5 rounded-full border border-border bg-card px-2 pr-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <Avatar className="h-8 w-8">
                      <AvatarFallback>{getInitials(admin.name)}</AvatarFallback>
                    </Avatar>
                    <span className="hidden sm:inline max-w-[140px] truncate">
                      {admin.name.split(" ")[0]}
                    </span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-1">
                      <p className="text-sm font-semibold text-foreground truncate">
                        {admin.name}
                      </p>
                      <p className="text-sm text-muted-foreground truncate">
                        {admin.email}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/admin/plans">
                      <Layers className="h-4 w-4 text-muted-foreground" />
                      Planos & Governança
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/admin/audit">
                      <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                      Segurança & 2FA TOTP
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={handleLogout}
                    disabled={isLoggingOut}
                    className="text-destructive focus:text-destructive"
                  >
                    <LogOut className="h-4 w-4" />
                    {isLoggingOut ? "Saindo..." : "Encerrar sessão"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main
            id="main-content"
            tabIndex={-1}
            className={cn(
              "flex-1 w-full max-w-[1208px] mx-auto px-4 py-6 sm:px-6 lg:px-7 lg:pt-[29px] lg:pb-12 focus:outline-none transition-opacity duration-150",
              isNavigating && "opacity-75"
            )}
          >
            {children}
          </main>
        </div>
      </div>
    </AdminToastProvider>
  );
}

