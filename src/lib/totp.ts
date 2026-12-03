import crypto from "node:crypto";
import IORedis from "ioredis";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_REPLAY_TTL_SECONDS = 95;
const TOTP_REPLAY_TTL_MS = TOTP_REPLAY_TTL_SECONDS * 1000;

const memoryUsedTotpSteps = new Map<string, number>();

const globalForTotp = globalThis as unknown as {
  __fotogemTotpRedis?: IORedis;
};

function getTotpRedisClient(): IORedis | null {
  const existing = globalForTotp.__fotogemTotpRedis;
  if (existing && existing.status !== "end") {
    return existing;
  }

  const redisUrl = (process.env.REDIS_URL || "redis://localhost:6379").trim();
  if (!redisUrl) return null;

  const client = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    lazyConnect: true,
    connectTimeout: 2000,
    retryStrategy(times) {
      if (times > 1) return null;
      return 200;
    },
  });

  client.on("error", () => {
    // Fallback em memória assume caso Redis não esteja acessível
  });

  globalForTotp.__fotogemTotpRedis = client;
  return client;
}

export async function closeTotpRedis(): Promise<void> {
  const client = globalForTotp.__fotogemTotpRedis;
  globalForTotp.__fotogemTotpRedis = undefined;
  if (client) {
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
}

/**
 * Codifica um buffer em Base32 (RFC 4648 sem padding) para segredos TOTP.
 */
export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decodifica string Base32 (aceita maiúsculas, minúsculas, espaços e padding `=`).
 */
export function decodeBase32(base32Input: string): Buffer {
  const cleaned = base32Input
    .toUpperCase()
    .replace(/=+$/g, "")
    .replace(/\s+/g, "");

  if (!cleaned) {
    throw new Error("Segredo TOTP Base32 vazio.");
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) {
      throw new Error("Caractere inválido em segredo TOTP Base32.");
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Gera novo segredo TOTP de 160 bits codificado em Base32.
 */
export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(crypto.randomBytes(byteLength));
}

/**
 * Monta URI otpauth:// compatível com Google Authenticator, Authy e 1Password.
 */
export function buildTotpOtpAuthUri(params: {
  secret: string;
  email: string;
  issuer?: string;
}): string {
  const issuer = params.issuer?.trim() || "Enquadra Admin";
  const label = `${issuer}:${params.email.trim()}`;
  const query = new URLSearchParams({
    secret: params.secret.trim().toUpperCase(),
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });

  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}

/**
 * Calcula código HOTP/TOTP de 6 dígitos (RFC 6238 / RFC 4226).
 */
export function generateTotpToken(params: {
  secret: string;
  timestampMs?: number;
  stepSeconds?: number;
  digits?: number;
}): string {
  const stepSeconds = params.stepSeconds ?? 30;
  const digits = params.digits ?? 6;
  const timestampMs = params.timestampMs ?? Date.now();
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);

  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const key = decodeBase32(params.secret);
  const hmac = crypto.createHmac("sha1", key).update(counterBuffer).digest();

  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, "0");
}

/**
 * Valida código TOTP de 6 dígitos com janela de tolerância (default ±1 passo de 30s)
 * utilizando comparação em tempo constante e retornando o passo (`step`) correspondente.
 */
export function verifyTotpCodeWithStep(params: {
  secret: string;
  code: string;
  window?: number;
  timestampMs?: number;
}): { valid: true; step: number } | { valid: false } {
  const normalizedCode = params.code.replace(/\D/g, "");
  if (normalizedCode.length !== 6) {
    return { valid: false };
  }

  const window = params.window ?? 1;
  const nowMs = params.timestampMs ?? Date.now();
  const stepSeconds = 30;
  const stepMs = stepSeconds * 1000;
  const baseStep = Math.floor(nowMs / 1000 / stepSeconds);
  const targetBuf = Buffer.from(normalizedCode, "utf8");

  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotpToken({
      secret: params.secret,
      timestampMs: nowMs + delta * stepMs,
      stepSeconds,
    });
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      return { valid: true, step: baseStep + delta };
    }
  }

  return { valid: false };
}

/**
 * Valida código TOTP de 6 dígitos com janela de tolerância (default ±1 passo de 30s)
 * utilizando comparação em tempo constante.
 */
export function verifyTotpCode(params: {
  secret: string;
  code: string;
  window?: number;
  timestampMs?: number;
}): boolean {
  return verifyTotpCodeWithStep(params).valid;
}

function consumeTotpStepInMemory(replayKey: string): boolean {
  const now = Date.now();
  if (memoryUsedTotpSteps.size > 2000) {
    for (const [k, exp] of memoryUsedTotpSteps.entries()) {
      if (now >= exp) {
        memoryUsedTotpSteps.delete(k);
      }
    }
  }

  const existingExp = memoryUsedTotpSteps.get(replayKey);
  if (existingExp !== undefined && now < existingExp) {
    return false;
  }

  memoryUsedTotpSteps.set(replayKey, now + TOTP_REPLAY_TTL_MS);
  return true;
}

/**
 * Valida código TOTP e consome o passo (`step`) de forma atômica via Redis (`SET NX EX 95`)
 * com fallback em memória para impedir replay dentro da janela de 90s (RFC 6238 §5.2).
 */
export async function verifyAndConsumeTotpCode(params: {
  scope: string;
  secret: string;
  code: string;
  window?: number;
  timestampMs?: number;
}): Promise<boolean> {
  const checked = verifyTotpCodeWithStep({
    secret: params.secret,
    code: params.code,
    window: params.window,
    timestampMs: params.timestampMs,
  });

  if (!checked.valid) {
    return false;
  }

  const replayKey = `totp:used:${params.scope}:${checked.step}`;
  const client = getTotpRedisClient();
  if (client) {
    try {
      if (client.status === "wait") {
        await client.connect();
      }
      const setRes = await client.set(
        replayKey,
        "1",
        "EX",
        TOTP_REPLAY_TTL_SECONDS,
        "NX"
      );
      return setRes === "OK";
    } catch {
      // Fallback em memória caso Redis não esteja acessível
    }
  }

  return consumeTotpStepInMemory(replayKey);
}

