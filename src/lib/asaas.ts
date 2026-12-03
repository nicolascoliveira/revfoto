import crypto from "node:crypto";
import QRCode from "qrcode";
import {
  assertNonPiiIdempotencyKey,
  generateUuidV4,
  isUuidV4,
  sha256Hex,
} from "@/lib/idempotency";
import { buildEmvPixFallbackPayload } from "@/lib/pix-format";
import { normalizeDigits, type PixKeyTypeValue } from "@/lib/validators";

const SIMULATED_KEY_PREFIX = "$aact_local_sim_";

const PLACEHOLDER_API_KEYS = new Set([
  "",
  "sua-chave-master-asaas",
  "sua-chave-asaas",
  "changeme",
]);

const PLACEHOLDER_WALLET_IDS = new Set([
  "",
  "id-carteira-master-para-receber-split",
]);

const PLACEHOLDER_WEBHOOK_SECRETS = new Set([
  "",
  "token-secreto-para-validar-webhook-asaas",
  "segredo-hmac-asaas-opcional",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "changeme",
]);

function isPlaceholderAsaasWebhookSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_WEBHOOK_SECRETS.has(normalized) ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("segredo-") ||
    normalized.startsWith("token-secreto-") ||
    normalized.startsWith("token-webhook-") ||
    normalized.startsWith("chave-secreta-") ||
    normalized.startsWith("chave-32-bytes-")
  );
}

export class AsaasApiError extends Error {
  status: number;
  codes: string[];

  constructor(message: string, status: number, codes: string[] = []) {
    super(message);
    this.name = "AsaasApiError";
    this.status = status;
    this.codes = codes;
  }
}

export function getAsaasBaseUrl(): string {
  const raw =
    process.env.ASAAS_API_URL?.trim() || "https://sandbox.asaas.com/api/v3";
  const cleaned = raw.replace(/\/+$/, "");
  if (cleaned.endsWith("/v3")) {
    return cleaned;
  }
  return `${cleaned}/v3`;
}

export function isAsaasMasterConfigured(): boolean {
  const key = process.env.ASAAS_MASTER_API_KEY?.trim() || "";
  if (!key || PLACEHOLDER_API_KEYS.has(key)) return false;
  if (key.startsWith("sua-chave")) return false;
  return true;
}

export function getAsaasMasterWalletId(): string | null {
  const walletId = process.env.ASAAS_MASTER_WALLET_ID?.trim() || "";
  if (!walletId || PLACEHOLDER_WALLET_IDS.has(walletId)) return null;
  return walletId;
}

export function isSimulatedAsaasKey(
  apiKey: string | null | undefined
): boolean {
  return Boolean(apiKey && apiKey.startsWith(SIMULATED_KEY_PREFIX));
}

function timingSafeStringEqual(expected: string, candidate: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const candidateBuf = Buffer.from(candidate, "utf8");
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

function timingSafeHmacMatch(
  secret: string,
  rawBody: string,
  providedSignature: string
): boolean {
  const normalized = providedSignature.trim().replace(/^sha256=/i, "");
  if (!normalized) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("hex");

  const normalizedLower = normalized.toLowerCase();
  if (
    expectedHex.length === normalizedLower.length &&
    timingSafeStringEqual(expectedHex, normalizedLower)
  ) {
    return true;
  }

  const expectedBase64 = crypto
    .createHmac("sha256", secret)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("base64");

  return timingSafeStringEqual(expectedBase64, normalized);
}

export function isValidAsaasWebhookToken(
  tokenHeader: string | null | undefined
): boolean {
  const secret = process.env.ASAAS_WEBHOOK_SECRET?.trim() || "";
  const candidate = tokenHeader?.trim() || "";
  if (!secret || !candidate || isPlaceholderAsaasWebhookSecret(secret)) {
    return false;
  }

  return timingSafeStringEqual(secret, candidate);
}

/**
 * Verifica autenticidade do webhook Asaas usando o corpo bruto (`rawBody`) antes de qualquer parse JSON.
 * - Rejeita segredos vazios ou placeholders do `.env.example`.
 * - Se `ASAAS_WEBHOOK_HMAC_SECRET` estiver definido (ou se o header de assinatura HMAC for enviado),
 *   exige HMAC-SHA256 válido sobre os bytes exatos de `rawBody`.
 * - Valida também `asaas-access-token` com `timingSafeEqual` contra `ASAAS_WEBHOOK_SECRET`.
 */
export function verifyAsaasWebhookRequest(
  request: Request,
  rawBody: string
): { ok: true } | { ok: false; reason: string } {
  if (!rawBody || !rawBody.trim()) {
    return { ok: false, reason: "Corpo bruto do webhook Asaas vazio." };
  }

  const hmacSecret = process.env.ASAAS_WEBHOOK_HMAC_SECRET?.trim() || "";
  const tokenSecret = process.env.ASAAS_WEBHOOK_SECRET?.trim() || "";

  if (
    (hmacSecret && isPlaceholderAsaasWebhookSecret(hmacSecret)) ||
    (tokenSecret && isPlaceholderAsaasWebhookSecret(tokenSecret))
  ) {
    return {
      ok: false,
      reason: "Segredo de webhook Asaas usa valor placeholder inválido.",
    };
  }

  const tokenHeader = request.headers.get("asaas-access-token");
  const signatureHeader =
    request.headers.get("x-asaas-signature") ||
    request.headers.get("x-webhook-signature") ||
    "";

  if (hmacSecret) {
    if (!signatureHeader) {
      return {
        ok: false,
        reason: "Assinatura HMAC do webhook Asaas ausente.",
      };
    }
    if (!timingSafeHmacMatch(hmacSecret, rawBody, signatureHeader)) {
      return {
        ok: false,
        reason: "Assinatura HMAC sobre corpo bruto inválida.",
      };
    }
    if (tokenSecret && !isValidAsaasWebhookToken(tokenHeader)) {
      return {
        ok: false,
        reason: "Token de webhook Asaas inválido.",
      };
    }
    return { ok: true };
  }

  if (signatureHeader && tokenSecret) {
    if (!timingSafeHmacMatch(tokenSecret, rawBody, signatureHeader)) {
      return {
        ok: false,
        reason: "Assinatura HMAC sobre corpo bruto inválida.",
      };
    }
  }

  if (!isValidAsaasWebhookToken(tokenHeader)) {
    return {
      ok: false,
      reason: "Token de webhook Asaas ausente ou inválido.",
    };
  }

  return { ok: true };
}

/**
 * Gera QR Code PNG em Base64 puro (mesmo formato `encodedImage` da API v3 do Asaas).
 */
export async function generatePixQrBase64(payload: string): Promise<string> {
  const dataUrl = await QRCode.toDataURL(payload, {
    width: 280,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#141413",
      light: "#FFFFFF",
    },
  });
  return dataUrl.replace(/^data:image\/png;base64,/, "");
}

function normalizeLocalPhone(rawPhone: string): string {
  const digits = normalizeDigits(rawPhone);
  if (digits.startsWith("55") && digits.length >= 12) {
    return digits.slice(2);
  }
  return digits;
}

async function asaasRequest<T>(
  path: string,
  options: {
    apiKey: string;
    method?: "GET" | "POST" | "DELETE";
    body?: Record<string, unknown>;
    idempotencyKey?: string;
  }
): Promise<T> {
  const url = `${getAsaasBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    access_token: options.apiKey,
    "User-Agent": "Enquadra-SaaS/1.0",
  };

  if (options.idempotencyKey) {
    const safeKey = assertNonPiiIdempotencyKey(options.idempotencyKey);
    headers["Idempotency-Key"] = safeKey;
  }

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });

  const data = (await response.json().catch(() => null)) as {
    errors?: Array<{ code?: string; description?: string }>;
    message?: string;
  } | null;

  if (!response.ok) {
    const errors = data?.errors ?? [];
    const descriptions = errors
      .map((err) => err.description)
      .filter((d): d is string => Boolean(d));
    const codes = errors
      .map((err) => err.code)
      .filter((c): c is string => Boolean(c));
    const message =
      descriptions.join(" ") ||
      data?.message ||
      `Asaas retornou HTTP ${response.status}.`;
    throw new AsaasApiError(message, response.status, codes);
  }

  return data as T;
}

export interface CreateSubaccountInput {
  photographerId: string;
  idempotencyKey: string;
  name: string;
  email: string;
  cpfCnpj: string;
  birthDate?: string | null;
  companyType?: "MEI" | "LIMITED" | "INDIVIDUAL" | "ASSOCIATION" | "" | null;
  phone: string;
  incomeValue: number;
  postalCode: string;
  address: string;
  addressNumber: string;
  complement?: string | null;
  province: string;
}

export interface AsaasKycStatusDetails {
  commercialInfo: string;
  document: string;
  bankAccountInfo: string;
  general: string;
}

export type MappedAsaasKycStatus =
  | "PENDING_KYC"
  | "UNDER_REVIEW"
  | "ACTION_REQUIRED"
  | "APPROVED"
  | "REJECTED";

export function mapAsaasKycStatusToConnectionStatus(
  details?: Partial<AsaasKycStatusDetails> | null
): {
  connectionStatus: MappedAsaasKycStatus;
  legacyStatus: "APPROVED" | "PENDING" | "REJECTED";
  details: AsaasKycStatusDetails;
} {
  const normalized: AsaasKycStatusDetails = {
    commercialInfo: String(details?.commercialInfo || "PENDING").toUpperCase(),
    document: String(details?.document || "PENDING").toUpperCase(),
    bankAccountInfo: String(details?.bankAccountInfo || "PENDING").toUpperCase(),
    general: String(details?.general || "PENDING").toUpperCase(),
  };

  if (normalized.general === "APPROVED") {
    return {
      connectionStatus: "APPROVED",
      legacyStatus: "APPROVED",
      details: normalized,
    };
  }

  if (normalized.general === "REJECTED") {
    return {
      connectionStatus: "REJECTED",
      legacyStatus: "REJECTED",
      details: normalized,
    };
  }

  const statuses = [
    normalized.general,
    normalized.commercialInfo,
    normalized.document,
    normalized.bankAccountInfo,
  ];

  if (
    statuses.some(
      (s) =>
        s === "REJECTED" ||
        s === "AWAITING_ACTION_DENIED" ||
        s === "DENIED"
    )
  ) {
    return {
      connectionStatus: "ACTION_REQUIRED",
      legacyStatus: "PENDING",
      details: normalized,
    };
  }

  if (statuses.some((s) => s === "AWAITING_APPROVAL")) {
    return {
      connectionStatus: "UNDER_REVIEW",
      legacyStatus: "PENDING",
      details: normalized,
    };
  }

  return {
    connectionStatus: "PENDING_KYC",
    legacyStatus: "PENDING",
    details: normalized,
  };
}

export async function getAsaasAccountStatus(
  subaccountApiKey: string
): Promise<AsaasKycStatusDetails | null> {
  if (isSimulatedAsaasKey(subaccountApiKey)) {
    return {
      commercialInfo: "APPROVED",
      document: "APPROVED",
      bankAccountInfo: "APPROVED",
      general: "APPROVED",
    };
  }

  try {
    const res = await asaasRequest<Partial<AsaasKycStatusDetails>>(
      "/myAccount/status",
      {
        apiKey: subaccountApiKey,
        method: "GET",
      }
    );
    return {
      commercialInfo: String(res?.commercialInfo || "PENDING").toUpperCase(),
      document: String(res?.document || "PENDING").toUpperCase(),
      bankAccountInfo: String(res?.bankAccountInfo || "PENDING").toUpperCase(),
      general: String(res?.general || "PENDING").toUpperCase(),
    };
  } catch {
    return null;
  }
}

export async function registerAsaasAccountWebhook(
  subaccountApiKey: string,
  accountEmail: string
): Promise<void> {
  if (isSimulatedAsaasKey(subaccountApiKey)) return;

  const webhookUrl =
    process.env.ASAAS_WEBHOOK_URL?.trim() ||
    (process.env.NEXTAUTH_URL?.trim().startsWith("https://")
      ? `${process.env.NEXTAUTH_URL.trim().replace(/\/$/, "")}/api/webhooks/asaas`
      : "");

  if (!webhookUrl || !webhookUrl.startsWith("https://")) {
    return;
  }

  const authToken = process.env.ASAAS_WEBHOOK_SECRET?.trim();
  const payload: Record<string, unknown> = {
    name: "Enquadra Multi-Gateway Webhook",
    url: webhookUrl,
    email: accountEmail,
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    sendType: "SEQUENTIALLY",
    events: [
      "PAYMENT_CONFIRMED",
      "PAYMENT_RECEIVED",
      "PAYMENT_OVERDUE",
      "PAYMENT_REFUNDED",
      "PAYMENT_DELETED",
      "TRANSFER_DONE",
      "TRANSFER_FAILED",
      "TRANSFER_CANCELLED",
      "ACCOUNT_STATUS_COMMERCIAL_INFO_APPROVED",
      "ACCOUNT_STATUS_COMMERCIAL_INFO_REJECTED",
      "ACCOUNT_STATUS_DOCUMENT_APPROVED",
      "ACCOUNT_STATUS_DOCUMENT_REJECTED",
      "ACCOUNT_STATUS_BANK_ACCOUNT_INFO_APPROVED",
      "ACCOUNT_STATUS_BANK_ACCOUNT_INFO_REJECTED",
      "ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED",
      "ACCOUNT_STATUS_GENERAL_APPROVAL_REJECTED",
    ],
  };

  if (authToken && !isPlaceholderAsaasWebhookSecret(authToken)) {
    payload.authToken = authToken;
  }

  await asaasRequest("/webhooks", {
    apiKey: subaccountApiKey,
    method: "POST",
    body: payload,
  }).catch(() => {});
}

export interface CreateSubaccountResult {
  id: string;
  walletId: string;
  apiKey: string;
  onboardingStatus: "APPROVED" | "PENDING" | "REJECTED";
  connectionStatus: MappedAsaasKycStatus;
  kycDetails: AsaasKycStatusDetails | null;
  simulated: boolean;
}

interface AsaasAccountApiResponse {
  id: string;
  walletId: string;
  apiKey: string;
  accountStatus?: Partial<AsaasKycStatusDetails>;
  accountNumber?: {
    agency?: string;
    account?: string;
    accountDigit?: string;
  };
}

/**
 * Cria subconta do fotógrafo via API Master (`POST /v3/accounts`).
 * Consulta o status real de KYC da subconta criada e registra webhook best-effort.
 */
export async function createAsaasSubaccount(
  input: CreateSubaccountInput
): Promise<CreateSubaccountResult> {
  const idempotencyKey = isUuidV4(input.idempotencyKey)
    ? input.idempotencyKey.trim()
    : generateUuidV4();

  if (!isAsaasMasterConfigured()) {
    const digest = sha256Hex(`subaccount:${idempotencyKey}`);

    return {
      id: `acc_local_${digest.slice(0, 16)}`,
      walletId: `wal_local_${digest.slice(16, 36)}`,
      apiKey: `${SIMULATED_KEY_PREFIX}${digest.slice(0, 40)}`,
      onboardingStatus: "APPROVED",
      connectionStatus: "APPROVED",
      kycDetails: {
        commercialInfo: "APPROVED",
        document: "APPROVED",
        bankAccountInfo: "APPROVED",
        general: "APPROVED",
      },
      simulated: true,
    };
  }

  const masterApiKey = process.env.ASAAS_MASTER_API_KEY!.trim();
  const cpfCnpjDigits = normalizeDigits(input.cpfCnpj);
  const localPhone = normalizeLocalPhone(input.phone);

  const payload: Record<string, unknown> = {
    name: input.name,
    email: input.email,
    cpfCnpj: cpfCnpjDigits,
    phone: localPhone,
    mobilePhone: localPhone,
    incomeValue: Number(input.incomeValue.toFixed(2)),
    address: input.address,
    addressNumber: input.addressNumber,
    province: input.province,
    postalCode: normalizeDigits(input.postalCode),
  };

  if (input.complement?.trim()) {
    payload.complement = input.complement.trim();
  }

  if (cpfCnpjDigits.length === 11 && input.birthDate) {
    payload.birthDate = input.birthDate;
  } else if (cpfCnpjDigits.length === 14) {
    payload.companyType = input.companyType || "LIMITED";
  }

  const created = await asaasRequest<AsaasAccountApiResponse>("/accounts", {
    apiKey: masterApiKey,
    method: "POST",
    body: payload,
    idempotencyKey,
  });

  if (!created?.id || !created?.walletId || !created?.apiKey) {
    throw new AsaasApiError(
      "Resposta incompleta da API Master do Asaas ao criar subconta.",
      502
    );
  }

  const remoteKycDetails =
    created.accountStatus ?? (await getAsaasAccountStatus(created.apiKey));
  const mapped = remoteKycDetails
    ? mapAsaasKycStatusToConnectionStatus(remoteKycDetails)
    : {
        connectionStatus: "PENDING_KYC" as const,
        legacyStatus: "PENDING" as const,
        details: {
          commercialInfo: "PENDING",
          document: "PENDING",
          bankAccountInfo: "PENDING",
          general: "PENDING",
        },
      };

  await registerAsaasAccountWebhook(created.apiKey, input.email);

  return {
    id: created.id,
    walletId: created.walletId,
    apiKey: created.apiKey,
    onboardingStatus: mapped.legacyStatus,
    connectionStatus: mapped.connectionStatus,
    kycDetails: mapped.details,
    simulated: false,
  };
}

export interface EnsureCustomerInput {
  id: string;
  idempotencyKey?: string;
  existingAsaasCustomerId?: string | null;
  name: string;
  email?: string | null;
  cpf?: string | null;
  phone?: string | null;
}

export async function ensureAsaasCustomer(
  subaccountApiKey: string,
  client: EnsureCustomerInput
): Promise<{ customerId: string; simulated: boolean }> {
  const idempotencyKey =
    client.idempotencyKey && isUuidV4(client.idempotencyKey)
      ? client.idempotencyKey.trim()
      : generateUuidV4();

  if (isSimulatedAsaasKey(subaccountApiKey)) {
    const digest = sha256Hex(`customer:${client.id}:${idempotencyKey}`);
    return {
      customerId: client.existingAsaasCustomerId?.startsWith("cus_local_")
        ? client.existingAsaasCustomerId
        : `cus_local_${digest.slice(0, 16)}`,
      simulated: true,
    };
  }

  if (
    client.existingAsaasCustomerId &&
    !client.existingAsaasCustomerId.startsWith("cus_local_")
  ) {
    return { customerId: client.existingAsaasCustomerId, simulated: false };
  }

  const cpfDigits = client.cpf ? normalizeDigits(client.cpf) : "";
  const query = cpfDigits
    ? `/customers?cpfCnpj=${encodeURIComponent(cpfDigits)}&limit=1`
    : client.email
      ? `/customers?email=${encodeURIComponent(client.email.trim())}&limit=1`
      : `/customers?externalReference=${encodeURIComponent(client.id)}&limit=1`;

  const existing = await asaasRequest<{ data?: Array<{ id: string }> }>(query, {
    apiKey: subaccountApiKey,
    method: "GET",
  });

  const foundId = existing?.data?.[0]?.id;
  if (foundId) {
    return { customerId: foundId, simulated: false };
  }

  const body: Record<string, unknown> = {
    name: client.name.trim(),
    externalReference: client.id,
    notificationDisabled: true,
  };
  if (cpfDigits) body.cpfCnpj = cpfDigits;
  if (client.email?.trim()) body.email = client.email.trim().toLowerCase();
  if (client.phone) {
    const mobile = normalizeLocalPhone(client.phone);
    if (mobile.length >= 10) body.mobilePhone = mobile;
  }

  const created = await asaasRequest<{ id: string }>("/customers", {
    apiKey: subaccountApiKey,
    method: "POST",
    body,
    idempotencyKey,
  });

  if (!created?.id) {
    throw new AsaasApiError(
      "Não foi possível cadastrar o pagador na subconta Asaas.",
      502
    );
  }

  return { customerId: created.id, simulated: false };
}

export interface CreateSplitPaymentInput {
  customerId: string;
  billingType: "PIX" | "CREDIT_CARD" | "BOLETO";
  value: number;
  dueDate: string; // YYYY-MM-DD
  description: string;
  externalReference: string;
  platformFeePercent: number;
  /** Quando definido (> 0), envia valor exato de split em R$ (`fixedValue`), ideal para repasse de taxa ao cliente */
  platformSplitFixedValue?: number;
  subaccountWalletId?: string | null;
  installmentCount?: number;
  idempotencyKey: string;
}

export interface CreateSplitPaymentResult {
  id: string;
  status: string;
  value: number;
  netValue: number;
  dueDate: string;
  billingType: "PIX" | "CREDIT_CARD" | "BOLETO";
  invoiceUrl: string | null;
  bankSlipUrl: string | null;
  simulated: boolean;
}

export async function createAsaasPaymentWithSplit(
  subaccountApiKey: string,
  input: CreateSplitPaymentInput
): Promise<CreateSplitPaymentResult> {
  const idempotencyKey = isUuidV4(input.idempotencyKey)
    ? input.idempotencyKey.trim()
    : generateUuidV4();
  const roundedValue = Number(Math.max(0.01, input.value).toFixed(2));
  const masterWalletId = getAsaasMasterWalletId();
  const splitPercent = Number(Math.max(0, input.platformFeePercent).toFixed(2));
  const splitFixed =
    typeof input.platformSplitFixedValue === "number" &&
    input.platformSplitFixedValue > 0
      ? Number(input.platformSplitFixedValue.toFixed(2))
      : null;

  const splitRule =
    masterWalletId &&
    masterWalletId !== input.subaccountWalletId &&
    (splitFixed !== null || splitPercent > 0)
      ? [
          splitFixed !== null
            ? {
                walletId: masterWalletId,
                fixedValue: splitFixed,
              }
            : {
                walletId: masterWalletId,
                percentualValue: splitPercent,
              },
        ]
      : undefined;

  if (isSimulatedAsaasKey(subaccountApiKey)) {
    const localPaymentId = `pay_local_${sha256Hex(`payment:${idempotencyKey}`).slice(0, 16)}`;
    return {
      id: localPaymentId,
      status: "PENDING",
      value: roundedValue,
      netValue: Number((roundedValue * (1 - splitPercent / 100)).toFixed(2)),
      dueDate: input.dueDate,
      billingType: input.billingType,
      invoiceUrl:
        input.billingType === "CREDIT_CARD"
          ? `${getAsaasBaseUrl().replace("/api/v3", "")}/i/${localPaymentId}`
          : null,
      bankSlipUrl: null,
      simulated: true,
    };
  }

  const body: Record<string, unknown> = {
    customer: input.customerId,
    billingType: input.billingType,
    value: roundedValue,
    dueDate: input.dueDate,
    description: input.description.slice(0, 480),
    externalReference: input.externalReference,
  };

  if (
    input.billingType === "CREDIT_CARD" &&
    input.installmentCount &&
    input.installmentCount > 1
  ) {
    body.installmentCount = input.installmentCount;
    body.totalValue = roundedValue;
  }

  if (splitRule) {
    body.split = splitRule;
  }

  const payment = await asaasRequest<{
    id: string;
    status: string;
    value: number;
    netValue?: number;
    dueDate: string;
    billingType: "PIX" | "CREDIT_CARD" | "BOLETO";
    invoiceUrl?: string | null;
    bankSlipUrl?: string | null;
  }>("/payments", {
    apiKey: subaccountApiKey,
    method: "POST",
    body,
    idempotencyKey,
  });

  return {
    id: payment.id,
    status: payment.status,
    value: Number(payment.value ?? roundedValue),
    netValue: Number(payment.netValue ?? roundedValue),
    dueDate: payment.dueDate || input.dueDate,
    billingType: payment.billingType || input.billingType,
    invoiceUrl: payment.invoiceUrl ?? null,
    bankSlipUrl: payment.bankSlipUrl ?? null,
    simulated: false,
  };
}

export async function getAsaasPixQrCode(
  subaccountApiKey: string,
  asaasPaymentId: string,
  fallbackContext: {
    pixKey: string | null | undefined;
    studioName: string;
    amount: number;
    referenceId: string;
  }
): Promise<{
  encodedImage: string;
  payload: string;
  expirationDate: string | null;
  simulated: boolean;
}> {
  if (
    isSimulatedAsaasKey(subaccountApiKey) ||
    asaasPaymentId.startsWith("pay_local_")
  ) {
    const payload = buildEmvPixFallbackPayload({
      pixKey: fallbackContext.pixKey,
      studioName: fallbackContext.studioName,
      amount: fallbackContext.amount,
      referenceId: fallbackContext.referenceId,
    });
    const encodedImage = await generatePixQrBase64(payload);
    return {
      encodedImage,
      payload,
      expirationDate: null,
      simulated: true,
    };
  }

  const qr = await asaasRequest<{
    encodedImage: string;
    payload: string;
    expirationDate?: string | null;
  }>(`/payments/${encodeURIComponent(asaasPaymentId)}/pixQrCode`, {
    apiKey: subaccountApiKey,
    method: "GET",
  });

  if (!qr?.payload || !qr?.encodedImage) {
    throw new AsaasApiError(
      "Asaas não retornou o QR Code Pix para esta cobrança.",
      502
    );
  }

  return {
    encodedImage: qr.encodedImage,
    payload: qr.payload,
    expirationDate: qr.expirationDate ?? null,
    simulated: false,
  };
}

export async function deleteAsaasPayment(
  subaccountApiKey: string,
  asaasPaymentId: string
): Promise<void> {
  if (
    isSimulatedAsaasKey(subaccountApiKey) ||
    asaasPaymentId.startsWith("pay_local_")
  ) {
    return;
  }

  try {
    await asaasRequest<{ deleted?: boolean }>(
      `/payments/${encodeURIComponent(asaasPaymentId)}`,
      {
        apiKey: subaccountApiKey,
        method: "DELETE",
      }
    );
  } catch (error) {
    if (error instanceof AsaasApiError && error.status === 404) {
      return;
    }
    throw error;
  }
}

export async function getAsaasFinanceBalance(
  subaccountApiKey: string
): Promise<{ balance: number; simulated: boolean }> {
  if (isSimulatedAsaasKey(subaccountApiKey)) {
    return { balance: 0, simulated: true };
  }

  const res = await asaasRequest<{ balance?: number }>("/finance/balance", {
    apiKey: subaccountApiKey,
    method: "GET",
  });

  return {
    balance: Number(Number(res?.balance ?? 0).toFixed(2)),
    simulated: false,
  };
}

export interface CreateAsaasPixTransferInput {
  value: number;
  pixAddressKey: string;
  pixAddressKeyType: PixKeyTypeValue;
  description: string;
  idempotencyKey: string;
}

export interface CreateAsaasPixTransferResult {
  id: string;
  status: string;
  value: number;
  effectiveDate: string | null;
  failReason: string | null;
  simulated: boolean;
}

export async function createAsaasPixTransfer(
  subaccountApiKey: string,
  input: CreateAsaasPixTransferInput
): Promise<CreateAsaasPixTransferResult> {
  const idempotencyKey = isUuidV4(input.idempotencyKey)
    ? input.idempotencyKey.trim()
    : generateUuidV4();
  const value = Number(Math.max(0.01, input.value).toFixed(2));

  if (isSimulatedAsaasKey(subaccountApiKey)) {
    return {
      id: `trf_local_${sha256Hex(`transfer:${idempotencyKey}`).slice(0, 16)}`,
      status: "PENDING",
      value,
      effectiveDate: null,
      failReason: null,
      simulated: true,
    };
  }

  const transfer = await asaasRequest<{
    id: string;
    status: string;
    value: number;
    effectiveDate?: string | null;
    failReason?: string | null;
  }>("/transfers", {
    apiKey: subaccountApiKey,
    method: "POST",
    idempotencyKey,
    body: {
      value,
      operationType: "PIX",
      pixAddressKey: input.pixAddressKey,
      pixAddressKeyType: input.pixAddressKeyType,
      description: input.description,
    },
  });

  return {
    id: transfer.id,
    status: transfer.status,
    value: Number(transfer.value ?? value),
    effectiveDate: transfer.effectiveDate ?? null,
    failReason: transfer.failReason ?? null,
    simulated: false,
  };
}

export interface AsaasRemotePaymentState {
  id: string;
  status: string;
  value?: number;
  netValue?: number;
  billingType?: string;
  externalReference?: string | null;
  split?: Array<{
    walletId?: string;
    fixedValue?: number;
    percentualValue?: number;
    totalValue?: number;
  }>;
  simulated: boolean;
}

/**
 * Busca o estado atual e autoritativo da cobrança na API do Asaas (`GET /v3/payments/{id}`)
 * para nunca depender da ordem de chegada dos webhooks.
 */
export async function getAsaasPayment(
  subaccountApiKey: string,
  asaasPaymentId: string
): Promise<AsaasRemotePaymentState | null> {
  if (
    isSimulatedAsaasKey(subaccountApiKey) ||
    asaasPaymentId.startsWith("pay_local_")
  ) {
    return null;
  }

  const payment = await asaasRequest<Omit<AsaasRemotePaymentState, "simulated">>(
    `/payments/${encodeURIComponent(asaasPaymentId)}`,
    {
      apiKey: subaccountApiKey,
      method: "GET",
    }
  );

  if (!payment?.id) return null;

  return {
    ...payment,
    simulated: false,
  };
}

export interface AsaasRemoteTransferState {
  id: string;
  status: string;
  value?: number;
  effectiveDate?: string | null;
  failReason?: string | null;
  simulated: boolean;
}

/**
 * Busca o estado atual da transferência/saque na API do Asaas (`GET /v3/transfers/{id}`).
 */
export async function getAsaasTransfer(
  subaccountApiKey: string,
  asaasTransferId: string
): Promise<AsaasRemoteTransferState | null> {
  if (
    isSimulatedAsaasKey(subaccountApiKey) ||
    asaasTransferId.startsWith("trf_local_")
  ) {
    return null;
  }

  const transfer = await asaasRequest<Omit<AsaasRemoteTransferState, "simulated">>(
    `/transfers/${encodeURIComponent(asaasTransferId)}`,
    {
      apiKey: subaccountApiKey,
      method: "GET",
    }
  );

  if (!transfer?.id) return null;

  return {
    ...transfer,
    simulated: false,
  };
}

export async function refundAsaasPayment(
  subaccountApiKey: string,
  asaasPaymentId: string,
  input: {
    value?: number;
    description?: string;
    idempotencyKey: string;
  }
): Promise<{ id: string; status: string; simulated: boolean }> {
  const idempotencyKey = isUuidV4(input.idempotencyKey)
    ? input.idempotencyKey.trim()
    : generateUuidV4();

  if (
    isSimulatedAsaasKey(subaccountApiKey) ||
    asaasPaymentId.startsWith("pay_local_")
  ) {
    return {
      id: asaasPaymentId,
      status: "REFUNDED",
      simulated: true,
    };
  }

  const body: Record<string, unknown> = {};
  if (typeof input.value === "number" && input.value > 0) {
    body.value = Number(input.value.toFixed(2));
  }
  if (input.description?.trim()) {
    body.description = input.description.trim();
  }

  const res = await asaasRequest<{ id: string; status: string }>(
    `/payments/${encodeURIComponent(asaasPaymentId)}/refund`,
    {
      apiKey: subaccountApiKey,
      method: "POST",
      body,
      idempotencyKey,
    }
  );

  return {
    id: res.id || asaasPaymentId,
    status: res.status || "REFUNDED",
    simulated: false,
  };
}

