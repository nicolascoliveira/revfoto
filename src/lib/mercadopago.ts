import crypto from "node:crypto";
import {
  generateUuidV4,
  isUuidV4,
} from "@/lib/idempotency";
import { normalizeDigits } from "@/lib/validators";

const MP_API_DEFAULT_URL = "https://api.mercadopago.com";
const MP_AUTH_DEFAULT_URL = "https://auth.mercadopago.com.br/authorization";

const PLACEHOLDER_MP_VALUES = new Set([
  "",
  "seu-app-id",
  "sua-client-secret",
  "changeme",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "segredo-hmac-asaas-opcional",
  "token-webhook-evolution",
  "segredo-hmac-evolution-opcional",
  "segredo-forte-para-endpoint-cron-notifications",
]);

function isPlaceholderMpValue(value: string | undefined): boolean {
  if (!value) return true;
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_MP_VALUES.has(normalized) ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("segredo-") ||
    normalized.startsWith("token-webhook-") ||
    normalized.startsWith("token-secreto-") ||
    normalized.startsWith("chave-secreta-") ||
    normalized.startsWith("chave-32-bytes-")
  );
}

export class MercadoPagoApiError extends Error {
  status: number;
  code: string | null;

  constructor(message: string, status = 500, code: string | null = null) {
    super(message);
    this.name = "MercadoPagoApiError";
    this.status = status;
    this.code = code;
  }
}

export function getMercadoPagoApiBaseUrl(): string {
  return (process.env.MERCADOPAGO_API_URL?.trim() || MP_API_DEFAULT_URL).replace(
    /\/$/,
    ""
  );
}

export function getMercadoPagoAuthBaseUrl(): string {
  return (
    process.env.MERCADOPAGO_AUTH_URL?.trim() || MP_AUTH_DEFAULT_URL
  ).replace(/\/$/, "");
}

export function isMercadoPagoConfigured(): boolean {
  return (
    !isPlaceholderMpValue(process.env.MERCADOPAGO_APP_ID) &&
    !isPlaceholderMpValue(process.env.MERCADOPAGO_CLIENT_SECRET)
  );
}

export function getMercadoPagoAppCredentials(): {
  clientId: string;
  clientSecret: string;
} {
  const clientId = process.env.MERCADOPAGO_APP_ID?.trim() || "";
  const clientSecret = process.env.MERCADOPAGO_CLIENT_SECRET?.trim() || "";
  if (isPlaceholderMpValue(clientId) || isPlaceholderMpValue(clientSecret)) {
    throw new MercadoPagoApiError(
      "Integração Mercado Pago (MERCADOPAGO_APP_ID / MERCADOPAGO_CLIENT_SECRET) não configurada no servidor.",
      503,
      "MP_NOT_CONFIGURED"
    );
  }
  return { clientId, clientSecret };
}

function getMercadoPagoAppFallbackAccessToken(): string | null {
  if (process.env.NODE_ENV === "production") {
    return null;
  }
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() || "";
  if (!token || isPlaceholderMpValue(token)) {
    return null;
  }
  return token;
}

function shouldRetryWithFallbackToken(err: unknown): boolean {
  if (!(err instanceof MercadoPagoApiError)) return false;
  return (
    err.status === 404 ||
    err.status === 401 ||
    err.status === 403 ||
    err.message.includes("user_allowed_only_in_test")
  );
}

export function getMercadoPagoRedirectUri(origin?: string | null): string {
  const explicit = process.env.MERCADOPAGO_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const base =
    origin?.trim() ||
    process.env.NEXTAUTH_URL?.trim() ||
    "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/api/payments/mercadopago/callback`;
}

function getOAuthStateSecret(): string {
  const candidates = [
    process.env.MERCADOPAGO_OAUTH_STATE_SECRET?.trim() || "",
    process.env.NEXTAUTH_SECRET?.trim() || "",
    process.env.ENCRYPTION_KEY?.trim() || "",
  ];

  const secret =
    candidates.find((c) => Boolean(c) && !isPlaceholderMpValue(c)) ?? "";

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new MercadoPagoApiError(
        "Segredo de assinatura OAuth2 do Mercado Pago não configurado.",
        500,
        "MP_STATE_SECRET_MISSING"
      );
    }
    return "fotogem-dev-mp-oauth-state-secret";
  }

  return secret;
}

declare global {
  var __fotogemMpQrNonces:
    | Map<string, { photographerId: string; exp: number }>
    | undefined;
}

function getQrNonceStore(): Map<
  string,
  { photographerId: string; exp: number }
> {
  if (!global.__fotogemMpQrNonces) {
    global.__fotogemMpQrNonces = new Map();
  }
  const now = Date.now();
  for (const [key, entry] of global.__fotogemMpQrNonces.entries()) {
    if (entry.exp <= now) {
      global.__fotogemMpQrNonces.delete(key);
    }
  }
  return global.__fotogemMpQrNonces;
}

export function registerMercadoPagoQrNonce(
  nonce: string,
  photographerId: string,
  exp: number
): void {
  const cleaned = nonce.trim();
  if (!cleaned) return;
  getQrNonceStore().set(cleaned, { photographerId, exp });
}

export function consumeMercadoPagoQrNonce(
  nonce: string,
  expectedPhotographerId?: string | null
): { valid: true; photographerId: string } | { valid: false } {
  const cleaned = nonce.trim();
  if (!cleaned) return { valid: false };
  const store = getQrNonceStore();
  const entry = store.get(cleaned);
  if (!entry) return { valid: false };
  if (entry.exp <= Date.now()) {
    store.delete(cleaned);
    return { valid: false };
  }
  if (
    expectedPhotographerId &&
    entry.photographerId !== expectedPhotographerId
  ) {
    return { valid: false };
  }
  store.delete(cleaned);
  return { valid: true, photographerId: entry.photographerId };
}

export interface MercadoPagoOAuthStatePayload {
  photographerId: string;
  nonce: string;
  iat: number;
  exp: number;
}

/**
 * Gera parâmetro `state` assinado com HMAC-SHA256 e nonce anti-CSRF vinculado ao fotógrafo.
 */
export function createMercadoPagoOAuthState(
  photographerId: string,
  ttlMs = 10 * 60 * 1000
): { state: string; nonce: string; exp: number } {
  const nonce = crypto.randomBytes(16).toString("hex");
  const iat = Date.now();
  const exp = iat + Math.max(60_000, ttlMs);
  const payload: MercadoPagoOAuthStatePayload = {
    photographerId,
    nonce,
    iat,
    exp,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(encodedPayload)
    .digest("base64url");

  return {
    state: `${encodedPayload}.${sig}`,
    nonce,
    exp,
  };
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function peekMercadoPagoOAuthStatePayload(
  stateToken: string | null | undefined
):
  | { valid: true; payload: MercadoPagoOAuthStatePayload }
  | { valid: false; reason: string } {
  const raw = stateToken?.trim() || "";
  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0) {
    return { valid: false, reason: "Parâmetro state malformado." };
  }

  const encodedPayload = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) {
    return { valid: false, reason: "Assinatura de state ausente." };
  }

  const expectedSig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(encodedPayload)
    .digest("base64url");

  if (!timingSafeEqualStrings(providedSig, expectedSig)) {
    return { valid: false, reason: "Assinatura HMAC do state inválida." };
  }

  let parsed: MercadoPagoOAuthStatePayload;
  try {
    parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as MercadoPagoOAuthStatePayload;
  } catch {
    return { valid: false, reason: "Payload de state ilegível." };
  }

  if (
    !parsed ||
    typeof parsed.photographerId !== "string" ||
    typeof parsed.nonce !== "string" ||
    typeof parsed.exp !== "number"
  ) {
    return { valid: false, reason: "Campos obrigatórios do state ausentes." };
  }

  if (Date.now() > parsed.exp) {
    return { valid: false, reason: "Autorização OAuth2 expirada. Tente novamente." };
  }

  return { valid: true, payload: parsed };
}

/**
 * Valida assinatura HMAC, expiração e vínculo de tenant/cookie do parâmetro `state` OAuth2.
 */
export function verifyMercadoPagoOAuthState(params: {
  stateToken: string | null | undefined;
  expectedPhotographerId: string;
  cookieNonce?: string | null;
  requireCookieNonce?: boolean;
}):
  | { valid: true; payload: MercadoPagoOAuthStatePayload }
  | { valid: false; reason: string } {
  const decoded = peekMercadoPagoOAuthStatePayload(params.stateToken);
  if (!decoded.valid) {
    return decoded;
  }
  const { payload: parsed } = decoded;

  if (parsed.photographerId !== params.expectedPhotographerId) {
    return { valid: false, reason: "State não pertence à sessão atual." };
  }

  if (params.requireCookieNonce !== false) {
    if (
      !params.cookieNonce ||
      !timingSafeEqualStrings(params.cookieNonce, parsed.nonce)
    ) {
      return { valid: false, reason: "Falha na verificação CSRF de sessão OAuth2." };
    }
  }

  return { valid: true, payload: parsed };
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderMercadoPagoMobileAuthPage(params: {
  ok: boolean;
  title: string;
  message: string;
}): string {
  const safeTitle = escapeHtmlText(params.title);
  const safeMessage = escapeHtmlText(params.message);
  const badgeColor = params.ok ? "#FAFAFA" : "#FCA5A5";
  const badgeText = params.ok ? "#09090B" : "#7F1D1D";
  const statusIcon = params.ok ? "✓" : "!";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — Enquadra</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #09090B;
      color: #FAFAFA;
    }
    .card {
      max-width: 420px;
      width: 100%;
      background: #141417;
      border: 1px solid #27272D;
      border-radius: 24px;
      padding: 32px 24px;
      text-align: center;
      box-sizing: border-box;
    }
    .icon {
      width: 56px;
      height: 56px;
      margin: 0 auto 18px;
      border-radius: 999px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 26px;
      font-weight: 700;
      background: ${badgeColor};
      color: ${badgeText};
    }
    h1 {
      margin: 0 0 10px;
      font-size: 22px;
      font-weight: 600;
      line-height: 1.3;
    }
    p {
      margin: 0;
      font-size: 15px;
      line-height: 1.55;
      color: #D4D4D8;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="icon">${statusIcon}</div>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
  </main>
</body>
</html>`;
}

export function buildMercadoPagoAuthorizeUrl(params: {
  state: string;
  redirectUri: string;
}): string {
  const { clientId } = getMercadoPagoAppCredentials();
  const url = new URL(getMercadoPagoAuthBaseUrl());
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("platform_id", "mp");
  url.searchParams.set("state", params.state);
  url.searchParams.set("redirect_uri", params.redirectUri);
  return url.toString();
}

async function mpRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    accessToken?: string | null;
    body?: unknown;
    idempotencyKey?: string;
    isForm?: boolean;
  }
): Promise<T> {
  const url = `${getMercadoPagoApiBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  if (options.idempotencyKey) {
    headers["X-Idempotency-Key"] = isUuidV4(options.idempotencyKey)
      ? options.idempotencyKey.trim()
      : generateUuidV4();
  }

  let bodyToSend: string | undefined;
  if (options.body !== undefined) {
    if (options.isForm && typeof options.body === "object" && options.body !== null) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      const sp = new URLSearchParams();
      for (const [k, v] of Object.entries(options.body as Record<string, unknown>)) {
        if (v !== undefined && v !== null) sp.set(k, String(v));
      }
      bodyToSend = sp.toString();
    } else {
      headers["Content-Type"] = "application/json";
      bodyToSend = JSON.stringify(options.body);
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: bodyToSend,
      cache: "no-store",
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Falha de conexão com a API do Mercado Pago.";
    throw new MercadoPagoApiError(
      `Erro de rede ao comunicar com Mercado Pago: ${message}`,
      502,
      "MP_NETWORK_ERROR"
    );
  }

  const rawText = await response.text();
  let parsed: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const apiMsg =
      (typeof parsed?.message === "string" && parsed.message) ||
      (typeof parsed?.error_description === "string" && parsed.error_description) ||
      (typeof parsed?.error === "string" && parsed.error) ||
      `Erro HTTP ${response.status} ao comunicar com Mercado Pago.`;
    const apiCode =
      (typeof parsed?.error === "string" && parsed.error) ||
      (parsed?.cause && Array.isArray(parsed.cause) && parsed.cause[0]
        ? String((parsed.cause[0] as Record<string, unknown>).code ?? "")
        : null);
    throw new MercadoPagoApiError(apiMsg, response.status, apiCode || null);
  }

  return (parsed ?? {}) as T;
}

export interface MercadoPagoTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope?: string;
  user_id?: number | string;
  refresh_token: string;
  public_key?: string;
  live_mode?: boolean;
}

export async function exchangeMercadoPagoAuthorizationCode(params: {
  code: string;
  redirectUri: string;
}): Promise<MercadoPagoTokenResponse> {
  const { clientId, clientSecret } = getMercadoPagoAppCredentials();
  const data = await mpRequest<MercadoPagoTokenResponse>("/oauth/token", {
    method: "POST",
    body: {
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: params.redirectUri,
    },
  });

  if (!data?.access_token || !data?.refresh_token) {
    throw new MercadoPagoApiError(
      "Resposta OAuth2 incompleta do Mercado Pago ao trocar o código.",
      502,
      "MP_OAUTH_INCOMPLETE"
    );
  }

  return data;
}

export async function refreshMercadoPagoAccessToken(
  refreshToken: string
): Promise<MercadoPagoTokenResponse> {
  const { clientId, clientSecret } = getMercadoPagoAppCredentials();
  const data = await mpRequest<MercadoPagoTokenResponse>("/oauth/token", {
    method: "POST",
    body: {
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    },
  });

  if (!data?.access_token) {
    throw new MercadoPagoApiError(
      "Mercado Pago não retornou novo access_token na renovação.",
      502,
      "MP_REFRESH_INCOMPLETE"
    );
  }

  return data;
}

export interface MercadoPagoUserProfile {
  id: string;
  email: string | null;
  nickname: string | null;
}

export async function getMercadoPagoUserProfile(
  accessToken: string
): Promise<MercadoPagoUserProfile> {
  const user = await mpRequest<{
    id?: number | string;
    email?: string;
    nickname?: string;
  }>("/users/me", {
    method: "GET",
    accessToken,
  });

  return {
    id: user.id !== undefined ? String(user.id) : "",
    email: user.email ?? null,
    nickname: user.nickname ?? null,
  };
}

/**
 * Solicita revogação best-effort da autorização OAuth2 na API do Mercado Pago.
 */
export async function revokeMercadoPagoAuthorization(params: {
  externalUserId: string | null;
  accessToken: string | null;
}): Promise<void> {
  if (!params.externalUserId || !params.accessToken || !isMercadoPagoConfigured()) {
    return;
  }

  const { clientId } = getMercadoPagoAppCredentials();
  await mpRequest<unknown>(
    `/users/${encodeURIComponent(params.externalUserId)}/applications/${encodeURIComponent(clientId)}`,
    {
      method: "DELETE",
      accessToken: params.accessToken,
    }
  ).catch(() => {
    // Em caso de token já expirado/revogado no painel do MP, seguimos com limpeza local segura
  });
}

export interface MercadoPagoPaymentApiResponse {
  id: number | string;
  status: string;
  status_detail?: string;
  currency_id?: string;
  transaction_amount?: number;
  transaction_details?: {
    net_received_amount?: number;
    total_paid_amount?: number;
    external_resource_url?: string;
  };
  fee_details?: Array<{
    type?: string;
    amount?: number;
    fee_payer?: string;
  }>;
  payment_method_id?: string;
  payment_type_id?: string;
  external_reference?: string;
  date_approved?: string | null;
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string;
      qr_code_base64?: string;
      ticket_url?: string;
    };
  };
}

function buildMpPayer(customer: {
  name: string;
  email?: string | null;
  cpf?: string | null;
}) {
  const parts = customer.name.trim().split(/\s+/);
  const firstName = parts[0] || "Cliente";
  const lastName = parts.slice(1).join(" ") || "Enquadra";
  const safeEmail =
    customer.email && customer.email.includes("@")
      ? customer.email.trim()
      : "cliente@enquadra.local";
  const cpfDigits = normalizeDigits(customer.cpf ?? "");

  return {
    email: safeEmail,
    first_name: firstName,
    last_name: lastName,
    ...(cpfDigits.length === 11
      ? {
          identification: {
            type: "CPF",
            number: cpfDigits,
          },
        }
      : cpfDigits.length === 14
        ? {
            identification: {
              type: "CNPJ",
              number: cpfDigits,
            },
          }
        : {}),
  };
}

export async function createMercadoPagoPixPayment(
  accessToken: string,
  input: {
    amount: number;
    description: string;
    externalReference: string;
    applicationFee?: number;
    notificationUrl?: string | null;
    idempotencyKey: string;
    customer: {
      name: string;
      email?: string | null;
      cpf?: string | null;
    };
  }
): Promise<MercadoPagoPaymentApiResponse> {
  const body: Record<string, unknown> = {
    transaction_amount: Number(Math.max(0.01, input.amount).toFixed(2)),
    description: input.description.slice(0, 250),
    payment_method_id: "pix",
    external_reference: input.externalReference,
    payer: buildMpPayer(input.customer),
  };

  if (input.notificationUrl && input.notificationUrl.startsWith("https://")) {
    body.notification_url = input.notificationUrl;
  }

  if (typeof input.applicationFee === "number" && input.applicationFee > 0) {
    body.application_fee = Number(input.applicationFee.toFixed(2));
  }

  try {
    return await mpRequest<MercadoPagoPaymentApiResponse>("/v1/payments", {
      method: "POST",
      accessToken,
      body,
      idempotencyKey: input.idempotencyKey,
    });
  } catch (err) {
    if (
      err instanceof MercadoPagoApiError &&
      err.message.includes("user_allowed_only_in_test")
    ) {
      const fallbackToken = getMercadoPagoAppFallbackAccessToken();
      if (fallbackToken && fallbackToken !== accessToken) {
        const fallbackBody = { ...body };
        delete fallbackBody.application_fee;
        return mpRequest<MercadoPagoPaymentApiResponse>("/v1/payments", {
          method: "POST",
          accessToken: fallbackToken,
          body: fallbackBody,
          idempotencyKey: generateUuidV4(),
        });
      }
    }
    throw err;
  }
}

export interface MercadoPagoPreferenceApiResponse {
  id: string;
  init_point?: string;
  sandbox_init_point?: string;
}

export async function createMercadoPagoCheckoutPreference(
  accessToken: string,
  input: {
    itemId: string;
    title: string;
    amount: number;
    externalReference: string;
    marketplaceFee?: number;
    maxCardInstallments?: number;
    paymentMode?: "CREDIT_CARD" | "BOLETO";
    notificationUrl?: string | null;
    backUrls?: {
      success: string;
      failure: string;
      pending: string;
    };
    idempotencyKey: string;
    customer: {
      name: string;
      email?: string | null;
      cpf?: string | null;
    };
  }
): Promise<{
  preferenceId: string;
  checkoutUrl: string;
}> {
  const payer = buildMpPayer(input.customer);
  const excludedPaymentTypes =
    input.paymentMode === "BOLETO"
      ? [
          { id: "credit_card" },
          { id: "debit_card" },
          { id: "atm" },
          { id: "bank_transfer" },
        ]
      : [{ id: "ticket" }, { id: "atm" }, { id: "debit_card" }];

  const body: Record<string, unknown> = {
    items: [
      {
        id: input.itemId,
        title: input.title.slice(0, 250),
        quantity: 1,
        currency_id: "BRL",
        unit_price: Number(Math.max(0.01, input.amount).toFixed(2)),
      },
    ],
    payer: {
      name: payer.first_name,
      surname: payer.last_name,
      email: payer.email,
      ...(payer.identification ? { identification: payer.identification } : {}),
    },
    external_reference: input.externalReference,
    payment_methods: {
      excluded_payment_types: excludedPaymentTypes,
      ...(input.paymentMode === "BOLETO"
        ? {}
        : {
            installments: Math.min(
              12,
              Math.max(1, input.maxCardInstallments ?? 12)
            ),
          }),
    },
  };

  if (input.notificationUrl && input.notificationUrl.startsWith("https://")) {
    body.notification_url = input.notificationUrl;
  }

  if (input.backUrls && input.backUrls.success.startsWith("https://")) {
    body.back_urls = input.backUrls;
    body.auto_return = "approved";
  }

  if (typeof input.marketplaceFee === "number" && input.marketplaceFee > 0) {
    body.marketplace_fee = Number(input.marketplaceFee.toFixed(2));
  }

  const pref = await mpRequest<MercadoPagoPreferenceApiResponse>(
    "/checkout/preferences",
    {
      method: "POST",
      accessToken,
      body,
      idempotencyKey: input.idempotencyKey,
    }
  );

  const isSandbox =
    process.env.MERCADOPAGO_SANDBOX === "true" ||
    accessToken.startsWith("TEST-");
  const checkoutUrl =
    (isSandbox ? pref.sandbox_init_point : pref.init_point) ||
    pref.init_point ||
    pref.sandbox_init_point ||
    "";

  if (!pref.id || !checkoutUrl) {
    throw new MercadoPagoApiError(
      "Resposta incompleta do Mercado Pago ao criar preferência de checkout.",
      502,
      "MP_PREFERENCE_INCOMPLETE"
    );
  }

  return {
    preferenceId: pref.id,
    checkoutUrl,
  };
}

export async function getMercadoPagoPayment(
  accessToken: string,
  paymentId: string
): Promise<MercadoPagoPaymentApiResponse | null> {
  const path = `/v1/payments/${encodeURIComponent(paymentId)}`;
  try {
    return await mpRequest<MercadoPagoPaymentApiResponse>(path, {
      method: "GET",
      accessToken,
    });
  } catch (err) {
    if (shouldRetryWithFallbackToken(err)) {
      const fallbackToken = getMercadoPagoAppFallbackAccessToken();
      if (fallbackToken && fallbackToken !== accessToken) {
        try {
          return await mpRequest<MercadoPagoPaymentApiResponse>(path, {
            method: "GET",
            accessToken: fallbackToken,
          });
        } catch (fallbackErr) {
          if (
            fallbackErr instanceof MercadoPagoApiError &&
            fallbackErr.status === 404
          ) {
            return null;
          }
          throw fallbackErr;
        }
      }
    }
    if (err instanceof MercadoPagoApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function searchLatestMercadoPagoPaymentByExternalReference(
  accessToken: string,
  externalReference: string
): Promise<MercadoPagoPaymentApiResponse | null> {
  const res = await mpRequest<{
    results?: MercadoPagoPaymentApiResponse[];
  }>(
    `/v1/payments/search?external_reference=${encodeURIComponent(externalReference)}&sort=date_created&criteria=desc&limit=1`,
    {
      method: "GET",
      accessToken,
    }
  );
  return res.results?.[0] ?? null;
}

export async function cancelOrRefundMercadoPagoPayment(
  accessToken: string,
  paymentId: string,
  options?: {
    isAlreadyPaid?: boolean;
    amount?: number;
    idempotencyKey?: string;
  }
): Promise<void> {
  if (!paymentId) return;

  const execute = async (tokenToUse: string, idempotencyKey: string) => {
    if (options?.isAlreadyPaid) {
      await mpRequest(`/v1/payments/${encodeURIComponent(paymentId)}/refunds`, {
        method: "POST",
        accessToken: tokenToUse,
        body:
          typeof options.amount === "number" && options.amount > 0
            ? { amount: Number(options.amount.toFixed(2)) }
            : {},
        idempotencyKey,
      });
      return;
    }

    await mpRequest(`/v1/payments/${encodeURIComponent(paymentId)}`, {
      method: "PUT",
      accessToken: tokenToUse,
      body: { status: "cancelled" },
      idempotencyKey,
    });
  };

  try {
    await execute(accessToken, options?.idempotencyKey || generateUuidV4());
  } catch (err) {
    if (shouldRetryWithFallbackToken(err)) {
      const fallbackToken = getMercadoPagoAppFallbackAccessToken();
      if (fallbackToken && fallbackToken !== accessToken) {
        await execute(fallbackToken, generateUuidV4());
        return;
      }
    }
    throw err;
  }
}

/**
 * Valida o header `x-signature` do Webhook Mercado Pago:
 * manifest: `id:[data.id];request-id:[x-request-id];ts:[ts];` com HMAC-SHA256.
 */
export function verifyMercadoPagoWebhookRequest(params: {
  xSignature: string | null;
  xRequestId: string | null;
  dataIdFromQuery: string | null;
  dataIdFromBody?: string | null;
  maxAgeSeconds?: number;
}): { ok: boolean; reason?: string; dataId?: string } {
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim() || "";
  if (isPlaceholderMpValue(secret)) {
    return {
      ok: false,
      reason: "MERCADOPAGO_WEBHOOK_SECRET não configurado.",
    };
  }

  const sigHeader = params.xSignature?.trim() || "";
  const requestId = params.xRequestId?.trim() || "";
  const queryDataId = params.dataIdFromQuery?.trim() || "";
  const bodyDataId = params.dataIdFromBody?.trim() || "";

  if (
    queryDataId &&
    bodyDataId &&
    queryDataId.toLowerCase() !== bodyDataId.toLowerCase()
  ) {
    return {
      ok: false,
      reason: "Divergência entre data.id da query string e do corpo JSON.",
    };
  }

  const dataId = queryDataId || bodyDataId;

  if (!sigHeader || !requestId || !dataId) {
    return {
      ok: false,
      reason: "Headers x-signature/x-request-id ou data.id ausentes.",
    };
  }

  let ts = "";
  let v1 = "";
  for (const part of sigHeader.split(",")) {
    const [k, v] = part.split("=").map((s) => s.trim());
    if (k === "ts" && v) ts = v;
    if (k === "v1" && v) v1 = v;
  }

  if (!ts || !v1) {
    return { ok: false, reason: "Formato do header x-signature inválido." };
  }

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || tsNum <= 0) {
    return { ok: false, reason: "Timestamp do header x-signature inválido." };
  }

  const maxAge = params.maxAgeSeconds ?? 900;
  if (maxAge > 0) {
    const nowSec = Math.floor(Date.now() / 1000);
    // Aceita timestamp em segundos ou milissegundos caso enviado assim em testes/ambiente
    const normalizedTsSec = tsNum > 1e12 ? Math.floor(tsNum / 1000) : tsNum;
    if (Math.abs(nowSec - normalizedTsSec) > maxAge) {
      return { ok: false, reason: "Timestamp do webhook expirado." };
    }
  }

  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expectedV1 = crypto
    .createHmac("sha256", secret)
    .update(manifest, "utf8")
    .digest("hex");

  const bufProvided = Buffer.from(v1.toLowerCase(), "utf8");
  const bufExpected = Buffer.from(expectedV1.toLowerCase(), "utf8");
  if (
    bufProvided.length !== bufExpected.length ||
    !crypto.timingSafeEqual(bufProvided, bufExpected)
  ) {
    return { ok: false, reason: "Assinatura HMAC Mercado Pago inválida." };
  }

  return { ok: true, dataId };
}
