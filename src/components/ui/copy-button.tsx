"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import { useStudioToast } from "@/components/dashboard/studio-toast";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function legacyCopyText(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText =
    "position:fixed;inset-block-start:0;opacity:0;pointer-events:none;";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
}

/**
 * Botão de cópia acessível: mantém foco preservado durante feedback, oferece fallback
 * síncrono quando Clipboard API é negada e anuncia resultado via live region externa.
 */
export function CopyButton({
  text,
  label = "Copiar",
  copiedLabel = "Copiado",
  ariaLabel,
  variant = "outline",
  size = "sm",
  className,
}: CopyButtonProps) {
  const { notify } = useStudioToast();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [liveMessage, setLiveMessage] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenRef = useRef("");

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    if (!text) return;

    if (timerRef.current) clearTimeout(timerRef.current);

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = legacyCopyText(text);
      }
    } catch {
      ok = legacyCopyText(text);
    }

    let announcement = ok ? copiedLabel : "Falha ao copiar";
    if (announcement === lastSpokenRef.current) {
      announcement += "\u00A0";
    }
    lastSpokenRef.current = announcement;

    setStatus(ok ? "copied" : "failed");
    setLiveMessage("");
    requestAnimationFrame(() => setLiveMessage(announcement));
    notify({
      title: ok ? copiedLabel : "Falha ao copiar",
      description: ok ? (ariaLabel || "Conteúdo copiado para a área de transferência.") : undefined,
      tone: ok ? "success" : "error",
    });

    timerRef.current = setTimeout(() => {
      setStatus("idle");
      setLiveMessage("");
    }, 2200);
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={handleCopy}
        aria-label={ariaLabel}
        data-copied={status === "copied" ? "" : undefined}
        data-failed={status === "failed" ? "" : undefined}
        className={cn("min-h-11 min-w-11 sm:min-h-9 sm:min-w-9", className)}
      >
        {status === "copied" ? (
          <Check className="h-4 w-4 text-fg-success-text" aria-hidden="true" />
        ) : status === "failed" ? (
          <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
        <span>
          {status === "copied"
            ? copiedLabel
            : status === "failed"
              ? "Erro ao copiar"
              : label}
        </span>
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </span>
    </span>
  );
}

