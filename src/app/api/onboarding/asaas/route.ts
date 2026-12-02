import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { AsaasApiError } from "@/lib/asaas";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import {
  asaasOnboardingSchema,
  pixKeyUpdateSchema,
} from "@/lib/validators";
import {
  onboardPhotographerAsaas,
  PaymentServiceError,
  updatePhotographerPixKey,
} from "@/services/payment.service";

function handleOnboardingError(error: unknown) {
  if (
    error instanceof PaymentServiceError ||
    error instanceof IdempotencyValidationError
  ) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status }
    );
  }
  if (error instanceof AsaasApiError) {
    return NextResponse.json(
      { error: error.message, codes: error.codes },
      { status: error.status >= 400 && error.status < 500 ? error.status : 502 }
    );
  }
  return NextResponse.json(
    { error: "Erro interno ao processar o onboarding financeiro." },
    { status: 500 }
  );
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = asaasOnboardingSchema.safeParse(body);
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return NextResponse.json(
      {
        error: "Revise os campos do cadastro financeiro antes de enviar.",
        fieldErrors: flat,
      },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/onboarding/asaas:tenant_${photographerId}`,
      body: parsed.data,
    },
    async () => {
      try {
        const result = await onboardPhotographerAsaas(
          photographerId,
          parsed.data
        );
        return NextResponse.json({ ok: true, onboarding: result });
      } catch (error) {
        return handleOnboardingError(error);
      }
    }
  );
}

export async function PATCH(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = pixKeyUpdateSchema.safeParse(body);
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return NextResponse.json(
      {
        error: "Chave Pix inválida. Verifique o tipo selecionado e o valor.",
        fieldErrors: flat,
      },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `PATCH:/api/onboarding/asaas:tenant_${photographerId}`,
      body: parsed.data,
    },
    async () => {
      try {
        const updated = await updatePhotographerPixKey(
          photographerId,
          parsed.data
        );
        return NextResponse.json({ ok: true, pix: updated });
      } catch (error) {
        return handleOnboardingError(error);
      }
    }
  );
}
