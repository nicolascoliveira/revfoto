import { NextResponse } from "next/server";
import { z } from "zod";
import { AsaasApiError } from "@/lib/asaas";
import { MercadoPagoApiError } from "@/lib/mercadopago";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import {
  issueContractInstallmentCharge,
  PaymentServiceError,
} from "@/services/payment.service";

const installmentIntentSchema = z.object({
  method: z.enum(["PIX", "CREDIT_CARD", "BOLETO"]),
});

export async function POST(
  request: Request,
  context: {
    params: Promise<{ proposalToken: string; transactionId: string }>;
  }
) {
  const { proposalToken, transactionId } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Formato de requisição inválido." },
      { status: 400 }
    );
  }

  const parsed = installmentIntentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Selecione PIX, Cartão ou Boleto para pagar esta parcela." },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/proposals/${proposalToken}/installments/${transactionId}/payment-intent`,
      body: parsed.data,
    },
    async () => {
      try {
        const installment = await issueContractInstallmentCharge({
          proposalToken,
          transactionId,
          method: parsed.data.method,
        });

        return NextResponse.json({ installment });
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
          { error: "Não foi possível emitir a cobrança da parcela." },
          { status: 500 }
        );
      }
    }
  );
}
