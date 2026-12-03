import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import { buildRateLimitHeaders, enforceRateLimits } from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import { resolveActiveGatewayContext } from "@/services/gateway-connection.service";
import { processMercadoPagoWebhookEvent } from "@/services/payment.service";

async function loadGalleryExtraOrderStatus(galleryToken: string) {
  return db.gallery.findUnique({
    where: { publicToken: galleryToken },
    select: {
      id: true,
      photographerId: true,
      publicToken: true,
      accessPin: true,
      status: true,
      mode: true,
      deliveredAt: true,
      photographer: {
        select: {
          pixKey: true,
          pixKeyType: true,
          asaasApiKeyEncrypted: true,
          activePaymentProvider: true,
        },
      },
      extraPhotoOrders: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          paymentTransaction: true,
        },
      },
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
) {
  const { galleryToken } = await context.params;
  const ip = extractClientIp(request);
  const rl = await enforceRateLimits([
    {
      key: `rl:gallery-extra-status:${galleryToken}:${ip}`,
      limit: 30,
      windowMs: 60 * 1000,
    },
  ]);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas consultas de status em sequência. Aguarde instantes." },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  let gallery = await loadGalleryExtraOrderStatus(galleryToken);

  if (!gallery) {
    return NextResponse.json(
      { error: "Galeria não encontrada." },
      { status: 404 }
    );
  }

  const authorized = await isCurrentRequestPinAuthorized({
    galleryId: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
  });

  if (!authorized) {
    return NextResponse.json({ error: "PIN obrigatório." }, { status: 403 });
  }

  const gatewayCtx = await resolveActiveGatewayContext(gallery.photographerId).catch(
    () => null
  );
  const gatewayConfigured =
    gatewayCtx?.configured ?? Boolean(gallery.photographer.asaasApiKeyEncrypted);
  const activeProvider =
    gatewayCtx?.provider ?? gallery.photographer.activePaymentProvider ?? "ASAAS";
  let latestOrder = gallery.extraPhotoOrders[0] ?? null;
  let tx = latestOrder?.paymentTransaction ?? null;

  if (
    !process.env.VITEST &&
    latestOrder?.status === "PENDING" &&
    tx?.status === "PENDING" &&
    (tx.gatewayProvider ?? activeProvider) === "MERCADOPAGO" &&
    tx.externalPaymentId
  ) {
    const syncCooldown = await enforceRateLimits([
      {
        key: `rl:mp-poll-sync:${tx.externalPaymentId}`,
        limit: 1,
        windowMs: 12 * 1000,
      },
    ]);
    if (syncCooldown.allowed) {
      const syncResult = await processMercadoPagoWebhookEvent({
        type: "payment",
        data: { id: tx.externalPaymentId },
      }).catch(() => null);

      if (syncResult && !syncResult.ignored) {
        const refreshed = await loadGalleryExtraOrderStatus(galleryToken);
        if (refreshed) {
          gallery = refreshed;
          latestOrder = refreshed.extraPhotoOrders[0] ?? null;
          tx = latestOrder?.paymentTransaction ?? null;
        }
      }
    }
  }

  const effectiveCheckoutUrl = tx?.checkoutUrl ?? tx?.asaasInvoiceUrl ?? null;

  return NextResponse.json({
    galleryStatus: gallery.status,
    deliveredAt: gallery.deliveredAt ? gallery.deliveredAt.toISOString() : null,
    order: latestOrder
      ? {
          id: latestOrder.id,
          extraPhotosCount: latestOrder.extraPhotosCount,
          unitPriceApplied: Number(latestOrder.unitPriceApplied),
          baseAmount: Number(tx?.baseAmount ?? latestOrder.totalAmount),
          totalAmount: Number(tx?.grossAmount ?? latestOrder.totalAmount),
          grossAmount: Number(tx?.grossAmount ?? latestOrder.totalAmount),
          gatewayFee: Number(tx?.gatewayFee ?? 0),
          platformSplitFee: Number(tx?.platformSplitFee ?? 0),
          status: latestOrder.status,
          method: tx?.method ?? "PIX",
          gatewayProvider:
            tx?.gatewayProvider ??
            gatewayCtx?.provider ??
            gallery.photographer.activePaymentProvider ??
            "ASAAS",
          externalPaymentId: tx?.externalPaymentId ?? tx?.asaasPaymentId ?? null,
          checkoutUrl: effectiveCheckoutUrl,
          gatewayConfigured,
          asaasPaymentId: tx?.asaasPaymentId ?? null,
          asaasInvoiceUrl: effectiveCheckoutUrl,
          pixQrCodeBase64: tx?.pixQrCodeBase64 ?? null,
          pixCopyPastePayload: tx?.pixCopyPastePayload ?? null,
          pixKey: gallery.photographer.pixKey,
          pixKeyType: gallery.photographer.pixKeyType,
          asaasConfigured: gatewayConfigured,
          sandboxAllowed: process.env.NODE_ENV !== "production",
          createdAt: latestOrder.createdAt.toISOString(),
          paidAt: latestOrder.paidAt ? latestOrder.paidAt.toISOString() : null,
        }
      : null,
  });
}

