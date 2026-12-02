"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PhotographerTwoFactorCard({
  initialEnabled,
  email,
}: {
  initialEnabled: boolean;
  email: string;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [setupData, setSetupData] = useState<{
    setupToken: string;
    secret: string;
    qrDataUrl: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleStartSetup() {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/security/2fa",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "setup" }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível gerar o QR Code 2FA.");
        return;
      }
      setSetupData({
        setupToken: data.setupToken,
        secret: data.secret,
        qrDataUrl: data.qrDataUrl,
      });
    } catch {
      setErrorMsg("Falha de conexão ao preparar 2FA.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!setupData) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/security/2fa",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "enable",
            setupToken: setupData.setupToken,
            totpCode,
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Código 2FA inválido.");
        return;
      }
      setEnabled(true);
      setSetupData(null);
      setTotpCode("");
      setSuccessMsg(
        "2FA TOTP ativado! A partir de agora, solicitações de saque Pix exigirão o código de 6 dígitos."
      );
      router.refresh();
    } catch {
      setErrorMsg("Erro ao ativar 2FA.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/security/2fa",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "disable",
            totpCode,
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Código inválido para desativar 2FA.");
        return;
      }
      setEnabled(false);
      setTotpCode("");
      setSuccessMsg("Autenticação em duas etapas desativada neste estúdio.");
      router.refresh();
    } catch {
      setErrorMsg("Erro ao desativar 2FA.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-accent-text" />
              Segurança Financeira · Autenticação em Duas Etapas (2FA TOTP)
            </CardTitle>
            <CardDescription>
              Proteja transferências e saques Pix exigindo um código de 6 dígitos gerado pelo
              seu aplicativo autenticador ({email}).
            </CardDescription>
          </div>
          <Badge variant={enabled ? "success" : "secondary"}>
            {enabled ? "2FA Ativo" : "2FA Desativado"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
            <p>{errorMsg}</p>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-fg-success-border bg-fg-success-bg px-3.5 py-2.5 text-sm text-fg-success-text"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-fg-success-text mt-0.5" aria-hidden="true" />
            <p>{successMsg}</p>
          </div>
        )}

        {!enabled && !setupData && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Ativar TOTP no Google Authenticator, Authy ou 1Password
              </p>
              <p className="text-sm text-muted-foreground">
                Com o 2FA ativo, nenhuma transferência Pix de saldo pode ser disparada sem o
                código temporário do seu celular.
              </p>
            </div>
            <Button
              type="button"
              variant="accent"
              className="min-h-11 shrink-0"
              disabled={busy}
              onClick={() => void handleStartSetup()}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              Configurar 2FA Agora
            </Button>
          </div>
        )}

        {!enabled && setupData && (
          <form
            onSubmit={handleEnableSubmit}
            className="grid gap-6 md:grid-cols-[220px_1fr] items-center rounded-xl border border-border bg-background p-4"
          >
            <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={setupData.qrDataUrl}
                alt="QR Code 2FA do Estúdio"
                loading="lazy"
                decoding="async"
                width={196}
                height={196}
              />
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-foreground">
                  1. Escaneie o QR Code ou copie a chave manual:
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-secondary px-2.5 py-1.5 font-mono text-sm text-foreground break-all">
                    {setupData.secret}
                  </code>
                  <CopyButton
                    text={setupData.secret}
                    label="Copiar chave"
                    copiedLabel="Copiada"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="studio-2fa-enable-code">
                  2. Código de 6 dígitos gerado pelo aplicativo
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="studio-2fa-enable-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="w-40 font-mono text-base tracking-widest"
                  />
                  <Button type="submit" variant="accent" className="min-h-11" disabled={busy}>
                    {busy ? "Validando..." : "Ativar Proteção 2FA"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => {
                      setSetupData(null);
                      setTotpCode("");
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            </div>
          </form>
        )}

        {enabled && (
          <form
            onSubmit={handleDisableSubmit}
            className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 rounded-xl border border-border bg-background p-4"
          >
            <div className="space-y-1.5 flex-1">
              <Label htmlFor="studio-2fa-disable-code">
                Para desativar o 2FA, confirme com um código atual de 6 dígitos
              </Label>
              <Input
                id="studio-2fa-disable-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="w-44 font-mono text-base tracking-widest"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              className="min-h-11 shrink-0"
              disabled={busy}
            >
              {busy ? "Desativando..." : "Desativar 2FA"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
