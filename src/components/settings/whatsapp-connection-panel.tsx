"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  MessageSquare,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { NOTIFICATION_TRIGGER_LABELS } from "@/lib/message-templates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface SerializedMessageLogItem {
  id: string;
  channel: string;
  recipientPhone: string | null;
  recipientEmail: string | null;
  triggerEvent: string;
  contentSent: string;
  status: string;
  errorMessage: string | null;
  sentAt: string;
}

interface WhatsAppConnectionPanelProps {
  photographerId: string;
  initialConnected: boolean;
  initialInstanceName: string;
  evolutionConfigured: boolean;
  sandboxAllowed?: boolean;
  initialLogs: SerializedMessageLogItem[];
}

function getChannelBadge(channel: string): {
  label: string;
  variant: "success" | "warning" | "secondary";
} {
  if (channel === "WHATSAPP_EVOLUTION") {
    return { label: "WhatsApp", variant: "success" };
  }
  if (channel === "EMAIL") {
    return { label: "E-mail Fallback", variant: "warning" };
  }
  return { label: "Painel", variant: "secondary" };
}

function getStatusBadge(status: string): {
  label: string;
  variant: "success" | "warning" | "destructive" | "secondary";
} {
  if (status === "DELIVERED" || status === "SENT") {
    return { label: "Entregue", variant: "success" };
  }
  if (status === "QUEUED") {
    return { label: "Na fila", variant: "secondary" };
  }
  return { label: "Falhou", variant: "destructive" };
}

function formatDateTimePt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function WhatsAppConnectionPanel({
  photographerId,
  initialConnected,
  initialInstanceName,
  evolutionConfigured,
  sandboxAllowed = false,
  initialLogs,
}: WhatsAppConnectionPanelProps) {
  const router = useRouter();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [connected, setConnected] = useState(initialConnected);
  const [instanceName, setInstanceName] = useState(initialInstanceName);
  const [isEvolutionActive, setIsEvolutionActive] = useState(
    evolutionConfigured
  );
  const [sandboxMode, setSandboxMode] = useState(
    !evolutionConfigured && sandboxAllowed
  );
  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [logs, setLogs] = useState<SerializedMessageLogItem[]>(initialLogs);
  const [busyAction, setBusyAction] = useState<
    "connect" | "simulate" | "test" | "disconnect" | null
  >(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [isVisibleOnPage, setIsVisibleOnPage] = useState(true);
  const didInitialSyncRef = useRef(false);

  const pollStatus = useCallback(async () => {
    try {
      const response = await fetchWithSessionGuard(
        "/api/settings/whatsapp",
        {
          cache: "no-store",
        },
        "photographer"
      );
      if (!response.ok) return;
      const data = (await response.json()) as {
        connected: boolean;
        instanceName: string;
        evolutionConfigured?: boolean;
        sandboxMode: boolean;
        logs: SerializedMessageLogItem[];
      };

      setLogs(data.logs ?? []);
      if (typeof data.evolutionConfigured === "boolean") {
        setIsEvolutionActive(data.evolutionConfigured);
      }
      setSandboxMode(Boolean(data.sandboxMode));
      if (data.instanceName) setInstanceName(data.instanceName);

      if (data.connected && !connected) {
        setConnected(true);
        setQrBase64(null);
        setPairingCode(null);
        setFeedback({
          kind: "success",
          text: "WhatsApp conectado e autenticado com sucesso na sua instância dedicada!",
        });
        router.refresh();
      } else if (!data.connected && connected) {
        setConnected(false);
        router.refresh();
      }
    } catch {
      // Falha silenciosa durante polling transitório
    }
  }, [connected, router]);

  useEffect(() => {
    const handleVisibility = () => {
      setIsVisibleOnPage(document.visibilityState !== "hidden");
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const node = panelRef.current;
    const handleContentVisibility = (event: Event) => {
      const cvEvent = event as Event & { skipped?: boolean };
      setIsVisibleOnPage(!cvEvent.skipped && document.visibilityState !== "hidden");
    };
    node?.addEventListener(
      "contentvisibilityautostatechange",
      handleContentVisibility
    );

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      node?.removeEventListener(
        "contentvisibilityautostatechange",
        handleContentVisibility
      );
    };
  }, []);

  useEffect(() => {
    if (!evolutionConfigured || didInitialSyncRef.current) {
      return;
    }
    didInitialSyncRef.current = true;
    void pollStatus();
  }, [evolutionConfigured, pollStatus]);

  useEffect(() => {
    if (!qrBase64 || connected || !isVisibleOnPage) {
      return;
    }

    const timer = window.setInterval(() => {
      void pollStatus();
    }, 3000);

    return () => window.clearInterval(timer);
  }, [qrBase64, connected, isVisibleOnPage, pollStatus]);

  async function handleGenerateQr() {
    setBusyAction("connect");
    setFeedback(null);
    try {
      const response = await fetchWithSessionGuard(
        "/api/settings/whatsapp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "connect" }),
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        setFeedback({
          kind: "error",
          text: data.error || "Falha ao solicitar QR Code na Evolution API.",
        });
        return;
      }

      setInstanceName(data.instanceName || instanceName);
      if (typeof data.evolutionConfigured === "boolean") {
        setIsEvolutionActive(data.evolutionConfigured);
      }
      setSandboxMode(Boolean(data.sandboxMode));
      setLogs(data.logs ?? logs);

      if (data.connected) {
        setConnected(true);
        setQrBase64(null);
        setPairingCode(null);
        setFeedback({
          kind: "success",
          text: "Instância já autenticada e pronta para envios.",
        });
        router.refresh();
        return;
      }

      setQrBase64(data.qrBase64 ?? null);
      setPairingCode(data.pairingCode ?? null);
      setFeedback({
        kind: "info",
        text: data.sandboxMode
          ? "QR Code de simulação Sandbox gerado (não escaneie com o WhatsApp real — use o botão 'Confirmar Leitura do QR (Sandbox)' para testar localmente)."
          : "QR Code gerado! Abra o WhatsApp > Aparelhos Conectados e escaneie abaixo. Verificamos automaticamente a cada 3 segundos.",
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Erro de rede ao conectar na Evolution API v2.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSimulateConnect() {
    setBusyAction("simulate");
    setFeedback(null);
    try {
      const response = await fetchWithSessionGuard(
        "/api/settings/whatsapp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "simulate_open" }),
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        setFeedback({
          kind: "error",
          text: data.error || "Não foi possível confirmar a conexão sandbox.",
        });
        return;
      }

      setConnected(true);
      setQrBase64(null);
      setPairingCode(null);
      setLogs(data.logs ?? logs);
      setFeedback({
        kind: "success",
        text: "Conexão WhatsApp (Modo Sandbox) ativada! Disparos de proposta, contrato e galeria usarão a instância dedicada.",
      });
      router.refresh();
    } catch {
      setFeedback({
        kind: "error",
        text: "Falha ao confirmar pareamento sandbox.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendTest() {
    setBusyAction("test");
    setFeedback(null);
    try {
      const response = await fetchWithSessionGuard(
        "/api/settings/whatsapp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "send_test" }),
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        setFeedback({
          kind: "error",
          text: data.error || "Erro ao disparar mensagem de teste.",
        });
        return;
      }
      setLogs(data.logs ?? logs);
      setFeedback({
        kind: "success",
        text: "Disparo de teste processado e registrado no histórico abaixo.",
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Erro de comunicação ao testar envio.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisconnect() {
    setBusyAction("disconnect");
    setFeedback(null);
    try {
      const response = await fetchWithSessionGuard(
        "/api/settings/whatsapp",
        {
          method: "DELETE",
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        setFeedback({
          kind: "error",
          text: data.error || "Não foi possível desconectar a instância.",
        });
        return;
      }
      setConnected(false);
      setQrBase64(null);
      setPairingCode(null);
      setFeedback({
        kind: "info",
        text: "WhatsApp desconectado. Os disparos automáticos usarão o fallback de e-mail via Resend até você reconectar.",
      });
      router.refresh();
    } catch {
      setFeedback({
        kind: "error",
        text: "Erro de rede ao encerrar sessão WhatsApp.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div ref={panelRef} className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="inline-flex items-center gap-2.5">
              <MessageSquare className="h-5 w-5 text-accent-text" />
              WhatsApp (Evolution API v2)
            </CardTitle>
            <Badge variant={connected ? "success" : qrBase64 ? "warning" : "secondary"}>
              {connected
                ? "Conectado"
                : qrBase64
                  ? "Aguardando QR Code"
                  : "Desconectado"}
            </Badge>
          </div>
          <CardDescription>
            Conexão 100% opcional via QR Code na instância isolada do estúdio.
            Seus avisos automáticos por e-mail oficial e links de compartilhamento
            1-clique no WhatsApp já funcionam sem parear nenhum celular.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-3.5 text-sm text-foreground">
            <ShieldCheck className="h-5 w-5 shrink-0 text-accent-text mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                Segurança anti-bloqueio do seu número principal
              </p>
              <p className="text-muted-foreground">
                Não é obrigatório conectar o WhatsApp pessoal do estúdio: o Enquadra
                entrega notificações automáticas por e-mail oficial e disponibiliza
                botões 1-clique para envio manual no WhatsApp. Caso opte pela
                automação via QR Code, recomendamos utilizar um chip secundário do
                estúdio.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-3.5">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-accent-text shrink-0" />
                Instância:{" "}
                <code className="rounded bg-secondary px-1.5 py-0.5 text-sm text-foreground break-all">
                  {instanceName}
                </code>
              </p>
              <p className="text-sm text-muted-foreground">
                Tenant ID:{" "}
                <code className="rounded bg-secondary px-1.5 py-0.5 text-sm text-foreground">
                  {photographerId}
                </code>
              </p>
            </div>
            <Badge variant={isEvolutionActive ? "info" : sandboxMode ? "warning" : "destructive"}>
              {isEvolutionActive
                ? "Evolution v2 Ativa"
                : sandboxMode
                  ? "Modo Sandbox Local"
                  : "Evolution API Não Configurada"}
            </Badge>
          </div>

          {!isEvolutionActive && !sandboxMode && !connected && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border border-fg-danger-border bg-fg-danger-bg p-4 text-sm text-fg-danger-text"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Servidor Evolution API v2 não configurado no .env
                </p>
                <p className="opacity-90">
                  O WhatsApp real exige uma instância da{" "}
                  <strong>Evolution API v2</strong> configurada em{" "}
                  <code className="font-mono">EVOLUTION_API_URL</code> e{" "}
                  <code className="font-mono">EVOLUTION_GLOBAL_API_KEY</code> para
                  gerar um QR Code pareável pelo celular. Enquanto isso, as
                  notificações seguem automaticamente por e-mail (Resend).
                </p>
              </div>
            </div>
          )}

          {!connected && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-lg border border-fg-warning-border bg-fg-warning-bg/70 p-3.5 text-sm text-foreground"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 text-fg-warning-text mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">
                  WhatsApp desconectado — fallback automático ativo
                </p>
                <p className="text-muted-foreground">
                  Enquanto o aparelho estiver offline, propostas, contratos e links
                  de galeria são encaminhados por e-mail via Resend e registrados
                  no painel.
                </p>
              </div>
            </div>
          )}

          {feedback && (
            <div
              role="alert"
              className={`rounded-lg border p-3.5 text-sm ${
                feedback.kind === "error"
                  ? "border-fg-danger-border bg-fg-danger-bg text-fg-danger-text"
                  : feedback.kind === "success"
                    ? "border-fg-success-border bg-fg-success-bg text-fg-success-text"
                    : "border-border bg-secondary text-foreground"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {qrBase64 && !connected && (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-background p-5 text-center">
              {sandboxMode && !isEvolutionActive && (
                <div className="w-full max-w-md rounded-xl border border-fg-warning-border bg-fg-warning-bg px-3.5 py-2.5 text-sm text-fg-warning-text">
                  <strong>Simulação local (Sandbox):</strong> este QR Code é
                  ilustrativo e o WhatsApp do celular dirá &ldquo;QR code
                  inválido&rdquo; se escaneado. Para testar sem servidor externo,
                  clique em <em>Confirmar Leitura do QR (Sandbox)</em>.
                </div>
              )}

              <div className="inline-flex items-center gap-2.5 text-sm font-medium text-foreground">
                <progress
                  className="fotogem-spinner text-accent-text"
                  aria-label="Aguardando leitura do QR Code"
                />
                <span>Escaneie com o WhatsApp do seu estúdio (polling 3s)</span>
              </div>

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrBase64}
                alt="QR Code para pareamento do WhatsApp Evolution API v2"
                loading="lazy"
                decoding="async"
                width={224}
                height={224}
                className="h-56 w-56 rounded-2xl border border-border bg-white p-3"
              />

              {pairingCode && (
                <p className="text-sm text-muted-foreground">
                  Código de pareamento:{" "}
                  <strong className="font-mono text-foreground">
                    {pairingCode}
                  </strong>
                </p>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {sandboxMode && (
                  <Button
                    type="button"
                    variant="accent"
                    onClick={handleSimulateConnect}
                    disabled={busyAction !== null}
                    className="min-h-[44px]"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {busyAction === "simulate"
                      ? "Conectando..."
                      : "Confirmar Leitura do QR (Sandbox)"}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleGenerateQr}
                  disabled={busyAction !== null}
                  className="min-h-[44px]"
                >
                  <RefreshCw className="h-4 w-4" />
                  Atualizar QR Code
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {!connected ? (
              <Button
                type="button"
                variant="accent"
                onClick={handleGenerateQr}
                disabled={busyAction !== null || (!isEvolutionActive && !sandboxMode)}
                className="min-h-[44px]"
              >
                <QrCode className="h-4 w-4" />
                {busyAction === "connect"
                  ? "Gerando QR Code..."
                  : qrBase64
                    ? "Gerar Novo QR Code"
                    : "Conectar WhatsApp"}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={handleDisconnect}
                disabled={busyAction !== null}
                className="min-h-[44px]"
              >
                <Unplug className="h-4 w-4" />
                {busyAction === "disconnect"
                  ? "Desconectando..."
                  : "Desconectar WhatsApp"}
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={handleSendTest}
              disabled={busyAction !== null}
              className="min-h-[44px]"
            >
              <Send className="h-4 w-4" />
              {busyAction === "test" ? "Enviando..." : "Enviar Disparo Teste"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Histórico de Disparos & Fallback (MessageLog) */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Histórico de Disparos Automáticos</CardTitle>
              <CardDescription>
                Fila BullMQ (<code className="text-sm">whatsapp-notifications</code>)
                com fallback automático para Resend e registro por evento.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void pollStatus()}
              className="min-h-[44px]"
            >
              <RefreshCw className="h-4 w-4" />
              Atualizar Logs
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Nenhum disparo registrado ainda. Emita um orçamento, libere uma
              galeria ou clique em &ldquo;Enviar Disparo Teste&rdquo;.
            </p>
          ) : (
            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {logs.map((log) => {
                const ch = getChannelBadge(log.channel);
                const st = getStatusBadge(log.status);
                const eventLabel =
                  NOTIFICATION_TRIGGER_LABELS[log.triggerEvent] ??
                  log.triggerEvent;
                return (
                  <div
                    key={log.id}
                    className="rounded-lg border border-border bg-background p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{eventLabel}</Badge>
                        <Badge variant={ch.variant}>
                          {log.channel === "EMAIL" ? (
                            <Mail className="h-3.5 w-3.5 mr-1" />
                          ) : (
                            <MessageSquare className="h-3.5 w-3.5 mr-1" />
                          )}
                          {ch.label}
                        </Badge>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </div>
                      <time
                        dateTime={log.sentAt}
                        className="text-sm text-muted-foreground tabular-nums"
                      >
                        {formatDateTimePt(log.sentAt)}
                      </time>
                    </div>

                    <p className="text-sm text-foreground leading-relaxed break-words">
                      {log.contentSent}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      {log.recipientPhone && (
                        <span>Tel: {log.recipientPhone}</span>
                      )}
                      {log.recipientEmail && (
                        <span>E-mail: {log.recipientEmail}</span>
                      )}
                      {log.errorMessage && (
                        <span className="text-foreground/80">
                          Nota: {log.errorMessage}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

