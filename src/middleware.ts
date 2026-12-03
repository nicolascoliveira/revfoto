import NextAuth from "next-auth";
import {
  NextResponse,
  type NextFetchEvent,
  type NextRequest,
} from "next/server";
import { authConfig } from "@/auth.config";
import {
  isAdminSubdomainConfigured,
  isAdminSubdomainPagePath,
  isAdminSubdomainRequest,
  isMainOnlyRoutePath,
  parseConfiguredAdminOrigin,
  parseConfiguredMainOrigin,
  stripAdminPrefix,
  toInternalAdminPath,
} from "@/lib/admin-routing";

const authMiddleware = NextAuth(authConfig).auth as unknown as (
  request: NextRequest,
  event: NextFetchEvent
) => Promise<Response | undefined>;

function copySetCookies(from: Response, to: NextResponse): void {
  const headersWithGetSetCookie = from.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const setCookies =
    typeof headersWithGetSetCookie.getSetCookie === "function"
      ? headersWithGetSetCookie.getSetCookie()
      : (() => {
          const single = from.headers.get("set-cookie");
          return single ? [single] : [];
        })();

  for (const cookie of setCookies) {
    to.headers.append("set-cookie", cookie);
  }
}

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl;
  const adminSubdomainConfigured = isAdminSubdomainConfigured();
  const onAdminSubdomain = isAdminSubdomainRequest(request);

  // 1. Quando `ADMIN_APP_URL` está configurada, `/admin` deixa de existir no domínio principal.
  if (
    adminSubdomainConfigured &&
    !onAdminSubdomain &&
    (pathname === "/admin" || pathname.startsWith("/admin/"))
  ) {
    const notFoundUrl = request.nextUrl.clone();
    notFoundUrl.pathname = "/__admin_removed__";
    return NextResponse.rewrite(notFoundUrl);
  }

  // 2. No subdomínio dedicado do Super Admin (ex.: painel.revfoto.duckdns.org):
  if (onAdminSubdomain) {
    const adminOrigin = parseConfiguredAdminOrigin() ?? request.nextUrl.origin;

    // Remove prefixo legado `/admin` para manter URLs limpas (`/`, `/login`, `/tenants`, ...)
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      const cleanPath = stripAdminPrefix(pathname);
      return NextResponse.redirect(
        new URL(`${cleanPath}${search}`, adminOrigin)
      );
    }

    // Rotas exclusivas do app de fotógrafos/clientes redirecionam para o domínio principal
    if (isMainOnlyRoutePath(pathname)) {
      const mainOrigin = parseConfiguredMainOrigin();
      if (mainOrigin) {
        return NextResponse.redirect(
          new URL(`${pathname}${search}`, mainOrigin)
        );
      }
    }

    // Demais rotas inexistentes no painel retornam 404
    if (!isAdminSubdomainPagePath(pathname)) {
      const notFoundUrl = request.nextUrl.clone();
      notFoundUrl.pathname = "/__admin_not_found__";
      return NextResponse.rewrite(notFoundUrl);
    }

    // Valida sessão administrativa via NextAuth (redireciona para `/login` no subdomínio se não autenticado)
    const authRes = await authMiddleware(request, event);
    if (authRes && authRes.status >= 300 && authRes.status < 400) {
      return authRes;
    }

    // Reescrita interna mantendo o host original (`painel.*`) -> App Router `/admin...`
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = toInternalAdminPath(pathname);
    const rewriteResponse = NextResponse.rewrite(rewriteUrl);
    if (authRes) {
      copySetCookies(authRes, rewriteResponse);
    }
    return rewriteResponse;
  }

  // 3. Fluxo normal do domínio principal
  return authMiddleware(request, event);
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|images|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
