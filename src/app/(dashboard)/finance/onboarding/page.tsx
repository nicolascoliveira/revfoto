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

      <div className="desktop-studio-onboarding grid gap-4 items-start">
        <div className="min-w-0">
          <PaymentConnectionsManager
            initialOverview={snapshot.gatewayOverview}
            onboardingPhotographer={snapshot.photographer}
            oauthNotice={oauthNotice}
            oauthError={query.mp_error ?? null}
          />
        </div>

        <aside
          aria-label="Situação da conta de recebimentos"
          className="rounded-[24px] bg-[#111111] p-6 text-white space-y-4"
        >
          {(() => {
            const activeProvider = snapshot.gatewayOverview.activePaymentProvider;
            const isApproved =
              (activeProvider === "MERCADOPAGO" &&
                snapshot.gatewayOverview.mercadopago.status === "APPROVED") ||
              (activeProvider === "ASAAS" &&
                snapshot.gatewayOverview.asaas.status === "APPROVED") ||
              snapshot.gatewayOverview.mercadopago.status === "APPROVED";
            const providerLabel =
              activeProvider === "MERCADOPAGO"
                ? "Mercado Pago"
                : activeProvider === "ASAAS"
                  ? "Asaas"
                  : "Não definido";
            return (
              <>
                <div className="space-y-1">
                  <p className="text-[13px] font-semibold text-[#DADADA]">
                    Situação da conta
                  </p>
                  <h3 className="text-[22px] font-bold leading-tight text-white">
                    {isApproved ? "Conta ativa" : "Ativação pendente"}
                  </h3>
                  <p className="text-[14px] text-[#E5E5E5] leading-relaxed">
                    {isApproved
                      ? "Seus recebimentos via Pix, cartão e boleto estão habilitados com repasse direto."
                      : "Finalize os dados cadastrais e a conexão do gateway para liberar cobranças."}
                  </p>
                </div>
                <div className="h-px bg-[#2C2C2C]" />
                <dl className="space-y-2.5 text-[14px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#DADADA]">Provedor ativo</dt>
                    <dd className="font-semibold text-white">{providerLabel}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#DADADA]">Chave Pix</dt>
                    <dd className="font-semibold text-white truncate max-w-[180px]">
                      {snapshot.gatewayOverview.pixKey ??
                        snapshot.photographer.pixKey ??
                        "Não cadastrada"}
                    </dd>
                  </div>
                </dl>
              </>
            );
          })()}
        </aside>
      </div>
    </div>
  );
}

