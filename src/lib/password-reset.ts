import crypto from "node:crypto";

const TOKEN_PREFIX = "fotogem.pwdreset.v1";
const DEFAULT_RESET_TTL_SECONDS = 60 * 30; // 30 minutos

const PLACEHOLDER_SECRETS = new Set([
  "",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "changeme",
  "fotogem-dev-aes256-fallback-key",
]);

function isPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_SECRETS.has(normalized) ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("fotogem-dev-")
  );
}

function resolveResetSigningSecret(): string {
  const isProd = process.env.NODE_ENV === "production";
  const candidates = [
    process.env.NEXTAUTH_SECRET?.trim() || "",
    process.env.AUTH_SECRET?.trim() || "",
    process.env.ENCRYPTION_KEY?.trim() || "",
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isProd && isPlaceholderSecret(candidate)) continue;
    return candidate;
  }

  if (isProd) {
    throw new Error(
      "NEXTAUTH_SECRET, AUTH_SECRET ou ENCRYPTION_KEY válidos não configurados em produção."
    );
  }

  return "fotogem-dev-password-reset-secret";
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", resolveResetSigningSecret())
    .update(`${TOKEN_PREFIX}.${encodedPayload}`, "utf8")
    .digest("base64url");
}

export function computePasswordFingerprint(passwordHash: string): string {
  return crypto
    .createHash("sha256")
    .update(passwordHash, "utf8")
    .digest("hex")
    .slice(0, 16);
}

export interface PasswordResetTokenPayload {
  sub: string;
  pwdFp: string;
  iat: number;
  exp: number;
}

export function createPasswordResetToken(params: {
  photographerId: string;
  passwordHash: string;
  ttlSeconds?: number;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? DEFAULT_RESET_TTL_SECONDS;
  const payload: PasswordResetTokenPayload = {
    sub: params.photographerId,
    pwdFp: computePasswordFingerprint(params.passwordHash),
    iat: nowSec,
    exp: nowSec + ttl,
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = signPayload(encoded);
  return `${TOKEN_PREFIX}.${encoded}.${sig}`;
}

export type VerifyPasswordResetResult =
  | {
      valid: true;
      photographerId: string;
      pwdFp: string;
      expiresAt: Date;
    }
  | {
      valid: false;
      reason: "MALFORMED" | "INVALID_SIGNATURE" | "EXPIRED";
    };

export function verifyPasswordResetToken(
  rawToken: string
): VerifyPasswordResetResult {
  const parts = rawToken.trim().split(".");
  // Prefix "fotogem.pwdreset.v1" tem 3 segmentos + encoded + sig = 5 partes
  if (parts.length !== 5) {
    return { valid: false, reason: "MALFORMED" };
  }

  const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const encoded = parts[3] ?? "";
  const providedSig = parts[4] ?? "";

  if (prefix !== TOKEN_PREFIX || !encoded || !providedSig) {
    return { valid: false, reason: "MALFORMED" };
  }

  const expectedSig = signPayload(encoded);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: "INVALID_SIGNATURE" };
  }

  let parsed: Partial<PasswordResetTokenPayload>;
  try {
    parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<PasswordResetTokenPayload>;
  } catch {
    return { valid: false, reason: "MALFORMED" };
  }

  if (
    typeof parsed.sub !== "string" ||
    !parsed.sub ||
    typeof parsed.pwdFp !== "string" ||
    parsed.pwdFp.length !== 16 ||
    typeof parsed.exp !== "number" ||
    !Number.isFinite(parsed.exp)
  ) {
    return { valid: false, reason: "MALFORMED" };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec > parsed.exp) {
    return { valid: false, reason: "EXPIRED" };
  }

  return {
    valid: true,
    photographerId: parsed.sub,
    pwdFp: parsed.pwdFp,
    expiresAt: new Date(parsed.exp * 1000),
  };
}
