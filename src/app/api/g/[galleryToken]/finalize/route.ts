import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import { isGallerySelectionExpired } from "@/lib/gallery-constants";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import {
  advanceGalleryAfterSelectionOrPayment,
  recomputeGallerySelectionTotals,
} from "@/services/gallery.service";
import {
  dispatchStudioNotifications,
  notifyExtraPhotosOrderCreated,
} from "@/services/notification.service";
import {
  cancelPendingGalleryExtraCharges,
  issueExtraOrderCharge,
  PaymentServiceError,
} from "@/services/payment.service";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes sem contexto Next.js
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
) {
  const { galleryToken } = await context.params;

  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    select: {
      id: true,
      title: true,
      publicToken: true,
      accessPin: true,
      status: true,
      photographerId: true,
      client: {
        select: { name: true },
      },
      photographer: {
        select: {
          name: true,
          phone: true,
          email: true,
          pixKey: true,
          pixKeyType: true,
          asaasApiKeyEncrypted: true,
        },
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
      { error: "PIN obrigatório antes de finalizar a seleção." },
      { status: 403 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/g/${galleryToken}/finalize`,
      body: {},
    },
    async () => {
      try {
        await cancelPendingGalleryExtraCharges(gallery.id);

        const result = await db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT id FROM "Gallery" WHERE id = ${gallery.id} FOR UPDATE`;
          const fresh = await tx.gallery.findUnique({
            where: { id: gallery.id },
            select: { status: true, selectionDeadline: true },
          });

          if (!fresh || fresh.status !== "AWAITING_SELECTION") {
            return { kind: "CONFLICT" as const };
          }

          if (isGallerySelectionExpired(fresh.selectionDeadline)) {
            return { kind: "DEADLINE_EXPIRED" as const };
          }

          const { summary, selectedPhotos, extraIds } =
            await recomputeGallerySelectionTotals(tx, gallery.id);

          if (selectedPhotos.length === 0) {
            return { kind: "EMPTY" as const };
          }

          if (summary.extraCount === 0) {
            const advanced = await advanceGalleryAfterSelectionOrPayment(tx, {
              galleryId: gallery.id,
              triggerEvent: "GALLERY_SELECTION_COMPLETED",
              dedupKeyPrefix: `gallery_finalize:${gallery.id}`,
            });

            return {
              kind: "COMPLETED_INCLUDED" as const,
              summary,
              ...advanced,
            };
          }

          await tx.extraPhotoOrder.updateMany({
            where: {
              galleryId: gallery.id,
              status: "PENDING",
            },
            data: { status: "CANCELED" },
          });

          await tx.paymentTransaction.updateMany({
            where: {
              photographerId: gallery.photographerId,
              origin: "EXTRA_PHOTOS_ORDER",
              status: "PENDING",
              extraPhotoOrder: { galleryId: gallery.id },
            },
            data: { status: "CANCELED" },
          });

          const order = await tx.extraPhotoOrder.create({
            data: {
              galleryId: gallery.id,
              extraPhotosCount: summary.extraCount,
              unitPriceApplied: summary.appliedUnitPrice.toFixed(2),
              totalAmount: summary.extraTotalAmount.toFixed(2),
              status: "PENDING",
              photoIdsJson: JSON.stringify(extraIds),
            },
          });

          await tx.gallery.update({
            where: { id: gallery.id },
            data: {
              status: "PENDING_EXTRA_PAY",
              selectionSubmittedAt: new Date(),
            },
          });

          return {
            kind: "ORDER_CREATED" as const,
            summary,
            orderId: order.id,
          };
        });

        if (result.kind === "DEADLINE_EXPIRED") {
          return NextResponse.json(
            {
              error:
                "O prazo limite para seleção desta galeria encerrou. Solicite ao estúdio a prorrogação da data para concluir.",
            },
            { status: 409 }
          );
        }

        if (result.kind === "CONFLICT") {
          return NextResponse.json(
            {
              error:
                "Esta galeria já teve a seleção enviada ou não está aberta para finalização.",
            },
            { status: 409 }
          );
        }

        if (result.kind === "EMPTY") {
          return NextResponse.json(
            { error: "Selecione pelo menos 1 foto antes de finalizar." },
            { status: 400 }
          );
        }

        if (result.kind === "ORDER_CREATED") {
          const issued = await issueExtraOrderCharge({
            extraOrderId: result.orderId,
            method: "PIX",
          });

          await notifyExtraPhotosOrderCreated({
            photographerId: gallery.photographerId,
            photographerName: gallery.photographer.name,
            photographerPhone: gallery.photographer.phone,
            photographerEmail: gallery.photographer.email,
            galleryId: gallery.id,
            galleryTitle: gallery.title,
            clientName: gallery.client.name,
            orderId: issued.order.id,
            extraPhotosCount: issued.order.extraPhotosCount,
            totalAmount: Number(issued.transaction.grossAmount),
          }).catch(() => undefined);

          safeRevalidatePath(`/g/${galleryToken}`);
          safeRevalidatePath(`/galleries/${gallery.id}`);
          safeRevalidatePath("/galleries");
          safeRevalidatePath("/finance");

          const effectiveCheckoutUrl =
            issued.transaction.checkoutUrl ?? issued.transaction.asaasInvoiceUrl;
          return NextResponse.json({
            kind: "PAYMENT_REQUIRED" as const,
            summary: result.summary,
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
              sandboxAllowed: process.env.NODE_ENV !== "production",
              createdAt: issued.order.createdAt.toISOString(),
              paidAt: null,
            },
          });
        }

        await dispatchStudioNotifications(result.notificationJobs);

        safeRevalidatePath(`/g/${galleryToken}`);
        safeRevalidatePath(`/galleries/${gallery.id}`);
        safeRevalidatePath("/galleries");
        safeRevalidatePath("/finance");

        return NextResponse.json({
          kind: result.kind,
          summary: result.summary,
          status: result.status,
          contractSettled: result.contractSettled,
          blockingReason: result.blockingReason,
          unlockedCount: result.unlockedCount,
        });
      } catch (error) {
        if (
          error instanceof PaymentServiceError ||
          error instanceof IdempotencyValidationError
        ) {
          return NextResponse.json(
            { error: error.message },
            { status: error.status }
          );
        }
        return NextResponse.json(
          { error: "Não foi possível finalizar a seleção da galeria." },
          { status: 500 }
        );
      }
    }
  );
}
