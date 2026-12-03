import { headers } from "next/headers";
import {
  isAdminSubdomainRequest,
  parseConfiguredMainOrigin,
} from "@/lib/admin-routing";

/**
 * Detecta no servidor (Server Components, Server Actions e Guards) se a requisição
 * atual chegou pelo subdomínio administrativo configurado em `ADMIN_APP_URL`.
 */
export async function isCurrentRequestOnAdminSubdomain(): Promise<boolean> {
  try {
    const requestHeaders = await headers();
    return isAdminSubdomainRequest({ headers: requestHeaders });
  } catch {
    // Em testes unitários fora de contexto HTTP do Next.js, retorna modo padrão (/admin)
    return false;
  }
}

/**
 * Retorna a URL do login de fotógrafos adequada ao contexto atual.
 * No subdomínio admin, aponta explicitamente para o domínio principal (`https://.../login`)
 * para não colidir com `/login` do próprio painel Super Admin.
 */
export async function resolvePhotographerLoginHref(
  useSubdomain?: boolean
): Promise<string> {
  const onSubdomain =
    typeof useSubdomain === "boolean"
      ? useSubdomain
      : await isCurrentRequestOnAdminSubdomain();

  if (!onSubdomain) {
    return "/login";
  }

  const mainOrigin = parseConfiguredMainOrigin();
  return mainOrigin ? `${mainOrigin}/login` : "/login";
}
