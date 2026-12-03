import crypto from "node:crypto";

const ENCRYPTED_PREFIX = "enc:v1:";

const PLACEHOLDER_ENCRYPTION_SECRETS = new Set([
  "",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "chave-secreta-gerada-com-openssl",
  "changeme",
  "fotogem-dev-aes256-fallback-key",
]);

function isPlaceholderEncryptionSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_ENCRYPTION_SECRETS.has(normalized) ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("fotogem-dev-")
  );
}

function resolveAes256Key(): Buffer {
  const isProd = process.env.NODE_ENV === "production";
  const envKey = process.env.ENCRYPTION_KEY?.trim() || "";
  const rawSecret = isProd
    ? envKey
    : envKey ||
      process.env.NEXTAUTH_SECRET?.trim() ||
      "fotogem-dev-aes256-fallback-key";

  if (!rawSecret || (isProd && isPlaceholderEncryptionSecret(rawSecret))) {
    throw new Error(
      "ENCRYPTION_KEY não configurada ou usa placeholder inseguro em produção."
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(rawSecret)) {
    return Buffer.from(rawSecret, "hex");
  }

  const utf8 = Buffer.from(rawSecret, "utf8");
  if (utf8.length === 32) {
    return utf8;
  }

  return crypto.createHash("sha256").update(utf8).digest();
}

/**
 * Criptografa segredos sensíveis (como a API key de subconta Asaas) em AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  const normalized = plaintext.trim();
  if (!normalized) {
    throw new Error("Segredo vazio não pode ser criptografado.");
  }

  const key = resolveAes256Key();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(normalized, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Descriptografa um segredo protegido com `encryptSecret`.
 */
export function decryptSecret(payload: string): string {
  if (!payload.startsWith(ENCRYPTED_PREFIX)) {
    throw new Error("Formato de chave criptografada inválido.");
  }

  const parts = payload.slice(ENCRYPTED_PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Estrutura de payload criptografado corrompida.");
  }

  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error("Componentes AES-256-GCM ausentes.");
  }

  const key = resolveAes256Key();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(tagHex, "hex");
  const encrypted = Buffer.from(dataHex, "hex");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
}

/**
 * Gera representação mascarada segura para exibição na interface (nunca expõe o token real).
 */
export function maskSensitiveValue(value: string | null | undefined): string {
  if (!value) return "Não configurado";
  const trimmed = value.trim();
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`;
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

/**
 * Gera token portador público opaco com CSPRNG (padrão 192 bits de entropia).
 */
export function generatePublicBearerToken(byteLength = 24): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

