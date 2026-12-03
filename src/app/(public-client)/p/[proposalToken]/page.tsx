import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AlertTriangle, MessageCircle } from "lucide-react";
import { parseAddonsJson, parseSelectedAddonIdsJson } from "@/lib/addons";
import { db } from "@/lib/db";
import { resolveContractTemplateBody } from "@/lib/proposal-contract";
import { normalizeDigits } from "@/lib/validators";
import { notifyProposalViewed } from "@/services/notification.service";
import { serializeContractInstallments } from "@/services/payment.service";
import {
  PublicProposalFlow,
  type PublicProposalData,
} from "@/components/public-proposal/public-proposal-flow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ proposalToken: string }>;
}): Promise<Metadata> {
  const { proposalToken } = await params;
  const proposal = await db.proposal.findUnique({
    where: { publicToken: proposalToken },
    select: {
      title: true,
      photographer: { select: { studioName: true, name: true } },
    },
  });

  if (!proposal) {
    return { title: "Proposta não encontrada" };
  }

  const studio = proposal.photographer.studioName || proposal.photographer.name;
  return {
    title: `${proposal.title} — ${studio}`,
    description: `Proposta comercial e contrato eletrônico de ${studio}.`,
  };
}

export default async function PublicProposalPage({
  params,
}: {
  params: Promise<{ proposalToken: string }>;
}) {
  const { proposalToken } = await params;

  const proposal = await db.proposal.findUnique({
    where: { publicToken: proposalToken },
    include: {
      photographer: {
        select: {
          id: true,
          name: true,
          studioName: true,
          phone: true,
          email: true,
          logoUrl: true,
          pixKey: true,
          pixKeyType: true,
          asaasApiKeyEncrypted: true,
        },
      },
      client: {
        select: {
          name: true,
          email: true,
          phone: true,
          cpf: true,
          rg: true,
          zipCode: true,
          address: true,
          city: true,
          state: true,
        },
      },
      contract: {
        include: {
          payments: {
            where: { status: { not: "CANCELED" } },
            orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
          },
        },
      },
    },
  });

  if (!proposal || proposal.client.name === "Titular Anonimizado (LGPD)") {
    notFound();
  }

  const now = new Date();
  const isExpired = !proposal.contract && now > proposal.validUntil;
  const isCanceled = proposal.status === "CANCELED";

  if (!proposal.contract && !isCanceled && !isExpired && proposal.status === "SENT") {
    const viewedUpdate = await db.proposal.updateMany({
      where: { id: proposal.id, status: "SENT" },
      data: { status: "VIEWED" },
    });
    if (viewedUpdate.count > 0) {
      await notifyProposalViewed({
        photographerId: proposal.photographerId,
        photographerName: proposal.photographer.name,
        photographerPhone: proposal.photographer.phone,
        photographerEmail: proposal.photographer.email,
        proposalId: proposal.id,
        proposalTitle: proposal.title,
        clientName: proposal.client.name,
      }).catch(() => undefined);
    }
  } else if (!proposal.contract && isExpired && proposal.status !== "EXPIRED") {
    await db.proposal.updateMany({
      where: { id: proposal.id, status: { in: ["SENT", "VIEWED", "DRAFT"] } },
      data: { status: "EXPIRED" },
    });
  }

  const studioDisplayName =
    proposal.photographer.studioName || proposal.photographer.name;
  const phoneDigits = normalizeDigits(proposal.photographer.phone);

  if (isCanceled || isExpired) {
    return (
      <Card className="max-w-xl mx-auto">
        <CardHeader className="text-center space-y-3 py-8">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-accent-text">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="flex justify-center">
            <Badge variant={isCanceled ? "secondary" : "destructive"}>
              {isCanceled ? "Proposta cancelada" : "Proposta expirada"}
            </Badge>
          </div>
          <CardTitle className="font-serif text-2xl sm:text-3xl font-medium">
            {isCanceled
              ? "Esta proposta foi encerrada pelo estúdio"
              : "O prazo de validade desta proposta expirou"}
          </CardTitle>
          <CardDescription className="text-base">
            Entre em contato com{" "}
            <strong className="text-foreground">{studioDisplayName}</strong> para
            solicitar o reenvio ou uma nova data disponível.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center pb-8">
          <Button asChild variant="accent" size="lg">
            <a
              href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(
                `Olá ${studioDisplayName}! Gostaria de atualizar a proposta "${proposal.title}".`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle className="h-4.5 w-4.5" aria-hidden="true" />
              Falar no WhatsApp do estúdio
            </a>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const templateBody = await resolveContractTemplateBody(
    proposal.photographerId,
    proposal.contractTemplateId
  );

  const { resolveActiveGatewayContext } = await import(
    "@/services/gateway-connection.service"
  );
  const gatewayCtx = await resolveActiveGatewayContext(proposal.photographerId).catch(
    () => null
  );
  const asaasConfigured =
    gatewayCtx?.configured ?? Boolean(proposal.photographer.asaasApiKeyEncrypted);
  const activeGatewayProvider = gatewayCtx?.provider ?? "ASAAS";
  const entryPayments =
    proposal.contract?.payments.filter((p) => p.origin === "CONTRACT_ENTRY") ??
    [];
  const pendingIntent =
    entryPayments.find((p) => p.status === "PENDING") ??
    entryPayments[entryPayments.length - 1] ??
    null;

  const installmentPayments = proposal.contract
    ? serializeContractInstallments({
        payments: proposal.contract.payments,
        pixKey: proposal.photographer.pixKey,
        pixKeyType: proposal.photographer.pixKeyType,
        asaasConfigured,
        gatewayProvider: activeGatewayProvider,
      })
    : [];

  const serialized: PublicProposalData = {
    publicToken: proposal.publicToken,
    title: proposal.title,
    eventDate: proposal.eventDate ? proposal.eventDate.toISOString() : null,
    eventLocation: proposal.eventLocation,
    validUntil: proposal.validUntil.toISOString(),
    status: proposal.status,
    totalAmount: Number(proposal.totalAmount),
    includedPhotosCount: proposal.includedPhotosCount,
    extraPhotoUnitPrice: Number(proposal.extraPhotoUnitPrice),
    entryPaymentType: proposal.entryPaymentType,
    entryValueConfig: Number(proposal.entryValueConfig),
    calculatedEntryAmount: Number(proposal.calculatedEntryAmount),
    remainingInstallments: proposal.remainingInstallments,
    allowCreditCard: proposal.allowCreditCard,
    maxCardInstallments: proposal.maxCardInstallments,
    optionalAddons: parseAddonsJson(proposal.optionalAddonsJson),
    selectedAddonIds: parseSelectedAddonIdsJson(proposal.selectedAddonIdsJson),
    templateBody,
    photographer: {
      studioDisplayName,
      logoUrl: proposal.photographer.logoUrl,
      phoneE164: proposal.photographer.phone,
      email: proposal.photographer.email,
      pixKey: proposal.photographer.pixKey,
      pixKeyType: proposal.photographer.pixKeyType,
      asaasConfigured,
    },
    client: {
      name: proposal.client.name,
      email: proposal.client.email ?? "",
      phone: proposal.client.phone,
      cpf: proposal.client.cpf ?? "",
      rg: proposal.client.rg ?? "",
      zipCode: proposal.client.zipCode ?? "",
      address: proposal.client.address ?? "",
      city: proposal.client.city ?? "",
      state: proposal.client.state ?? "",
    },
    contract: proposal.contract
      ? {
          id: proposal.contract.id,
          status: proposal.contract.status,
          totalAmount: Number(proposal.contract.totalAmount),
          paidAmount: Number(proposal.contract.paidAmount),
          signedAt: (
            proposal.contract.signedAt ?? proposal.contract.createdAt
          ).toISOString(),
          signerIp: proposal.contract.signerIp ?? "Não registrado",
          signerUserAgent:
            proposal.contract.signerUserAgent ?? "Não registrado",
          contentHashSha256: proposal.contract.contentHashSha256,
          renderedContent: proposal.contract.renderedContent,
        }
      : null,
    entryPaymentIntent: pendingIntent
      ? {
          id: pendingIntent.id,
          method: pendingIntent.method,
          status: pendingIntent.status,
          baseAmount: Number(
            pendingIntent.baseAmount ?? pendingIntent.grossAmount
          ),
          grossAmount: Number(pendingIntent.grossAmount),
          platformSplitFee: Number(pendingIntent.platformSplitFee),
          gatewayFee: Number(pendingIntent.gatewayFee),
          dueDate: pendingIntent.dueDate.toISOString(),
          gatewayProvider: pendingIntent.gatewayProvider ?? activeGatewayProvider,
          externalPaymentId:
            pendingIntent.externalPaymentId ?? pendingIntent.asaasPaymentId,
          checkoutUrl:
            pendingIntent.checkoutUrl ?? pendingIntent.asaasInvoiceUrl,
          gatewayConfigured: asaasConfigured,
          asaasPaymentId: pendingIntent.asaasPaymentId,
          asaasInvoiceUrl:
            pendingIntent.checkoutUrl ?? pendingIntent.asaasInvoiceUrl,
          pixQrCodeBase64: pendingIntent.pixQrCodeBase64,
          pixCopyPastePayload: pendingIntent.pixCopyPastePayload,
          pixKey: proposal.photographer.pixKey,
          pixKeyType: proposal.photographer.pixKeyType,
          asaasConfigured,
        }
      : null,
    installmentPayments,
  };

  return <PublicProposalFlow proposal={serialized} />;
}

