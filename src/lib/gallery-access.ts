import crypto from "node:crypto";
import { cookies } from "next/headers";

export function getGalleryPinCookieName(galleryId: string): string {
  return `fotogem_gpin_${galleryId}`;
}

const PLACEHOLDER_SIGNING_SECRETS = new Set([
  "",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "changeme",
  "fotogem-dev-gallery-pin-secret",
]);

function isPlaceholderSigningSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_SIGNING_SECRETS.has(normalized) ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("fotogem-dev-")
  );
}

function getSigningSecret(): string {
  const isProd = process.env.NODE_ENV === "production";
  const candidates = [
    process.env.NEXTAUTH_SECRET?.trim() || "",
    process.env.AUTH_SECRET?.trim() || "",
    process.env.ENCRYPTION_KEY?.trim() || "",
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isProd && isPlaceholderSigningSecret(candidate)) {
      continue;
    }
    return candidate;
  }

  if (isProd) {
    throw new Error(
      "Segredo de assinatura de acesso da galeria (NEXTAUTH_SECRET / AUTH_SECRET / ENCRYPTION_KEY) não configurado ou usa placeholder em produção."
    );
  }

  return "fotogem-dev-gallery-pin-secret";
}

function pinDigest(accessPin: string): string {
  return crypto
    .createHash("sha256")
    .update(accessPin.trim())
    .digest("hex")
    .slice(0, 16);
}

export function verifyPlainGalleryPin(
  candidatePin: string,
  expectedPin: string
): boolean {
  const a = Buffer.from(candidatePin.trim(), "utf8");
  const b = Buffer.from(expectedPin.trim(), "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signGalleryPinToken(params: {
  galleryId: string;
  publicToken: string;
  accessPin: string;
  expiresAtMs?: number;
}): string {
  const expiresAtMs = params.expiresAtMs ?? Date.now() + 1000 * 60 * 60 * 24 * 7;
  const payload = [
    params.galleryId,
    params.publicToken,
    pinDigest(params.accessPin),
    String(expiresAtMs),
  ].join(".");
  const mac = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return `${expiresAtMs}.${mac}`;
}

export function verifySignedGalleryPinToken(params: {
  tokenValue: string | undefined | null;
  galleryId: string;
  publicToken: string;
  accessPin: string | null;
}): boolean {
  if (!params.accessPin) return true;
  if (!params.tokenValue) return false;

  const parts = params.tokenValue.split(".");
  if (parts.length !== 2) return false;
  const [expiresStr, providedMac] = parts;
  if (!expiresStr || !providedMac) return false;

  const expiresAtMs = Number(expiresStr);
  if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) {
    return false;
  }

  const expectedToken = signGalleryPinToken({
    galleryId: params.galleryId,
    publicToken: params.publicToken,
    accessPin: params.accessPin,
    expiresAtMs,
  });
  const expectedMac = expectedToken.split(".")[1] ?? "";

  const a = Buffer.from(providedMac, "utf8");
  const b = Buffer.from(expectedMac, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isCurrentRequestPinAuthorized(params: {
  galleryId: string;
  publicToken: string;
  accessPin: string | null;
}): Promise<boolean> {
  if (!params.accessPin) return true;
  const cookieStore = await cookies();
  const cookieVal = cookieStore.get(getGalleryPinCookieName(params.galleryId))?.value;
  return verifySignedGalleryPinToken({
    tokenValue: cookieVal,
    galleryId: params.galleryId,
    publicToken: params.publicToken,
    accessPin: params.accessPin,
  });
}

