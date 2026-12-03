import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { AsaasApiError } from "@/lib/asaas";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import { MercadoPagoApiError } from "@/lib/mercadopago";
import { extraOrderPaymentSchema } from "@/lib/validators";
import {
  advanceGalleryAfterSelectionOrPayment,
  parseExtraOrderPhotoIds,
} from "@/services/gallery.service";
import { resolveActiveGatewayContext } from "@/services/gateway-connection.service";
import { dispatchStudioNotifications } from "@/services/notification.service";
import {
  issueExtraOrderCharge,
  PaymentServiceError,
} from "@/services/payment.service";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes sem contexto Next.js HTTP
  }
}

function isSandboxPaymentConfirmationAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
) {
  const { galleryToken } = await context.params;

  const body = await request.json().catch(() => null);
  const parsed = extraOrderPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Escolha PIX, Cartão ou Boleto para pagar as fotos extras." },
      { status: 400 }
    );
  }

  if (
    parsed.data.action === "confirm_sandbox" &&
    !isSandboxPaymentConfirmationAllowed()
  ) {
    return NextResponse.json(
      {
        error:
          "Confirmação instantânea de sandbox desabilitada em ambiente de produção.",
      },
      { status: 403 }
    );
  }

  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    include: {
      photographer: {
        select: {
          id: true,
          pixKey: true,
          pixKeyType: true,
          asaasApiKeyEncrypted: true,
        },
      },
      extraPhotoOrders: {
        where: { status: "PENDING" },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: { paymentTransaction: true },
      },
    },
  });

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
    return NextResponse.json(
      { error: "PIN obrigatório." },
      { status: 403 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/g/${galleryToken}/extra-order/pay`,
      body: parsed.data,
    },
    async () => {
      const pendingOrder = gallery.extraPhotoOrders[0];
      if (!pendingOrder) {
        return NextResponse.json(
          { error: "Nenhum pedido de fotos extras pendente encontrado." },
          { status: 404 }
        );
      }

      const gatewayCtx = await resolveActiveGatewayContext(
        gallery.photographerId
      ).catch(() => null);
      const gatewayConfigured =
        gatewayCtx?.configured ?? Boolean(gallery.photographer.asaasApiKeyEncrypted);

      if (parsed.data.action === "create_intent") {
        try {
          const issued = await issueExtraOrderCharge({
            extraOrderId: pendingOrder.id,
            method: parsed.data.method,
          });

          const effectiveCheckoutUrl =
            issued.transaction.checkoutUrl ?? issued.transaction.asaasInvoiceUrl;
          return NextResponse.json({
            ok: true,
            order: {
              id: issued.order.id,
              extraPhotosCount: issued.order.extraPhotosCount,
              unitPriceApplied: Number(issued.order.unitPriceApplied),
              baseAmount: Number(
                issued.transaction.baseAmount ?? issued.order.totalAmount
              ),
              totalAmount: Number(issued.transaction.grossAmount),
              grossAmount: Number(issued.transaction.grossAmount),
              gatewayFee: Number(issued.transaction.gatewayFee),
              platformSplitFee: Number(issued.transaction.platformSplitFee),
              status: issued.order.status,
              method: issued.transaction.method,
              gatewayProvider: issued.gatewayProvider,
              externalPaymentId:
                issued.transaction.externalPaymentId ??
                issued.transaction.asaasPaymentId,
              checkoutUrl: effectiveCheckoutUrl,
              gatewayConfigured: issued.gatewayConfigured,
              asaasPaymentId: issued.transaction.asaasPaymentId,
              asaasInvoiceUrl: effectiveCheckoutUrl,
              pixQrCodeBase64: issued.transaction.pixQrCodeBase64,
              pixCopyPastePayload: issued.transaction.pixCopyPastePayload,
              pixKey: gallery.photographer.pixKey,
              pixKeyType: gallery.photographer.pixKeyType,
              asaasConfigured: issued.asaasConfigured,
              sandboxAllowed: isSandboxPaymentConfirmationAllowed(),
              createdAt: issued.order.createdAt.toISOString(),
              paidAt: null,
            },
          });
        } catch (error) {
          if (
            error instanceof PaymentServiceError ||
            error instanceof IdempotencyValidationError ||
            error instanceof AsaasApiError ||
            error instanceof MercadoPagoApiError
          ) {
            return NextResponse.json(
              { error: error.message },
              {
                status:
                  error.status >= 400 && error.status < 500 ? error.status : 502,
              }
            );
          }
          return NextResponse.json(
            { error: "Erro ao gerar cobrança das fotos extras." },
            { status: 500 }
          );
        }
      }

      if (parsed.data.action !== "confirm_sandbox" || !isSandboxPaymentConfirmationAllowed()) {
        return NextResponse.json(
          { error: "Ação de pagamento não permitida neste ambiente." },
          { status: 403 }
        );
      }

      // Confirmação sandbox exclusiva de ambientes dev/test quando nenhum gateway está conectado
      if (gatewayConfigured) {
        return NextResponse.json(
          {
            error:
              "Estúdio conectado ao gateway de pagamento real: aguarde a confirmação do webhook.",
          },
          { status: 400 }
        );
      }

      const now = new Date();
      const txResult = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "ExtraPhotoOrder" WHERE id = ${pendingOrder.id} FOR UPDATE`;
        const freshOrder = await tx.extraPhotoOrder.findUnique({
          where: { id: pendingOrder.id },
          select: { id: true, status: true, photoIdsJson: true },
        });

        if (!freshOrder || freshOrder.status === "RECEIVED") {
          return { alreadySettled: true as const };
        }

        if (freshOrder.status !== "PENDING") {
          return { invalidStatus: true as const };
        }

        await tx.extraPhotoOrder.update({
          where: { id: pendingOrder.id },
          data: {
            status: "RECEIVED",
            paidAt: now,
          },
        });

        if (pendingOrder.paymentTransaction) {
          await tx.paymentTransaction.update({
            where: { id: pendingOrder.paymentTransaction.id },
            data: {
              method: parsed.data.method,
              status: "RECEIVED",
              paidAt: now,
            },
          });
        }

        const advanced = await advanceGalleryAfterSelectionOrPayment(tx, {
          galleryId: gallery.id,
          triggerEvent: "EXTRA_PHOTOS_PAID",
          dedupKeyPrefix: `extra_order:${pendingOrder.id}`,
          paidExtraPhotoIds: parseExtraOrderPhotoIds(freshOrder.photoIdsJson),
        });

        return {
          alreadySettled: false as const,
          advanced,
        };
      });

      if ("invalidStatus" in txResult && txResult.invalidStatus) {
        return NextResponse.json(
          { error: "Este pedido de fotos extras não está mais pendente." },
          { status: 409 }
        );
      }

      if (txResult.alreadySettled) {
        return NextResponse.json({
          ok: true,
          paid: true,
          idempotent: true,
        });
      }

      await dispatchStudioNotifications(txResult.advanced.notificationJobs);

      safeRevalidatePath(`/g/${galleryToken}`);
      safeRevalidatePath(`/galleries/${gallery.id}`);
      safeRevalidatePath("/galleries");
      safeRevalidatePath("/finance");

      return NextResponse.json({
        ok: true,
        paid: true,
        status: txResult.advanced.status,
        contractSettled: txResult.advanced.contractSettled,
        blockingReason: txResult.advanced.blockingReason,
        unlockedCount: txResult.advanced.unlockedCount,
      });
    }
  );
}
