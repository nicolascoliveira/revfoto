import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/auth-session";
import { getAdminOverviewData } from "@/services/admin.service";

export async function GET() {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const overview = await getAdminOverviewData();
  return NextResponse.json(overview);
}

