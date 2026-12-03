import crypto from "node:crypto";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp, extractRequestClientMeta } from "@/lib/request-meta";
import { adminLoginSchema } from "@/lib/validators";
import { recordAdminAuditLog } from "@/services/admin.service";

const PRECHECK_WINDOW_MS = 15 * 60 * 1000;
let cachedDummyHash: string | null = null;

async function getDummyBcryptHash(): Promise<string> {
  if (!cachedDummyHash) {
    cachedDummyHash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 12);
  }
  return cachedDummyHash;
}

/**
 * Valida credenciais administrativas antes do signIn final para informar
 * com segurança se a conta exige o código TOTP de 6 dígitos (etapa 2 do login).
 */
export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    const ipLimit = await enforceRateLimits([
      {
        key: `rl:admin-precheck:ip:${clientIp}`,
        limit: 10,
        windowMs: PRECHECK_WINDOW_MS,
      },
    ]);

    if (!ipLimit.allowed) {
      const meta = extractRequestClientMeta(request);
      await recordAdminAuditLog({
        adminId: null,
        adminEmail: "desconhecido@precheck",
        action: "ADMIN_LOGIN_PRECHECK_BLOCKED",
        targetType: "PLATFORM_ADMIN",
        summary: `Precheck admin bloqueado por limite de IP (${clientIp}).`,
        ...meta,
      }).catch(() => undefined);

      return NextResponse.json(
        {
          error:
            "Muitas tentativas de acesso administrativo. Aguarde alguns minutos e tente novamente.",
        },
        {
          status: 429,
          headers: buildRateLimitHeaders(ipLimit),
        }
      );
    }

    const body = await request.json().catch(() => ({}));
    const parsed = adminLoginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Informe um e-mail e senha administrativos válidos." },
        { status: 400 }
      );
    }

    const emailNormalized = parsed.data.email.toLowerCase();
    const emailLimit = await enforceRateLimits([
      {
        key: `rl:admin-precheck:email:${emailNormalized}`,
        limit: 8,
        windowMs: PRECHECK_WINDOW_MS,
      },
    ]);

    if (!emailLimit.allowed) {
      const meta = extractRequestClientMeta(request);
      await recordAdminAuditLog({
        adminId: null,
        adminEmail: emailNormalized,
        action: "ADMIN_LOGIN_PRECHECK_BLOCKED",
        targetType: "PLATFORM_ADMIN",
        summary: `Precheck admin bloqueado por limite de tentativas para ${emailNormalized}.`,
        ...meta,
      }).catch(() => undefined);

      return NextResponse.json(
        {
          error:
            "Muitas tentativas para esta conta administrativa. Aguarde alguns minutos e tente novamente.",
        },
        {
          status: 429,
          headers: buildRateLimitHeaders(emailLimit),
        }
      );
    }

    const admin = await db.platformAdmin.findUnique({
      where: { email: emailNormalized },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
        twoFactorEnabled: true,
      },
    });

    if (!admin) {
      await bcrypt.compare(parsed.data.password, await getDummyBcryptHash());
      return NextResponse.json(
        { error: "Credenciais de Super Admin inválidas." },
        { status: 401 }
      );
    }

    const matches = await bcrypt.compare(
      parsed.data.password,
      admin.passwordHash
    );
    if (!matches) {
      const meta = extractRequestClientMeta(request);
      await recordAdminAuditLog({
        adminId: admin.id,
        adminEmail: emailNormalized,
        action: "ADMIN_LOGIN_PRECHECK_FAILED",
        targetType: "PLATFORM_ADMIN",
        targetId: admin.id,
        summary: `Senha incorreta informada no precheck administrativo para ${emailNormalized}.`,
        ...meta,
      }).catch(() => undefined);

      return NextResponse.json(
        { error: "Credenciais de Super Admin inválidas." },
        { status: 401 }
      );
    }

    if (!admin.isActive) {
      return NextResponse.json(
        { error: "Esta conta de Super Admin está desativada." },
        { status: 403 }
      );
    }

    return NextResponse.json({
      ok: true,
      requiresTwoFactor: admin.twoFactorEnabled,
    });
  } catch (error) {
    console.error("Erro no precheck admin:", error);
    return NextResponse.json(
      { error: "Erro interno ao verificar credenciais administrativas." },
      { status: 500 }
    );
  }
}

