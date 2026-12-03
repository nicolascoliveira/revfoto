import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import { payoutRequestSchema } from "@/lib/validators";
import {
  getPhotographerFinanceDashboard,
  PaymentServiceError,
  requestPhotographerPayout,
} from "@/services/payment.service";

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  try {
    const snapshot = await getPhotographerFinanceDashboard(photographerId);
    return NextResponse.json({
      availableBalance: snapshot.kpis.availableBalance,
      balanceSource: snapshot.kpis.balanceSource,
      payouts: snapshot.payouts,
    });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Erro ao consultar histórico de saques." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const clientIp = extractClientIp(request);
  const rateLimit = await enforceRateLimits([
    {
      key: `rl:payouts:photographer:${photographerId}`,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    },
    {
      key: `rl:payouts:ip:${clientIp}`,
      limit: 20,
      windowMs: 15 * 60 * 1000,
    },
  ]);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de saque em sequência. Aguarde alguns minutos." },
      { status: 429, headers: buildRateLimitHeaders(rateLimit) }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = payoutRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Informe um valor válido para transferência Pix.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/finance/payouts:tenant_${photographerId}`,
      body: parsed.data,
    },
    async () => {
      try {
        const payout = await requestPhotographerPayout(
          photographerId,
          parsed.data
        );
        return NextResponse.json({ ok: true, payout }, { status: 201 });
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
          { error: "Não foi possível processar a solicitação de saque." },
          { status: 500 }
        );
      }
    }
  );
}
