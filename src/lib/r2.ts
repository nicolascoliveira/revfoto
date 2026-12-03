import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export type StorageBucketKind = "private" | "public";
export type StorageRuntimeMode = "r2" | "local-r2";

const LOCAL_STORAGE_ROOT = path.resolve(process.cwd(), ".storage");

const PLACEHOLDER_MARKERS = new Set([
  "",
  "seu-account-id",
  "sua-access-key",
  "sua-secret-key",
]);

function getEnv(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function isR2Configured(): boolean {
  const accountId = getEnv("R2_ACCOUNT_ID");
  const accessKey = getEnv("R2_ACCESS_KEY_ID");
  const secretKey = getEnv("R2_SECRET_ACCESS_KEY");
  const privateBucket = getEnv("R2_PRIVATE_BUCKET_NAME");
  const publicBucket = getEnv("R2_PUBLIC_BUCKET_NAME");

  return (
    !PLACEHOLDER_MARKERS.has(accountId) &&
    !PLACEHOLDER_MARKERS.has(accessKey) &&
    !PLACEHOLDER_MARKERS.has(secretKey) &&
    Boolean(privateBucket) &&
    Boolean(publicBucket)
  );
}

export function getStorageMode(): StorageRuntimeMode {
  return isR2Configured() ? "r2" : "local-r2";
}

function getBucketName(kind: StorageBucketKind): string {
  if (kind === "private") {
    return getEnv("R2_PRIVATE_BUCKET_NAME") || "fotosaas-private-originals";
  }
  return getEnv("R2_PUBLIC_BUCKET_NAME") || "fotosaas-public-previews";
}

let cachedS3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (cachedS3Client) return cachedS3Client;
  const accountId = getEnv("R2_ACCOUNT_ID");
  cachedS3Client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: getEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: getEnv("R2_SECRET_ACCESS_KEY"),
    },
  });
  return cachedS3Client;
}

export function assertSafeStorageKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("..") ||
    normalized.includes("\0") ||
    !normalized.startsWith("tenants/")
  ) {
    throw new Error("Chave de armazenamento inválida.");
  }
  return normalized;
}

export function sanitizeOriginalFilename(filename: string): string {
  const base = path.basename(filename).replace(/[^\w.\-() ]+/g, "_").trim();
  if (!base || base === "." || base === "..") {
    return "foto.jpg";
  }
  return base.slice(0, 180);
}

export function buildOriginalPhotoKey(
  photographerId: string,
  galleryId: string,
  photoId: string,
  ext: string
): string {
  return assertSafeStorageKey(
    `tenants/${photographerId}/galleries/${galleryId}/originals/${photoId}.${ext}`
  );
}

export function buildFinalTreatedPhotoKey(
  photographerId: string,
  galleryId: string,
  photoId: string,
  ext: string
): string {
  return assertSafeStorageKey(
    `tenants/${photographerId}/galleries/${galleryId}/finals/${photoId}.${ext}`
  );
}

export function buildThumbKey(
  photographerId: string,
  galleryId: string,
  photoId: string
): string {
  return assertSafeStorageKey(
    `tenants/${photographerId}/galleries/${galleryId}/thumbs/${photoId}.webp`
  );
}

export function buildPreviewKey(
  photographerId: string,
  galleryId: string,
  photoId: string
): string {
  return assertSafeStorageKey(
    `tenants/${photographerId}/galleries/${galleryId}/previews/${photoId}.webp`
  );
}

export function buildWatermarkKey(photographerId: string): string {
  const suffix = crypto.randomBytes(6).toString("hex");
  return assertSafeStorageKey(
    `tenants/${photographerId}/branding/watermark-${suffix}.png`
  );
}

export function buildStudioLogoKey(photographerId: string): string {
  const suffix = crypto.randomBytes(6).toString("hex");
  return assertSafeStorageKey(
    `tenants/${photographerId}/branding/logo-${suffix}.png`
  );
}

export function isPublicDerivativeKey(key: string): boolean {
  const safe = assertSafeStorageKey(key);
  return /^tenants\/[^/]+\/(galleries\/[^/]+\/(thumbs|previews)|branding)\/[^/]+$/.test(
    safe
  );
}

const PLACEHOLDER_LOCAL_SIGNING_SECRETS = new Set([
  "",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "changeme",
  "fotogem-dev-local-r2-signing-secret",
]);

function isPlaceholderLocalSigningSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_LOCAL_SIGNING_SECRETS.has(normalized) ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("fotogem-dev-")
  );
}

export function isLocalR2FallbackAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}

function assertLocalStorageFallbackAllowed(operation: string): void {
  if (!isLocalR2FallbackAllowed()) {
    throw new Error(
      `Cloudflare R2 não configurado em produção: fallback local bloqueado (${operation}).`
    );
  }
}

function getLocalSigningSecret(): string {
  const isProd = process.env.NODE_ENV === "production";
  const candidates = [getEnv("NEXTAUTH_SECRET"), getEnv("ENCRYPTION_KEY")];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isProd && isPlaceholderLocalSigningSecret(candidate)) {
      continue;
    }
    return candidate;
  }

  if (isProd) {
    throw new Error(
      "NEXTAUTH_SECRET ou ENCRYPTION_KEY válidos não configurados em produção para assinatura R2."
    );
  }

  return "fotogem-dev-local-r2-signing-secret";
}

export function signLocalPresignParams(params: {
  method: "PUT" | "GET";
  bucket: StorageBucketKind;
  key: string;
  contentType?: string;
  contentLength?: number;
  filename?: string;
  expires: number;
}): string {
  assertLocalStorageFallbackAllowed("signLocalPresignParams");

  const payload = [
    params.method,
    params.bucket,
    assertSafeStorageKey(params.key),
    params.contentType ?? "",
    params.contentLength !== undefined ? String(params.contentLength) : "",
    params.filename ?? "",
    String(params.expires),
  ].join("\n");

  return crypto
    .createHmac("sha256", getLocalSigningSecret())
    .update(payload)
    .digest("hex");
}

export function verifyLocalPresignParams(params: {
  method: "PUT" | "GET";
  bucket: StorageBucketKind;
  key: string;
  contentType?: string;
  contentLength?: number;
  filename?: string;
  expires: number;
  signature: string;
}): boolean {
  if (!isLocalR2FallbackAllowed()) {
    return false;
  }
  if (!Number.isFinite(params.expires) || Date.now() > params.expires * 1000) {
    return false;
  }
  const expected = signLocalPresignParams({
    method: "PUT" === params.method ? "PUT" : "GET",
    bucket: params.bucket,
    key: params.key,
    contentType: params.contentType,
    contentLength: params.contentLength,
    filename: params.filename,
    expires: params.expires,
  });

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveLocalFilePath(
  bucket: StorageBucketKind,
  key: string
): string {
  assertLocalStorageFallbackAllowed("resolveLocalFilePath");

  const safeKey = assertSafeStorageKey(key);
  const bucketDir = path.join(LOCAL_STORAGE_ROOT, bucket);
  const target = path.resolve(bucketDir, safeKey);
  if (!target.startsWith(bucketDir + path.sep)) {
    throw new Error("Tentativa de acesso fora do bucket isolado.");
  }
  return target;
}

/**
 * Gera uma Presigned PUT URL para o navegador enviar o original diretamente
 * ao bucket privado do Cloudflare R2 (ou endpoint HMAC local quando R2 não está configurado).
 */
export async function createPresignedOriginalPutUrl(params: {
  key: string;
  contentType: string;
  contentLength?: number;
  expiresInSeconds?: number;
}): Promise<{
  putUrl: string;
  requiredHeaders: Record<string, string>;
  storageMode: StorageRuntimeMode;
}> {
  const safeKey = assertSafeStorageKey(params.key);
  const expiresIn = params.expiresInSeconds ?? 900;
  const normalizedContentLength =
    typeof params.contentLength === "number" &&
    Number.isFinite(params.contentLength) &&
    params.contentLength > 0
      ? Math.round(params.contentLength)
      : undefined;

  if (isR2Configured()) {
    const command = new PutObjectCommand({
      Bucket: getBucketName("private"),
      Key: safeKey,
      ContentType: params.contentType,
      ...(normalizedContentLength !== undefined
        ? { ContentLength: normalizedContentLength }
        : {}),
    });
    const putUrl = await getSignedUrl(getS3Client(), command, { expiresIn });
    return {
      putUrl,
      requiredHeaders: { "Content-Type": params.contentType },
      storageMode: "r2",
    };
  }

  assertLocalStorageFallbackAllowed("createPresignedOriginalPutUrl");

  const expires = Math.floor(Date.now() / 1000) + expiresIn;
  const sig = signLocalPresignParams({
    method: "PUT",
    bucket: "private",
    key: safeKey,
    contentType: params.contentType,
    contentLength: normalizedContentLength,
    expires,
  });

  const query = new URLSearchParams({
    bucket: "private",
    key: safeKey,
    contentType: params.contentType,
    ...(normalizedContentLength !== undefined
      ? { contentLength: String(normalizedContentLength) }
      : {}),
    expires: String(expires),
    sig,
  });

  return {
    putUrl: `/api/r2-local/presign?${query.toString()}`,
    requiredHeaders: { "Content-Type": params.contentType },
    storageMode: "local-r2",
  };
}

/**
 * Gera Presigned GET URL de curta expiração (15 min) SOMENTE para fotos liberadas
 * (`isUnlockedForDownload = true`). Originais jamais possuem URL pública permanente.
 */
export async function createPresignedDownloadGetUrl(params: {
  key: string;
  filename: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const safeKey = assertSafeStorageKey(params.key);
  const expiresIn = params.expiresInSeconds ?? 900;
  const downloadFilename = sanitizeOriginalFilename(params.filename);

  if (isR2Configured()) {
    const command = new GetObjectCommand({
      Bucket: getBucketName("private"),
      Key: safeKey,
      ResponseContentDisposition: `attachment; filename="${downloadFilename}"`,
    });
    return getSignedUrl(getS3Client(), command, { expiresIn });
  }

  assertLocalStorageFallbackAllowed("createPresignedDownloadGetUrl");

  const expires = Math.floor(Date.now() / 1000) + expiresIn;
  const sig = signLocalPresignParams({
    method: "GET",
    bucket: "private",
    key: safeKey,
    filename: downloadFilename,
    expires,
  });

  const query = new URLSearchParams({
    bucket: "private",
    key: safeKey,
    filename: downloadFilename,
    expires: String(expires),
    sig,
  });
  return `/api/r2-local/presign?${query.toString()}`;
}

export async function headStorageObject(
  bucket: StorageBucketKind,
  key: string
): Promise<{ exists: boolean; contentLength: number }> {
  const safeKey = assertSafeStorageKey(key);

  if (isR2Configured()) {
    try {
      const head = await getS3Client().send(
        new HeadObjectCommand({
          Bucket: getBucketName(bucket),
          Key: safeKey,
        })
      );
      return {
        exists: true,
        contentLength: Number(head.ContentLength ?? 0),
      };
    } catch {
      return { exists: false, contentLength: 0 };
    }
  }

  assertLocalStorageFallbackAllowed("headStorageObject");

  const filePath = resolveLocalFilePath(bucket, safeKey);
  try {
    const stat = await fs.stat(filePath);
    return { exists: stat.isFile(), contentLength: stat.size };
  } catch {
    return { exists: false, contentLength: 0 };
  }
}

export async function getStorageObjectBuffer(
  bucket: StorageBucketKind,
  key: string
): Promise<Buffer> {
  const safeKey = assertSafeStorageKey(key);

  if (isR2Configured()) {
    const response = await getS3Client().send(
      new GetObjectCommand({
        Bucket: getBucketName(bucket),
        Key: safeKey,
      })
    );
    if (!response.Body) {
      throw new Error(`Objeto não encontrado no R2: ${safeKey}`);
    }
    const bytes = await response.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  assertLocalStorageFallbackAllowed("getStorageObjectBuffer");

  const filePath = resolveLocalFilePath(bucket, safeKey);
  return fs.readFile(filePath);
}

export async function putStorageObjectBuffer(params: {
  bucket: StorageBucketKind;
  key: string;
  buffer: Buffer;
  contentType: string;
  cacheControl?: string;
}): Promise<void> {
  const safeKey = assertSafeStorageKey(params.key);

  if (isR2Configured()) {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: getBucketName(params.bucket),
        Key: safeKey,
        Body: params.buffer,
        ContentType: params.contentType,
        CacheControl:
          params.cacheControl ?? "public, max-age=31536000, immutable",
      })
    );
    return;
  }

  assertLocalStorageFallbackAllowed("putStorageObjectBuffer");

  const filePath = resolveLocalFilePath(params.bucket, safeKey);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, params.buffer);
}

export async function deleteStorageObjects(
  items: Array<{ bucket: StorageBucketKind; key: string }>
): Promise<void> {
  if (items.length === 0) return;

  if (isR2Configured()) {
    for (const bucketKind of ["private", "public"] as const) {
      const keys = items
        .filter((i) => i.bucket === bucketKind)
        .map((i) => ({ Key: assertSafeStorageKey(i.key) }));
      if (keys.length === 0) continue;

      for (let i = 0; i < keys.length; i += 500) {
        await getS3Client().send(
          new DeleteObjectsCommand({
            Bucket: getBucketName(bucketKind),
            Delete: { Objects: keys.slice(i, i + 500), Quiet: true },
          })
        );
      }
    }
    return;
  }

  assertLocalStorageFallbackAllowed("deleteStorageObjects");

  await Promise.all(
    items.map(async (item) => {
      try {
        const filePath = resolveLocalFilePath(item.bucket, item.key);
        await fs.unlink(filePath);
      } catch {
        // Ignora arquivo ausente durante limpeza
      }
    })
  );
}

export function getPublicAssetUrl(key: string): string {
  const safeKey = assertSafeStorageKey(key);
  if (!isPublicDerivativeKey(safeKey)) {
    throw new Error("Proibido expor chave privada como URL pública.");
  }

  if (isR2Configured()) {
    const cdn = getEnv("R2_PUBLIC_CDN_URL").replace(/\/$/, "");
    if (cdn) {
      return `${cdn}/${safeKey}`;
    }
    return `https://${getEnv("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com/${getBucketName("public")}/${safeKey}`;
  }

  assertLocalStorageFallbackAllowed("getPublicAssetUrl");

  return `/api/r2-local/public/${safeKey}`;
}

function parseSafeHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface AllowedPublicOriginPrefix {
  origin: string;
  basePath: string;
  requireHttps: boolean;
  isConfiguredCdn: boolean;
}

function getAllowedPublicPrefixes(): AllowedPublicOriginPrefix[] {
  const prefixes: AllowedPublicOriginPrefix[] = [];

  const cdnRaw = getEnv("R2_PUBLIC_CDN_URL").replace(/\/$/, "");
  if (cdnRaw) {
    const parsed = parseSafeHttpUrl(cdnRaw);
    if (parsed) {
      prefixes.push({
        origin: parsed.origin,
        basePath: parsed.pathname.replace(/\/$/, ""),
        requireHttps: parsed.protocol === "https:",
        isConfiguredCdn: true,
      });
    }
  }

  const accountId = getEnv("R2_ACCOUNT_ID");
  if (accountId && !PLACEHOLDER_MARKERS.has(accountId)) {
    prefixes.push({
      origin: `https://${accountId}.r2.cloudflarestorage.com`,
      basePath: `/${getBucketName("public")}`,
      requireHttps: true,
      isConfiguredCdn: false,
    });
  }

  return prefixes;
}

function matchAllowedPublicUrl(
  rawUrl: string
): { key: string; url: URL; isConfiguredCdn: boolean } | null {
  const parsed = parseSafeHttpUrl(rawUrl);
  if (!parsed) return null;

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }

  for (const prefix of getAllowedPublicPrefixes()) {
    if (parsed.origin !== prefix.origin) continue;
    if (prefix.requireHttps && parsed.protocol !== "https:") continue;
    const expectedStart = `${prefix.basePath}/`;
    if (!decodedPathname.startsWith(expectedStart)) continue;
    const candidateKey = decodedPathname.slice(expectedStart.length);
    try {
      const safeKey = assertSafeStorageKey(candidateKey);
      return {
        key: safeKey,
        url: parsed,
        isConfiguredCdn: prefix.isConfiguredCdn,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export function extractPublicKeyFromUrl(urlOrKey: string): string | null {
  const trimmed = urlOrKey.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/api/r2-local/public/")) {
    const rel =
      trimmed.slice("/api/r2-local/public/".length).split(/[?#]/)[0] ?? "";
    try {
      return assertSafeStorageKey(rel);
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith("tenants/")) {
    try {
      return assertSafeStorageKey(trimmed);
    } catch {
      return null;
    }
  }

  const matched = matchAllowedPublicUrl(trimmed);
  return matched?.key ?? null;
}

export async function readPublicAssetBuffer(
  urlOrKey: string
): Promise<Buffer | null> {
  const key = extractPublicKeyFromUrl(urlOrKey);
  if (!key) {
    return null;
  }

  try {
    if (!isPublicDerivativeKey(key)) {
      return null;
    }
    return await getStorageObjectBuffer("public", key);
  } catch {
    // Continua apenas se a URL pertencer exatamente à CDN pública configurada no ambiente
  }

  const matched = matchAllowedPublicUrl(urlOrKey.trim());
  if (matched && matched.isConfiguredCdn) {
    try {
      if (!isPublicDerivativeKey(matched.key)) {
        return null;
      }
      const res = await fetch(matched.url.toString(), { redirect: "error" });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  return null;
}

