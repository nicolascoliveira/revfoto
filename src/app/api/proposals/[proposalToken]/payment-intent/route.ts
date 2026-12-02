import { NextResponse } from "next/server";
import { z } from "zod";
import { AsaasApiError } from "@/lib/asaas";
import { MercadoPagoApiError } from "@/lib/mercadopago";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import {
  createContractEntryCharge,
  PaymentServiceError,
} from "@/services/payment.service";

const paymentIntentSchema = z.object({
  method: z.enum(["PIX", "CREDIT_CARD", "BOLETO"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ proposalToken: string }> }
) {
  const { proposalToken } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Formato de requisição inválido." },
      { status: 400 }
    );
  }

  const parsed = paymentIntentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Selecione PIX, Cartão ou Boleto como meio de pagamento da entrada." },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/proposals/${proposalToken}/payment-intent`,
      body: parsed.data,
    },
    async () => {
      try {
        const paymentIntent = await createContractEntryCharge({
          proposalToken,
          method: parsed.data.method,
        });

        return NextResponse.json({ paymentIntent });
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
        if (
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
          { error: "Não foi possível emitir a cobrança da entrada." },
          { status: 500 }
        );
      }
    }
  );
}
