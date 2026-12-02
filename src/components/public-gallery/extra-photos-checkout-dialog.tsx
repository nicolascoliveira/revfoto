"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { GalleryMode, PaymentMethod } from "@prisma/client";
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { toQrCodeImageSrc } from "@/lib/pix-format";
import type { SerializedPublicExtraOrder } from "@/lib/public-gallery";
import { formatCurrencyBrl } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";

export function ExtraPhotosCheckoutDialog({
  open,
  mode,
  galleryToken,
  totalSelectedCount,
  includedPhotosLimit,
  extraCount,
  appliedUnitPrice,
  extraTotalAmount,
  nextTierHint,
  selectedFilenames,
  existingOrder,
  onClose,
  onCompleted,
}: {
  open: boolean;
  mode: GalleryMode;
  galleryToken: string;
  totalSelectedCount: number;
  includedPhotosLimit: number;
  extraCount: number;
  appliedUnitPrice: number;
  extraTotalAmount: number;
  nextTierHint: string | null;
  selectedFilenames: string[];
  existingOrder: SerializedPublicExtraOrder | null;
  onClose: () => void;
  onCompleted: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [order, setOrder] = useState<SerializedPublicExtraOrder | null>(
    existingOrder && existingOrder.status === "PENDING" ? existingOrder : null
  );
  const [method, setMethod] = useState<PaymentMethod>("PIX");
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setOrder(
      existingOrder && existingOrder.status === "PENDING" ? existingOrder : null
    );
  }, [existingOrder]);

  useEffect(() => {
    if (!open || !order || order.status !== "PENDING" || !order.asaasConfigured) {
      return;
    }

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/g/${galleryToken}/extra-order/status`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (
          data?.order?.status === "RECEIVED" ||
          data?.galleryStatus === "DELIVERED" ||
          data?.galleryStatus === "IN_POST_PRODUCTION"
        ) {
          onCompleted();
          onClose();
        }
      } catch {
        // aguarda próximo ciclo de verificação
      }
    }, 4000);

    return () => clearInterval(interval);
  }, [open, order, galleryToken, onCompleted, onClose]);

  async function checkExtraOrderStatus() {
    setErrorMsg(null);
    setIsCheckingStatus(true);
    try {
      const res = await fetch(`/api/g/${galleryToken}/extra-order/status`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível consultar o pagamento.");
        return;
      }
      if (
        data?.order?.status === "RECEIVED" ||
        data?.galleryStatus === "DELIVERED" ||
        data?.galleryStatus === "IN_POST_PRODUCTION"
      ) {
        onCompleted();
        onClose();
        return;
      }
      if (data?.order) {
        setOrder(data.order as SerializedPublicExtraOrder);
      }
      setErrorMsg("Pagamento ainda aguardando compensação bancária.");
    } catch {
      setErrorMsg("Falha ao verificar status do pagamento.");
    } finally {
      setIsCheckingStatus(false);
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setErrorMsg(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleConfirmSelection() {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`/api/g/${galleryToken}/finalize`, {
        method: "POST",
        headers: {
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível finalizar a seleção.");
        return;
      }

      if (data.kind === "PAYMENT_REQUIRED" && data.order) {
        setOrder(data.order as SerializedPublicExtraOrder);
        onCompleted();
        return;
      }

      onCompleted();
      onClose();
    } catch {
      setErrorMsg("Erro de rede ao enviar a seleção.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSwitchPaymentMethod(nextMethod: PaymentMethod) {
    setMethod(nextMethod);
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`/api/g/${galleryToken}/extra-order/pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ method: nextMethod, action: "create_intent" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível atualizar o meio de pagamento.");
        return;
      }
      if (data.order) {
        setOrder(data.order as SerializedPublicExtraOrder);
      }
    } catch {
      setErrorMsg("Falha ao atualizar opção de pagamento.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleConfirmSandboxPayment() {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`/api/g/${galleryToken}/extra-order/pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ method, action: "confirm_sandbox" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível confirmar o pagamento.");
        return;
      }
      onCompleted();
      onClose();
    } catch {
      setErrorMsg("Erro ao confirmar pagamento.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleReopenSelection() {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`/api/g/${galleryToken}/extra-order/reopen`, {
        method: "POST",
        headers: {
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível reabrir a seleção.");
        return;
      }
      setOrder(null);
      onCompleted();
      onClose();
    } catch {
      setErrorMsg("Falha ao reabrir seleção.");
    } finally {
      setIsLoading(false);
    }
  }

  const isPaymentStep = Boolean(order && order.status === "PENDING");

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="checkout-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className="fotogem-lightbox m-auto w-[calc(100%-1.5rem)] max-w-xl max-h-[90dvh] rounded-[24px] border border-border bg-card text-foreground shadow-[var(--fg-shadow-float)] p-6 overflow-y-auto"
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="checkout-dialog-title"
              className="font-serif text-2xl font-medium text-foreground"
            >
              {isPaymentStep
                ? "Pagamento das Fotos Extras"
                : extraCount > 0
                  ? "Revisar Seleção e Fotos Extras"
                  : "Confirmar Seleção de Fotos"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isPaymentStep
                ? mode === "PROOFING_FIRST"
                  ? "Após a confirmação do pagamento, suas fotos escolhidas seguem para tratamento do fotógrafo."
                  : "Após a confirmação do pagamento, o download em alta resolução é liberado na mesma hora."
                : mode === "PROOFING_FIRST"
                  ? "Sua lista com códigos de arquivo e observações será enviada ao estúdio para tratamento."
                  : "As fotos escolhidas terão alta resolução liberada conforme as regras do pacote."}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Fechar janela de confirmação"
            onClick={() => dialogRef.current?.close()}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        {!isPaymentStep ? (
          <>
            <div className="rounded-xl border border-border bg-secondary/35 p-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Fotos selecionadas</span>
                <strong className="tabular-nums text-foreground">
                  {totalSelectedCount} foto(s)
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Franquia inclusa</span>
                <strong className="tabular-nums text-foreground">
                  {includedPhotosLimit} foto(s)
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Fotos extras</span>
                <strong className="tabular-nums text-foreground">
                  {extraCount > 0
                    ? `${extraCount} × ${formatCurrencyBrl(appliedUnitPrice)}`
                    : "Nenhuma extra"}
                </strong>
              </div>
              <div className="border-t border-border pt-2.5 flex items-center justify-between text-base">
                <span className="font-semibold text-foreground">Total adicional</span>
                <strong className="text-accent-text fg-tabular">
                  {extraTotalAmount > 0
                    ? formatCurrencyBrl(extraTotalAmount)
                    : "R$ 0,00"}
                </strong>
              </div>
            </div>

            {nextTierHint && (
              <div className="flex items-start gap-2 rounded-2xl border border-border bg-fg-surface-highlight px-3.5 py-2.5 text-sm text-foreground">
                <Sparkles className="h-4 w-4 text-accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <p>{nextTierHint}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-sm font-medium text-foreground">
                Códigos das fotos selecionadas ({selectedFilenames.length})
              </p>
              <div className="max-h-28 overflow-y-auto rounded-lg border border-border bg-background p-3 font-mono text-sm text-muted-foreground break-words">
                {selectedFilenames.join(", ")}
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => dialogRef.current?.close()}
                disabled={isLoading}
              >
                Continuar escolhendo
              </Button>
              <Button
                type="button"
                variant="accent"
                autoFocus
                onClick={handleConfirmSelection}
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Processando...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    {extraCount > 0
                      ? `Gerar Pagamento (${formatCurrencyBrl(extraTotalAmount)})`
                      : "Confirmar e Enviar Seleção"}
                  </>
                )}
              </Button>
            </div>
          </>
        ) : (
          order && (
            <>
              <div className="rounded-xl border border-border bg-secondary/35 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      {order.extraPhotosCount} foto(s) extra(s) ·{" "}
                      {formatCurrencyBrl(order.unitPriceApplied)}/un
                    </p>
                    <p className="font-serif text-2xl font-medium text-accent-text fg-tabular">
                      {formatCurrencyBrl(order.grossAmount ?? order.totalAmount)}
                    </p>
                  </div>
                  <Badge variant="warning">Aguardando pagamento</Badge>
                </div>
                {Number(order.gatewayFee ?? 0) +
                  Number(order.platformSplitFee ?? 0) >
                0 ? (
                  <p className="text-sm text-muted-foreground border-t border-border pt-2">
                    Pedido: {formatCurrencyBrl(order.baseAmount ?? extraTotalAmount)} +{" "}
                    Taxas (Mercado Pago):{" "}
                    {formatCurrencyBrl(
                      Number(order.gatewayFee ?? 0) +
                        Number(order.platformSplitFee ?? 0)
                    )}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Button
                  type="button"
                  variant={method === "PIX" ? "accent" : "outline"}
                  onClick={() => handleSwitchPaymentMethod("PIX")}
                  disabled={isLoading}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  Pix
                </Button>
                <Button
                  type="button"
                  variant={method === "CREDIT_CARD" ? "accent" : "outline"}
                  onClick={() => handleSwitchPaymentMethod("CREDIT_CARD")}
                  disabled={isLoading}
                >
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  Cartão
                </Button>
                <Button
                  type="button"
                  variant={method === "BOLETO" ? "accent" : "outline"}
                  onClick={() => handleSwitchPaymentMethod("BOLETO")}
                  disabled={isLoading}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Boleto
                </Button>
              </div>

              {method === "PIX" && (
                <div className="space-y-3 rounded-xl border border-border bg-background p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      QR Code & Pix Copia e Cola
                    </p>
                    {order.pixCopyPastePayload && (
                      <CopyButton
                        text={order.pixCopyPastePayload}
                        label="Copiar código Pix"
                        copiedLabel="Pix copiado"
                        ariaLabel="Copiar código Pix Copia e Cola das fotos extras"
                      />
                    )}
                  </div>

                  {toQrCodeImageSrc(order.pixQrCodeBase64) && (
                    <div className="flex justify-center py-2">
                      <div className="rounded-xl border border-border bg-white p-3">
                        <Image
                          src={toQrCodeImageSrc(order.pixQrCodeBase64)!}
                          alt="QR Code Pix para pagamento de fotos extras"
                          width={200}
                          height={200}
                          unoptimized
                          className="h-[200px] w-[200px] object-contain"
                        />
                      </div>
                    </div>
                  )}

                  {order.pixCopyPastePayload && (
                    <p className="rounded-md border border-border bg-secondary/40 p-2.5 font-mono text-sm text-muted-foreground break-all">
                      {order.pixCopyPastePayload}
                    </p>
                  )}

                  {order.pixKey && (
                    <p className="text-sm text-muted-foreground">
                      Chave do estúdio ({order.pixKeyType || "PIX"}):{" "}
                      <strong className="text-foreground">{order.pixKey}</strong>
                    </p>
                  )}
                </div>
              )}

              {(method === "CREDIT_CARD" || method === "BOLETO") && (
                <div className="rounded-xl border border-border bg-background p-4 space-y-3 text-sm">
                  <p className="font-semibold text-foreground">
                    {method === "BOLETO"
                      ? "Boleto Bancário"
                      : "Checkout Seguro por Cartão"}
                  </p>
                  {(() => {
                    const checkoutHref =
                      order.checkoutUrl ?? order.asaasInvoiceUrl;
                    const configured =
                      order.gatewayConfigured ?? order.asaasConfigured;
                    const isBoleto = method === "BOLETO";

                    return (
                      <>
                        <p className="text-muted-foreground">
                          {configured && checkoutHref
                            ? isBoleto
                              ? "Abra o Checkout Seguro do Mercado Pago para emitir seu boleto bancário."
                              : "Abra o Checkout Seguro do Mercado Pago para concluir com cartão de crédito."
                            : configured
                              ? "Cobrança registrada (Mercado Pago). Aguardando confirmação do pagamento."
                              : order.sandboxAllowed
                                ? "Ambiente de testes ativo: utilize a confirmação instantânea abaixo para simular a aprovação do gateway."
                                : "Este estúdio ainda não concluiu a integração com o gateway selecionado. Utilize o pagamento via Pix ou contate o estúdio."}
                        </p>
                        {checkoutHref && (
                          <Button asChild variant="accent" size="sm">
                            <a
                              href={checkoutHref}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                              {isBoleto
                                ? "Gerar Boleto no Mercado Pago"
                                : "Pagar Cartão no Mercado Pago"}
                            </a>
                          </Button>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isLoading}
                  onClick={handleReopenSelection}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Alterar seleção
                </Button>

                {order.asaasConfigured || !order.sandboxAllowed ? (
                  <Button
                    type="button"
                    variant="outline"
                    autoFocus
                    disabled={isCheckingStatus}
                    onClick={checkExtraOrderStatus}
                  >
                    {isCheckingStatus ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Verificando...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Verificar confirmação
                      </>
                    )}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="accent"
                    autoFocus
                    disabled={isLoading}
                    onClick={handleConfirmSandboxPayment}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Confirmando...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Confirmar Pagamento {method === "PIX" ? "Pix" : "Cartão"} (Sandbox)
                      </>
                    )}
                  </Button>
                )}
              </div>
            </>
          )
        )}
      </div>
    </dialog>
  );
}

