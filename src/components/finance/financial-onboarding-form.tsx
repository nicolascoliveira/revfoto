"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  KeyRound,
  Landmark,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  PIX_KEY_TYPE_OPTIONS,
  type PixKeyTypeOption,
} from "@/lib/pix-format";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { formatCurrencyBrl } from "@/lib/utils";
import {
  ASAAS_COMPANY_TYPES,
  asaasOnboardingSchema,
  formatBrazilPhoneFromE164,
  formatCep,
  formatCpfCnpj,
  formatPhoneBr,
  normalizeDigits,
  pixKeyUpdateSchema,
} from "@/lib/validators";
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

export interface OnboardingPhotographerData {
  name: string;
  studioName: string | null;
  email: string;
  cpfCnpj: string;
  phone: string;
  platformFeePercent: number;
  asaasAccountId: string | null;
  asaasWalletId: string | null;
  asaasOnboardingStatus: string;
  hasSubaccount: boolean;
  hasRealAsaasKey: boolean;
  maskedApiKey: string;
  pixKeyType: string | null;
  pixKey: string | null;
  asaasMasterConfigured: boolean;
}

interface OnboardingFormState {
  name: string;
  studioName: string;
  cpfCnpj: string;
  birthDate: string;
  companyType: "" | (typeof ASAAS_COMPANY_TYPES)[number];
  phone: string;
  incomeValue: string;
  postalCode: string;
  address: string;
  addressNumber: string;
  complement: string;
  province: string;
  pixKeyType: PixKeyTypeOption;
  pixKey: string;
}

type OnboardingFieldName = keyof OnboardingFormState;

const FIELD_ORDER: OnboardingFieldName[] = [
  "name",
  "studioName",
  "cpfCnpj",
  "birthDate",
  "companyType",
  "phone",
  "incomeValue",
  "postalCode",
  "address",
  "addressNumber",
  "complement",
  "province",
  "pixKeyType",
  "pixKey",
];

function formatInitialPixKey(
  type: string | null | undefined,
  value: string | null | undefined
): string {
  if (!value) return "";
  if (type === "CPF" || type === "CNPJ") return formatCpfCnpj(value);
  if (type === "PHONE") return formatBrazilPhoneFromE164(value);
  return value;
}

function validateOnboardingState(
  state: OnboardingFormState
): Partial<Record<OnboardingFieldName, string>> {
  const parsed = asaasOnboardingSchema.safeParse({
    ...state,
    incomeValue: state.incomeValue.replace(",", "."),
  });
  if (parsed.success) return {};
  const flat = parsed.error.flatten().fieldErrors;
  const out: Partial<Record<OnboardingFieldName, string>> = {};
  for (const field of FIELD_ORDER) {
    const msg = flat[field]?.[0];
    if (msg) out[field] = msg;
  }
  return out;
}

export function FinancialOnboardingForm({
  photographer,
  onCompleted,
}: {
  photographer: OnboardingPhotographerData;
  onCompleted?: () => void;
}) {
  const router = useRouter();
  const initialPixType = (PIX_KEY_TYPE_OPTIONS.find(
    (opt) => opt.value === photographer.pixKeyType
  )?.value ?? "CPF") as PixKeyTypeOption;

  const [values, setValues] = useState<OnboardingFormState>(() => ({
    name: photographer.name,
    studioName: photographer.studioName ?? "",
    cpfCnpj: formatCpfCnpj(photographer.cpfCnpj),
    birthDate: "",
    companyType: "MEI",
    phone: formatBrazilPhoneFromE164(photographer.phone),
    incomeValue: "5000",
    postalCode: "",
    address: "",
    addressNumber: "",
    complement: "",
    province: "",
    pixKeyType: initialPixType,
    pixKey: formatInitialPixKey(photographer.pixKeyType, photographer.pixKey),
  }));

  const [touched, setTouched] = useState<
    Partial<Record<OnboardingFieldName, boolean>>
  >({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<
    Partial<Record<OnboardingFieldName, string>>
  >({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [pixUpdateOnly, setPixUpdateOnly] = useState({
    pixKeyType: initialPixType,
    pixKey: formatInitialPixKey(photographer.pixKeyType, photographer.pixKey),
  });
  const [pixError, setPixError] = useState<string | null>(null);
  const [pixSuccess, setPixSuccess] = useState<string | null>(null);
  const [isUpdatingPix, setIsUpdatingPix] = useState(false);
  const liveAnnouncerRef = useRef<HTMLParagraphElement | null>(null);

  const digitsCount = normalizeDigits(values.cpfCnpj).length;
  const isCnpj = digitsCount > 11;

  const currentFieldErrors = useMemo(
    () => validateOnboardingState(values),
    [values]
  );

  function getError(field: OnboardingFieldName): string | undefined {
    if (serverErrors[field]) return serverErrors[field];
    if (!touched[field] && !hasSubmitted) return undefined;
    return currentFieldErrors[field];
  }

  function setField<K extends OnboardingFieldName>(
    field: K,
    val: OnboardingFormState[K]
  ) {
    setValues((prev) => ({ ...prev, [field]: val }));
    if (serverErrors[field]) {
      setServerErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (submitError) setSubmitError(null);
    if (submitSuccess) setSubmitSuccess(null);
  }

  function handleBlur(field: OnboardingFieldName) {
    setTouched((prev) => ({ ...prev, [field]: true }));
  }

  const activePixOption =
    PIX_KEY_TYPE_OPTIONS.find((opt) => opt.value === values.pixKeyType) ??
    PIX_KEY_TYPE_OPTIONS[0];

  const activeEditPixOption =
    PIX_KEY_TYPE_OPTIONS.find((opt) => opt.value === pixUpdateOnly.pixKeyType) ??
    PIX_KEY_TYPE_OPTIONS[0];

  async function handleFullOnboardingSubmit(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();
    setHasSubmitted(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    setServerErrors({});

    const validationErrors = validateOnboardingState(values);
    const firstInvalid = FIELD_ORDER.find((f) => validationErrors[f]);
    if (firstInvalid) {
      setSubmitError("Revise os campos destacados para ativar sua subconta Asaas.");
      requestAnimationFrame(() => {
        const elId =
          firstInvalid === "pixKeyType"
            ? `pix-type-${values.pixKeyType}`
            : `onb-${firstInvalid}`;
        document.getElementById(elId)?.focus();
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetchWithSessionGuard(
        "/api/onboarding/asaas",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            ...values,
            incomeValue: Number(values.incomeValue.replace(",", ".")),
          }),
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        if (data?.fieldErrors) {
          const mapped: Partial<Record<OnboardingFieldName, string>> = {};
          for (const f of FIELD_ORDER) {
            const msg = data.fieldErrors?.[f]?.[0];
            if (msg) mapped[f] = msg;
          }
          setServerErrors(mapped);
        }
        setSubmitError(
          data?.error || "Não foi possível criar a subconta no Asaas."
        );
        return;
      }

      const modeNote = data?.onboarding?.simulated
        ? "Subconta configurada em ambiente de simulação local e chave Pix salva."
        : "Subconta Asaas criada via API e chave Pix ativada para recebimentos com Split.";
      setSubmitSuccess(modeNote);
      router.refresh();
      onCompleted?.();
    } catch {
      setSubmitError("Falha de conexão ao comunicar com o servidor.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handlePixOnlySubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPixError(null);
    setPixSuccess(null);

    const parsed = pixKeyUpdateSchema.safeParse(pixUpdateOnly);
    if (!parsed.success) {
      const msg =
        parsed.error.flatten().fieldErrors.pixKey?.[0] ||
        "Chave Pix inválida.";
      setPixError(msg);
      requestAnimationFrame(() => {
        document.getElementById("edit-pix-key-input")?.focus();
      });
      return;
    }

    setIsUpdatingPix(true);
    try {
      const response = await fetchWithSessionGuard(
        "/api/onboarding/asaas",
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(parsed.data),
        },
        "photographer"
      );
      const data = await response.json();
      if (!response.ok) {
        setPixError(data?.error || "Erro ao atualizar chave Pix.");
        return;
      }
      setPixSuccess("Chave Pix atualizada para os próximos saques.");
      router.refresh();
      onCompleted?.();
    } catch {
      setPixError("Erro de rede ao salvar a chave Pix.");
    } finally {
      setIsUpdatingPix(false);
    }
  }

  if (photographer.hasSubaccount) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="inline-flex items-center gap-2 font-serif text-2xl font-medium">
                  <Landmark className="h-5 w-5 text-accent-text" aria-hidden="true" />
                  Subconta Digital Asaas Conectada
                </CardTitle>
                <CardDescription>
                  Split automático da plataforma configurado em{" "}
                  <strong className="text-foreground">
                    {photographer.platformFeePercent.toFixed(2)}%
                  </strong>{" "}
                  sobre transações recebidas.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    photographer.asaasOnboardingStatus === "APPROVED"
                      ? "success"
                      : "warning"
                  }
                >
                  {photographer.asaasOnboardingStatus}
                </Badge>
                <Badge variant="outline">
                  {photographer.hasRealAsaasKey
                    ? "Asaas API v3 Ativa"
                    : "Modo Sandbox Local"}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-border bg-background p-4 space-y-1.5">
              <p className="text-sm text-muted-foreground">Account ID (Asaas)</p>
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-sm font-medium text-foreground truncate">
                  {photographer.asaasAccountId}
                </p>
                {photographer.asaasAccountId && (
                  <CopyButton
                    text={photographer.asaasAccountId}
                    label="Copiar"
                    copiedLabel="Copiado"
                    ariaLabel="Copiar Account ID da subconta Asaas"
                  />
                )}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-4 space-y-1.5">
              <p className="text-sm text-muted-foreground">Wallet ID (Split)</p>
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-sm font-medium text-foreground truncate">
                  {photographer.asaasWalletId}
                </p>
                {photographer.asaasWalletId && (
                  <CopyButton
                    text={photographer.asaasWalletId}
                    label="Copiar"
                    copiedLabel="Copiado"
                    ariaLabel="Copiar Wallet ID da subconta Asaas"
                  />
                )}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-4 space-y-1.5 sm:col-span-2 lg:col-span-1">
              <p className="text-sm text-muted-foreground">
                API Key (AES-256)
              </p>
              <p className="inline-flex items-center gap-2 font-mono text-sm font-medium text-foreground">
                <ShieldCheck className="h-4 w-4 text-accent-text shrink-0" aria-hidden="true" />
                {photographer.maskedApiKey}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="inline-flex items-center gap-2 text-xl">
              <KeyRound className="h-5 w-5 text-accent-text" aria-hidden="true" />
              Chave Pix para Saques
            </CardTitle>
            <CardDescription>
              Escolha o tipo da chave e mantenha o destino de transferência Pix
              sempre atualizado.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handlePixOnlySubmit}
              method="POST"
              noValidate
              aria-labelledby="edit-pix-heading"
              className="space-y-5"
            >
              <h3 id="edit-pix-heading" className="sr-only">
                Atualizar chave Pix para saques
              </h3>

              {pixError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
                >
                  <AlertCircle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
                  <p>{pixError}</p>
                </div>
              )}

              {pixSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-4 py-3 text-sm text-fg-success-text"
                >
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-fg-success-text mt-0.5" aria-hidden="true" />
                  <p>{pixSuccess}</p>
                </div>
              )}

              <fieldset className="space-y-2.5">
                <legend className="text-sm font-medium text-foreground">
                  Tipo da Chave Pix
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {PIX_KEY_TYPE_OPTIONS.map((opt) => {
                    const checked = pixUpdateOnly.pixKeyType === opt.value;
                    return (
                      <label
                        key={opt.value}
                        htmlFor={`edit-pix-type-${opt.value}`}
                        className={`flex items-center justify-center gap-2 rounded-full border px-3.5 py-2.5 text-sm font-semibold cursor-pointer transition-colors ${
                          checked
                            ? "border-transparent bg-accent text-accent-foreground shadow-xs"
                            : "border-border bg-card text-foreground hover:bg-secondary"
                        }`}
                      >
                        <input
                          type="radio"
                          id={`edit-pix-type-${opt.value}`}
                          name="editPixKeyType"
                          value={opt.value}
                          checked={checked}
                          onChange={() => {
                            setPixError(null);
                            setPixSuccess(null);
                            setPixUpdateOnly((prev) => ({
                              ...prev,
                              pixKeyType: opt.value,
                            }));
                          }}
                          className="sr-only"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="space-y-1.5">
                <Label htmlFor="edit-pix-key-input">
                  Chave Pix de Destino <span aria-hidden="true">*</span>
                </Label>
                <p id="edit-pix-hint" className="text-sm text-muted-foreground">
                  {activeEditPixOption.hint}
                </p>
                <Input
                  id="edit-pix-key-input"
                  name="pixKey"
                  type="text"
                  required
                  value={pixUpdateOnly.pixKey}
                  placeholder={activeEditPixOption.placeholder}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={pixError ? "true" : "false"}
                  aria-describedby={
                    pixError ? "edit-pix-hint edit-pix-error" : "edit-pix-hint"
                  }
                  onChange={(e) => {
                    setPixError(null);
                    setPixSuccess(null);
                    const nextVal = e.target.value;
                    setPixUpdateOnly((prev) => ({
                      ...prev,
                      pixKey:
                        prev.pixKeyType === "CPF" || prev.pixKeyType === "CNPJ"
                          ? formatCpfCnpj(nextVal)
                          : prev.pixKeyType === "PHONE"
                            ? formatPhoneBr(nextVal)
                            : nextVal,
                    }));
                  }}
                />
                {pixError && (
                  <p id="edit-pix-error" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {pixError}</span>
                  </p>
                )}
              </div>

              <Button type="submit" variant="accent" disabled={isUpdatingPix}>
                {isUpdatingPix ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Salvando chave Pix...
                  </>
                ) : (
                  "Atualizar Chave Pix"
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="inline-flex items-center gap-2 font-serif text-2xl font-medium">
              <Building2 className="h-5 w-5 text-accent-text" aria-hidden="true" />
              Onboarding Financeiro Asaas & Chave Pix
            </CardTitle>
            <CardDescription>
              Crie automaticamente sua subconta digital (`POST /v3/accounts`) e
              cadastre sua chave Pix para receber com Split de{" "}
              <strong className="text-foreground">
                {photographer.platformFeePercent.toFixed(2)}%
              </strong>
              .
            </CardDescription>
          </div>
          <Badge variant="outline">
            {photographer.asaasMasterConfigured
              ? "Integração Asaas API v3"
              : "Ambiente Sandbox Local"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent>
        <p ref={liveAnnouncerRef} aria-live="polite" className="visually-hidden" />

        <form
          onSubmit={handleFullOnboardingSubmit}
          method="POST"
          noValidate
          aria-labelledby="onboarding-form-heading"
          className="space-y-6"
        >
          <h3 id="onboarding-form-heading" className="sr-only">
            Formulário de criação da subconta digital Asaas e chave Pix
          </h3>

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
            >
              <AlertCircle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
              <p>{submitError}</p>
            </div>
          )}

          {submitSuccess && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-4 py-3 text-sm text-fg-success-text"
            >
              <CheckCircle2 className="h-5 w-5 shrink-0 text-fg-success-text mt-0.5" aria-hidden="true" />
              <p>{submitSuccess}</p>
            </div>
          )}

          <fieldset className="space-y-4 rounded-xl border border-border bg-background p-4 sm:p-5">
            <legend className="px-2 text-base font-semibold text-foreground">
              1. Titular da Subconta e Faturamento
            </legend>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="onb-name">
                  Nome Completo / Razão Social <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-name"
                  name="name"
                  type="text"
                  required
                  autoComplete="name"
                  value={values.name}
                  className="fg-validated"
                  aria-invalid={getError("name") ? "true" : "false"}
                  aria-describedby={getError("name") ? "err-onb-name" : undefined}
                  onBlur={() => handleBlur("name")}
                  onChange={(e) => setField("name", e.target.value)}
                />
                {getError("name") && (
                  <p id="err-onb-name" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("name")}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onb-studioName">Nome do Estúdio (opcional)</Label>
                <Input
                  id="onb-studioName"
                  name="studioName"
                  type="text"
                  autoComplete="organization"
                  value={values.studioName}
                  onBlur={() => handleBlur("studioName")}
                  onChange={(e) => setField("studioName", e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onb-cpfCnpj">
                  CPF ou CNPJ <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-cpfCnpj"
                  name="cpfCnpj"
                  type="text"
                  inputMode="numeric"
                  required
                  value={values.cpfCnpj}
                  placeholder="000.000.000-00"
                  className="fg-validated"
                  aria-invalid={getError("cpfCnpj") ? "true" : "false"}
                  aria-describedby={
                    getError("cpfCnpj") ? "err-onb-cpfCnpj" : undefined
                  }
                  onBlur={() => handleBlur("cpfCnpj")}
                  onChange={(e) =>
                    setField("cpfCnpj", formatCpfCnpj(e.target.value))
                  }
                />
                {getError("cpfCnpj") && (
                  <p id="err-onb-cpfCnpj" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("cpfCnpj")}</span>
                  </p>
                )}
              </div>

              {isCnpj ? (
                <div className="space-y-1.5">
                  <Label htmlFor="onb-companyType">Natureza Jurídica</Label>
                  <select
                    id="onb-companyType"
                    name="companyType"
                    value={values.companyType}
                    onChange={(e) =>
                      setField(
                        "companyType",
                        e.target.value as OnboardingFormState["companyType"]
                      )
                    }
                    className="flex h-11 w-full rounded-xl border border-input bg-card px-3.5 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="MEI">MEI — Microempreendedor</option>
                    <option value="LIMITED">LTDA / SLU</option>
                    <option value="INDIVIDUAL">Empresário Individual</option>
                    <option value="ASSOCIATION">Associação / Outra</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="onb-birthDate">
                    Data de Nascimento <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="onb-birthDate"
                    name="birthDate"
                    type="date"
                    required={!isCnpj}
                    autoComplete="bday"
                    value={values.birthDate}
                    className="fg-validated"
                    aria-invalid={getError("birthDate") ? "true" : "false"}
                    aria-describedby={
                      getError("birthDate") ? "err-onb-birthDate" : undefined
                    }
                    onBlur={() => handleBlur("birthDate")}
                    onChange={(e) => setField("birthDate", e.target.value)}
                  />
                  {getError("birthDate") && (
                    <p id="err-onb-birthDate" className="text-sm text-destructive flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Erro: {getError("birthDate")}</span>
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="onb-phone">
                  Telefone Celular com DDD <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  autoComplete="tel-national"
                  value={values.phone}
                  placeholder="(11) 99999-8888"
                  className="fg-validated"
                  aria-invalid={getError("phone") ? "true" : "false"}
                  aria-describedby={
                    getError("phone") ? "err-onb-phone" : undefined
                  }
                  onBlur={() => handleBlur("phone")}
                  onChange={(e) =>
                    setField("phone", formatPhoneBr(e.target.value))
                  }
                />
                {getError("phone") && (
                  <p id="err-onb-phone" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("phone")}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onb-incomeValue">
                  Renda / Faturamento Mensal Estimado (R$){" "}
                  <span aria-hidden="true">*</span>
                </Label>
                <p id="hint-onb-income" className="text-sm text-muted-foreground">
                  Valor aproximado mensal exigido no cadastro KYC do Asaas (ex:{" "}
                  {formatCurrencyBrl(5000)}).
                </p>
                <Input
                  id="onb-incomeValue"
                  name="incomeValue"
                  type="text"
                  inputMode="decimal"
                  required
                  value={values.incomeValue}
                  className="fg-validated"
                  aria-invalid={getError("incomeValue") ? "true" : "false"}
                  aria-describedby={
                    getError("incomeValue")
                      ? "hint-onb-income err-onb-incomeValue"
                      : "hint-onb-income"
                  }
                  onBlur={() => handleBlur("incomeValue")}
                  onChange={(e) => setField("incomeValue", e.target.value)}
                />
                {getError("incomeValue") && (
                  <p id="err-onb-incomeValue" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("incomeValue")}</span>
                  </p>
                )}
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-4 rounded-xl border border-border bg-background p-4 sm:p-5">
            <legend className="px-2 text-base font-semibold text-foreground">
              2. Endereço do Estúdio / Titular
            </legend>

            <div className="grid gap-4 sm:grid-cols-6">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-postalCode">
                  CEP <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-postalCode"
                  name="postalCode"
                  type="text"
                  inputMode="numeric"
                  required
                  autoComplete="postal-code"
                  value={values.postalCode}
                  placeholder="00000-000"
                  className="fg-validated"
                  aria-invalid={getError("postalCode") ? "true" : "false"}
                  aria-describedby={
                    getError("postalCode") ? "err-onb-postalCode" : undefined
                  }
                  onBlur={() => handleBlur("postalCode")}
                  onChange={(e) =>
                    setField("postalCode", formatCep(e.target.value))
                  }
                />
                {getError("postalCode") && (
                  <p id="err-onb-postalCode" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("postalCode")}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-4">
                <Label htmlFor="onb-address">
                  Logradouro (Rua / Avenida) <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-address"
                  name="address"
                  type="text"
                  required
                  autoComplete="street-address"
                  value={values.address}
                  placeholder="Av. Paulista"
                  className="fg-validated"
                  aria-invalid={getError("address") ? "true" : "false"}
                  aria-describedby={
                    getError("address") ? "err-onb-address" : undefined
                  }
                  onBlur={() => handleBlur("address")}
                  onChange={(e) => setField("address", e.target.value)}
                />
                {getError("address") && (
                  <p id="err-onb-address" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("address")}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-addressNumber">
                  Número <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-addressNumber"
                  name="addressNumber"
                  type="text"
                  required
                  value={values.addressNumber}
                  placeholder="1000"
                  className="fg-validated"
                  aria-invalid={getError("addressNumber") ? "true" : "false"}
                  aria-describedby={
                    getError("addressNumber") ? "err-onb-addressNumber" : undefined
                  }
                  onBlur={() => handleBlur("addressNumber")}
                  onChange={(e) => setField("addressNumber", e.target.value)}
                />
                {getError("addressNumber") && (
                  <p id="err-onb-addressNumber" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("addressNumber")}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-complement">Complemento (opcional)</Label>
                <Input
                  id="onb-complement"
                  name="complement"
                  type="text"
                  value={values.complement}
                  placeholder="Sala 402"
                  onBlur={() => handleBlur("complement")}
                  onChange={(e) => setField("complement", e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-province">
                  Bairro <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="onb-province"
                  name="province"
                  type="text"
                  required
                  value={values.province}
                  placeholder="Bela Vista"
                  className="fg-validated"
                  aria-invalid={getError("province") ? "true" : "false"}
                  aria-describedby={
                    getError("province") ? "err-onb-province" : undefined
                  }
                  onBlur={() => handleBlur("province")}
                  onChange={(e) => setField("province", e.target.value)}
                />
                {getError("province") && (
                  <p id="err-onb-province" className="text-sm text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Erro: {getError("province")}</span>
                  </p>
                )}
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-4 rounded-xl border border-border bg-background p-4 sm:p-5">
            <legend className="px-2 text-base font-semibold text-foreground">
              3. Chave Pix de Destino para Saques
            </legend>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {PIX_KEY_TYPE_OPTIONS.map((opt) => {
                const checked = values.pixKeyType === opt.value;
                return (
                  <label
                    key={opt.value}
                    htmlFor={`pix-type-${opt.value}`}
                    className={`flex items-center justify-center gap-2 rounded-full border px-3.5 py-2.5 text-sm font-semibold cursor-pointer transition-colors ${
                      checked
                        ? "border-transparent bg-accent text-accent-foreground shadow-xs"
                        : "border-border bg-card text-foreground hover:bg-secondary"
                    }`}
                  >
                    <input
                      type="radio"
                      id={`pix-type-${opt.value}`}
                      name="pixKeyType"
                      value={opt.value}
                      checked={checked}
                      onChange={() => {
                        setField("pixKeyType", opt.value);
                      }}
                      className="sr-only"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onb-pixKey">
                Chave Pix ({activePixOption.label}){" "}
                <span aria-hidden="true">*</span>
              </Label>
              <p id="hint-onb-pixKey" className="text-sm text-muted-foreground">
                {activePixOption.hint}
              </p>
              <Input
                id="onb-pixKey"
                name="pixKey"
                type="text"
                required
                value={values.pixKey}
                placeholder={activePixOption.placeholder}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="fg-validated"
                aria-invalid={getError("pixKey") ? "true" : "false"}
                aria-describedby={
                  getError("pixKey")
                    ? "hint-onb-pixKey err-onb-pixKey"
                    : "hint-onb-pixKey"
                }
                onBlur={() => handleBlur("pixKey")}
                onChange={(e) => {
                  const raw = e.target.value;
                  const formatted =
                    values.pixKeyType === "CPF" || values.pixKeyType === "CNPJ"
                      ? formatCpfCnpj(raw)
                      : values.pixKeyType === "PHONE"
                        ? formatPhoneBr(raw)
                        : raw;
                  setField("pixKey", formatted);
                }}
              />
              {getError("pixKey") && (
                <p id="err-onb-pixKey" className="text-sm text-destructive flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Erro: {getError("pixKey")}</span>
                </p>
              )}
            </div>
          </fieldset>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              A chave da subconta gerada é criptografada com AES-256-GCM antes
              de ser persistida no PostgreSQL.
            </p>
            <Button
              type="submit"
              variant="accent"
              size="lg"
              disabled={isSubmitting}
              className="shrink-0"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
                  Criando subconta Asaas...
                </>
              ) : (
                <>
                  <Landmark className="h-4.5 w-4.5" aria-hidden="true" />
                  Criar Subconta Asaas e Salvar Pix
                </>
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
