import type { NextAuthConfig } from "next-auth";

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

function resolveRequestOrigin(request: {
  headers?: Headers;
  nextUrl: URL;
}): string {
  const forwardedHost = request.headers
    ?.get?.("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const hostHeader = request.headers
    ?.get?.("host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || hostHeader || request.nextUrl.host;

  const forwardedProto = request.headers
    ?.get?.("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const fallbackProto =
    request.nextUrl.protocol.replace(/:$/, "") || "http";
  const proto =
    forwardedProto ||
    (forwardedHost && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")
      ? "https"
      : fallbackProto);

  if (!host) {
    return request.nextUrl.origin;
  }

  return `${proto}://${host}`;
}

function buildRequestOriginUrl(
  request: { headers?: Headers; nextUrl: URL },
  targetPath: string
): URL {
  return new URL(targetPath, resolveRequestOrigin(request));
}

export const authConfig = {
  trustHost: true,
  secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 7, // 7 dias
  },
  pages: {
    signIn: "/login",
  },
  providers: [],
  callbacks: {
    authorized({ auth, request }) {
      const { nextUrl } = request;
      const role = auth?.user?.role;
      const isPhotographerLoggedIn =
        role === "PHOTOGRAPHER" && Boolean(auth?.user?.photographerId);
      const isAdminLoggedIn =
        role === "SUPER_ADMIN" && Boolean(auth?.user?.adminId);

      const { pathname } = nextUrl;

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
      if (isAuthRoute && isPhotographerLoggedIn) {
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
        session.user.studioName = token.studioName ?? null;
        session.user.planTier = token.planTier ?? "START";
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
