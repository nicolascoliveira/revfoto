"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PaymentMethod, PlanTier } from "@prisma/client";
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  Crown,
  HardDrive,
  Loader2,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import {
  FOUNDER_ADDON_OFFERS,
  PLAN_HIGH_RES_RETENTION_LABELS,
} from "@/lib/plan-retention";
import type { SerializedSaasPlan } from "@/services/admin.service";
import { formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface SerializedPlanSubscription {
  status: string;
  billingMethod: PaymentMethod;
  currentPeriodEnd: string | null;
  lastInvoiceAmount: number | null;
  lastInvoicePaidAt: string | null;
}

const BILLING_METHOD_LABELS: Record<PaymentMethod, string> = {
  PIX: "Pix Mensal",
  CREDIT_CARD: "Cartão de Crédito",
  BOLETO: "Boleto Bancário",
};

export function PlanUpgradePanel({
  currentPlanTier,
  storageUsedBytes,
  storageLimitBytes,
  platformFeePercent,
  monthlyGalleriesUsed,
  plans,
  subscription,
}: {
  currentPlanTier: PlanTier;
  storageUsedBytes: number;
  storageLimitBytes: number;
  platformFeePercent: number;
  monthlyGalleriesUsed: number;
  plans: SerializedSaasPlan[];
  subscription?: SerializedPlanSubscription;
}) {
  const router = useRouter();
  const [selectedBillingMethod, setSelectedBillingMethod] =
    useState<PaymentMethod>(subscription?.billingMethod ?? "PIX");
  const [switchingTier, setSwitchingTier] = useState<PlanTier | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const visiblePlans = plans.filter((p) => p.active);
  const activePlan = visiblePlans.find((p) => p.tier === currentPlanTier) ?? null;
  const usedGb = formatBytesToGb(storageUsedBytes);
  const limitGb = formatBytesToGb(storageLimitBytes);

  async function handleSelectPlan(targetTier: PlanTier) {
    if (targetTier === currentPlanTier || switchingTier) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSwitchingTier(targetTier);
    try {
      const res = await fetch("/api/photographer/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetTier,
          billingMethod: selectedBillingMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível atualizar seu plano.");
        return;
      }

      setSuccessMsg(
        `Plano atualizado para ${targetTier} (${formatBytesToGb(data.storageLimitBytes)} GB · taxa ${Number(data.platformFeePercent).toFixed(2)}% · ${BILLING_METHOD_LABELS[selectedBillingMethod]}).`
      );
      router.refresh();
    } catch {
      setErrorMsg("Falha de conexão ao alterar plano.");
    } finally {
      setSwitchingTier(null);
    }
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="inline-flex items-center gap-2.5">
              <Crown className="h-5 w-5 text-accent-text" />
              Meu Plano &amp; Capacidade
            </CardTitle>
            <CardDescription className="mt-1">
              Espaço Ativo para fotos finais (provas WebP Modo A fora da cota),
              0% de comissão do Enquadra e álbum WebP permanente.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              Atual: {activePlan?.displayName ?? currentPlanTier}
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {usedGb} / {limitGb} GB usados
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {monthlyGalleriesUsed}
              {activePlan?.maxMonthlyGalleries
                ? ` / ${activePlan.maxMonthlyGalleries}`
                : ""}{" "}
              galerias neste mês
            </Badge>
            <Badge
              variant={platformFeePercent === 0 ? "success" : "secondary"}
              className="tabular-nums"
            >
              {platformFeePercent === 0
                ? "0% comissão Enquadra"
                : `Taxa plataforma: ${platformFeePercent.toFixed(2)}%`}
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-3.5 py-2.5 text-sm text-fg-danger-text"
          >
            <AlertCircle className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
            <p>{errorMsg}</p>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-3.5 py-2.5 text-sm text-fg-success-text"
          >
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{successMsg}</p>
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarClock className="h-4 w-4 text-accent-text" />
              <span className="font-semibold text-foreground">
                Ciclo da Assinatura SaaS:
              </span>
              <Badge
                variant={
                  subscription?.status === "ACTIVE" ? "success" : "warning"
                }
              >
                {subscription?.status === "ACTIVE" ? "Ativa" : subscription?.status ?? "Ativa"}
              </Badge>
            </div>
            <p className="text-muted-foreground">
              {subscription?.currentPeriodEnd
                ? `Renovação prevista em ${new Date(subscription.currentPeriodEnd).toLocaleDateString("pt-BR")} · Última fatura: ${formatCurrencyBrl(subscription.lastInvoiceAmount ?? activePlan?.monthlyPrice ?? 0)}`
                : `Plano atual: ${formatCurrencyBrl(subscription?.lastInvoiceAmount ?? activePlan?.monthlyPrice ?? 0)}/mês · ${BILLING_METHOD_LABELS[subscription?.billingMethod ?? "PIX"]}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              <CreditCard className="h-4 w-4 text-accent-text" />
              Forma de cobrança:
            </span>
            {(["PIX", "CREDIT_CARD", "BOLETO"] as const).map((method) => (
              <Button
                key={method}
                type="button"
                size="sm"
                variant={selectedBillingMethod === method ? "accent" : "outline"}
                onClick={() => setSelectedBillingMethod(method)}
                disabled={switchingTier !== null}
              >
                {BILLING_METHOD_LABELS[method]}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {visiblePlans.map((plan) => {
            const isCurrent = plan.tier === currentPlanTier;
            const isBusy = switchingTier === plan.tier;
            return (
              <div
                key={plan.tier}
                className={`flex flex-col justify-between rounded-[20px] border p-5 transition-colors ${
                  isCurrent
                    ? "border-2 border-primary bg-fg-surface-highlight/60 dark:border-accent"
                    : "border-border bg-background"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-serif text-xl font-medium text-foreground">
                      {plan.displayName}
                    </h3>
                    {isCurrent ? (
                      <Badge variant="success">Plano Atual</Badge>
                    ) : plan.isFeatured ? (
                      <Badge variant="accent">
                        <Sparkles className="h-3.5 w-3.5" />
                        Recomendado
                      </Badge>
                    ) : null}
                  </div>

                  <p className="font-serif text-3xl font-medium text-foreground tabular-nums">
                    {formatCurrencyBrl(plan.monthlyPrice)}
                    <span className="text-sm font-sans font-normal text-muted-foreground">
                      /mês
                    </span>
                  </p>

                  {plan.tagline && (
                    <p className="text-sm text-muted-foreground leading-snug">
                      {plan.tagline}
                    </p>
                  )}

                  <ul className="space-y-1.5 border-t border-border pt-3 text-sm text-foreground">
                    <li className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-accent-text shrink-0 mt-0.5" />
                      <span>
                        {plan.defaultStorageGb} GB de Espaço Ativo (provas WebP
                        fora da cota)
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-accent-text shrink-0 mt-0.5" />
                      <span>
                        {PLAN_HIGH_RES_RETENTION_LABELS[plan.tier]} + Álbum WebP
                        permanente
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-accent-text shrink-0 mt-0.5" />
                      <span>
                        {plan.defaultPlatformFeePercent === 0
                          ? "0% comissão do Enquadra nas vendas"
                          : `Split plataforma ${plan.defaultPlatformFeePercent.toFixed(2)}%`}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-accent-text shrink-0 mt-0.5" />
                      <span>
                        {plan.maxMonthlyGalleries === null
                          ? "Galerias e contratos ilimitados"
                          : `Até ${plan.maxMonthlyGalleries} galerias por mês`}
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="pt-4">
                  <Button
                    type="button"
                    variant={isCurrent ? "outline" : "accent"}
                    className="w-full min-h-11"
                    disabled={isCurrent || switchingTier !== null}
                    onClick={() => void handleSelectPlan(plan.tier)}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Aplicando plano...
                      </>
                    ) : isCurrent ? (
                      "Plano ativo"
                    ) : (
                      `Mudar para ${plan.displayName}`
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 pt-2 md:grid-cols-2">
          <div className="rounded-[20px] border border-border bg-background p-4 space-y-2.5 text-sm">
            <p className="font-semibold text-foreground inline-flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-accent-text shrink-0" />
              Expansão &amp; Uso Avulso
            </p>
            <div className="space-y-1.5 text-muted-foreground">
              <p>
                <span className="font-medium text-foreground">
                  {FOUNDER_ADDON_OFFERS.vault.name} (+
                  {FOUNDER_ADDON_OFFERS.vault.storageGb} GB ·{" "}
                  {formatCurrencyBrl(FOUNDER_ADDON_OFFERS.vault.monthlyPrice)}
                  /mês):
                </span>{" "}
                {FOUNDER_ADDON_OFFERS.vault.summary}
              </p>
              <p className="inline-flex items-start gap-1.5">
                <Ticket className="h-4 w-4 text-accent-text shrink-0 mt-0.5" />
                <span>
                  <span className="font-medium text-foreground">
                    {FOUNDER_ADDON_OFFERS.singlePass.name} (
                    {formatCurrencyBrl(FOUNDER_ADDON_OFFERS.singlePass.price)}
                    /galeria · {FOUNDER_ADDON_OFFERS.singlePass.storageGb} GB ·{" "}
                    {FOUNDER_ADDON_OFFERS.singlePass.retentionDays} dias):
                  </span>{" "}
                  {FOUNDER_ADDON_OFFERS.singlePass.summary}
                </span>
              </p>
            </div>
          </div>

          <div className="rounded-[20px] border border-border bg-background p-4 space-y-2 text-sm">
            <p className="font-semibold text-foreground inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-accent-text shrink-0" />
              {FOUNDER_ADDON_OFFERS.guaranteeHeadline}
            </p>
            <p className="text-muted-foreground leading-relaxed">
              {FOUNDER_ADDON_OFFERS.guaranteeText}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
