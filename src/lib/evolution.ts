import crypto from "node:crypto";
import QRCode from "qrcode";
import { assertNonPiiIdempotencyKey } from "@/lib/idempotency";
import { normalizeDigits, toE164Brazil } from "@/lib/validators";

const PLACEHOLDER_GLOBAL_KEYS = new Set([
  "",
  "sua-global-api-key-evolution",
  "sua-chave-evolution",
  "changeme",
]);

const PLACEHOLDER_WEBHOOK_SECRETS = new Set([
  "",
  "token-secreto-para-validar-webhook-evolution",
  "token-webhook-evolution",
  "segredo-hmac-evolution-opcional",
  "sua-global-api-key-evolution",
  "sua-chave-evolution",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "changeme",
]);

function isPlaceholderEvolutionSecret(value: string): boolean {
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

const PLACEHOLDER_EVOLUTION_URLS = new Set([
  "https://evolution.seudominio.com.br",
  "http://evolution.seudominio.com.br",
]);

export type EvolutionConnectionState = "open" | "connecting" | "close";

export class EvolutionApiError extends Error {
  status: number;
  details?: string;

  constructor(message: string, status: number, details?: string) {
    super(message);
    this.name = "EvolutionApiError";
    this.status = status;
    this.details = details;
  }
}

export function getAppBaseUrl(): string {
  const raw =
    process.env.NEXTAUTH_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function getEvolutionBaseUrl(): string {
  const raw =
    process.env.EVOLUTION_API_URL?.trim() ||
    "https://evolution.seudominio.com.br";
  return raw.replace(/\/+$/, "");
}

export function getEvolutionGlobalApiKey(): string {
  return process.env.EVOLUTION_GLOBAL_API_KEY?.trim() || "";
}

export function isEvolutionConfigured(): boolean {
  const url = getEvolutionBaseUrl();
  const key = getEvolutionGlobalApiKey();
  if (!url || PLACEHOLDER_EVOLUTION_URLS.has(url)) return false;
  if (!key || PLACEHOLDER_GLOBAL_KEYS.has(key) || key.startsWith("sua-")) {
    return false;
  }
  return true;
}

export function getEvolutionInstanceName(photographerId: string): string {
  return `tenant_${photographerId}`;
}

export function extractPhotographerIdFromInstance(
  instanceName: string | null | undefined
): string | null {
  const trimmed = instanceName?.trim() || "";
  if (!trimmed.startsWith("tenant_")) return null;
  const id = trimmed.slice("tenant_".length).trim();
  return id.length > 0 ? id : null;
}

export function normalizeWhatsAppNumber(rawPhone: string): string {
  const digits = normalizeDigits(rawPhone);
  if (!digits) return "";
  if (digits.length === 10 || digits.length === 11) {
    return toE164Brazil(digits);
  }
  if (digits.startsWith("0") && digits.length >= 11) {
    return toE164Brazil(digits.slice(1));
  }
  return digits;
}

function timingSafeMatch(expected: string, candidate: string): boolean {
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
    timingSafeMatch(expectedHex, normalizedLower)
  ) {
    return true;
  }

  const expectedBase64 = crypto
    .createHmac("sha256", secret)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("base64");

  return timingSafeMatch(expectedBase64, normalized);
}

/**
 * Valida autenticidade do webhook da Evolution API v2 usando o corpo bruto (`rawBody`)
 * ANTES de qualquer `JSON.parse`.
 */
export function verifyEvolutionWebhookRequest(
  request: Request,
  rawBody: string
): { ok: true } | { ok: false; reason: string } {
  if (!rawBody || !rawBody.trim()) {
    return { ok: false, reason: "Corpo bruto do webhook Evolution vazio." };
  }

  const hmacSecret = process.env.EVOLUTION_WEBHOOK_HMAC_SECRET?.trim() || "";
  const webhookSecret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim() || "";

  if (
    (hmacSecret && isPlaceholderEvolutionSecret(hmacSecret)) ||
    (webhookSecret && isPlaceholderEvolutionSecret(webhookSecret))
  ) {
    return {
      ok: false,
      reason: "Segredo de webhook Evolution usa valor placeholder inválido.",
    };
  }

  const hasValidHmacSecret = Boolean(hmacSecret);
  const hasValidWebhookSecret = Boolean(webhookSecret);
  const signatureHeader =
    request.headers.get("x-webhook-signature") ||
    request.headers.get("x-hub-signature-256") ||
    "";

  if (hasValidHmacSecret) {
    if (!signatureHeader) {
      return {
        ok: false,
        reason: "Assinatura HMAC do webhook Evolution ausente.",
      };
    }
    if (!timingSafeHmacMatch(hmacSecret, rawBody, signatureHeader)) {
      return {
        ok: false,
        reason: "Assinatura HMAC sobre corpo bruto Evolution inválida.",
      };
    }
  } else if (signatureHeader && hasValidWebhookSecret) {
    if (!timingSafeHmacMatch(webhookSecret, rawBody, signatureHeader)) {
      return {
        ok: false,
        reason: "Assinatura HMAC sobre corpo bruto Evolution inválida.",
      };
    }
  }

  if (hasValidWebhookSecret) {
    const headerSecret =
      request.headers.get("x-webhook-secret")?.trim() ||
      request.headers.get("apikey")?.trim() ||
      request.headers
        .get("authorization")
        ?.replace(/^Bearer\s+/i, "")
        .trim() ||
      "";
    if (!headerSecret || !timingSafeMatch(webhookSecret, headerSecret)) {
      return { ok: false, reason: "Segredo de webhook Evolution inválido." };
    }
    return { ok: true };
  }

  if (isEvolutionConfigured()) {
    const globalKey = getEvolutionGlobalApiKey();
    if (!globalKey || isPlaceholderEvolutionSecret(globalKey)) {
      return {
        ok: false,
        reason: "EVOLUTION_GLOBAL_API_KEY usa valor placeholder inválido.",
      };
    }
    const candidate = request.headers.get("apikey")?.trim() || "";
    if (!candidate || !timingSafeMatch(globalKey, candidate)) {
      return { ok: false, reason: "Header apikey da Evolution inválido ou ausente." };
    }
    return { ok: true };
  }

  if (hasValidHmacSecret) {
    return { ok: true };
  }

  return {
    ok: false,
    reason:
      "Webhook Evolution sem segredo configurado (defina EVOLUTION_WEBHOOK_SECRET, EVOLUTION_WEBHOOK_HMAC_SECRET ou EVOLUTION_GLOBAL_API_KEY).",
  };
}

export function isValidEvolutionWebhookRequest(
  request: Request
): boolean {
  const webhookSecret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim() || "";
  if (webhookSecret && !webhookSecret.startsWith("sua-")) {
    const headerSecret =
      request.headers.get("x-webhook-secret")?.trim() ||
      request.headers.get("apikey")?.trim() ||
      request.headers
        .get("authorization")
        ?.replace(/^Bearer\s+/i, "")
        .trim() ||
      "";
    if (!headerSecret) return false;
    return timingSafeMatch(webhookSecret, headerSecret);
  }

  if (isEvolutionConfigured()) {
    const globalKey = getEvolutionGlobalApiKey();
    const candidate = request.headers.get("apikey")?.trim() || "";
    if (!candidate) return false;
    return timingSafeMatch(globalKey, candidate);
  }

  return process.env.NODE_ENV !== "production";
}

export function normalizeEvolutionState(
  rawState: unknown
): EvolutionConnectionState {
  const value = String(rawState ?? "")
    .trim()
    .toLowerCase();
  if (value === "open" || value === "connected" || value === "online") {
    return "open";
  }
  if (
    value === "connecting" ||
    value === "qrcode" ||
    value === "pairing" ||
    value === "created"
  ) {
    return "connecting";
  }
  return "close";
}

function normalizeQrDataUrl(rawBase64: unknown): string | null {
  if (typeof rawBase64 !== "string" || !rawBase64.trim()) return null;
  const cleaned = rawBase64.trim();
  if (cleaned.startsWith("data:image/")) {
    return cleaned;
  }
  return `data:image/png;base64,${cleaned}`;
}

async function generateSandboxQrDataUrl(instanceName: string): Promise<{
  qrBase64: string;
  pairingCode: string;
}> {
  const nonce = crypto.randomBytes(4).toString("hex").toUpperCase();
  const payload = `fotogem://whatsapp-sandbox?instance=${encodeURIComponent(
    instanceName
  )}&nonce=${nonce}&ts=${Date.now()}`;
  const qrBase64 = await QRCode.toDataURL(payload, {
    width: 280,
    margin: 2,
    color: {
      dark: "#111114",
      light: "#FFFFFF",
    },
  });
  return {
    qrBase64,
    pairingCode: `${nonce.slice(0, 4)}-${nonce.slice(4, 8)}`,
  };
}

async function evolutionRequest<T>(
  path: string,
  options: {
    method: "GET" | "POST" | "DELETE";
    body?: Record<string, unknown>;
    idempotencyKey?: string;
  }
): Promise<{ status: number; data: T }> {
  const url = `${getEvolutionBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: getEvolutionGlobalApiKey(),
  };
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = assertNonPiiIdempotencyKey(
      options.idempotencyKey
    );
  }

  const response = await fetch(url, {
    method: options.method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
  });

  const rawText = await response.text().catch(() => "");
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { message: rawText };
    }
  }

  if (!response.ok) {
    const errRecord = (parsed ?? {}) as Record<string, unknown>;
    const msg =
      typeof errRecord.message === "string"
        ? errRecord.message
        : typeof errRecord.error === "string"
          ? errRecord.error
          : `Evolution API HTTP ${response.status}`;
    throw new EvolutionApiError(msg, response.status, rawText.slice(0, 500));
  }

  return { status: response.status, data: (parsed ?? {}) as T };
}

export interface EvolutionQrInstanceResult {
  instanceName: string;
  state: EvolutionConnectionState;
  qrBase64: string | null;
  pairingCode: string | null;
  sandboxMode: boolean;
}

async function extractQrFromEvolutionPayload(
  payload: Record<string, unknown>
): Promise<{
  state: EvolutionConnectionState;
  qrBase64: string | null;
  pairingCode: string | null;
}> {
  const instanceObj = (payload.instance ?? {}) as Record<string, unknown>;
  const qrObj = (payload.qrcode ?? {}) as Record<string, unknown>;

  const state = normalizeEvolutionState(
    instanceObj.state ?? instanceObj.status ?? payload.state ?? "connecting"
  );

  let qrBase64 = normalizeQrDataUrl(qrObj.base64 ?? payload.base64);
  const rawQrCodeString =
    typeof qrObj.code === "string" && qrObj.code.trim()
      ? qrObj.code.trim()
      : typeof payload.code === "string" && payload.code.trim()
        ? payload.code.trim()
        : null;

  if (!qrBase64 && rawQrCodeString && rawQrCodeString.length > 20) {
    qrBase64 = await QRCode.toDataURL(rawQrCodeString, {
      width: 280,
      margin: 2,
      color: {
        dark: "#111114",
        light: "#FFFFFF",
      },
    });
  }

  const pairingCode =
    typeof qrObj.pairingCode === "string" && qrObj.pairingCode.trim()
      ? qrObj.pairingCode.trim()
      : typeof payload.pairingCode === "string" && payload.pairingCode.trim()
        ? payload.pairingCode.trim()
        : null;

  return { state, qrBase64, pairingCode };
}

async function pollEvolutionConnectQr(
  instanceName: string,
  attempts = 6,
  delayMs = 1000
): Promise<{
  state: EvolutionConnectionState;
  qrBase64: string | null;
  pairingCode: string | null;
}> {
  let latest: {
    state: EvolutionConnectionState;
    qrBase64: string | null;
    pairingCode: string | null;
  } = {
    state: "connecting",
    qrBase64: null,
    pairingCode: null,
  };

  for (let attempt = 0; attempt < attempts; attempt++) {
    const connectRes = await evolutionRequest<Record<string, unknown>>(
      `/instance/connect/${encodeURIComponent(instanceName)}`,
      { method: "GET" }
    );

    latest = await extractQrFromEvolutionPayload(connectRes.data);
    if (latest.qrBase64 || latest.state === "open") {
      return latest;
    }

    if (attempt < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  return latest;
}

async function deleteEvolutionInstanceQuietly(instanceName: string): Promise<void> {
  const encoded = encodeURIComponent(instanceName);
  try {
    await evolutionRequest(`/instance/logout/${encoded}`, {
      method: "DELETE",
    });
  } catch {
    // Ignora falha ao deslogar instância já desconectada ou inexistente
  }

  try {
    await evolutionRequest(`/instance/delete/${encoded}`, {
      method: "DELETE",
    });
  } catch {
    // Ignora falha ao remover instância inexistente antes de recriar
  }
}

async function createEvolutionInstanceRequest(params: {
  instanceName: string;
  webhookCandidate: string;
  includeWebhook: boolean;
}): Promise<{
  state: EvolutionConnectionState;
  qrBase64: string | null;
  pairingCode: string | null;
} | null> {
  try {
    const createRes = await evolutionRequest<Record<string, unknown>>(
      "/instance/create",
      {
        method: "POST",
        body: {
          instanceName: params.instanceName,
          qrcode: true,
          integration: "WHATSAPP-BAILEYS",
          ...(params.includeWebhook
            ? {
                webhook: {
                  url: params.webhookCandidate,
                  byEvents: false,
                  base64: false,
                  events: ["CONNECTION_UPDATE", "QRCODE_UPDATED"],
                },
              }
            : {}),
        },
      }
    );

    return extractQrFromEvolutionPayload(createRes.data);
  } catch (error) {
    if (
      error instanceof EvolutionApiError &&
      (error.status === 403 || error.status === 409 || error.status === 400)
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Cria a instância isolada do tenant (`tenant_{photographerId}`) ou solicita um novo QR Code
 * via `POST /instance/create` e fallback `GET /instance/connect/{instanceName}`.
 */
export async function createOrFetchEvolutionQrInstance(params: {
  photographerId: string;
  webhookUrl?: string | null;
}): Promise<EvolutionQrInstanceResult> {
  const instanceName = getEvolutionInstanceName(params.photographerId);

  if (!isEvolutionConfigured()) {
    const sandbox = await generateSandboxQrDataUrl(instanceName);
    return {
      instanceName,
      state: "connecting",
      qrBase64: sandbox.qrBase64,
      pairingCode: sandbox.pairingCode,
      sandboxMode: true,
    };
  }

  const webhookCandidate = params.webhookUrl?.trim() || "";
  const includeWebhook =
    webhookCandidate.startsWith("https://") ||
    (webhookCandidate.startsWith("http://") &&
      !webhookCandidate.includes("localhost") &&
      !webhookCandidate.includes("127.0.0.1"));

  const parsedCreate = await createEvolutionInstanceRequest({
    instanceName,
    webhookCandidate,
    includeWebhook,
  });

  if (parsedCreate && (parsedCreate.qrBase64 || parsedCreate.state === "open")) {
    return {
      instanceName,
      state: parsedCreate.state,
      qrBase64: parsedCreate.qrBase64,
      pairingCode: parsedCreate.pairingCode,
      sandboxMode: false,
    };
  }

  // Instância já existe ou handshake Baileys ainda está inicializando -> aguarda QR em /instance/connect
  const parsedConnect = await pollEvolutionConnectQr(instanceName, 6, 1000);
  if (parsedConnect.qrBase64 || parsedConnect.state === "open") {
    return {
      instanceName,
      state: parsedConnect.state,
      qrBase64: parsedConnect.qrBase64,
      pairingCode: parsedConnect.pairingCode,
      sandboxMode: false,
    };
  }

  // Sessão antiga possivelmente presa em `close` -> limpa instância e recria sessão Baileys limpa
  await deleteEvolutionInstanceQuietly(instanceName);

  const recreated = await createEvolutionInstanceRequest({
    instanceName,
    webhookCandidate,
    includeWebhook,
  });

  if (recreated && (recreated.qrBase64 || recreated.state === "open")) {
    return {
      instanceName,
      state: recreated.state,
      qrBase64: recreated.qrBase64,
      pairingCode: recreated.pairingCode,
      sandboxMode: false,
    };
  }

  const freshConnect = await pollEvolutionConnectQr(instanceName, 6, 1000);
  return {
    instanceName,
    state: freshConnect.state,
    qrBase64: freshConnect.qrBase64,
    pairingCode: freshConnect.pairingCode,
    sandboxMode: false,
  };
}

export async function getEvolutionConnectionState(
  instanceName: string,
  fallbackDbConnected = false
): Promise<{ state: EvolutionConnectionState; sandboxMode: boolean }> {
  if (!isEvolutionConfigured()) {
    return {
      state: fallbackDbConnected ? "open" : "connecting",
      sandboxMode: true,
    };
  }

  try {
    const res = await evolutionRequest<Record<string, unknown>>(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: "GET" }
    );
    const instanceObj = (res.data.instance ?? {}) as Record<string, unknown>;
    return {
      state: normalizeEvolutionState(instanceObj.state ?? res.data.state),
      sandboxMode: false,
    };
  } catch (error) {
    if (error instanceof EvolutionApiError && error.status === 404) {
      return { state: "close", sandboxMode: false };
    }
    throw error;
  }
}

export async function logoutEvolutionInstance(
  instanceName: string
): Promise<void> {
  if (!isEvolutionConfigured()) return;

  const encoded = encodeURIComponent(instanceName);

  try {
    await evolutionRequest(`/instance/logout/${encoded}`, {
      method: "DELETE",
    });
  } catch (error) {
    if (
      !(error instanceof EvolutionApiError) ||
      (error.status !== 404 && error.status !== 400)
    ) {
      throw error;
    }
  }

  try {
    await evolutionRequest(`/instance/delete/${encoded}`, {
      method: "DELETE",
    });
  } catch (error) {
    if (
      !(error instanceof EvolutionApiError) ||
      (error.status !== 404 && error.status !== 400)
    ) {
      throw error;
    }
  }
}

export interface EvolutionSendTextResult {
  messageId: string;
  simulated: boolean;
}

/**
 * Dispara mensagem de texto via Evolution API v2 (`POST /message/sendText/tenant_{photographerId}`).
 * Suporta formato nativo v2 e fallback de compatibilidade v1 se necessário.
 */
export async function sendEvolutionTextMessage(params: {
  instanceName: string;
  number: string;
  text: string;
  delayMs?: number;
  idempotencyKey?: string;
}): Promise<EvolutionSendTextResult> {
  const normalizedNumber = normalizeWhatsAppNumber(params.number);
  if (!normalizedNumber) {
    throw new EvolutionApiError(
      "Número WhatsApp do destinatário inválido.",
      400
    );
  }

  if (!isEvolutionConfigured()) {
    return {
      messageId: `sim_wa_${crypto.randomBytes(6).toString("hex")}`,
      simulated: true,
    };
  }

  const delay = params.delayMs ?? 1500;
  const endpoint = `/message/sendText/${encodeURIComponent(params.instanceName)}`;

  try {
    const res = await evolutionRequest<Record<string, unknown>>(endpoint, {
      method: "POST",
      idempotencyKey: params.idempotencyKey,
      body: {
        number: normalizedNumber,
        delay,
        presence: "composing",
        text: params.text,
      },
    });
    const keyObj = (res.data.key ?? {}) as Record<string, unknown>;
    const msgId =
      typeof keyObj.id === "string"
        ? keyObj.id
        : typeof res.data.id === "string"
          ? res.data.id
          : `evo_${Date.now()}`;
    return { messageId: msgId, simulated: false };
  } catch (error) {
    // Fallback de compatibilidade caso o servidor Evolution espere payload v1 (textMessage)
    if (
      error instanceof EvolutionApiError &&
      error.status === 400 &&
      (error.details?.includes("textMessage") ||
        error.message.includes("textMessage"))
    ) {
      const legacyRes = await evolutionRequest<Record<string, unknown>>(
        endpoint,
        {
          method: "POST",
          idempotencyKey: params.idempotencyKey,
          body: {
            number: normalizedNumber,
            options: {
              delay,
              presence: "composing",
            },
            textMessage: {
              text: params.text,
            },
          },
        }
      );
      const keyObj = (legacyRes.data.key ?? {}) as Record<string, unknown>;
      return {
        messageId:
          typeof keyObj.id === "string" ? keyObj.id : `evo_${Date.now()}`,
        simulated: false,
      };
    }

    throw error;
  }
}

