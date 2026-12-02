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

export type StudioToastTone = "success" | "error" | "info";

interface StudioToastState {
  id: number;
  title: string;
  description?: string;
  tone: StudioToastTone;
}

interface StudioToastContextValue {
  notify: (payload: {
    title: string;
    description?: string;
    tone?: StudioToastTone;
  }) => void;
}

const StudioToastContext = createContext<StudioToastContextValue | null>(null);

export function useStudioToast() {
  const ctx = useContext(StudioToastContext);
  if (!ctx) {
    return {
      notify: () => {},
    };
  }
  return ctx;
}

/** Provedor global de notificações Top-Layer acessível para o painel do estúdio. */
export function StudioToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<StudioToastState | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    const el = popoverRef.current as
      | (HTMLDivElement & { hidePopover?: () => void })
      | null;
    if (el && typeof el.hidePopover === "function") {
      try {
        el.hidePopover();
      } catch {
        // Popover já encerrado no top layer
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
      tone?: StudioToastTone;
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
    const el = popoverRef.current as
      | (HTMLDivElement & {
          showPopover?: () => void;
          matches?: (selector: string) => boolean;
        })
      | null;

    if (!toast || !el) return;

    if (typeof el.showPopover === "function") {
      try {
        if (!el.matches?.(":popover-open")) {
          el.showPopover();
        }
      } catch {
        // Fallback quando Popover API não está ativa
      }
    }

    timerRef.current = setTimeout(() => {
      dismiss();
    }, 4500);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [toast, dismiss]);

  return (
    <StudioToastContext.Provider value={{ notify }}>
      {children}
      <div
        role="region"
        aria-label="Notificações do estúdio"
        aria-live="polite"
      >
        <div
          id="studio-toast-popover"
          ref={popoverRef}
          popover="manual"
          className={cn("admin-toast p-4", !toast && "hidden")}
        >
          {toast && (
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                {toast.tone === "success" ? (
                  <CheckCircle2
                    className="h-5 w-5 text-fg-success-text"
                    aria-hidden="true"
                  />
                ) : toast.tone === "error" ? (
                  <AlertCircle
                    className="h-5 w-5 text-destructive"
                    aria-hidden="true"
                  />
                ) : (
                  <Info
                    className="h-5 w-5 text-accent-text"
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                popoverTarget="studio-toast-popover"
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
    </StudioToastContext.Provider>
  );
}
