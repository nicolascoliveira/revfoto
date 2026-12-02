import type { Metadata } from "next";
import { isGoogleOAuthConfigured } from "@/lib/auth-credentials";
import { db } from "@/lib/db";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Entrar no Estúdio",
};

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    callbackUrl?: string;
    suspended?: string;
    expired?: string;
    error?: string;
  }>;
}) {
  const [params, platformConfig] = await Promise.all([
    searchParams,
    db.platformConfig.findUnique({
      where: { id: "global" },
      select: {
        supportEmail: true,
        supportWhatsapp: true,
      },
    }),
  ]);

  return (
    <LoginForm
      callbackUrl={params.callbackUrl}
      initialSuspended={params.suspended === "1"}
      initialExpired={params.expired === "1"}
      oauthError={params.error ?? null}
      googleOAuthEnabled={isGoogleOAuthConfigured()}
      supportEmail={platformConfig?.supportEmail ?? null}
      supportWhatsapp={platformConfig?.supportWhatsapp ?? null}
    />
  );
}
