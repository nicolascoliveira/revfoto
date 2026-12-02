import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  getPhotographerFinanceDashboard,
  PaymentServiceError,
} from "@/services/payment.service";

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  try {
    const snapshot = await getPhotographerFinanceDashboard(photographerId);
    return NextResponse.json(snapshot);
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Não foi possível carregar o extrato financeiro." },
      { status: 500 }
    );
  }
}

