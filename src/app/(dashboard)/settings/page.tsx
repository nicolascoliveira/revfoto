import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  HardDrive,
  LifeBuoy,
  Mail,
  MessageCircle,
  Palette,
  Wallet,
} from "lucide-react";
import {
  requirePhotographerSession,
  type PhotographerSessionProfile,
} from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  getEvolutionInstanceName,
  isEvolutionConfigured,
} from "@/lib/evolution";
import { ensurePlatformDefaults } from "@/services/admin.service";
import { getPhotographerGatewayOverview } from "@/services/gateway-connection.service";
import { formatBytesToGb } from "@/lib/utils";
import { parseNotificationTemplatesJson } from "@/lib/message-templates";
import { parsePhotographerNotificationPreferences } from "@/lib/studio-notifications";
import { ThemeSelectorCards } from "@/components/theme-toggle";
import { WatermarkSettingsPanel } from "@/components/galleries/watermark-settings-panel";
import { NotificationPreferencesCard } from "@/components/settings/notification-preferences-card";
import { NotificationTemplatesEditor } from "@/components/settings/notification-templates-editor";
import { PhotographerTwoFactorCard } from "@/components/settings/photographer-two-factor-card";
import { PlanUpgradePanel } from "@/components/settings/plan-upgrade-panel";
import { SettingsTabsShell } from "@/components/settings/settings-tabs-shell";
import { StudioProfileCard } from "@/components/settings/studio-profile-card";
import { WhatsAppConnectionPanel } from "@/components/settings/whatsapp-connection-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Configurações",
};

export const dynamic = "force-dynamic";

function getUtcMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

function SettingsContentFallback() {
  return (
    <div
      role="status"
      aria-label="Carregando configurações do estúdio"
      className="grid gap-6 lg:grid-cols-2"
    >
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index}>
          <CardHeader className="space-y-2">
            <Skeleton className="h-6 w-52" />
            <Skeleton tone="subtle" className="h-4 w-72 max-w-full" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton tone="subtle" className="h-11 w-full rounded-xl" />
            <Skeleton tone="subtle" className="h-11 w-full rounded-xl" />
            <Skeleton className="h-11 w-40 rounded-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function SettingsContent({
  photographer,
}: {
  photographer: PhotographerSessionProfile;
}) {
  const [
    billingDetails,
    messageLogs,
    gatewayOverview,
    platformDefaults,
    monthlyGalleriesUsed,
  ] = await Promise.all([
    db.photographer.findUnique({
      where: { id: photographer.photographerId },
      select: {
        asaasAccountId: true,
        asaasWalletId: true,
        pixKeyType: true,
        pixKey: true,
        evolutionInstanceName: true,
        platformFeePercent: true,
        logoUrl: true,
        bankCode: true,
        bankAgency: true,
        bankAccount: true,
        bankAccountDigit: true,
        notificationTemplatesJson: true,
        notificationPreferencesJson: true,
        twoFactorEnabled: true,
        planSubscriptionStatus: true,
        planBillingMethod: true,
        planCurrentPeriodEnd: true,
        planLastInvoiceAmount: true,
        planLastInvoicePaidAt: true,
      },
    }),
    db.messageLog.findMany({
      where: { photographerId: photographer.photographerId },
      orderBy: { sentAt: "desc" },
      take: 25,
      select: {
        id: true,
        channel: true,
        recipientPhone: true,
        recipientEmail: true,
        triggerEvent: true,
        contentSent: true,
        status: true,
        errorMessage: true,
        sentAt: true,
      },
    }),
    getPhotographerGatewayOverview(photographer.photographerId),
    ensurePlatformDefaults(),
    db.gallery.count({
      where: {
        photographerId: photographer.photographerId,
        createdAt: { gte: getUtcMonthStart() },
      },
    }),
  ]);

  const serializedLogs = messageLogs.map((row) => ({
    ...row,
    sentAt: row.sentAt.toISOString(),
  }));
  const instanceName =
    billingDetails?.evolutionInstanceName ||
    getEvolutionInstanceName(photographer.photographerId);
  const evolutionConfigured = isEvolutionConfigured();
  const usedGb = formatBytesToGb(photographer.storageUsedBytes);
  const limitGb = formatBytesToGb(photographer.storageLimitBytes);
  const supportEmail = platformDefaults.config.supportEmail;
  const supportWhatsapp = platformDefaults.config.supportWhatsapp;
  const supportWhatsappDigits = supportWhatsapp
    ? supportWhatsapp.replace(/\D/g, "")
    : "";

  return (
    <SettingsTabsShell
      studioTab={
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2 items-start">
            <StudioProfileCard
              initialProfile={{
                name: photographer.name,
                studioName: photographer.studioName,
                email: photographer.email,
                cpfCnpj: photographer.cpfCnpj,
                phone: photographer.phone,
                planTier: photographer.planTier,
                logoUrl: billingDetails?.logoUrl ?? photographer.logoUrl ?? null,
                bankCode: billingDetails?.bankCode ?? null,
                bankAgency: billingDetails?.bankAgency ?? null,
                bankAccount: billingDetails?.bankAccount ?? null,
                bankAccountDigit: billingDetails?.bankAccountDigit ?? null,
              }}
              supportEmail={supportEmail}
              supportWhatsapp={supportWhatsapp}
            />

            <PhotographerTwoFactorCard
              initialEnabled={Boolean(billingDetails?.twoFactorEnabled)}
              email={photographer.email}
            />
          </div>

          <PlanUpgradePanel
            currentPlanTier={photographer.planTier}
            storageUsedBytes={Number(photographer.storageUsedBytes)}
            storageLimitBytes={Number(photographer.storageLimitBytes)}
            platformFeePercent={Number(billingDetails?.platformFeePercent ?? 0)}
            monthlyGalleriesUsed={monthlyGalleriesUsed}
            plans={platformDefaults.plans}
            subscription={{
              status: billingDetails?.planSubscriptionStatus ?? "ACTIVE",
              billingMethod: billingDetails?.planBillingMethod ?? "PIX",
              currentPeriodEnd: billingDetails?.planCurrentPeriodEnd
                ? billingDetails.planCurrentPeriodEnd.toISOString()
                : null,
              lastInvoiceAmount:
                billingDetails?.planLastInvoiceAmount !== null &&
                billingDetails?.planLastInvoiceAmount !== undefined
                  ? Number(billingDetails.planLastInvoiceAmount)
                  : null,
              lastInvoicePaidAt: billingDetails?.planLastInvoicePaidAt
                ? billingDetails.planLastInvoicePaidAt.toISOString()
                : null,
            }}
          />
        </div>
      }
      integrationsTab={
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CardTitle className="inline-flex items-center gap-2.5 min-w-0">
                  <Wallet className="h-5 w-5 shrink-0 text-accent-text" />
                  Gateway de Recebimentos (Mercado Pago)
                </CardTitle>
                <Badge
                  className="whitespace-nowrap shrink-0"
                  variant={
                    gatewayOverview.mercadopago.status === "APPROVED"
                      ? "success"
                      : "warning"
                  }
                >
                  {gatewayOverview.mercadopago.status === "APPROVED"
                    ? gatewayOverview.mercadopago.isSimulated
                      ? "Mercado Pago Sandbox"
                      : "Mercado Pago Conectado"
                    : "Configuração Pendente"}
                </Badge>
              </div>
              <CardDescription>
                Provedor ativo nas cobranças aos clientes com repasse exato de
                taxas e proteção de credenciais em banco.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <dt className="text-sm text-muted-foreground">
                    Conta Mercado Pago conectada
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-foreground">
                    {gatewayOverview.mercadopago.status === "APPROVED"
                      ? `Mercado Pago (${gatewayOverview.mercadopago.externalEmail ?? `ID ${gatewayOverview.mercadopago.externalAccountId ?? (gatewayOverview.mercadopago.isSimulated ? "Sandbox Local" : "Conectado")}`})`
                      : "Nenhuma conta conectada"}
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <dt className="text-sm text-muted-foreground">
                    Seller ID / Modo
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-medium text-foreground break-all">
                    {gatewayOverview.mercadopago.externalAccountId
                      ? `${gatewayOverview.mercadopago.externalAccountId}${gatewayOverview.mercadopago.isSimulated ? " · Sandbox" : ""}`
                      : "Aguardando conexão"}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2.5">
                <Button asChild className="min-h-[44px]">
                  <Link href="/finance/onboarding">
                    Configurar Mercado Pago
                  </Link>
                </Button>
                <Button variant="outline" asChild className="min-h-[44px]">
                  <Link href="/finance">Abrir Financeiro</Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <WhatsAppConnectionPanel
            photographerId={photographer.photographerId}
            initialConnected={photographer.evolutionConnected}
            initialInstanceName={instanceName}
            evolutionConfigured={evolutionConfigured}
            sandboxAllowed={process.env.NODE_ENV !== "production"}
            initialLogs={serializedLogs}
          />

          <NotificationPreferencesCard
            initialPreferences={parsePhotographerNotificationPreferences(
              billingDetails?.notificationPreferencesJson
            )}
          />

          <NotificationTemplatesEditor
            initialTemplates={parseNotificationTemplatesJson(
              billingDetails?.notificationTemplatesJson
            )}
          />
        </div>
      }
      appearanceTab={
        <div className="grid gap-6 lg:grid-cols-2 items-start">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CardTitle className="inline-flex items-center gap-2.5 min-w-0">
                  <HardDrive className="h-5 w-5 shrink-0 text-accent-text" />
                  Armazenamento &amp; Marca d&apos;Água
                </CardTitle>
                <Badge variant="secondary" className="whitespace-nowrap shrink-0">
                  {usedGb} / {limitGb} GB
                </Badge>
              </div>
              <CardDescription>
                Provas WebP do Modo A não consomem sua cota ativa. Perfil de
                cor ICC preservado automaticamente via Sharp e entrega global
                pelo Cloudflare R2.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WatermarkSettingsPanel
                initialWatermarkUrl={photographer.watermarkImageUrl}
                initialOpacity={photographer.watermarkOpacity}
                initialPatternMode={photographer.watermarkPatternMode}
                initialScale={photographer.watermarkScale}
                studioLabel={photographer.studioName || photographer.name}
              />
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <Palette className="h-5 w-5 text-accent-text" />
                  <CardTitle>Aparência do Painel</CardTitle>
                </div>
                <CardDescription>
                  Escolha entre o tema claro editorial e o tema escuro ou siga a
                  preferência do seu dispositivo.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ThemeSelectorCards />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <LifeBuoy className="h-5 w-5 text-accent-text" />
                  <CardTitle>Suporte da Plataforma</CardTitle>
                </div>
                <CardDescription>
                  Canais oficiais da administração {platformDefaults.config.platformName} para dúvidas cadastrais, fiscais ou técnicas.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {supportEmail || supportWhatsapp ? (
                  <div className="flex flex-wrap gap-2.5">
                    {supportEmail && (
                      <Button asChild variant="outline" className="min-h-11">
                        <a href={`mailto:${supportEmail}`}>
                          <Mail className="h-4 w-4 text-accent-text" />
                          {supportEmail}
                        </a>
                      </Button>
                    )}
                    {supportWhatsapp && (
                      <Button asChild variant="outline" className="min-h-11">
                        <a
                          href={`https://wa.me/${supportWhatsappDigits}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <MessageCircle className="h-4 w-4 text-accent-text" />
                          WhatsApp {supportWhatsapp}
                        </a>
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nenhum canal externo de suporte configurado pela administração no momento.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      }
    />
  );
}

export default async function SettingsPage() {
  const photographer = await requirePhotographerSession();

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 border-b border-border pb-5">
        <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
          Configurações
        </h1>
        <p className="text-base text-muted-foreground max-w-2xl leading-relaxed">
          Atualize os dados e as preferências do estúdio.
        </p>
      </div>

      <Suspense fallback={<SettingsContentFallback />}>
        <SettingsContent photographer={photographer} />
      </Suspense>
    </div>
  );
}
