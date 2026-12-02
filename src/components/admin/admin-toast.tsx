"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type AdminToastTone = "success" | "error" | "info";

interface AdminToastState {
  id: number;
  title: string;
  description?: string;
  tone: AdminToastTone;
}

interface AdminToastContextValue {
  notify: (payload: {
    title: string;
    description?: string;
    tone?: AdminToastTone;
  }) => void;
}

const AdminToastContext = createContext<AdminToastContextValue | null>(null);

export function useAdminToast() {
  const ctx = useContext(AdminToastContext);
  if (!ctx) {
    return {
      notify: () => {},
    };
  }
  return ctx;
}

export function AdminToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<AdminToastState | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    const el = popoverRef.current as (HTMLDivElement & {
      hidePopover?: () => void;
    }) | null;
    if (el && typeof el.hidePopover === "function") {
      try {
        el.hidePopover();
      } catch {
        // Ignora caso o popover já esteja fechado no top layer
      }
    }
    setToast(null);
  }, []);

  const notify = useCallback(
    ({
      title,
      description,
      tone = "success",
    }: {
      title: string;
      description?: string;
      tone?: AdminToastTone;
    }) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      setToast({
        id: Date.now(),
        title,
        description,
        tone,
      });
    },
    []
  );

  useEffect(() => {
    const el = popoverRef.current as (HTMLDivElement & {
      showPopover?: () => void;
      matches?: (selector: string) => boolean;
    }) | null;

    if (!toast || !el) return;

    if (typeof el.showPopover === "function") {
      try {
        if (!el.matches?.(":popover-open")) {
          el.showPopover();
        }
      } catch {
        // Fallback silencioso quando showPopover não está disponível
      }
    }

    timerRef.current = setTimeout(() => {
      dismiss();
    }, 6000);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [toast, dismiss]);

  return (
    <AdminToastContext.Provider value={{ notify }}>
      {children}
      <div
        role="region"
        aria-label="Notificações administrativas"
        aria-live="polite"
      >
        <div
          id="admin-toast-popover"
          ref={popoverRef}
          popover="manual"
          className={cn(
            "admin-toast p-4",
            !toast && "hidden"
          )}
        >
          {toast && (
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                {toast.tone === "success" ? (
                  <CheckCircle2 className="h-5 w-5 text-fg-success-text" aria-hidden="true" />
                ) : toast.tone === "error" ? (
                  <AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
                ) : (
                  <Info className="h-5 w-5 text-accent-text" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-sm text-muted-foreground leading-snug">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                popoverTarget="admin-toast-popover"
                popoverTargetAction="hide"
                onClick={dismiss}
                aria-label="Fechar notificação"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 sm:min-w-9 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </AdminToastContext.Provider>
  );
}

