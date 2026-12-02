"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ExternalLink,
  KeyRound,
  Loader2,
  QrCode,
  Settings2,
  ShieldCheck,
  Smartphone,
  Unlink,
  Wallet,
} from "lucide-react";
import type { GatewayConnectionStatus } from "@prisma/client";
import type { PhotographerGatewayOverview } from "@/services/gateway-connection.service";
import type { PhotographerFinanceSnapshot } from "@/services/payment.service";
import type { OnboardingPhotographerData } from "@/components/finance/financial-onboarding-form";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { formatCurrencyBrl } from "@/lib/utils";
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

const STATUS_META: Record<
  GatewayConnectionStatus,
  {
    label: string;
    variant: "success" | "warning" | "destructive" | "secondary" | "outline";
  }
> = {
  NOT_CONNECTED: { label: "Não conectado", variant: "secondary" },
  PENDING_KYC: { label: "Aguardando ativação", variant: "warning" },
  UNDER_REVIEW: { label: "Em análise", variant: "warning" },
  ACTION_REQUIRED: { label: "Ação necessária", variant: "warning" },
  APPROVED: { label: "Mercado Pago Conectado", variant: "success" },
  REJECTED: { label: "Autorização recusada", variant: "destructive" },
  DISCONNECTED: { label: "Desconectado", variant: "outline" },
};

export function PaymentConnectionsManager({
  initialOverview,
  oauthNotice,
  oauthError,
  onChanged,
}: {
  initialOverview: PhotographerGatewayOverview;
  onboardingPhotographer?: OnboardingPhotographerData;
  oauthNotice?: string | null;
  oauthError?: string | null;
  onChanged?: () => Promise<void> | void;
}) {
  const router = useRouter();
  const [overview, setOverview] =
    useState<PhotographerGatewayOverview>(initialOverview);
  const [accessToken, setAccessToken] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [showTokenForm, setShowTokenForm] = useState(false);
  const [oauthAppId, setOauthAppId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [showOAuthSetupForm, setShowOAuthSetupForm] = useState(false);
  const [redirectUri, setRedirectUri] = useState(
    "http://localhost:3000/api/payments/mercadopago/callback"
  );
  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [isSavingOAuthConfig, setIsSavingOAuthConfig] = useState(false);
  const [isConnectingToken, setIsConnectingToken] = useState(false);
  const [isActivatingMp, setIsActivatingMp] = useState(false);
  const [isDisconnectingMp, setIsDisconnectingMp] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(
    oauthError ?? null
  );
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(
    oauthNotice ?? null
  );

  const mp = overview.mercadopago;
  const isMpApproved = mp.hasCredential && mp.status === "APPROVED";
  const mpMeta = STATUS_META[mp.status];

  useEffect(() => {
    if (typeof window !== "undefined") {
      setRedirectUri(
        `${window.location.origin}/api/payments/mercadopago/callback`
      );
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const res = await fetchWithSessionGuard(
      "/api/payments/connections",
      { cache: "no-store" },
      "photographer"
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.overview) {
        setOverview(data.overview as PhotographerGatewayOverview);
        return data.overview as PhotographerGatewayOverview;
      }
    }
    const finRes = await fetchWithSessionGuard(
      "/api/finance/summary",
      { cache: "no-store" },
      "photographer"
    );
    if (finRes.ok) {
      const fin = (await finRes.json()) as PhotographerFinanceSnapshot;
      if (fin?.gatewayOverview) {
        setOverview(fin.gatewayOverview);
        return fin.gatewayOverview;
      }
    }
    return null;
  }, []);

  useEffect(() => {
    if (!qrBase64 || isMpApproved) {
      return;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const nextOverview = await refreshAll();
        if (
          !cancelled &&
          nextOverview?.mercadopago.hasCredential &&
          nextOverview.mercadopago.status === "APPROVED"
        ) {
          setQrBase64(null);
          setShowTokenForm(false);
          setFeedbackSuccess("Conta Mercado Pago conectada com sucesso!");
          if (onChanged) await onChanged();
          router.refresh();
        }
      } catch {
        // Ignora falha transitória de rede durante o polling
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [qrBase64, isMpApproved, refreshAll, onChanged, router]);

  async function handleGenerateQr() {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setIsGeneratingQr(true);

    try {
      const res = await fetchWithSessionGuard(
        "/api/payments/mercadopago/connect",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "qr" }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok || !data?.qrBase64) {
        setFeedbackError(
          data?.error ||
            "Não foi possível gerar o QR Code de conexão do Mercado Pago."
        );
        return;
      }

      setQrBase64(String(data.qrBase64));
    } catch {
      setFeedbackError("Erro de rede ao gerar QR Code do Mercado Pago.");
    } finally {
      setIsGeneratingQr(false);
    }
  }

  async function handleConfigureOAuth(event: React.FormEvent) {
    event.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setIsSavingOAuthConfig(true);

    try {
      const res = await fetchWithSessionGuard(
        "/api/payments/mercadopago/connect",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "configure_oauth",
            appId: oauthAppId.trim(),
            clientSecret: oauthClientSecret.trim(),
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(
          data?.error ||
            "Não foi possível salvar as credenciais OAuth2 do Mercado Pago."
        );
        return;
      }

      if (data?.overview) {
        setOverview(data.overview as PhotographerGatewayOverview);
      } else {
        await refreshAll();
      }
      setOauthAppId("");
      setOauthClientSecret("");
      setShowOAuthSetupForm(false);
      setQrBase64(null);
      setFeedbackSuccess(
        "OAuth2 oficial do Mercado Pago ativado! Agora você pode conectar em 1 clique ou pelo QR Code oficial."
      );
      router.refresh();
    } catch {
      setFeedbackError(
        "Erro de rede ao salvar credenciais OAuth2 do Mercado Pago."
      );
    } finally {
      setIsSavingOAuthConfig(false);
    }
  }

  async function handleConnectByToken(event: React.FormEvent) {
    event.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setIsConnectingToken(true);

    try {
      const res = await fetchWithSessionGuard(
        "/api/payments/mercadopago/connect",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "token",
            accessToken,
            publicKey: publicKey.trim() || null,
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(
          data?.error ||
            "Não foi possível validar esse Access Token no Mercado Pago."
        );
        return;
      }

      if (data?.overview) {
        setOverview(data.overview as PhotographerGatewayOverview);
      } else {
        await refreshAll();
      }
      setAccessToken("");
      setPublicKey("");
      setQrBase64(null);
      setShowTokenForm(false);
      setFeedbackSuccess(
        "Conta do Mercado Pago conectada e ativada para recebimentos de propostas e fotos extras!"
      );
      if (onChanged) await onChanged();
      router.refresh();
    } catch {
      setFeedbackError("Erro de rede ao conectar conta do Mercado Pago.");
    } finally {
      setIsConnectingToken(false);
    }
  }

  async function handleActivateMercadoPago() {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setIsActivatingMp(true);
    try {
      const res = await fetchWithSessionGuard(
        "/api/payments/active-provider",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({ provider: "MERCADOPAGO" }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(
          data?.error || "Não foi possível ativar o Mercado Pago."
        );
        return;
      }
      if (data?.overview) {
        setOverview(data.overview as PhotographerGatewayOverview);
      }
      setFeedbackSuccess("Mercado Pago definido como provedor ativo no checkout.");
      if (onChanged) await onChanged();
      router.refresh();
    } catch {
      setFeedbackError("Erro ao ativar Mercado Pago no checkout.");
    } finally {
      setIsActivatingMp(false);
    }
  }

  async function handleDisconnectMercadoPago() {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setIsDisconnectingMp(true);
    try {
      const res = await fetchWithSessionGuard(
        "/api/payments/mercadopago/disconnect",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({}),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(
          data?.error || "Não foi possível desconectar a conta Mercado Pago."
        );
        return;
      }
      if (data?.overview) {
        setOverview(data.overview as PhotographerGatewayOverview);
      }
      setShowTokenForm(false);
      setQrBase64(null);
      setFeedbackSuccess(
        "Conta Mercado Pago desconectada e tokens removidos com segurança."
      );
      if (onChanged) await onChanged();
      router.refresh();
    } catch {
      setFeedbackError("Erro de conexão ao desconectar Mercado Pago.");
    } finally {
      setIsDisconnectingMp(false);
    }
  }

  const anyBusy =
    isGeneratingQr ||
    isSavingOAuthConfig ||
    isConnectingToken ||
    isActivatingMp ||
    isDisconnectingMp;

  return (
    <div className="space-y-6">
      {/* Banner do Provedor Oficial Mercado Pago */}
      <Card>
        <CardContent className="p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-accent-text">
                /Gateway Oficial de Recebimentos · Mercado Pago
              </p>
              <Badge variant={isMpApproved ? "success" : "warning"}>
                {isMpApproved ? "Mercado Pago Conectado" : "Aguardando Conexão"}
              </Badge>
            </div>
            <p className="text-base font-medium text-foreground">
              Receba diretamente na sua conta Mercado Pago
            </p>
            <p className="text-sm text-muted-foreground max-w-3xl">
              As vendas via Pix na hora (0,99%) e Cartão (4,98%) somadas ao split
              da plataforma ({overview.platformFeePercent.toFixed(2)}%) têm as{" "}
              <strong className="text-foreground">
                taxas repassadas ao cliente no checkout
              </strong>
              , garantindo que o valor combinado caia direto na sua conta
              Mercado Pago.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-background px-4 py-3 text-sm shrink-0">
            <p className="text-muted-foreground">Credenciais & Tokens</p>
            <p className="mt-0.5 inline-flex items-center gap-1.5 font-medium text-foreground">
              <ShieldCheck className="h-4 w-4 text-accent-text" />
              Criptografados (AES-256-GCM) no servidor
            </p>
          </div>
        </CardContent>
      </Card>

      {feedbackError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{feedbackError}</span>
        </div>
      ) : null}

      {feedbackSuccess ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-fg-success-border bg-fg-success-bg p-4 text-sm text-fg-success-text"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{feedbackSuccess}</span>
        </div>
      ) : null}

      {/* Card Principal: Conexão Direta Mercado Pago */}
      <Card
        className={
          isMpApproved
            ? "rounded-[24px] border-2 border-primary bg-card dark:border-accent"
            : "rounded-[24px]"
        }
      >
        <CardHeader className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-accent-text">
                <Wallet className="h-5 w-5" />
              </span>
              <div>
                <CardTitle className="font-serif text-2xl font-medium">
                  Minha Conta Mercado Pago
                </CardTitle>
                <CardDescription className="text-sm">
                  Conecte pelo celular via QR Code ou em 1 clique no navegador
                  para receber via Pix, Cartão e Boleto.
                </CardDescription>
              </div>
            </div>
            <Badge variant={mpMeta.variant}>{mpMeta.label}</Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Simulação de Taxas Mercado Pago */}
          <div className="rounded-2xl border border-border bg-background p-4 space-y-2.5 text-sm">
            <p className="font-medium text-foreground">
              Taxas oficiais Mercado Pago na hora (repassadas ao cliente):
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl bg-secondary/45 px-3.5 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <QrCode className="h-4 w-4 text-accent-text" />
                  Pix na hora
                </span>
                <span className="font-semibold text-foreground fg-tabular">
                  0,99%
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-secondary/45 px-3.5 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <CreditCard className="h-4 w-4 text-accent-text" />
                  Cartão na hora
                </span>
                <span className="font-semibold text-foreground fg-tabular">
                  4,98%
                </span>
              </div>
            </div>
            <p className="text-muted-foreground">
              Exemplo em cobrança líquida de R$ 500,00: cliente paga{" "}
              <strong className="text-foreground fg-tabular">
                {formatCurrencyBrl(overview.feeComparison.mercadopago.pix.grossAmount)}
              </strong>{" "}
              no Pix ou{" "}
              <strong className="text-foreground fg-tabular">
                {formatCurrencyBrl(
                  overview.feeComparison.mercadopago.creditCard.grossAmount
                )}
              </strong>{" "}
              no Cartão.
            </p>
          </div>

          {/* Detalhes da conta conectada */}
          {isMpApproved ? (
            <div className="rounded-2xl border border-fg-success-border bg-fg-surface-highlight/45 p-4 space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-accent-text" />
                  Conta autorizada e pronta para emitir cobranças
                </span>
                <Badge variant="success">
                  Produção / Credencial Real
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-muted-foreground">Conta / E-mail</p>
                  <p className="font-medium text-foreground break-all">
                    {mp.externalEmail || "Conta Mercado Pago"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Seller User ID</p>
                  <p className="font-mono font-medium text-foreground">
                    {mp.externalAccountId ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Credencial Mascarada</p>
                  <p className="font-mono font-medium text-foreground">
                    {mp.maskedCredential}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {!mp.isActive ? (
                  <Button
                    type="button"
                    variant="accent"
                    disabled={anyBusy}
                    onClick={handleActivateMercadoPago}
                  >
                    {isActivatingMp ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRightLeft className="h-4 w-4" />
                    )}
                    Ativar no Checkout
                  </Button>
                ) : null}

                {overview.mercadoPagoAppConfigured ? (
                  <Button asChild variant="outline">
                    <a href="/api/payments/mercadopago/connect">
                      <ExternalLink className="h-4 w-4" />
                      Reconectar Conta Mercado Pago
                    </a>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={anyBusy}
                    onClick={() => setShowTokenForm((prev) => !prev)}
                  >
                    <KeyRound className="h-4 w-4" />
                    {showTokenForm
                      ? "Ocultar formulário avançado"
                      : "Atualizar / Trocar Access Token"}
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={anyBusy}
                  onClick={handleDisconnectMercadoPago}
                >
                  {isDisconnectingMp ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Unlink className="h-4 w-4" />
                  )}
                  Desconectar Conta Mercado Pago
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-background p-5 space-y-5">
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-foreground inline-flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-accent-text" />
                  Conecte sua conta Mercado Pago real
                </h3>
                <p className="text-sm text-muted-foreground max-w-2xl">
                  {overview.mercadoPagoAppConfigured
                    ? "Escaneie o QR Code com o celular onde seu aplicativo do Mercado Pago já está logado ou autorize em 1 clique direto no navegador."
                    : "Escaneie o QR Code no celular, conecte direto com sua credencial de produção ou ative abaixo o OAuth2 oficial em 1 clique para todos os estúdios."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="accent"
                  disabled={anyBusy}
                  onClick={handleGenerateQr}
                  className="min-h-[44px]"
                >
                  {isGeneratingQr ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <QrCode className="h-4 w-4" />
                  )}
                  {isGeneratingQr
                    ? "Gerando QR Code..."
                    : qrBase64
                      ? "Gerar Novo QR Code"
                      : "Conectar com QR Code no Celular"}
                </Button>

                {overview.mercadoPagoAppConfigured ? (
                  <Button asChild variant="outline" className="min-h-[44px]">
                    <a href="/api/payments/mercadopago/connect">
                      <ExternalLink className="h-4 w-4" />
                      Conectar em 1 Clique via OAuth2 Mercado Pago
                    </a>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={anyBusy}
                    onClick={() => setShowOAuthSetupForm((prev) => !prev)}
                    className="min-h-[44px]"
                  >
                    <Settings2 className="h-4 w-4" />
                    Ativar OAuth2 Oficial 1-Clique (App ID &amp; Client Secret)
                  </Button>
                )}
              </div>

              {qrBase64 ? (
                <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-5 text-center">
                  <div className="inline-flex items-center gap-2.5 text-sm font-medium text-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-accent-text" />
                    <span>
                      Aguardando conexão real pelo celular (atualização
                      automática a cada 3s)
                    </span>
                  </div>

                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrBase64}
                    alt="QR Code para conectar conta Mercado Pago pelo celular"
                    loading="lazy"
                    decoding="async"
                    width={224}
                    height={224}
                    className="h-56 w-56 rounded-2xl border border-border bg-white p-3"
                  />

                  <ol className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
                    <li>1. Aponte a câmera do celular</li>
                    <li>
                      {overview.mercadoPagoAppConfigured
                        ? "2. Toque em Autorizar no Mercado Pago"
                        : "2. Cole seu Access Token real (APP_USR-...) no celular"}
                    </li>
                    <li>3. Esta tela atualiza sozinha</li>
                  </ol>
                </div>
              ) : null}

              {!overview.mercadoPagoAppConfigured && showOAuthSetupForm ? (
                <form
                  onSubmit={handleConfigureOAuth}
                  className="rounded-2xl border border-border bg-card p-5 space-y-4"
                >
                  <div className="space-y-1.5">
                    <h4 className="text-base font-semibold text-foreground inline-flex items-center gap-2">
                      <Settings2 className="h-4 w-4 text-accent-text" />
                      Ativar OAuth2 Oficial 1-Clique (App ID &amp; Client Secret
                      do Mercado Pago)
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Configure uma única vez os dados da sua aplicação no{" "}
                      <a
                        href="https://www.mercadopago.com.br/developers/panel/app"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-accent-text underline underline-offset-4"
                      >
                        Mercado Pago Developers
                      </a>{" "}
                      para liberar login oficial em 1 clique e QR Code sem
                      tokens para qualquer fotógrafo.
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-background p-3 space-y-1.5 text-sm">
                    <p className="text-muted-foreground">
                      Redirect URI exata para cadastrar no painel do Mercado
                      Pago:
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="font-mono text-foreground break-all">
                        {redirectUri}
                      </code>
                      <CopyButton
                        text={redirectUri}
                        label="Copiar URI"
                        ariaLabel="Copiar Redirect URI OAuth2 do Mercado Pago"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="mp-oauth-app-id">
                        MERCADOPAGO_APP_ID *
                      </Label>
                      <Input
                        id="mp-oauth-app-id"
                        type="text"
                        autoComplete="off"
                        placeholder="Ex: 1234567890123456"
                        value={oauthAppId}
                        onChange={(e) => setOauthAppId(e.target.value)}
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="mp-oauth-client-secret">
                        MERCADOPAGO_CLIENT_SECRET *
                      </Label>
                      <Input
                        id="mp-oauth-client-secret"
                        type="password"
                        autoComplete="off"
                        placeholder="Client Secret da sua aplicação"
                        value={oauthClientSecret}
                        onChange={(e) => setOauthClientSecret(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      type="submit"
                      variant="accent"
                      disabled={
                        anyBusy ||
                        !oauthAppId.trim() ||
                        !oauthClientSecret.trim()
                      }
                    >
                      {isSavingOAuthConfig ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Salvar e Ativar OAuth2 Oficial
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={anyBusy}
                      onClick={() => setShowOAuthSetupForm(false)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              ) : null}

              {!overview.mercadoPagoAppConfigured ? (
                <div className="border-t border-border pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={anyBusy}
                    onClick={() => setShowTokenForm((prev) => !prev)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <KeyRound className="h-4 w-4" />
                    Conectar Direto com Credencial de Produção (APP_USR-...)
                    {showTokenForm ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              ) : null}
            </div>
          )}

          {mp.openPendingTransactionsCount > 0 ? (
            <p className="text-sm text-fg-warning-text">
              Há {mp.openPendingTransactionsCount} cobrança(s) em aberto
              emitida(s) pelo Mercado Pago.
            </p>
          ) : null}

          {/* Conexão Direta com Credencial de Produção (exibida apenas se OAuth2 ainda não estiver configurado na plataforma) */}
          {!overview.mercadoPagoAppConfigured && showTokenForm ? (
            <form
              onSubmit={handleConnectByToken}
              className="rounded-2xl border border-border bg-background p-5 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground inline-flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-accent-text" />
                  Conectar Direto com Credencial de Produção (APP_USR-...)
                </h3>
                <p className="text-sm text-muted-foreground">
                  No painel{" "}
                  <a
                    href="https://www.mercadopago.com.br/developers/panel/app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-accent-text underline underline-offset-4"
                  >
                    Mercado Pago Developers
                  </a>
                  : acesse <strong>Suas integrações</strong> &rarr; escolha sua
                  aplicação &rarr; <strong>Credenciais de produção</strong>{" "}
                  &rarr; copie o <strong>Access Token</strong>. Validamos ao
                  vivo em <code className="font-mono">api.mercadopago.com/users/me</code>.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="mp-access-token">
                    Access Token de Produção (APP_USR-...) *
                  </Label>
                  <Input
                    id="mp-access-token"
                    type="password"
                    autoComplete="off"
                    placeholder="APP_USR-..."
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="mp-public-key">Public Key (opcional)</Label>
                  <Input
                    id="mp-public-key"
                    type="text"
                    autoComplete="off"
                    placeholder="APP_USR-..."
                    value={publicKey}
                    onChange={(e) => setPublicKey(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button
                  type="submit"
                  variant="accent"
                  disabled={anyBusy || !accessToken.trim()}
                >
                  {isConnectingToken ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4" />
                  )}
                  Validar e Conectar Conta Real
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
