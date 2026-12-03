import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import { withApiIdempotency } from "@/lib/idempotency";
import { cancelPendingGalleryExtraCharges } from "@/services/payment.service";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes sem contexto Next.js HTTP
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
      publicToken: true,
      accessPin: true,
      status: true,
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
      scope: `POST:/api/g/${galleryToken}/extra-order/reopen`,
      body: {},
    },
    async () => {
      if (gallery.status === "PENDING_EXTRA_PAY") {
        await cancelPendingGalleryExtraCharges(gallery.id);
      }

      const updated = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "Gallery" WHERE id = ${gallery.id} FOR UPDATE`;
        const fresh = await tx.gallery.findUnique({
          where: { id: gallery.id },
          select: { status: true },
        });
        if (!fresh || fresh.status !== "PENDING_EXTRA_PAY") {
          return false;
        }

        await tx.paymentTransaction.updateMany({
          where: {
            origin: "EXTRA_PHOTOS_ORDER",
            status: "PENDING",
            extraPhotoOrder: { galleryId: gallery.id },
          },
          data: { status: "CANCELED" },
        });

        await tx.extraPhotoOrder.updateMany({
          where: {
            galleryId: gallery.id,
            status: "PENDING",
          },
          data: { status: "CANCELED" },
        });

        await tx.gallery.update({
          where: { id: gallery.id },
          data: {
            status: "AWAITING_SELECTION",
          },
        });

        return true;
      });

      if (!updated) {
        return NextResponse.json(
          { error: "Somente seleções aguardando pagamento podem ser reabertas." },
          { status: 409 }
        );
      }

      safeRevalidatePath(`/g/${galleryToken}`);
      safeRevalidatePath(`/galleries/${gallery.id}`);

      return NextResponse.json({ ok: true });
    }
  );
}
