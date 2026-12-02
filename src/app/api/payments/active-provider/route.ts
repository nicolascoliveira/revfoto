import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import { PaymentServiceError } from "@/lib/payments/errors";
import { switchActiveProviderSchema } from "@/lib/validators";
import {
  getPhotographerGatewayOverview,
  switchActivePaymentProvider,
} from "@/services/gateway-connection.service";

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = switchActiveProviderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Informe um provedor válido (ASAAS ou MERCADOPAGO)." },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/payments/active-provider:tenant_${photographerId}`,
      body: parsed.data,
    },
    async () => {
      try {
        const result = await switchActivePaymentProvider(
          photographerId,
          parsed.data.provider
        );
        const overview = await getPhotographerGatewayOverview(photographerId);
        return NextResponse.json({
          ok: true,
          ...result,
          overview,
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
          { error: "Não foi possível alternar o provedor de pagamento." },
          { status: 500 }
        );
      }
    }
  );
}
