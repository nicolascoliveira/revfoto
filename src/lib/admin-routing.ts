/**
 * Utilitários compartilhados (Edge/Middleware, Server e Client) para isolar
 * o painel Super Admin em um subdomínio dedicado (ex.: `https://painel.revfoto.duckdns.org`)
 * quando `ADMIN_APP_URL` estiver configurada, mantendo fallback `/admin` em dev/testes.
 */

export const ADMIN_SUBDOMAIN_ROUTE_PREFIXES = [
  "/tenants",
  "/plans",
  "/finance",
  "/infrastructure",
  "/audit",
] as const;

export const MAIN_ONLY_ROUTE_PREFIXES = [
  "/dashboard",
  "/agenda",
  "/clients",
  "/proposals",
  "/contracts",
  "/galleries",
  "/settings",
  "/cadastro",
  "/register",
  "/esqueci-minha-senha",
  "/redefinir-senha",
  "/p",
  "/g",
] as const;

function parseSafeOrigin(raw: string | undefined): string | null {
  const value = raw?.trim() || "";
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseConfiguredAdminOrigin(): string | null {
  return parseSafeOrigin(process.env.ADMIN_APP_URL);
}

export function parseConfiguredMainOrigin(): string | null {
  return (
    parseSafeOrigin(process.env.NEXTAUTH_URL) ||
    parseSafeOrigin(process.env.NEXT_PUBLIC_APP_URL)
  );
}

export function isAdminSubdomainConfigured(): boolean {
  return Boolean(parseConfiguredAdminOrigin());
}

function normalizeHostname(rawHost: string | null | undefined): string {
  if (!rawHost) return "";
  const first = rawHost.split(",")[0]?.trim().toLowerCase() || "";
  if (!first) return "";
  // Remove porta (ex.: painel.localhost:3000 -> painel.localhost), respeitando IPv6 [::1]
  if (first.startsWith("[")) {
    const end = first.indexOf("]");
    return end !== -1 ? first.slice(0, end + 1) : first;
  }
  const colonIdx = first.indexOf(":");
  return colonIdx !== -1 ? first.slice(0, colonIdx) : first;
}

export function extractRequestHostname(
  headers?: Pick<Headers, "get"> | null,
  fallbackUrl?: URL | null
): string {
  const forwardedHost = headers?.get("x-forwarded-host");
  if (forwardedHost) {
    const normalized = normalizeHostname(forwardedHost);
    if (normalized) return normalized;
  }

  const hostHeader = headers?.get("host");
  if (hostHeader) {
    const normalized = normalizeHostname(hostHeader);
    if (normalized) return normalized;
  }

  if (fallbackUrl?.hostname) {
    return fallbackUrl.hostname.toLowerCase();
  }

  return "";
}

/**
 * Compara o hostname da requisição EXCLUSIVAMENTE contra a allowlist configurada
 * em `ADMIN_APP_URL` — imune a Host Header Injection (M-02).
 */
export function isAdminSubdomainHost(hostOrHostname: string): boolean {
  const adminOrigin = parseConfiguredAdminOrigin();
  if (!adminOrigin) return false;
  const expectedHostname = new URL(adminOrigin).hostname.toLowerCase();
  const actualHostname = normalizeHostname(hostOrHostname);
  return Boolean(actualHostname) && actualHostname === expectedHostname;
}

export function isAdminSubdomainRequest(request: {
  headers?: Pick<Headers, "get"> | null;
  nextUrl?: URL | null;
}): boolean {
  const hostname = extractRequestHostname(request.headers, request.nextUrl);
  return isAdminSubdomainHost(hostname);
}

/**
 * Converte uma rota administrativa (com ou sem prefixo `/admin`) para a URL pública
 * adequada ao modo atual:
 * - `useSubdomain = true`: `/`, `/login`, `/tenants`, `/tenants/123`, `/plans`, ...
 * - `useSubdomain = false`: `/admin`, `/admin/login`, `/admin/tenants`, ...
 */
export function toAdminHref(path: string, useSubdomain: boolean): string {
  const trimmed = path.trim();
  if (!trimmed) {
    return useSubdomain ? "/" : "/admin";
  }

  const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;

  if (useSubdomain) {
    if (normalized === "/admin" || normalized === "/admin/") {
      return "/";
    }
    if (normalized.startsWith("/admin/")) {
      return normalized.slice("/admin".length) || "/";
    }
    return normalized;
  }

  if (normalized === "/") {
    return "/admin";
  }
  if (normalized === "/admin" || normalized.startsWith("/admin/")) {
    return normalized;
  }
  return `/admin${normalized}`;
}

/**
 * Remove o prefixo `/admin` de um pathname para URLs limpas no subdomínio `painel`.
 */
export function stripAdminPrefix(pathname: string): string {
  return toAdminHref(pathname, true);
}

/**
 * Converte um pathname externo do subdomínio `painel` para a rota interna do App Router (`/admin...`).
 */
export function toInternalAdminPath(externalPathname: string): string {
  return toAdminHref(externalPathname, false);
}

/**
 * Verifica se o pathname externo (no subdomínio `painel`) corresponde a uma página
 * administrativa válida.
 */
export function isAdminSubdomainPagePath(pathname: string): boolean {
  if (pathname === "/" || pathname === "/login") {
    return true;
  }
  return ADMIN_SUBDOMAIN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isMainOnlyRoutePath(pathname: string): boolean {
  return MAIN_ONLY_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Sanitiza `callbackUrl` do login Super Admin contra Open Redirect (`//evil.com`, `https://...`)
 * e normaliza para o modo atual (subdomínio ou `/admin`).
 */
export function sanitizeAdminCallbackUrl(
  raw: string | undefined | null,
  useSubdomain: boolean
): string {
  const fallback = useSubdomain ? "/" : "/admin";
  if (!raw) return fallback;

  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return fallback;
  }

  const [pathnamePart, searchPart] = trimmed.split("?", 2);
  const pathname = pathnamePart || "/";
  const suffix = searchPart ? `?${searchPart}` : "";

  if (useSubdomain) {
    const stripped = stripAdminPrefix(pathname);
    if (stripped === "/login" || !isAdminSubdomainPagePath(stripped)) {
      return fallback;
    }
    return `${stripped}${suffix}`;
  }

  if (
    pathname === "/admin/login" ||
    !(pathname === "/admin" || pathname.startsWith("/admin/"))
  ) {
    return fallback;
  }
  return `${pathname}${suffix}`;
}
