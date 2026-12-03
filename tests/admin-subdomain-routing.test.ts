import { afterEach, describe, expect, it, vi } from "vitest";
import { authConfig, resolveRequestOrigin } from "@/auth.config";
import {
  isAdminSubdomainHost,
  isAdminSubdomainPagePath,
  isAdminSubdomainRequest,
  isMainOnlyRoutePath,
  sanitizeAdminCallbackUrl,
  stripAdminPrefix,
  toAdminHref,
  toInternalAdminPath,
} from "@/lib/admin-routing";

describe("Isolamento do painel Super Admin em subdomínio dedicado (painel.*)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reconhece apenas o host exato configurado em ADMIN_APP_URL (proteção contra Host Header Injection)", () => {
    vi.stubEnv("ADMIN_APP_URL", "https://painel.revfoto.duckdns.org");
    vi.stubEnv("NEXTAUTH_URL", "https://revfoto.duckdns.org");

    expect(isAdminSubdomainHost("painel.revfoto.duckdns.org")).toBe(true);
    expect(isAdminSubdomainHost("PAINEL.REVFOTO.DUCKDNS.ORG:443")).toBe(true);
    expect(isAdminSubdomainHost("revfoto.duckdns.org")).toBe(false);
    expect(isAdminSubdomainHost("painel.evil.com")).toBe(false);
    expect(isAdminSubdomainHost("evil.com")).toBe(false);

    expect(
      isAdminSubdomainRequest({
        headers: new Headers({ "x-forwarded-host": "painel.revfoto.duckdns.org" }),
      })
    ).toBe(true);

    expect(
      isAdminSubdomainRequest({
        headers: new Headers({ "x-forwarded-host": "evil.com" }),
      })
    ).toBe(false);

    expect(
      resolveRequestOrigin({
        headers: new Headers({ "x-forwarded-host": "painel.revfoto.duckdns.org" }),
        nextUrl: new URL("https://revfoto.duckdns.org/finance"),
      })
    ).toBe("https://painel.revfoto.duckdns.org");

    expect(
      resolveRequestOrigin({
        headers: new Headers({ "x-forwarded-host": "evil.com" }),
        nextUrl: new URL("https://revfoto.duckdns.org/dashboard"),
      })
    ).toBe("https://revfoto.duckdns.org");
  });

  it("normaliza rotas internas e externas corretamente em ambos os modos (subdomínio e /admin legado)", () => {
    expect(toAdminHref("/admin", true)).toBe("/");
    expect(toAdminHref("/", true)).toBe("/");
    expect(toAdminHref("/admin/login", true)).toBe("/login");
    expect(toAdminHref("/admin/tenants/t1", true)).toBe("/tenants/t1");
    expect(toAdminHref("/plans", true)).toBe("/plans");

    expect(toAdminHref("/", false)).toBe("/admin");
    expect(toAdminHref("/login", false)).toBe("/admin/login");
    expect(toAdminHref("/tenants/t1", false)).toBe("/admin/tenants/t1");
    expect(toAdminHref("/admin/audit", false)).toBe("/admin/audit");

    expect(stripAdminPrefix("/admin/finance")).toBe("/finance");
    expect(toInternalAdminPath("/finance")).toBe("/admin/finance");
    expect(toInternalAdminPath("/")).toBe("/admin");

    expect(isAdminSubdomainPagePath("/")).toBe(true);
    expect(isAdminSubdomainPagePath("/login")).toBe(true);
    expect(isAdminSubdomainPagePath("/finance")).toBe(true);
    expect(isAdminSubdomainPagePath("/tenants/abc")).toBe(true);
    expect(isAdminSubdomainPagePath("/dashboard")).toBe(false);
    expect(isMainOnlyRoutePath("/dashboard")).toBe(true);
    expect(isMainOnlyRoutePath("/finance")).toBe(false);
  });

  it("sanitiza callbackUrl contra Open Redirect no modo subdomínio e legado", () => {
    expect(sanitizeAdminCallbackUrl("/tenants/123", true)).toBe("/tenants/123");
    expect(sanitizeAdminCallbackUrl("/admin/tenants/123?tab=logs", true)).toBe(
      "/tenants/123?tab=logs"
    );
    expect(sanitizeAdminCallbackUrl("//evil.com/phish", true)).toBe("/");
    expect(sanitizeAdminCallbackUrl("https://evil.com", true)).toBe("/");
    expect(sanitizeAdminCallbackUrl("/login", true)).toBe("/");
    expect(sanitizeAdminCallbackUrl("/dashboard", true)).toBe("/");

    expect(sanitizeAdminCallbackUrl("/admin/plans", false)).toBe("/admin/plans");
    expect(sanitizeAdminCallbackUrl("/admin/login", false)).toBe("/admin");
    expect(sanitizeAdminCallbackUrl("//evil.com", false)).toBe("/admin");
  });

  it("callbacks.authorized protege todas as rotas no subdomínio painel (incluindo /finance) e isola sessões", () => {
    vi.stubEnv("ADMIN_APP_URL", "https://painel.revfoto.duckdns.org");
    vi.stubEnv("NEXTAUTH_URL", "https://revfoto.duckdns.org");

    const authorized = authConfig.callbacks.authorized;
    const adminHeaders = new Headers({ host: "painel.revfoto.duckdns.org" });

    // Anônimo em `/` no subdomínio -> redireciona para `https://painel.revfoto.duckdns.org/login`
    const anonRoot = authorized({
      auth: null,
      request: {
        headers: adminHeaders,
        nextUrl: new URL("https://painel.revfoto.duckdns.org/"),
      } as never,
    });
    expect(anonRoot).toBeInstanceOf(Response);
    expect((anonRoot as Response).headers.get("location")).toBe(
      "https://painel.revfoto.duckdns.org/login"
    );

    // Fotógrafo logado tentando acessar `/finance` no subdomínio admin -> bloqueado e mandado para login admin
    const photogOnAdminFinance = authorized({
      auth: {
        user: { id: "p1", role: "PHOTOGRAPHER", photographerId: "p1" },
        expires: "2099-01-01T00:00:00.000Z",
      } as never,
      request: {
        headers: adminHeaders,
        nextUrl: new URL("https://painel.revfoto.duckdns.org/finance"),
      } as never,
    });
    expect(photogOnAdminFinance).toBeInstanceOf(Response);
    expect((photogOnAdminFinance as Response).headers.get("location")).toBe(
      "https://painel.revfoto.duckdns.org/login?callbackUrl=%2Ffinance"
    );

    // Super Admin logado em `/finance` no subdomínio -> permitido (não confunde com `/finance` de fotógrafo)
    const adminOnFinance = authorized({
      auth: {
        user: { id: "a1", role: "SUPER_ADMIN", adminId: "a1" },
        expires: "2099-01-01T00:00:00.000Z",
      } as never,
      request: {
        headers: adminHeaders,
        nextUrl: new URL("https://painel.revfoto.duckdns.org/finance"),
      } as never,
    });
    expect(adminOnFinance).toBe(true);

    // Super Admin já logado acessando `/login` no subdomínio -> redireciona para `/` do subdomínio
    const adminOnLogin = authorized({
      auth: {
        user: { id: "a1", role: "SUPER_ADMIN", adminId: "a1" },
        expires: "2099-01-01T00:00:00.000Z",
      } as never,
      request: {
        headers: adminHeaders,
        nextUrl: new URL("https://painel.revfoto.duckdns.org/login"),
      } as never,
    });
    expect(adminOnLogin).toBeInstanceOf(Response);
    expect((adminOnLogin as Response).headers.get("location")).toBe(
      "https://painel.revfoto.duckdns.org/"
    );
  });

  it("callbacks.redirect permite apenas domínio principal e subdomínio admin configurados", () => {
    vi.stubEnv("ADMIN_APP_URL", "https://painel.revfoto.duckdns.org");
    const redirectCb = authConfig.callbacks.redirect;
    const baseUrl = "https://revfoto.duckdns.org";

    expect(
      redirectCb({ url: "https://painel.revfoto.duckdns.org/tenants", baseUrl })
    ).toBe("https://painel.revfoto.duckdns.org/tenants");
    expect(
      redirectCb({ url: "https://revfoto.duckdns.org/dashboard", baseUrl })
    ).toBe("https://revfoto.duckdns.org/dashboard");
    expect(redirectCb({ url: "/dashboard", baseUrl })).toBe(
      "https://revfoto.duckdns.org/dashboard"
    );
    expect(redirectCb({ url: "https://evil.com/steal", baseUrl })).toBe(baseUrl);
  });
});
