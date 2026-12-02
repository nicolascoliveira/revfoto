"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ContractStatus,
  EntryPaymentType,
  PaymentMethod,
  PaymentStatus,
  ProposalStatus,
} from "@prisma/client";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileSignature,
  FileText,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  computeProposalTotalsWithAddons,
  type ProposalAddonItem,
} from "@/lib/addons";
import {
  buildContractVariablesForProposal,
  parseContractTemplate,
} from "@/lib/contract-variables";
import { toQrCodeImageSrc } from "@/lib/pix-format";
import { formatCurrencyBrl } from "@/lib/utils";
import {
  formatBrazilPhoneFromE164,
  formatCep,
  formatCpfCnpj,
  formatPhoneBr,
  normalizeDigits,
  publicProposalAcceptSchema,
} from "@/lib/validators";
import {
  calculateProposalEntry,
  calculateRemainingSchedule,
} from "@/services/pricing.service";
import type { SerializedContractInstallment } from "@/services/payment.service";
import { ContractMarkdownView } from "@/components/public-proposal/contract-markdown-view";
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

export interface PublicProposalData {
  publicToken: string;
  title: string;
  eventDate: string | null;
  eventLocation: string | null;
  validUntil: string;
  status: ProposalStatus;
  totalAmount: number;
  includedPhotosCount: number;
  extraPhotoUnitPrice: number;
  entryPaymentType: EntryPaymentType;
  entryValueConfig: number;
  calculatedEntryAmount: number;
  remainingInstallments: number;
  allowCreditCard: boolean;
  maxCardInstallments: number;
  optionalAddons?: ProposalAddonItem[];
  selectedAddonIds?: string[];
  templateBody: string;
  photographer: {
    studioDisplayName: string;
    logoUrl?: string | null;
    phoneE164: string;
    email: string;
    pixKey: string | null;
    pixKeyType: string | null;
    asaasConfigured: boolean;
  };
  client: {
    name: string;
    email: string;
    phone: string;
    cpf: string;
    rg: string;
    zipCode: string;
    address: string;
    city: string;
    state: string;
  };
  contract: {
    id: string;
    status: ContractStatus;
    totalAmount?: number;
    paidAmount?: number;
    signedAt: string;
    signerIp: string;
    signerUserAgent: string;
    contentHashSha256: string;
    renderedContent: string;
  } | null;
  entryPaymentIntent: {
    id: string;
    method: PaymentMethod;
    status: PaymentStatus;
    baseAmount?: number;
    grossAmount: number;
    platformSplitFee?: number;
    gatewayFee?: number;
    dueDate: string;
    gatewayProvider?: "ASAAS" | "MERCADOPAGO";
    externalPaymentId?: string | null;
    checkoutUrl?: string | null;
    gatewayConfigured?: boolean;
    asaasPaymentId?: string | null;
    asaasInvoiceUrl?: string | null;
    pixQrCodeBase64?: string | null;
    pixCopyPastePayload?: string | null;
    pixKey: string | null;
    pixKeyType: string | null;
    asaasConfigured: boolean;
  } | null;
  installmentPayments?: SerializedContractInstallment[];
}

interface ClientFormValues {
  name: string;
  email: string;
  phone: string;
  cpf: string;
  rg: string;
  zipCode: string;
  address: string;
  city: string;
  state: string;
  acceptedTerms: boolean;
}

type FieldName = keyof ClientFormValues;

const FIELD_ORDER: FieldName[] = [
  "name",
  "email",
  "phone",
  "cpf",
  "rg",
  "zipCode",
  "address",
  "city",
  "state",
  "acceptedTerms",
];

function formatBrDate(isoDate: string | null): string {
  if (!isoDate) return "A definir";
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function formatUtcAndLocalTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const br = dt.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return `${br} (UTC: ${dt.toISOString()})`;
}

function getInstallmentBadge(status: PaymentStatus): {
  label: string;
  variant: "success" | "warning" | "destructive" | "secondary";
} {
  if (status === "RECEIVED" || status === "CONFIRMED") {
    return { label: "Paga", variant: "success" };
  }
  if (status === "OVERDUE") {
    return { label: "Vencida", variant: "destructive" };
  }
  if (status === "REFUNDED") {
    return { label: "Estornada", variant: "secondary" };
  }
  return { label: "Em aberto", variant: "warning" };
}

function ChargeInstructionsBox({
  chargeLabel,
  intent,
  studioDisplayName,
  studioWhatsappDigits,
  proposalTitle,
  maxCardInstallments,
  paymentStatusHint,
  isCheckingPayment,
  onCheckStatus,
}: {
  chargeLabel: string;
  intent: {
    method: PaymentMethod;
    status: PaymentStatus;
    baseAmount?: number;
    grossAmount: number;
    platformSplitFee?: number;
    gatewayFee?: number;
    dueDate: string;
    gatewayProvider?: "ASAAS" | "MERCADOPAGO";
    checkoutUrl?: string | null;
    asaasInvoiceUrl?: string | null;
    pixQrCodeBase64?: string | null;
    pixCopyPastePayload?: string | null;
    pixKey: string | null;
    pixKeyType: string | null;
  };
  studioDisplayName: string;
  studioWhatsappDigits: string;
  proposalTitle: string;
  maxCardInstallments: number;
  paymentStatusHint: string | null;
  isCheckingPayment: boolean;
  onCheckStatus: () => void;
}) {
  const isOverdue = intent.status === "OVERDUE";
  const resolvedCheckoutUrl = intent.checkoutUrl ?? intent.asaasInvoiceUrl;
  const baseAmt = Number(intent.baseAmount ?? intent.grossAmount);
  const feePassThroughTotal = Number(
    Math.max(0, intent.grossAmount - baseAmt).toFixed(2)
  );

  return (
    <div className="rounded-lg border border-border bg-secondary/35 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold text-foreground">
          Cobrança registrada (
          {intent.method === "PIX"
            ? "Pix"
            : intent.method === "BOLETO"
              ? "Boleto Bancário"
              : "Cartão de Crédito"}
          )
        </p>
        <Badge variant={isOverdue ? "destructive" : "warning"}>
          {isOverdue ? "Vencida · Pague para regularizar" : "Aguardando compensação"}
        </Badge>
      </div>

      <p className="text-sm text-muted-foreground">
        {chargeLabel} no valor de{" "}
        <strong className="text-foreground">
          {formatCurrencyBrl(intent.grossAmount)}
        </strong>{" "}
        (vencimento em{" "}
        <strong className="text-foreground">
          {formatBrDate(intent.dueDate)}
        </strong>
        ) emitida para o estúdio{" "}
        <strong className="text-foreground">{studioDisplayName}</strong>.
      </p>

      {feePassThroughTotal > 0 ? (
        <div className="rounded-md border border-border bg-background/80 px-3 py-2 text-sm text-muted-foreground flex flex-wrap items-center justify-between gap-2">
          <span>
            Serviço: <strong className="text-foreground">{formatCurrencyBrl(baseAmt)}</strong> +{" "}
            Taxas Mercado Pago &amp; Serviço:{" "}
            <strong className="text-foreground">{formatCurrencyBrl(feePassThroughTotal)}</strong>
          </span>
          <span className="font-semibold text-foreground">
            Total: {formatCurrencyBrl(intent.grossAmount)}
          </span>
        </div>
      ) : null}

      {intent.method === "PIX" && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          {toQrCodeImageSrc(intent.pixQrCodeBase64) && (
            <div className="flex flex-col items-center gap-2 py-2">
              <div className="rounded-xl border border-border bg-white p-3">
                <Image
                  src={toQrCodeImageSrc(intent.pixQrCodeBase64)!}
                  alt={`QR Code Pix para pagamento (${chargeLabel})`}
                  width={210}
                  height={210}
                  unoptimized
                  className="h-[210px] w-[210px] object-contain"
                />
              </div>
              <p className="text-sm text-muted-foreground text-center">
                Escaneie o QR Code no aplicativo do seu banco
              </p>
            </div>
          )}

          {intent.pixCopyPastePayload && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">
                  Pix Copia e Cola
                </p>
                <CopyButton
                  text={intent.pixCopyPastePayload}
                  label="Copiar código Pix"
                  copiedLabel="Código Pix copiado"
                  ariaLabel={`Copiar código Pix Copia e Cola (${chargeLabel})`}
                />
              </div>
              <p className="rounded-md border border-border bg-background p-3 font-mono text-sm text-muted-foreground break-all">
                {intent.pixCopyPastePayload}
              </p>
            </div>
          )}

          {intent.pixKey && (
            <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">
                  Chave Pix do estúdio ({intent.pixKeyType ?? "Pix"})
                </p>
                <p className="font-mono text-sm font-medium text-foreground break-all">
                  {intent.pixKey}
                </p>
              </div>
              <CopyButton
                text={intent.pixKey}
                label="Copiar chave"
                copiedLabel="Chave copiada"
              />
            </div>
          )}
        </div>
      )}

      {(intent.method === "CREDIT_CARD" || intent.method === "BOLETO") && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <p className="text-sm text-foreground font-medium">
            {intent.method === "BOLETO"
              ? "Boleto Bancário registrado"
              : `Checkout seguro por Cartão de Crédito (em até ${maxCardInstallments}x)`}
          </p>
          {resolvedCheckoutUrl ? (
            <Button asChild variant="accent" size="sm">
              <a
                href={resolvedCheckoutUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                {intent.method === "BOLETO"
                  ? "Abrir Boleto no Mercado Pago"
                  : "Abrir Checkout Seguro (Mercado Pago)"}
              </a>
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              Solicitação registrada junto ao estúdio. Aguarde a confirmação do pagamento ou envie o comprovante pelo WhatsApp.
            </p>
          )}
        </div>
      )}

      {paymentStatusHint && (
        <p className="text-sm text-muted-foreground" role="status">
          {paymentStatusHint}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isCheckingPayment}
          onClick={onCheckStatus}
        >
          {isCheckingPayment ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Consultando...
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Já paguei — verificar status
            </>
          )}
        </Button>

        {studioWhatsappDigits && (
          <Button
            asChild
            variant="outline"
            size="sm"
            className="max-w-full h-auto min-h-10 py-2 whitespace-normal text-left justify-start"
          >
            <a
              href={`https://wa.me/${studioWhatsappDigits}?text=${encodeURIComponent(
                `Olá! Sobre o contrato "${proposalTitle}" no Enquadra (${chargeLabel}), selecionei ${intent.method} no valor de ${formatCurrencyBrl(intent.grossAmount)}.`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle className="h-4 w-4 shrink-0 text-accent-text" aria-hidden="true" />
              <span>Falar com {studioDisplayName} no WhatsApp</span>
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

function validateFields(values: ClientFormValues): Partial<Record<FieldName, string>> {
  const parsed = publicProposalAcceptSchema.safeParse(values);
  if (parsed.success) return {};
  const flat = parsed.error.flatten().fieldErrors;
  const out: Partial<Record<FieldName, string>> = {};
  for (const key of FIELD_ORDER) {
    const msgs = flat[key];
    if (msgs?.[0]) out[key] = msgs[0];
  }
  return out;
}

export function PublicProposalFlow({
  proposal,
}: {
  proposal: PublicProposalData;
}) {
  const [signedContract, setSignedContract] = useState(proposal.contract);
  const [paymentIntent, setPaymentIntent] = useState(
    proposal.entryPaymentIntent
  );
  const [installments, setInstallments] = useState<SerializedContractInstallment[]>(
    proposal.installmentPayments ?? []
  );
  const [selectedInstallmentId, setSelectedInstallmentId] = useState<string | null>(
    () =>
      proposal.installmentPayments?.find(
        (i) => i.status === "PENDING" || i.status === "OVERDUE"
      )?.id ??
      proposal.installmentPayments?.[0]?.id ??
      null
  );
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>(
    () => proposal.selectedAddonIds ?? []
  );
  const [step, setStep] = useState<1 | 2 | 3>(proposal.contract ? 3 : 1);

  const [values, setValues] = useState<ClientFormValues>(() => ({
    name: proposal.client.name,
    email: proposal.client.email,
    phone: proposal.client.phone
      ? formatBrazilPhoneFromE164(proposal.client.phone)
      : "",
    cpf: proposal.client.cpf ? formatCpfCnpj(proposal.client.cpf) : "",
    rg: proposal.client.rg,
    zipCode: proposal.client.zipCode ? formatCep(proposal.client.zipCode) : "",
    address: proposal.client.address,
    city: proposal.client.city,
    state: proposal.client.state,
    acceptedTerms: false,
  }));

  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<
    Partial<Record<FieldName, string>>
  >({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSigning, setIsSigning] = useState(false);

  const [paymentMethodError, setPaymentMethodError] = useState<string | null>(
    null
  );
  const [isGeneratingPayment, setIsGeneratingPayment] = useState(false);
  const [isCheckingPayment, setIsCheckingPayment] = useState(false);
  const [paymentStatusHint, setPaymentStatusHint] = useState<string | null>(
    null
  );
  const [expandContractOpen, setExpandContractOpen] = useState(false);

  const step2HeadingRef = useRef<HTMLHeadingElement | null>(null);
  const step3HeadingRef = useRef<HTMLHeadingElement | null>(null);

  const selectedInstallment = useMemo(
    () =>
      installments.find((i) => i.id === selectedInstallmentId) ??
      installments.find(
        (i) => i.status === "PENDING" || i.status === "OVERDUE"
      ) ??
      installments[0] ??
      null,
    [installments, selectedInstallmentId]
  );

  const hasOpenInstallments = useMemo(
    () =>
      installments.some(
        (i) => i.status === "PENDING" || i.status === "OVERDUE"
      ),
    [installments]
  );

  useEffect(() => {
    const waitingEntry =
      Boolean(signedContract) &&
      signedContract?.status === "AWAITING_ENTRY_PAYMENT" &&
      Boolean(paymentIntent) &&
      paymentIntent?.status === "PENDING";

    const waitingInstallment =
      Boolean(signedContract) &&
      signedContract?.status === "ACTIVE" &&
      hasOpenInstallments &&
      Boolean(
        selectedInstallment &&
          (selectedInstallment.status === "PENDING" ||
            selectedInstallment.status === "OVERDUE") &&
          (selectedInstallment.asaasPaymentId ||
            selectedInstallment.pixCopyPastePayload)
      );

    if (step !== 3 || (!waitingEntry && !waitingInstallment)) {
      return;
    }

    const timer = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/proposals/${proposal.publicToken}/payment-status`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data?.paymentIntent) {
          setPaymentIntent(data.paymentIntent);
        }
        if (Array.isArray(data?.installments)) {
          setInstallments(data.installments);
        }
        if (data?.contractStatus) {
          setSignedContract((prev) =>
            prev
              ? {
                  ...prev,
                  status: data.contractStatus,
                  paidAmount:
                    typeof data.paidAmount === "number"
                      ? data.paidAmount
                      : prev.paidAmount,
                  totalAmount:
                    typeof data.totalAmount === "number"
                      ? data.totalAmount
                      : prev.totalAmount,
                }
              : prev
          );
        }
        setPaymentStatusHint(null);
      } catch {
        // tenta novamente no próximo ciclo
      }
    }, 4500);

    return () => clearInterval(timer);
  }, [
    step,
    signedContract,
    paymentIntent,
    hasOpenInstallments,
    selectedInstallment,
    proposal.publicToken,
  ]);

  async function handleCheckPaymentStatusNow() {
    setPaymentMethodError(null);
    setPaymentStatusHint(null);
    setIsCheckingPayment(true);
    try {
      const res = await fetch(
        `/api/proposals/${proposal.publicToken}/payment-status`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setPaymentMethodError(
          data?.error || "Não foi possível consultar o status da cobrança."
        );
        return;
      }
      if (data.paymentIntent) {
        setPaymentIntent(data.paymentIntent);
      }
      const nextInstallments = Array.isArray(data?.installments)
        ? (data.installments as SerializedContractInstallment[])
        : null;
      if (nextInstallments) {
        setInstallments(nextInstallments);
        const firstOpen = nextInstallments.find(
          (i) => i.status === "PENDING" || i.status === "OVERDUE"
        );
        if (firstOpen && !selectedInstallmentId) {
          setSelectedInstallmentId(firstOpen.id);
        }
      }

      if (data?.contractStatus) {
        setSignedContract((prev) =>
          prev
            ? {
                ...prev,
                status: data.contractStatus,
                paidAmount:
                  typeof data.paidAmount === "number"
                    ? data.paidAmount
                    : prev.paidAmount,
                totalAmount:
                  typeof data.totalAmount === "number"
                    ? data.totalAmount
                    : prev.totalAmount,
              }
            : prev
        );
      }

      if (data?.contractStatus === "AWAITING_ENTRY_PAYMENT") {
        setPaymentStatusHint("Cobrança da entrada ainda aguardando compensação bancária.");
      } else if (
        selectedInstallment &&
        nextInstallments?.find((i) => i.id === selectedInstallment.id)?.status !==
          "RECEIVED" &&
        nextInstallments?.find((i) => i.id === selectedInstallment.id)?.status !==
          "CONFIRMED"
      ) {
        setPaymentStatusHint("Parcela ainda aguardando compensação bancária.");
      } else {
        setPaymentStatusHint("Status de pagamento atualizado!");
      }
    } catch {
      setPaymentMethodError("Erro de conexão ao consultar pagamento.");
    } finally {
      setIsCheckingPayment(false);
    }
  }

  const addonCalculation = useMemo(() => {
    const optionalAddons = proposal.optionalAddons ?? [];
    if (signedContract || optionalAddons.length === 0) {
      return {
        selectedAddons: [] as ProposalAddonItem[],
        addonsTotal: 0,
        effectiveTotalAmount: proposal.totalAmount,
        ...calculateProposalEntry(
          proposal.totalAmount,
          proposal.entryPaymentType,
          proposal.entryValueConfig
        ),
      };
    }

    return computeProposalTotalsWithAddons({
      baseTotalAmount: proposal.totalAmount,
      optionalAddons,
      selectedAddonIds,
      entryPaymentType: proposal.entryPaymentType,
      entryValueConfig: proposal.entryValueConfig,
    });
  }, [
    signedContract,
    proposal.optionalAddons,
    proposal.totalAmount,
    proposal.entryPaymentType,
    proposal.entryValueConfig,
    selectedAddonIds,
  ]);

  const effectiveTotalAmount = addonCalculation.effectiveTotalAmount;
  const entryAmount = addonCalculation.entryAmount;
  const remainingAmount = addonCalculation.remainingAmount;

  const schedule = useMemo(
    () =>
      calculateRemainingSchedule(
        remainingAmount,
        proposal.remainingInstallments
      ),
    [remainingAmount, proposal.remainingInstallments]
  );

  const liveRenderedContract = useMemo(() => {
    const addonsSuffix =
      addonCalculation.selectedAddons.length > 0
        ? ` (+ ${addonCalculation.selectedAddons.map((a) => a.title).join(", ")})`
        : "";
    const vars = buildContractVariablesForProposal({
      clientName: values.name.trim() || "Contratante",
      clientCpf: normalizeDigits(values.cpf),
      address: values.address,
      city: values.city,
      state: values.state,
      zipCode: values.zipCode,
      proposalTitle: `${proposal.title}${addonsSuffix}`,
      includedPhotosCount: proposal.includedPhotosCount,
      extraPhotoUnitPrice: proposal.extraPhotoUnitPrice,
      totalAmount: effectiveTotalAmount,
      entryPaymentType: proposal.entryPaymentType,
      entryValueConfig: proposal.entryValueConfig,
      remainingInstallments: proposal.remainingInstallments,
      allowCreditCard: proposal.allowCreditCard,
      maxCardInstallments: proposal.maxCardInstallments,
      eventDate: proposal.eventDate,
    });

    return parseContractTemplate(proposal.templateBody, vars);
  }, [values, proposal, addonCalculation.selectedAddons, effectiveTotalAmount]);

  const currentFieldErrors = useMemo(() => validateFields(values), [values]);

  function getVisibleError(field: FieldName): string | undefined {
    if (serverErrors[field]) return serverErrors[field];
    if (!touched[field] && !hasSubmitted) return undefined;
    return currentFieldErrors[field];
  }

  function updateField<K extends FieldName>(field: K, val: ClientFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: val }));
    if (serverErrors[field]) {
      setServerErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (submitError) setSubmitError(null);
  }

  function handleBlur(field: FieldName) {
    setTouched((prev) => ({ ...prev, [field]: true }));
  }

  function goToStep(target: 1 | 2 | 3) {
    if (target === 3 && !signedContract) return;
    if (target < 3 && signedContract) return;
    setStep(target);
    requestAnimationFrame(() => {
      if (target === 2) step2HeadingRef.current?.focus();
      if (target === 3) step3HeadingRef.current?.focus();
    });
  }

  async function handleSignSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setHasSubmitted(true);
    setSubmitError(null);
    setServerErrors({});

    const validationErrors = validateFields(values);
    const firstInvalidKey = FIELD_ORDER.find((key) => validationErrors[key]);
    if (firstInvalidKey) {
      setSubmitError(
        "Revise os campos destacados antes de concluir a assinatura eletrônica."
      );
      requestAnimationFrame(() => {
        const elId =
          firstInvalidKey === "acceptedTerms"
            ? "accept-contract-terms"
            : `client-${firstInvalidKey}`;
        document.getElementById(elId)?.focus();
      });
      return;
    }

    setIsSigning(true);
    try {
      const response = await fetch(
        `/api/proposals/${proposal.publicToken}/sign`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            ...values,
            selectedAddonIds,
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        if (data?.fieldErrors) {
          const mapped: Partial<Record<FieldName, string>> = {};
          for (const key of FIELD_ORDER) {
            const msg = data.fieldErrors?.[key]?.[0];
            if (msg) mapped[key] = msg;
          }
          setServerErrors(mapped);
        }
        setSubmitError(
          data?.error ||
            "Não foi possível concluir a assinatura eletrônica. Tente novamente."
        );
        return;
      }

      setSignedContract(data.contract);
      setStep(3);
      requestAnimationFrame(() => {
        step3HeadingRef.current?.focus();
      });
    } catch {
      setSubmitError(
        "Falha de conexão ao registrar sua assinatura. Verifique sua internet e tente novamente."
      );
    } finally {
      setIsSigning(false);
    }
  }

  async function handleSelectEntryPaymentMethod(method: PaymentMethod) {
    setPaymentMethodError(null);
    setIsGeneratingPayment(true);
    try {
      const res = await fetch(
        `/api/proposals/${proposal.publicToken}/payment-intent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({ method }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setPaymentMethodError(
          data?.error || "Não foi possível preparar a cobrança da entrada."
        );
        return;
      }
      setPaymentIntent(data.paymentIntent);
    } catch {
      setPaymentMethodError(
        "Erro de conexão ao registrar a forma de pagamento escolhida."
      );
    } finally {
      setIsGeneratingPayment(false);
    }
  }

  async function handleSelectInstallmentPaymentMethod(
    transactionId: string,
    method: PaymentMethod
  ) {
    setPaymentMethodError(null);
    setPaymentStatusHint(null);
    setIsGeneratingPayment(true);
    try {
      const res = await fetch(
        `/api/proposals/${proposal.publicToken}/installments/${transactionId}/payment-intent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({ method }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data?.installment) {
        setPaymentMethodError(
          data?.error || "Não foi possível preparar a cobrança desta parcela."
        );
        return;
      }
      const updatedInstallment = data.installment as SerializedContractInstallment;
      setInstallments((prev) =>
        prev.map((item) =>
          item.id === updatedInstallment.id ? updatedInstallment : item
        )
      );
      setSelectedInstallmentId(updatedInstallment.id);
    } catch {
      setPaymentMethodError(
        "Erro de conexão ao preparar a forma de pagamento da parcela."
      );
    } finally {
      setIsGeneratingPayment(false);
    }
  }

  const studioWhatsappDigits = normalizeDigits(proposal.photographer.phoneE164);
  const entryModeBadgeLabel =
    proposal.entryPaymentType === "FULL_AMOUNT"
      ? "100% na contratação"
      : proposal.entryPaymentType === "PERCENTAGE"
        ? `Entrada de ${proposal.entryValueConfig}%`
        : "Entrada fixa + parcelas";

  const stepItems = [
    { num: 1 as const, label: "Proposta" },
    { num: 2 as const, label: "Dados e Contrato" },
    {
      num: 3 as const,
      label:
        installments.length > 0 &&
        (signedContract?.status === "ACTIVE" ||
          signedContract?.status === "COMPLETED")
          ? "Entrada e Parcelas"
          : "Pagamento da Entrada",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Proposta */}
      <section className="proposal-summary space-y-3 border-b border-border pb-6">
        <div className="flex flex-wrap items-center gap-2">
          {proposal.photographer.logoUrl && (
            <Image
              src={proposal.photographer.logoUrl}
              alt={`Logo ${proposal.photographer.studioDisplayName}`}
              width={40}
              height={40}
              unoptimized
              className="h-9 w-9 rounded-md object-cover border border-border"
            />
          )}
          <Badge variant="outline">
            {proposal.photographer.studioDisplayName}
          </Badge>
          <Badge variant="secondary">{entryModeBadgeLabel}</Badge>
          <span className="text-sm text-muted-foreground">
            Válida até {formatBrDate(proposal.validUntil)}
          </span>
        </div>

        <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
          {proposal.title}
        </h1>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-accent-text" aria-hidden="true" />
            Data prevista:{" "}
            <strong className="font-medium text-foreground">
              {formatBrDate(proposal.eventDate)}
            </strong>
          </span>
          {proposal.eventLocation && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-accent-text" aria-hidden="true" />
              {proposal.eventLocation}
            </span>
          )}
        </div>
      </section>

      {/* Stepper Acessível */}
      <nav aria-label="Etapas da contratação">
        <ol className="grid grid-cols-3 gap-2 sm:gap-3">
          {stepItems.map((item) => {
            const isCurrent = step === item.num;
            const isCompleted =
              (item.num < step) || (item.num === 3 && signedContract?.status === "ACTIVE");
            const canClick =
              !signedContract && item.num < step && item.num !== 3;

            return (
              <li
                key={item.num}
                aria-current={isCurrent ? "step" : undefined}
                className={`min-w-0 rounded-2xl border px-3 py-2.5 transition-colors ${
                  isCurrent
                    ? "border-2 border-primary bg-card shadow-xs dark:border-accent"
                    : isCompleted
                      ? "border-border bg-secondary/45"
                      : "border-border bg-card/60 opacity-80"
                }`}
              >
                {canClick ? (
                  <button
                    type="button"
                    onClick={() => goToStep(item.num)}
                    className="flex min-h-11 w-full min-w-0 flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                  >
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fg-success-bg text-fg-success-text text-sm font-semibold">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 text-sm font-medium text-foreground leading-tight break-words">
                      {item.label}
                    </span>
                  </button>
                ) : (
                  <div className="flex min-w-0 flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                        isCurrent
                          ? "bg-accent text-accent-foreground"
                          : isCompleted
                            ? "bg-fg-success-bg text-fg-success-text"
                            : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        item.num
                      )}
                    </span>
                    <span className="min-w-0 text-sm font-semibold text-foreground leading-tight break-words">
                      {item.label}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {/* ETAPA 1: VISUALIZAÇÃO DO ORÇAMENTO */}
      {step === 1 && (
        <div className="space-y-6">
          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2 text-sm font-semibold text-accent-text">
                  <Camera className="h-4.5 w-4.5" aria-hidden="true" />
                  Incluso no Pacote
                </div>
                <CardTitle className="font-serif text-2xl font-medium">
                  Detalhes da Entrega
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm text-muted-foreground">
                    Franquia de fotos incluídas
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-foreground fg-tabular">
                    {proposal.includedPhotosCount} fotografias
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Tratamento editorial e entrega em alta resolução via galeria
                    digital privada.
                  </p>
                </div>

                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm text-muted-foreground">
                    Valor por foto extra
                  </p>
                  <p className="mt-1 text-xl font-semibold text-foreground fg-tabular">
                    {formatCurrencyBrl(proposal.extraPhotoUnitPrice)} / unidade
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Caso queira selecionar fotos adicionais além da franquia na
                    galeria.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2 text-sm font-semibold text-accent-text">
                  <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
                  Condições de Contratação
                </div>
                <CardTitle className="font-serif text-2xl font-medium">
                  Investimento &amp; Entrada
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-2xl border border-border bg-background p-4 flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted-foreground">
                    Investimento total
                  </span>
                  <span className="text-2xl font-semibold text-foreground fg-tabular">
                    {formatCurrencyBrl(effectiveTotalAmount)}
                  </span>
                </div>

                {!signedContract &&
                  proposal.optionalAddons &&
                  proposal.optionalAddons.length > 0 && (
                    <div className="rounded-2xl border border-border bg-background p-4 space-y-2.5">
                      <p className="text-sm font-semibold text-foreground">
                        Itens opcionais disponíveis (marque para incluir)
                      </p>
                      <div className="space-y-2">
                        {proposal.optionalAddons.map((addon) => {
                          const checked = selectedAddonIds.includes(addon.id);
                          return (
                            <label
                              key={addon.id}
                              className={`flex items-start justify-between gap-3 rounded-2xl border p-3.5 text-sm cursor-pointer transition-colors ${
                                checked
                                  ? "border-2 border-primary bg-fg-surface-highlight/60 dark:border-accent"
                                  : "border-border hover:bg-secondary/40"
                              }`}
                            >
                              <span className="flex items-start gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedAddonIds((prev) =>
                                      checked
                                        ? prev.filter((id) => id !== addon.id)
                                        : [...prev, addon.id]
                                    )
                                  }
                                  className="mt-1 h-4 w-4 accent-primary dark:accent-accent"
                                />
                                <span>
                                  <strong className="text-foreground block">
                                    {addon.title}
                                  </strong>
                                  {addon.description && (
                                    <span className="text-muted-foreground">
                                      {addon.description}
                                    </span>
                                  )}
                                </span>
                              </span>
                              <span className="font-semibold text-accent-text fg-tabular shrink-0">
                                +{formatCurrencyBrl(addon.price)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                <div className="rounded-[20px] border border-fg-success-border bg-fg-surface-highlight/65 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {proposal.entryPaymentType === "FULL_AMOUNT"
                        ? "Valor integral na contratação (100%)"
                        : proposal.entryPaymentType === "PERCENTAGE"
                          ? `Entrada na assinatura (${proposal.entryValueConfig}%)`
                          : "Entrada fixa para reserva"}
                    </span>
                    <Badge variant="accent">Sinal agora</Badge>
                  </div>
                  <p className="text-2xl font-semibold text-foreground tabular-nums">
                    {formatCurrencyBrl(entryAmount)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {proposal.allowCreditCard
                      ? `Pagável via Pix ou Cartão em até ${proposal.maxCardInstallments}x.`
                      : "Pagável via Pix após a assinatura eletrônica."}
                  </p>
                </div>

                {remainingAmount > 0 && (
                  <div className="rounded-lg border border-border bg-background p-4 space-y-1">
                    <p className="text-sm text-muted-foreground">
                      Saldo restante pós-entrada
                    </p>
                    <p className="text-lg font-semibold text-foreground tabular-nums">
                      {formatCurrencyBrl(remainingAmount)} —{" "}
                      {schedule.installmentsCount}x de{" "}
                      {formatCurrencyBrl(schedule.perInstallmentAmount)}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-border bg-card p-5">
            <div className="space-y-1">
              <p className="text-base font-medium text-foreground">
                Tudo certo com os detalhes da proposta?
              </p>
              <p className="text-sm text-muted-foreground">
                No próximo passo você confirma seus dados cadastrais e lê o
                contrato completo antes de assinar.
              </p>
            </div>
            <Button
              type="button"
              variant="accent"
              size="lg"
              className="w-full sm:w-auto min-h-12 h-auto py-3 whitespace-normal text-center"
              onClick={() => goToStep(2)}
            >
              Aprovar Proposta e Preencher Dados
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {/* ETAPA 2: DADOS DO CLIENTE + CONTRATO DINÂMICO + ASSINATURA */}
      {step === 2 && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                ref={step2HeadingRef}
                tabIndex={-1}
                className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-foreground focus:outline-none"
              >
                Dados do Contratante e Assinatura
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground">
                Conforme você preenche abaixo, os seus dados atualizam
                automaticamente as cláusulas do contrato.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => goToStep(1)}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Voltar ao resumo
            </Button>
          </div>

          <form
            onSubmit={handleSignSubmit}
            method="POST"
            noValidate
            className="space-y-6"
          >
            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3.5 text-sm text-fg-danger-text"
              >
                <AlertCircle
                  className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5"
                  aria-hidden="true"
                />
                <p>{submitError}</p>
              </div>
            )}

            {/* Bloco 1: Identificação */}
            <Card>
              <CardHeader>
                <CardTitle className="text-xl">1. Seus Dados Pessoais</CardTitle>
                <CardDescription>
                  Essas informações garantem a validade jurídica do contrato e a
                  emissão correta da cobrança.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <fieldset className="space-y-4">
                  <legend className="text-sm font-semibold uppercase tracking-wide text-accent-text mb-2">
                    Identificação Civil e Contato
                  </legend>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="client-name">
                        Nome completo <span aria-hidden="true">*</span>
                      </Label>
                      <Input
                        id="client-name"
                        name="name"
                        type="text"
                        required
                        autoComplete="name"
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.name}
                        onChange={(e) => updateField("name", e.target.value)}
                        onBlur={() => handleBlur("name")}
                        aria-invalid={Boolean(getVisibleError("name"))}
                        aria-describedby={
                          getVisibleError("name")
                            ? "client-name-error"
                            : undefined
                        }
                      />
                      {getVisibleError("name") && (
                        <p
                          id="client-name-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("name")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="client-email">
                        E-mail para recebimento <span aria-hidden="true">*</span>
                      </Label>
                      <span
                        id="client-email-hint"
                        className="block text-sm text-muted-foreground"
                      >
                        Formato: nome@exemplo.com
                      </span>
                      <Input
                        id="client-email"
                        name="email"
                        type="email"
                        required
                        autoComplete="email"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.email}
                        onChange={(e) => updateField("email", e.target.value)}
                        onBlur={() => handleBlur("email")}
                        aria-invalid={Boolean(getVisibleError("email"))}
                        aria-describedby={
                          getVisibleError("email")
                            ? "client-email-hint client-email-error"
                            : "client-email-hint"
                        }
                      />
                      {getVisibleError("email") && (
                        <p
                          id="client-email-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("email")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="client-phone">
                        WhatsApp com DDD <span aria-hidden="true">*</span>
                      </Label>
                      <span
                        id="client-phone-hint"
                        className="block text-sm text-muted-foreground"
                      >
                        Formato: (11) 99999-9999
                      </span>
                      <Input
                        id="client-phone"
                        name="phone"
                        type="tel"
                        required
                        autoComplete="tel"
                        inputMode="tel"
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.phone}
                        onChange={(e) =>
                          updateField("phone", formatPhoneBr(e.target.value))
                        }
                        onBlur={() => handleBlur("phone")}
                        aria-invalid={Boolean(getVisibleError("phone"))}
                        aria-describedby={
                          getVisibleError("phone")
                            ? "client-phone-hint client-phone-error"
                            : "client-phone-hint"
                        }
                      />
                      {getVisibleError("phone") && (
                        <p
                          id="client-phone-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("phone")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="client-cpf">
                        CPF <span aria-hidden="true">*</span>
                      </Label>
                      <span
                        id="client-cpf-hint"
                        className="block text-sm text-muted-foreground"
                      >
                        11 dígitos numéricos
                      </span>
                      <Input
                        id="client-cpf"
                        name="cpf"
                        type="text"
                        required
                        inputMode="numeric"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        maxLength={14}
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.cpf}
                        onChange={(e) =>
                          updateField("cpf", formatCpfCnpj(e.target.value))
                        }
                        onBlur={() => handleBlur("cpf")}
                        aria-invalid={Boolean(getVisibleError("cpf"))}
                        aria-describedby={
                          getVisibleError("cpf")
                            ? "client-cpf-hint client-cpf-error"
                            : "client-cpf-hint"
                        }
                      />
                      {getVisibleError("cpf") && (
                        <p
                          id="client-cpf-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("cpf")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="client-rg">RG (opcional)</Label>
                      <span className="block text-sm text-muted-foreground">
                        Documento de identidade
                      </span>
                      <Input
                        id="client-rg"
                        name="rg"
                        type="text"
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.rg}
                        onChange={(e) => updateField("rg", e.target.value)}
                      />
                    </div>
                  </div>
                </fieldset>

                <fieldset className="space-y-4 border-t border-border pt-5">
                  <legend className="text-sm font-semibold uppercase tracking-wide text-accent-text mb-2">
                    Endereço para o Contrato
                  </legend>

                  <div className="grid gap-4 sm:grid-cols-6">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="client-zipCode">CEP (opcional)</Label>
                      <Input
                        id="client-zipCode"
                        name="zipCode"
                        type="text"
                        autoComplete="postal-code"
                        inputMode="numeric"
                        maxLength={9}
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.zipCode}
                        onChange={(e) =>
                          updateField("zipCode", formatCep(e.target.value))
                        }
                        onBlur={() => handleBlur("zipCode")}
                        aria-invalid={Boolean(getVisibleError("zipCode"))}
                        aria-describedby={
                          getVisibleError("zipCode")
                            ? "client-zipCode-error"
                            : undefined
                        }
                      />
                      {getVisibleError("zipCode") && (
                        <p
                          id="client-zipCode-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("zipCode")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5 sm:col-span-4">
                      <Label htmlFor="client-address">
                        Endereço completo <span aria-hidden="true">*</span>
                      </Label>
                      <Input
                        id="client-address"
                        name="address"
                        type="text"
                        required
                        autoComplete="street-address"
                        enterKeyHint="next"
                        placeholder="Rua, número, complemento e bairro"
                        className="min-h-12 text-base"
                        value={values.address}
                        onChange={(e) => updateField("address", e.target.value)}
                        onBlur={() => handleBlur("address")}
                        aria-invalid={Boolean(getVisibleError("address"))}
                        aria-describedby={
                          getVisibleError("address")
                            ? "client-address-error"
                            : undefined
                        }
                      />
                      {getVisibleError("address") && (
                        <p
                          id="client-address-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("address")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5 sm:col-span-4">
                      <Label htmlFor="client-city">
                        Cidade <span aria-hidden="true">*</span>
                      </Label>
                      <Input
                        id="client-city"
                        name="city"
                        type="text"
                        required
                        autoComplete="address-level2"
                        enterKeyHint="next"
                        className="min-h-12 text-base"
                        value={values.city}
                        onChange={(e) => updateField("city", e.target.value)}
                        onBlur={() => handleBlur("city")}
                        aria-invalid={Boolean(getVisibleError("city"))}
                        aria-describedby={
                          getVisibleError("city")
                            ? "client-city-error"
                            : undefined
                        }
                      />
                      {getVisibleError("city") && (
                        <p
                          id="client-city-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("city")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="client-state">
                        UF <span aria-hidden="true">*</span>
                      </Label>
                      <Input
                        id="client-state"
                        name="state"
                        type="text"
                        required
                        autoComplete="address-level1"
                        maxLength={2}
                        enterKeyHint="done"
                        placeholder="SP"
                        className="min-h-12 text-base uppercase"
                        value={values.state}
                        onChange={(e) =>
                          updateField(
                            "state",
                            e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase()
                          )
                        }
                        onBlur={() => handleBlur("state")}
                        aria-invalid={Boolean(getVisibleError("state"))}
                        aria-describedby={
                          getVisibleError("state")
                            ? "client-state-error"
                            : undefined
                        }
                      />
                      {getVisibleError("state") && (
                        <p
                          id="client-state-error"
                          className="text-sm text-destructive flex items-center gap-1.5"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {getVisibleError("state")}
                        </p>
                      )}
                    </div>
                  </div>
                </fieldset>
              </CardContent>
            </Card>

            {/* Bloco 2: Contrato Renderizado Dinamicamente */}
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-xl flex items-center gap-2">
                    <FileSignature className="h-5 w-5 text-accent-text" aria-hidden="true" />
                    2. Contrato de Prestação de Serviços
                  </CardTitle>
                  <CardDescription>
                    Texto gerado dinamicamente com os seus dados e condições de
                    pagamento.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setExpandContractOpen(true)}
                >
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  Expandir leitura
                </Button>
              </CardHeader>

              <CardContent className="space-y-4">
                <div
                  tabIndex={0}
                  aria-label="Texto completo do contrato gerado"
                  className="max-h-[400px] overflow-y-auto rounded-lg border border-border bg-background p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ContractMarkdownView content={liveRenderedContract} />
                </div>

                <div className="rounded-lg border border-border bg-secondary/35 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <input
                      id="accept-contract-terms"
                      name="acceptedTerms"
                      type="checkbox"
                      checked={values.acceptedTerms}
                      onChange={(e) => {
                        updateField("acceptedTerms", e.target.checked);
                        setTouched((prev) => ({ ...prev, acceptedTerms: true }));
                      }}
                      className="mt-1 h-5 w-5 shrink-0 cursor-pointer rounded accent-primary dark:accent-accent"
                      aria-invalid={Boolean(getVisibleError("acceptedTerms"))}
                      aria-describedby={
                        getVisibleError("acceptedTerms")
                          ? "accept-contract-terms-error"
                          : undefined
                      }
                    />
                    <label
                      htmlFor="accept-contract-terms"
                      className="cursor-pointer text-sm sm:text-base text-foreground leading-relaxed"
                    >
                      <strong>Li e concordo integralmente</strong> com todas as
                      cláusulas deste contrato e confirmo minha assinatura
                      eletrônica.
                    </label>
                  </div>

                  {getVisibleError("acceptedTerms") && (
                    <p
                      id="accept-contract-terms-error"
                      className="text-sm text-destructive flex items-center gap-1.5"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {getVisibleError("acceptedTerms")}
                    </p>
                  )}

                  <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                    <Lock className="h-4 w-4 text-accent-text shrink-0" aria-hidden="true" />
                    Ao assinar, registraremos seu endereço IP, navegador
                    (User-Agent), carimbo de data/hora UTC e o hash SHA-256
                    deste documento.
                  </p>
                </div>

                <Button
                  type="submit"
                  variant="accent"
                  size="lg"
                  disabled={isSigning}
                  className="w-full min-h-12"
                >
                  {isSigning ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      Registrando assinatura e SHA-256...
                    </>
                  ) : (
                    <>
                      <FileSignature className="h-5 w-5" aria-hidden="true" />
                      Li e Assino Digitalmente
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>
          </form>
        </div>
      )}

      {/* ETAPA 3: CERTIFICADO DE ASSINATURA + PAGAMENTO DA ENTRADA E PARCELAS */}
      {step === 3 && signedContract && (
        <div className="space-y-6">
          {(() => {
            const totalContract = signedContract.totalAmount ?? proposal.totalAmount;
            const paidContract = signedContract.paidAmount ?? 0;
            const remainingBalance = Math.max(
              0,
              Number((totalContract - paidContract).toFixed(2))
            );
            const fullySettled =
              signedContract.status === "COMPLETED" ||
              (signedContract.status === "ACTIVE" &&
                remainingBalance <= 0.01 &&
                !hasOpenInstallments);

            return (
              <>
                <div
                  role="status"
                  className="rounded-xl border border-fg-success-border bg-fg-success-bg p-5 text-fg-success-text"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="h-6 w-6 text-fg-success-text shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <h2
                        ref={step3HeadingRef}
                        tabIndex={-1}
                        className="font-serif text-2xl font-medium focus:outline-none"
                      >
                        {fullySettled
                          ? "Contrato Assinado e Quitado Integralmente!"
                          : signedContract.status === "ACTIVE"
                            ? "Contrato Assinado e Entrada Confirmada!"
                            : "Contrato Assinado Eletronicamente!"}
                      </h2>
                      <p className="text-sm sm:text-base opacity-90">
                        {fullySettled
                          ? "Todas as obrigações financeiras deste contrato foram confirmadas. Obrigado pela confiança!"
                          : signedContract.status === "ACTIVE"
                            ? hasOpenInstallments
                              ? "Sua data está garantida com o estúdio. Acompanhe e pague abaixo as parcelas restantes do contrato."
                              : "Sua data está garantida com o estúdio e seu contrato encontra-se ativo."
                            : "Sua assinatura digital foi registrada com hash SHA-256. Conclua o pagamento da entrada abaixo para ativar o contrato e reservar a data."}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Etapa de Pagamento da Entrada */}
                {signedContract.status !== "ACTIVE" &&
                  signedContract.status !== "COMPLETED" && (
                    <Card>
                      <CardHeader>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <CardTitle className="font-serif text-2xl font-medium">
                            Pagamento da Entrada (Sinal)
                          </CardTitle>
                          <Badge variant="warning">Aguardando entrada</Badge>
                        </div>
                        <CardDescription>
                          Valor da entrada calculado conforme a proposta aprovada.
                        </CardDescription>
                      </CardHeader>

                      <CardContent className="space-y-5">
                        <div className="grid gap-4 sm:grid-cols-2 rounded-lg border border-border bg-background p-4">
                          <div>
                            <p className="text-sm text-muted-foreground">
                              Valor a pagar agora (Entrada)
                            </p>
                            <p className="text-3xl font-semibold text-accent-text tabular-nums mt-0.5">
                              {formatCurrencyBrl(entryAmount)}
                            </p>
                          </div>
                          <div>
                            <p className="text-sm text-muted-foreground">
                              Saldo restante do contrato
                            </p>
                            <p className="text-lg font-semibold text-foreground tabular-nums mt-1">
                              {remainingAmount <= 0
                                ? "Quitado integralmente com esta entrada"
                                : `${formatCurrencyBrl(remainingAmount)} (${schedule.installmentsCount}x de ${formatCurrencyBrl(schedule.perInstallmentAmount)})`}
                            </p>
                          </div>
                        </div>

                        {paymentMethodError && (
                          <div
                            role="alert"
                            className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
                          >
                            <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
                            <p>{paymentMethodError}</p>
                          </div>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <Button
                            type="button"
                            variant={
                              paymentIntent?.method === "PIX" ? "accent" : "outline"
                            }
                            size="lg"
                            className="min-w-0 min-h-12 h-auto py-2.5 px-4 whitespace-normal text-left justify-start"
                            disabled={isGeneratingPayment}
                            onClick={() => handleSelectEntryPaymentMethod("PIX")}
                          >
                            <QrCode className="h-5 w-5 shrink-0" aria-hidden="true" />
                            <span>Pagar Entrada via Pix ({formatCurrencyBrl(entryAmount)})</span>
                          </Button>

                          {proposal.allowCreditCard && (
                            <Button
                              type="button"
                              variant={
                                paymentIntent?.method === "CREDIT_CARD"
                                  ? "accent"
                                  : "outline"
                              }
                              size="lg"
                              className="min-w-0 min-h-12 h-auto py-2.5 px-4 whitespace-normal text-left justify-start"
                              disabled={isGeneratingPayment}
                              onClick={() =>
                                handleSelectEntryPaymentMethod("CREDIT_CARD")
                              }
                            >
                              <CreditCard
                                className="h-5 w-5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Cartão de Crédito (até {proposal.maxCardInstallments}x)</span>
                            </Button>
                          )}

                          <Button
                            type="button"
                            variant={
                              paymentIntent?.method === "BOLETO"
                                ? "accent"
                                : "outline"
                            }
                            size="lg"
                            className="min-w-0 min-h-12 h-auto py-2.5 px-4 whitespace-normal text-left justify-start"
                            disabled={isGeneratingPayment}
                            onClick={() => handleSelectEntryPaymentMethod("BOLETO")}
                          >
                            <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />
                            <span>Boleto Bancário</span>
                          </Button>
                        </div>

                        {paymentIntent && (
                          <ChargeInstructionsBox
                            chargeLabel="Entrada"
                            intent={paymentIntent}
                            studioDisplayName={proposal.photographer.studioDisplayName}
                            studioWhatsappDigits={studioWhatsappDigits}
                            proposalTitle={proposal.title}
                            maxCardInstallments={proposal.maxCardInstallments}
                            paymentStatusHint={paymentStatusHint}
                            isCheckingPayment={isCheckingPayment}
                            onCheckStatus={handleCheckPaymentStatusNow}
                          />
                        )}
                      </CardContent>
                    </Card>
                  )}

                {/* Cronograma e Pagamento das Parcelas Restantes */}
                {(signedContract.status === "ACTIVE" ||
                  signedContract.status === "COMPLETED") &&
                  installments.length > 0 && (
                    <Card>
                      <CardHeader>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <CardTitle className="font-serif text-2xl font-medium">
                            Parcelas do Saldo Restante
                          </CardTitle>
                          <Badge
                            variant={
                              fullySettled
                                ? "success"
                                : installments.some((i) => i.status === "OVERDUE")
                                  ? "destructive"
                                  : "warning"
                            }
                          >
                            {fullySettled
                              ? "100% quitado"
                              : `${installments.filter((i) => i.status === "RECEIVED" || i.status === "CONFIRMED").length} de ${installments.length} pagas`}
                          </Badge>
                        </div>
                        <CardDescription>
                          Visualize o vencimento das parcelas e escolha pagar por Pix
                          {proposal.allowCreditCard ? " ou Cartão de Crédito" : ""}.
                        </CardDescription>
                      </CardHeader>

                      <CardContent className="space-y-5">
                        <div className="grid gap-4 sm:grid-cols-3 rounded-lg border border-border bg-background p-4">
                          <div>
                            <p className="text-sm text-muted-foreground">Total do contrato</p>
                            <p className="text-xl font-semibold text-foreground tabular-nums mt-0.5">
                              {formatCurrencyBrl(totalContract)}
                            </p>
                          </div>
                          <div>
                            <p className="text-sm text-muted-foreground">Total já pago</p>
                            <p className="text-xl font-semibold text-fg-success-text tabular-nums mt-0.5">
                              {formatCurrencyBrl(paidContract)}
                            </p>
                          </div>
                          <div>
                            <p className="text-sm text-muted-foreground">Saldo restante</p>
                            <p className="text-xl font-semibold text-accent-text fg-tabular mt-0.5">
                              {formatCurrencyBrl(remainingBalance)}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          {installments.map((inst) => {
                            const badge = getInstallmentBadge(inst.status);
                            const isSelected = selectedInstallment?.id === inst.id;
                            const isPaid =
                              inst.status === "RECEIVED" ||
                              inst.status === "CONFIRMED";

                            return (
                              <button
                                key={inst.id}
                                type="button"
                                onClick={() => {
                                  setSelectedInstallmentId(inst.id);
                                  setPaymentMethodError(null);
                                  setPaymentStatusHint(null);
                                }}
                                className={`w-full rounded-2xl border p-3.5 text-left transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                  isSelected
                                    ? "border-2 border-primary bg-fg-surface-highlight/60 dark:border-accent"
                                    : "border-border bg-background hover:bg-secondary/25"
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span
                                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                                      isPaid
                                        ? "bg-fg-success-bg text-fg-success-text"
                                        : inst.status === "OVERDUE"
                                          ? "bg-fg-danger-bg text-fg-danger-text"
                                          : "bg-secondary text-foreground"
                                    }`}
                                  >
                                    {isPaid ? (
                                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                    ) : (
                                      <Clock className="h-4 w-4" aria-hidden="true" />
                                    )}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground">
                                      Parcela {inst.installmentNumber} de {inst.totalInstallments}
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                      {isPaid && inst.paidAt
                                        ? `Confirmada em ${formatBrDate(inst.paidAt)}`
                                        : `Vencimento: ${formatBrDate(inst.dueDate)}`}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-3">
                                  <span className="text-base font-semibold text-foreground tabular-nums">
                                    {formatCurrencyBrl(inst.grossAmount)}
                                  </span>
                                  <Badge variant={badge.variant}>{badge.label}</Badge>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {paymentMethodError && (
                          <div
                            role="alert"
                            className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
                          >
                            <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
                            <p>{paymentMethodError}</p>
                          </div>
                        )}

                        {selectedInstallment &&
                          (selectedInstallment.status === "PENDING" ||
                            selectedInstallment.status === "OVERDUE") && (
                            <div className="space-y-4 border-t border-border pt-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-foreground">
                                  Pagar Parcela {selectedInstallment.installmentNumber} de{" "}
                                  {selectedInstallment.totalInstallments} (
                                  {formatCurrencyBrl(selectedInstallment.grossAmount)})
                                </p>
                              </div>

                              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                <Button
                                  type="button"
                                  variant={
                                    selectedInstallment.method === "PIX"
                                      ? "accent"
                                      : "outline"
                                  }
                                  size="lg"
                                  className="min-w-0 min-h-12 h-auto py-2.5 px-4 whitespace-normal text-left justify-start"
                                  disabled={isGeneratingPayment}
                                  onClick={() =>
                                    handleSelectInstallmentPaymentMethod(
                                      selectedInstallment.id,
                                      "PIX"
                                    )
                                  }
                                >
                                  <QrCode className="h-5 w-5 shrink-0" aria-hidden="true" />
                                  <span>
                                    Pagar Parcela via Pix (
                                    {formatCurrencyBrl(selectedInstallment.grossAmount)})
                                  </span>
                                </Button>

                                {proposal.allowCreditCard && (
                                  <Button
                                    type="button"
                                    variant={
                                      selectedInstallment.method === "CREDIT_CARD"
                                        ? "accent"
                                        : "outline"
                                    }
                                    size="lg"
                                    className="min-w-0 min-h-12 h-auto py-2.5 px-4 whitespace-normal text-left justify-start"
                                    disabled={isGeneratingPayment}
                                    onClick={() =>
                                      handleSelectInstallmentPaymentMethod(
                                        selectedInstallment.id,
                                        "CREDIT_CARD"
                                      )
                                    }
                                  >
                                    <CreditCard
                                      className="h-5 w-5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>Pagar com Cartão de Crédito</span>
                                  </Button>
                                )}

                                <Button
                                  type="button"
                                  variant={
                                    selectedInstallment.method === "BOLETO"
                                      ? "accent"
                                      : "outline"
                                  }
                                  size="lg"
                                  className="min-w-0 min-h-12 h-auto py-2.5 px-4 whitespace-normal text-left justify-start"
                                  disabled={isGeneratingPayment}
                                  onClick={() =>
                                    handleSelectInstallmentPaymentMethod(
                                      selectedInstallment.id,
                                      "BOLETO"
                                    )
                                  }
                                >
                                  <FileText
                                    className="h-5 w-5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>Pagar via Boleto</span>
                                </Button>
                              </div>

                              {(selectedInstallment.pixCopyPastePayload ||
                                selectedInstallment.pixQrCodeBase64 ||
                                selectedInstallment.asaasInvoiceUrl ||
                                selectedInstallment.asaasPaymentId ||
                                selectedInstallment.method === "CREDIT_CARD" ||
                                selectedInstallment.method === "BOLETO") && (
                                <ChargeInstructionsBox
                                  chargeLabel={`Parcela ${selectedInstallment.installmentNumber}/${selectedInstallment.totalInstallments}`}
                                  intent={selectedInstallment}
                                  studioDisplayName={
                                    proposal.photographer.studioDisplayName
                                  }
                                  studioWhatsappDigits={studioWhatsappDigits}
                                  proposalTitle={proposal.title}
                                  maxCardInstallments={proposal.maxCardInstallments}
                                  paymentStatusHint={paymentStatusHint}
                                  isCheckingPayment={isCheckingPayment}
                                  onCheckStatus={handleCheckPaymentStatusNow}
                                />
                              )}
                            </div>
                          )}
                      </CardContent>
                    </Card>
                  )}
              </>
            );
          })()}

          {/* Certificado Jurídico de Assinatura */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-xl flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-accent-text" aria-hidden="true" />
                  Certificado de Assinatura Eletrônica
                </CardTitle>
                <CopyButton
                  text={signedContract.contentHashSha256}
                  label="Copiar SHA-256"
                  copiedLabel="Hash copiado"
                />
              </div>
              <CardDescription>
                Registro imutável armazenado em banco transacional PostgreSQL e PDF
                arquivado em ambiente privado.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid gap-3 sm:grid-cols-2 text-sm">
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <dt className="text-muted-foreground">Signatário</dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {values.name} ({values.cpf})
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <dt className="text-muted-foreground">Data / Hora (UTC)</dt>
                  <dd className="mt-1 font-medium text-foreground break-words">
                    {formatUtcAndLocalTimestamp(signedContract.signedAt)}
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <dt className="text-muted-foreground">Endereço IP</dt>
                  <dd className="mt-1 font-mono text-foreground">
                    {signedContract.signerIp}
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <dt className="text-muted-foreground">Navegador (User-Agent)</dt>
                  <dd className="mt-1 text-foreground line-clamp-2 break-all">
                    {signedContract.signerUserAgent}
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5 sm:col-span-2">
                  <dt className="text-muted-foreground">
                    Hash Criptográfico SHA-256 do Contrato
                  </dt>
                  <dd className="mt-1 font-mono text-sm text-foreground break-all">
                    {signedContract.contentHashSha256}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="max-w-full h-auto min-h-11 py-2.5 whitespace-normal text-left"
                  onClick={() => setExpandContractOpen(true)}
                >
                  <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Ler via assinada do contrato</span>
                </Button>
                <Button
                  asChild
                  variant="accent"
                  className="max-w-full h-auto min-h-11 py-2.5 whitespace-normal text-left"
                >
                  <a
                    href={`/api/proposals/${proposal.publicToken}/contract-pdf`}
                    download
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Baixar Contrato Assinado (.pdf)</span>
                  </a>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modal de Leitura Ampliada do Contrato */}
      <Dialog open={expandContractOpen} onOpenChange={setExpandContractOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Contrato de Prestação de Serviços</DialogTitle>
            <DialogDescription>
              {signedContract
                ? `Via eletrônica assinada · SHA-256: ${signedContract.contentHashSha256.slice(0, 24)}...`
                : "Pré-visualização completa com seus dados cadastrais."}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-border bg-background p-5 max-h-[60vh] overflow-y-auto">
            <ContractMarkdownView
              content={
                signedContract
                  ? signedContract.renderedContent
                  : liveRenderedContract
              }
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setExpandContractOpen(false)}
            >
              Fechar leitura
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

