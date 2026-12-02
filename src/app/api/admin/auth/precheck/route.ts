import crypto from "node:crypto";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import { adminLoginSchema } from "@/lib/validators";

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

