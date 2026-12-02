import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { runScheduledNotificationSweep } from "@/services/scheduler.service";

function timingSafeEquals(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, "utf8");
  const rightBuf = Buffer.from(right, "utf8");
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuf, rightBuf);
}

function authorizeCronRequest(request: Request): NextResponse | null {
  const expectedSecret = process.env.CRON_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET não configurado no servidor." },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization")?.trim() ?? "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerToken = request.headers.get("x-cron-secret")?.trim() ?? "";
  const candidate = bearerToken || headerToken;

  if (!candidate || !timingSafeEquals(candidate, expectedSecret)) {
    return NextResponse.json(
      { error: "Credencial de agendamento cron inválida ou ausente." },
      { status: 401 }
    );
  }

  return null;
}

async function handleCron(request: Request) {
  const authError = authorizeCronRequest(request);
  if (authError) return authError;

  const report = await runScheduledNotificationSweep();
  return NextResponse.json({
    ok: true,
    ...report,
  });
}

export async function POST(request: Request) {
  return handleCron(request);
}

export async function GET(request: Request) {
  return handleCron(request);
}
