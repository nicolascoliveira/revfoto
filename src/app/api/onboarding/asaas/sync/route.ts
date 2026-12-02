import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { PaymentServiceError } from "@/lib/payments/errors";
import { syncPhotographerAsaasKycStatus } from "@/services/gateway-connection.service";

export async function POST() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  try {
    const syncResult = await syncPhotographerAsaasKycStatus(
      guard.photographer.photographerId
    );
    return NextResponse.json({ ok: true, ...syncResult });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Falha ao sincronizar análise cadastral no Asaas." },
      { status: 500 }
    );
  }
}
