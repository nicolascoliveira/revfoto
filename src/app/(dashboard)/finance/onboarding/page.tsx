import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PaymentConnectionsManager } from "@/components/finance/payment-connections-manager";
import { Button } from "@/components/ui/button";
import { requirePhotographerSession } from "@/lib/auth-session";
import { getPhotographerFinanceDashboard } from "@/services/payment.service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Meios de Recebimento",
};

export default async function FinanceOnboardingPage({
  searchParams,
}: {
  searchParams?: Promise<{ mp?: string; mp_error?: string }>;
}) {
  const { photographerId } = await requirePhotographerSession();
  const [snapshot, query] = await Promise.all([
    getPhotographerFinanceDashboard(photographerId),
    searchParams
      ? searchParams
      : Promise.resolve({ mp: undefined, mp_error: undefined }),
  ]);

  const oauthNotice =
    query.mp === "connected"
      ? "Conta do Mercado Pago conectada via OAuth2 e definida como provedor ativo de recebimentos."
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-accent-text">
            /Recebimentos Diretos · Mercado Pago
          </p>
          <h2 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
            Conectar Conta Mercado Pago
          </h2>
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
            Conecte sua conta Mercado Pago para receber pagamentos via Pix,
            cartão de crédito e boleto diretamente na sua conta, com repasse
            automático de taxas ao cliente.
          </p>
        </div>

        <Button
          variant="outline"
          asChild
          className="min-h-[44px] self-start sm:self-auto"
        >
          <Link href="/finance">
            <ArrowLeft className="h-4 w-4" />
            Voltar para Financeiro
          </Link>
        </Button>
      </div>

      <PaymentConnectionsManager
        initialOverview={snapshot.gatewayOverview}
        onboardingPhotographer={snapshot.photographer}
        oauthNotice={oauthNotice}
        oauthError={query.mp_error ?? null}
      />
    </div>
  );
}

