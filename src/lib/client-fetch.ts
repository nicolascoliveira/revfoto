"use client";

export type ProtectedArea = "photographer" | "admin";

/**
 * Redireciona o usuário autenticado para a tela de login apropriada com
 * preservação da rota atual quando uma chamada client-side receber HTTP 401.
 */
export function redirectToExpiredLogin(area: ProtectedArea): void {
  if (typeof window === "undefined") return;

  const isLegacyAdminPath =
    window.location.pathname === "/admin" ||
    window.location.pathname.startsWith("/admin/");
  const loginPath =
    area === "admin" ? (isLegacyAdminPath ? "/admin/login" : "/login") : "/login";
  const currentPath = `${window.location.pathname}${window.location.search}`;
  const isAlreadyOnLogin =
    window.location.pathname === "/login" ||
    window.location.pathname === "/admin/login";

  if (isAlreadyOnLogin) return;

  const target = `${loginPath}?expired=1&callbackUrl=${encodeURIComponent(currentPath)}`;
  window.location.assign(target);
}

/**
 * Wrapper padrão para chamadas `fetch()` em telas autenticadas (Fotógrafo ou Super Admin).
 * Ao receber `401 Unauthorized` (sessão expirada), inicia o redirecionamento imediato para login.
 */
export async function fetchWithSessionGuard(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  area: ProtectedArea
): Promise<Response> {
  const response = await fetch(input, init);
  if (response.status === 401) {
    redirectToExpiredLogin(area);
  }
  return response;
}
