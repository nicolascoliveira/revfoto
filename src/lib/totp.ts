import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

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
 * utilizando comparação em tempo constante.
 */
export function verifyTotpCode(params: {
  secret: string;
  code: string;
  window?: number;
  timestampMs?: number;
}): boolean {
  const normalizedCode = params.code.replace(/\D/g, "");
  if (normalizedCode.length !== 6) {
    return false;
  }

  const window = params.window ?? 1;
  const nowMs = params.timestampMs ?? Date.now();
  const stepMs = 30 * 1000;
  const targetBuf = Buffer.from(normalizedCode, "utf8");

  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotpToken({
      secret: params.secret,
      timestampMs: nowMs + delta * stepMs,
    });
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      return true;
    }
  }

  return false;
}

