import type { Metadata } from "next";
import Image from "next/image";
import "@/components/public-desktop/public-desktop.css";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { toAdminHref } from "@/lib/admin-routing";
import {
  isCurrentRequestOnAdminSubdomain,
  resolvePhotographerLoginHref,
} from "@/lib/admin-routing-server";
import { PublicWordmark } from "@/components/public-desktop/public-wordmark";
import { ThemeToggle } from "@/components/theme-toggle";
import { AdminLoginForm } from "@/components/admin/admin-login-form";

export const metadata: Metadata = {
  title: "Login Super Admin",
  description:
    "Acesso administrativo isolado para governança multi-tenant, planos SaaS e monitoramento financeiro.",
};

interface AdminLoginPageProps {
  searchParams: Promise<{ callbackUrl?: string; expired?: string }>;
}

export default async function AdminLoginPage({
  searchParams,
}: AdminLoginPageProps) {
  const [session, useSubdomain] = await Promise.all([
    auth(),
    isCurrentRequestOnAdminSubdomain(),
  ]);
  if (session?.user?.role === "SUPER_ADMIN" && session.user.adminId) {
    redirect(toAdminHref("/", useSubdomain));
  }

  const [params, photographerLoginHref] = await Promise.all([
    searchParams,
    resolvePhotographerLoginHref(useSubdomain),
  ]);
  const adminLoginHref = toAdminHref("/login", useSubdomain);

  return (
    <div data-public-desktop className="desktop-studio-auth desktop-studio-admin-login min-h-screen grid lg:grid-cols-12 bg-background">
      <aside className="desktop-studio-auth-editorial relative hidden lg:flex lg:col-span-5 xl:col-span-6 flex-col justify-between overflow-hidden bg-fg-pine p-10 xl:p-14">
        <Image
          src="/images/studio-auth.jpg"
          alt="Câmera médio formato sobre bancada de madeira escura no estúdio"
          fill
          priority
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-cover object-[72%_center] opacity-65"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-fg-darkroom/95 via-fg-pine/70 to-fg-pine/75"
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <PublicWordmark href={adminLoginHref} tone="light" size="lg" />
          <span className="inline-flex items-center rounded-full border border-accent/35 bg-fg-darkroom/80 px-4 py-1.5 text-sm font-medium text-fg-cream">
            Painel da Plataforma
          </span>
        </div>

        <div className="relative z-10 max-w-lg space-y-5">
          <h2 className="font-serif text-3xl xl:text-4xl font-medium leading-[1.12] tracking-tight text-fg-cream">
            Visão <em className="italic text-accent">360 graus</em> de toda a
            operação Fotogem.
          </h2>
          <p className="text-base leading-relaxed text-fg-cream-subtle">
            Acompanhe MRR, split automático via Mercado Pago, consumo de
            armazenamento no Cloudflare R2, filas de processamento e auditoria
            completa com autenticação em duas etapas.
          </p>
          <dl className="grid grid-cols-2 gap-4 pt-3 border-t border-white/15">
            <div>
              <dt className="text-sm text-fg-cream-dim">Isolamento</dt>
              <dd className="text-base font-medium text-fg-cream">
                Multi-Tenant + RBAC
              </dd>
            </div>
            <div>
              <dt className="text-sm text-fg-cream-dim">Segurança</dt>
              <dd className="text-base font-medium text-fg-cream">
                2FA TOTP RFC 6238
              </dd>
            </div>
          </dl>
        </div>
      </aside>

      <div className="desktop-studio-auth-form lg:col-span-7 xl:col-span-6 flex flex-col justify-between px-5 py-6 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between lg:justify-end pb-4">
          <PublicWordmark href={adminLoginHref} tone="dark" className="desktop-studio-auth-brand lg:hidden" />
          <ThemeToggle />
        </header>

        <main className="flex-1 flex items-center justify-center py-6">
          <div className="w-full max-w-[460px]">
            <AdminLoginForm
              callbackUrl={params.callbackUrl}
              initialExpired={params.expired === "1"}
              photographerLoginHref={photographerLoginHref}
            />
          </div>
        </main>

        <footer className="pt-6 text-center lg:text-left">
          <p className="text-xs text-muted-foreground">
            © 2026 Fotogem. Console administrativo protegido com registro de
            auditoria.
          </p>
        </footer>
      </div>
    </div>
  );
}

