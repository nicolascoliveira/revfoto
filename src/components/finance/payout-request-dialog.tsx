"use client";

import { useState } from "react";
import { AlertCircle, ArrowDownToLine, Loader2 } from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { formatCurrencyBrl } from "@/lib/utils";
import { payoutRequestSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PayoutRequestDialog({
  open,
  onOpenChange,
  availableBalance,
  pixKeyType,
  pixKey,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  availableBalance: number;
  pixKeyType: string | null;
  pixKey: string | null;
  onSuccess: () => void;
}) {
  const [amountInput, setAmountInput] = useState(() =>
    availableBalance > 0 ? availableBalance.toFixed(2) : ""
  );
  const [description, setDescription] = useState("Saque Painel Fotógrafo");
  const [totpCode, setTotpCode] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function parseNumericAmount(raw: string): number {
    const cleaned = raw.trim().replace(/\s+/g, "").replace(",", ".");
    return Number(cleaned);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);

    const parsedNumeric = parseNumericAmount(amountInput);
    const cleanedTotp = totpCode.replace(/\D/g, "");
    const validated = payoutRequestSchema.safeParse({
      amount: parsedNumeric,
      description,
      ...(cleanedTotp ? { totpCode: cleanedTotp } : {}),
    });

    if (!validated.success) {
      const flat = validated.error.flatten().fieldErrors;
      setErrorMsg(
        flat.amount?.[0] || flat.description?.[0] || "Valor de saque inválido."
      );
      requestAnimationFrame(() => {
        document.getElementById("payout-amount-input")?.focus();
      });
      return;
    }

    if (validated.data.amount > availableBalance + 0.001) {
      setErrorMsg(
        `O valor solicitado (${formatCurrencyBrl(validated.data.amount)}) excede o saldo disponível (${formatCurrencyBrl(availableBalance)}).`
      );
      requestAnimationFrame(() => {
        document.getElementById("payout-amount-input")?.focus();
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetchWithSessionGuard(
        "/api/finance/payouts",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(validated.data),
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(data?.error || "Não foi possível solicitar o saque.");
        return;
      }

      onOpenChange(false);
      onSuccess();
    } catch {
      setErrorMsg("Erro de rede ao solicitar transferência Pix.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-medium">
            Solicitar Saque via Pix
          </DialogTitle>
          <DialogDescription>
            Dispara uma transferência Pix da sua carteira Asaas conectada para a
            chave Pix cadastrada.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} method="POST" noValidate className="space-y-4">
          <div className="rounded-xl border border-border bg-secondary/40 p-4 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Saldo disponível agora</span>
              <strong className="text-lg font-semibold text-foreground tabular-nums">
                {formatCurrencyBrl(availableBalance)}
              </strong>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              <span className="text-muted-foreground">Destino Pix</span>
              <span className="font-mono text-sm font-medium text-foreground break-all">
                {pixKey ? `${pixKeyType ?? "PIX"} · ${pixKey}` : "Não configurada"}
              </span>
            </div>
          </div>

          {errorMsg && (
            <div
              id="payout-form-error"
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{errorMsg}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="payout-amount-input">
                Valor do Saque (R$) <span aria-hidden="true">*</span>
              </Label>
              {availableBalance > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setErrorMsg(null);
                    setAmountInput(availableBalance.toFixed(2));
                  }}
                >
                  Sacar total ({formatCurrencyBrl(availableBalance)})
                </Button>
              )}
            </div>
            <Input
              id="payout-amount-input"
              name="amount"
              type="text"
              inputMode="decimal"
              required
              value={amountInput}
              placeholder="0,00"
              aria-invalid={errorMsg ? "true" : "false"}
              aria-describedby={errorMsg ? "payout-form-error" : undefined}
              onChange={(e) => {
                setErrorMsg(null);
                setAmountInput(e.target.value);
              }}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="payout-description-input">Identificação no extrato</Label>
            <Input
              id="payout-description-input"
              name="description"
              type="text"
              value={description}
              maxLength={120}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="payout-totp-input">
              Código 2FA do autenticador (se ativado em Configurações)
            </Label>
            <Input
              id="payout-totp-input"
              name="totpCode"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={totpCode}
              placeholder="000000 (opcional)"
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="font-mono tracking-widest"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="accent" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Transferindo...
                </>
              ) : (
                <>
                  <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                  Confirmar Saque Pix
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

