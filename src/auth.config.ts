import type { NextAuthConfig } from "next-auth";
import {
  isAdminSubdomainConfigured,
  isAdminSubdomainPagePath,
  isAdminSubdomainRequest,
  parseConfiguredAdminOrigin,
  stripAdminPrefix,
} from "@/lib/admin-routing";

const PHOTOGRAPHER_PROTECTED_PREFIXES = [
  "/dashboard",
  "/agenda",
  "/clients",
  "/proposals",
  "/contracts",
  "/galleries",
  "/finance",
  "/settings",
];

const AUTH_ROUTES = [
  "/login",
  "/cadastro",
  "/register",
  "/esqueci-minha-senha",
  "/redefinir-senha",
];

const PLACEHOLDER_AUTH_SECRETS = new Set([
  "",
  "chave-secreta-gerada-com-openssl",
  "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
  "segredo-forte-para-endpoint-cron-notifications",
  "changeme",
]);

function isPlaceholderAuthSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_AUTH_SECRETS.has(normalized) ||
    normalized.startsWith("sua-") ||
    normalized.startsWith("seu-") ||
    normalized.startsWith("segredo-") ||
    normalized.startsWith("chave-secreta-") ||
    normalized.startsWith("chave-32-bytes-")
  );
}

export function resolveNextAuthSecret(): string | undefined {
  const candidate =
    process.env.NEXTAUTH_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    "";

  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    isPlaceholderAuthSecret(candidate)
  ) {
    throw new Error(
      "NEXTAUTH_SECRET / AUTH_SECRET não configurado ou usa placeholder inseguro em produção."
    );
  }

  return candidate || undefined;
}

function parseConfiguredBaseOrigin(): string | null {
  const raw =
    process.env.NEXTAUTH_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "";
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveRequestOrigin(request: {
  headers?: Headers;
  nextUrl: URL;
}): string {
  if (isAdminSubdomainRequest(request)) {
    const adminOrigin = parseConfiguredAdminOrigin();
    if (adminOrigin) {
      return adminOrigin;
    }
  }

  const configuredOrigin = parseConfiguredBaseOrigin();
  if (configuredOrigin) {
    return configuredOrigin;
  }

  return request.nextUrl.origin;
}

function buildRequestOriginUrl(
  request: { headers?: Headers; nextUrl: URL },
  targetPath: string
): URL {
  return new URL(targetPath, resolveRequestOrigin(request));
}

export const authConfig = {
  trustHost: true,
  secret: resolveNextAuthSecret(),
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 7, // 7 dias
  },
  pages: {
    signIn: "/login",
  },
  providers: [],
  callbacks: {
    redirect({ url, baseUrl }) {
      if (url.startsWith("/") && !url.startsWith("//")) {
        return `${baseUrl}${url}`;
      }
      try {
        const parsed = new URL(url);
        if (parsed.origin === baseUrl) {
          return url;
        }
        const adminOrigin = parseConfiguredAdminOrigin();
        if (adminOrigin && parsed.origin === adminOrigin) {
          return url;
        }
      } catch {
        // Fallback seguro abaixo
      }
      return baseUrl;
    },
    authorized({ auth, request }) {
      const { nextUrl } = request;
      const role = auth?.user?.role;
      const isPhotographerLoggedIn =
        role === "PHOTOGRAPHER" && Boolean(auth?.user?.photographerId);
      const isAdminLoggedIn =
        role === "SUPER_ADMIN" && Boolean(auth?.user?.adminId);

      const { pathname } = nextUrl;
      const onAdminSubdomain = isAdminSubdomainRequest(request);

      if (onAdminSubdomain) {
        const cleanPath =
          pathname === "/admin" || pathname.startsWith("/admin/")
            ? stripAdminPrefix(pathname)
            : pathname;
        const isAdminLoginRoute = cleanPath === "/login";
        const isAdminProtectedRoute =
          isAdminSubdomainPagePath(cleanPath) && !isAdminLoginRoute;

        if (isAdminProtectedRoute && !isAdminLoggedIn) {
          const loginUrl = buildRequestOriginUrl(request, "/login");
          if (cleanPath !== "/") {
            loginUrl.searchParams.set("callbackUrl", cleanPath);
          }
          return Response.redirect(loginUrl);
        }

        if (isAdminLoginRoute && isAdminLoggedIn) {
          return Response.redirect(buildRequestOriginUrl(request, "/"));
        }

        return true;
      }

      if (
        !isAdminSubdomainConfigured()
      ) {
        const isAdminLoginRoute = pathname === "/admin/login";
        const isAdminProtectedRoute =
          (pathname === "/admin" || pathname.startsWith("/admin/")) &&
          !isAdminLoginRoute;

        if (isAdminProtectedRoute && !isAdminLoggedIn) {
          const loginUrl = buildRequestOriginUrl(request, "/admin/login");
          if (pathname !== "/admin") {
            loginUrl.searchParams.set("callbackUrl", pathname);
          }
          return Response.redirect(loginUrl);
        }

        if (isAdminLoginRoute && isAdminLoggedIn) {
          return Response.redirect(buildRequestOriginUrl(request, "/admin"));
        }
      }

      const isPhotographerProtected = PHOTOGRAPHER_PROTECTED_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
      );
      if (isPhotographerProtected && !isPhotographerLoggedIn) {
        const loginUrl = buildRequestOriginUrl(request, "/login");
        const targetPath = `${pathname}${nextUrl.search}`;
        if (targetPath && targetPath !== "/dashboard") {
          loginUrl.searchParams.set("callbackUrl", targetPath);
        }
        return Response.redirect(loginUrl);
      }

      const isAuthRoute = AUTH_ROUTES.some(
        (route) => pathname === route || pathname.startsWith(`${route}/`)
      );
      const isForcedReauthNotice =
        nextUrl.searchParams.get("suspended") === "1" ||
        nextUrl.searchParams.get("expired") === "1";
      if (isAuthRoute && isPhotographerLoggedIn && !isForcedReauthNotice) {
        return Response.redirect(buildRequestOriginUrl(request, "/dashboard"));
      }

      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.photographerId = user.photographerId;
        token.adminId = user.adminId;
        token.twoFactorEnabled = user.twoFactorEnabled;
        token.sessionVersion = user.sessionVersion;
        token.studioName = user.studioName ?? null;
        token.planTier = user.planTier ?? "START";
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.role = token.role ?? "PHOTOGRAPHER";
        session.user.id =
          token.role === "SUPER_ADMIN"
            ? token.adminId ?? ""
            : token.photographerId ?? "";
        session.user.photographerId = token.photographerId;
        session.user.adminId = token.adminId;
        session.user.twoFactorEnabled = token.twoFactorEnabled;
        session.user.sessionVersion = token.sessionVersion;
        session.user.studioName = token.studioName ?? null;
        session.user.planTier = token.planTier ?? "START";
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
