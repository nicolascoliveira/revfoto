"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCheck,
  CircleDollarSign,
  Eye,
  FileSignature,
  Images,
  Loader2,
  ReceiptText,
  Settings,
  Wallet,
} from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { cn } from "@/lib/utils";
import { useStudioToast } from "@/components/dashboard/studio-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export interface SerializedStudioNotification {
  id: string;
  category: string;
  triggerEvent: string;
  title: string;
  body: string;
  href: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

const FILTER_TABS = [
  { key: "ALL", label: "Todas" },
  { key: "SALE", label: "Vendas" },
  { key: "CONTRACT", label: "Contratos" },
  { key: "GALLERY", label: "Galerias" },
  { key: "PROPOSAL", label: "Orçamentos" },
] as const;

function formatRelativeTimePt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return "agora";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;
  return dt.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getNotificationIcon(category: string, triggerEvent: string) {
  if (category === "SALE") return CircleDollarSign;
  if (category === "CONTRACT") return FileSignature;
  if (category === "GALLERY") return Images;
  if (category === "FINANCE") return Wallet;
  if (triggerEvent === "PROPOSAL_VIEWED") return Eye;
  if (category === "PROPOSAL") return ReceiptText;
  return Bell;
}

export function StudioNotificationBell({
  initialUnreadCount = 0,
}: {
  initialUnreadCount?: number;
}) {
  const router = useRouter();
  const { notify } = useStudioToast();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [notifications, setNotifications] = useState<
    SerializedStudioNotification[]
  >([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const hydratedRef = useRef(false);

  const loadNotifications = useCallback(
    async (opts?: { silent?: boolean; notifyNew?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const res = await fetchWithSessionGuard(
          "/api/photographer/notifications",
          { cache: "no-store" },
          "photographer"
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          unreadCount: number;
          notifications: SerializedStudioNotification[];
        };
        const incoming = data.notifications ?? [];
        setUnreadCount(data.unreadCount ?? 0);
        setNotifications(incoming);

        if (hydratedRef.current && opts?.notifyNew) {
          const newestUnread = incoming.find(
            (n) => !n.readAt && !seenIdsRef.current.has(n.id)
          );
          if (newestUnread) {
            notify({
              title: newestUnread.title,
              description: newestUnread.body,
              tone:
                newestUnread.triggerEvent === "PAYOUT_FAILED" ||
                newestUnread.triggerEvent === "PAYMENT_OVERDUE"
                  ? "error"
                  : newestUnread.category === "SALE" ||
                      newestUnread.category === "CONTRACT"
                    ? "success"
                    : "info",
            });
          }
        }

        for (const item of incoming) {
          seenIdsRef.current.add(item.id);
        }
        hydratedRef.current = true;
      } catch {
        // Polling silencioso em caso de oscilação de rede
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadNotifications({ silent: true, notifyNew: true });
      }
    }, 30000);

    return () => window.clearInterval(interval);
  }, [loadNotifications]);

  useEffect(() => {
    if (open) {
      void loadNotifications({ silent: notifications.length > 0, notifyNew: false });
    }
  }, [open, loadNotifications, notifications.length]);

  const visibleList = useMemo(() => {
    if (categoryFilter === "ALL") return notifications;
    return notifications.filter((item) => item.category === categoryFilter);
  }, [notifications, categoryFilter]);

  async function handleMarkRead(item: SerializedStudioNotification) {
    if (!item.readAt) {
      setNotifications((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await fetchWithSessionGuard(
          "/api/photographer/notifications",
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "mark_read", id: item.id }),
          },
          "photographer"
        );
      } catch {
        // Ignora erro transitório
      }
    }

    if (item.href) {
      setOpen(false);
      router.push(item.href);
    }
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/notifications",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mark_all_read" }),
        },
        "photographer"
      );
      if (res.ok) {
        const nowIso = new Date().toISOString();
        setNotifications((prev) =>
          prev.map((row) => ({ ...row, readAt: row.readAt ?? nowIso }))
        );
        setUnreadCount(0);
      }
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={
            unreadCount > 0
              ? `Central de notificações (${unreadCount} não lidas)`
              : "Central de notificações"
          }
          className="relative h-10 w-10 rounded-full"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-accent px-1.5 text-sm font-semibold leading-none text-accent-foreground shadow-xs"
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-[360px] sm:w-[420px] p-0 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-foreground">
              Notificações
            </h2>
            {unreadCount > 0 && (
              <Badge variant="default">{unreadCount} nova(s)</Badge>
            )}
          </div>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="h-9 px-2.5 text-sm"
              >
                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                Ler todas
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              aria-label="Configurar alertas do estúdio"
              onClick={() => setOpen(false)}
            >
              <Link href="/settings#studio-notifications">
                <Settings className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        {/* Filtros por categoria */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border px-3 py-2">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCategoryFilter(tab.key)}
              className={cn(
                "shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors cursor-pointer",
                categoryFilter === tab.key
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="max-h-[400px] overflow-y-auto divide-y divide-border">
          {loading && notifications.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando alertas...
            </div>
          ) : visibleList.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-1.5">
              <Bell className="mx-auto h-6 w-6 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">
                Nenhum alerta nesta categoria
              </p>
              <p className="text-sm text-muted-foreground">
                Quando um cliente visualizar propostas, assinar contratos,
                pagar ou selecionar fotos, aparecerá aqui.
              </p>
            </div>
          ) : (
            visibleList.map((item) => {
              const Icon = getNotificationIcon(item.category, item.triggerEvent);
              const isUnread = !item.readAt;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleMarkRead(item)}
                  className={cn(
                    "w-full px-4 py-3.5 text-left transition-colors hover:bg-secondary/60 cursor-pointer flex items-start gap-3",
                    isUnread && "bg-secondary/35"
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border",
                      item.category === "SALE"
                        ? "border-fg-success-border bg-fg-success-bg text-fg-success-text"
                        : item.triggerEvent === "PAYOUT_FAILED" ||
                            item.triggerEvent === "PAYMENT_OVERDUE"
                          ? "border-fg-danger-border bg-fg-danger-bg text-fg-danger-text"
                          : "border-border bg-card text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground leading-snug">
                        {item.title}
                      </p>
                      {isUnread && (
                        <span
                          aria-label="Não lida"
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent"
                        />
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground leading-snug line-clamp-2">
                      {item.body}
                    </p>
                    <p
                      translate="no"
                      className="text-sm text-muted-foreground/80"
                    >
                      {formatRelativeTimePt(item.createdAt)}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
