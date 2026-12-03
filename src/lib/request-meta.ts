import net from "node:net";

export type HeadersLike =
  | Headers
  | Record<string, string | string[] | undefined>
  | undefined;

function readHeader(headers: HeadersLike, name: string): string | null {
  if (!headers) return null;
  if (
    headers instanceof Headers ||
    typeof (headers as { get?: unknown }).get === "function"
  ) {
    return (headers as { get(headerName: string): string | null }).get(name);
  }
  const lower = name.toLowerCase();
  const record = headers as Record<string, string | string[] | undefined>;
  const raw = record[lower] ?? record[name];
  if (Array.isArray(raw)) return raw[0] ?? null;
  return typeof raw === "string" ? raw : null;
}

/**
 * Normaliza candidato a IP removendo porta opcional ou prefixo IPv4-mapped (`::ffff:`).
 * Retorna `null` se o valor não for um endereço IPv4/IPv6 sintaticamente válido.
 */
export function normalizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value || value.length > 64) return null;

  // `[2001:db8::1]:1234` -> `2001:db8::1`
  if (value.startsWith("[")) {
    const closeIdx = value.indexOf("]");
    if (closeIdx > 1) {
      value = value.slice(1, closeIdx);
    }
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.split(":")[0] ?? value;
  }

  if (value.toLowerCase().startsWith("::ffff:")) {
    value = value.slice(7);
  }

  return net.isIP(value) !== 0 ? value : null;
}

function getTrustedProxyIpSet(): Set<string> {
  const raw = (process.env.TRUSTED_PROXY_IPS ?? "").trim();
  if (!raw) return new Set();
  const ips = new Set<string>();
  for (const part of raw.split(",")) {
    const valid = normalizeIpCandidate(part);
    if (valid) ips.add(valid);
  }
  return ips;
}

/**
 * Extrai o IP do cliente de forma resistente a spoofing:
 * - Se `TRUST_PROXY === "false"`, ignora headers de encaminhamento.
 * - Lê `x-forwarded-for` da DIREITA para a ESQUERDA (onde o proxy confiável anexa
 *   o peer TCP real), ignorando valores inválidos e proxies listados em `TRUSTED_PROXY_IPS`.
 * - Só aceita `cf-connecting-ip` se `TRUST_CLOUDFLARE_HEADERS === "true"`.
 */
export function extractClientIpFromHeaders(headers: HeadersLike): string {
  if (process.env.TRUST_PROXY === "false") {
    return "127.0.0.1";
  }

  if (
    process.env.NODE_ENV === "production" &&
    process.env.TRUST_PROXY !== "true"
  ) {
    return "127.0.0.1";
  }

  if (process.env.TRUST_CLOUDFLARE_HEADERS === "true") {
    const cfIp = normalizeIpCandidate(readHeader(headers, "cf-connecting-ip"));
    if (cfIp) return cfIp;
  }

  const forwarded = readHeader(headers, "x-forwarded-for");
  if (forwarded) {
    const trustedProxies = getTrustedProxyIpSet();
    const candidates = forwarded
      .split(",")
      .map((part) => normalizeIpCandidate(part))
      .filter((ip): ip is string => ip !== null);

    for (let i = candidates.length - 1; i >= 0; i--) {
      const candidate = candidates[i]!;
      if (!trustedProxies.has(candidate)) {
        return candidate;
      }
    }

    if (candidates.length > 0) {
      return candidates[0]!;
    }
  }

  const realIp = normalizeIpCandidate(readHeader(headers, "x-real-ip"));
  if (realIp) {
    return realIp;
  }

  return "127.0.0.1";
}

export function extractClientIp(request?: { headers?: HeadersLike }): string {
  return extractClientIpFromHeaders(request?.headers);
}

export function extractRequestClientMeta(request: {
  headers?: HeadersLike;
}): {
  ipAddress: string;
  userAgent: string;
} {
  const ipAddress = extractClientIpFromHeaders(request?.headers);
  const rawUa = readHeader(request?.headers, "user-agent")?.trim() ?? "";
  const userAgent =
    rawUa.replace(/[\r\n\0]+/g, " ").slice(0, 280) || "Desconhecido";

  return { ipAddress, userAgent };
}
