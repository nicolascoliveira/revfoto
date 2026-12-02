import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import { PaymentServiceError } from "@/lib/payments/errors";
import {
  disconnectMercadoPagoAccount,
  getPhotographerGatewayOverview,
} from "@/services/gateway-connection.service";

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => ({}));

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/payments/mercadopago/disconnect:tenant_${photographerId}`,
      body,
    },
    async () => {
      try {
        const result = await disconnectMercadoPagoAccount(photographerId);
        const overview = await getPhotographerGatewayOverview(photographerId);
        return NextResponse.json({ ok: true, ...result, overview });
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
          { error: "Não foi possível desconectar sua conta Mercado Pago." },
          { status: 500 }
        );
      }
    }
  );
}
