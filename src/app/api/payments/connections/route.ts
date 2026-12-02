import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  getPhotographerGatewayOverview,
} from "@/services/gateway-connection.service";
import { PaymentServiceError } from "@/lib/payments/errors";

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  try {
    const overview = await getPhotographerGatewayOverview(
      guard.photographer.photographerId
    );
    return NextResponse.json({ ok: true, overview });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Não foi possível carregar as configurações de recebimento." },
      { status: 500 }
    );
  }
}
