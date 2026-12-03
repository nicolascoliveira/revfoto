import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractRequestClientMeta } from "@/lib/request-meta";
import {
  buildTotpOtpAuthUri,
  generateTotpSecret,
  verifyAndConsumeTotpCode,
} from "@/lib/totp";
import { adminTwoFactorConfirmSchema } from "@/lib/validators";
import { recordAdminAuditLog } from "@/services/admin.service";

const ADMIN_2FA_WINDOW_MS = 15 * 60 * 1000;

const ADMIN_2FA_SETUP_PURPOSE = "ADMIN_2FA_SETUP";
const ADMIN_2FA_SETUP_TTL_MS = 10 * 60 * 1000;

interface AdminTwoFactorSetupPayload {
  purpose: string;
  adminId: string;
  secret: string;
  exp: number;
}

function createAdmin2faSetupToken(adminId: string, secret: string): string {
  const payload: AdminTwoFactorSetupPayload = {
    purpose: ADMIN_2FA_SETUP_PURPOSE,
    adminId,
    secret,
    exp: Date.now() + ADMIN_2FA_SETUP_TTL_MS,
  };
  return encryptSecret(JSON.stringify(payload));
}

function verifyAdmin2faSetupToken(
  token: string,
  expectedAdminId: string
): { ok: true; secret: string } | { ok: false; error: string } {
  try {
    const raw = decryptSecret(token);
    const parsed = JSON.parse(raw) as Partial<AdminTwoFactorSetupPayload>;
    if (
      parsed.purpose !== ADMIN_2FA_SETUP_PURPOSE ||
      typeof parsed.adminId !== "string" ||
      parsed.adminId !== expectedAdminId ||
      typeof parsed.secret !== "string" ||
      parsed.secret.trim().length < 16 ||
      typeof parsed.exp !== "number"
    ) {
      return { ok: false, error: "Token de configuração 2FA inválido." };
    }
    if (Date.now() > parsed.exp) {
      return {
        ok: false,
        error: "O QR Code 2FA expirou. Gere uma nova configuração para continuar.",
      };
    }
    return { ok: true, secret: parsed.secret };
  } catch {
    return {
      ok: false,
      error: "Token de configuração 2FA inválido ou adulterado.",
    };
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireAdminApiSession();
    if (!guard.ok) return guard.response;

    const body = await request.json().catch(() => ({}));
    const action = typeof body?.action === "string" ? body.action : "setup";
    const meta = extractRequestClientMeta(request);

    if (action === "setup") {
      const admin = await db.platformAdmin.findUnique({
        where: { id: guard.admin.adminId },
        select: {
          id: true,
          email: true,
          twoFactorEnabled: true,
        },
      });

      if (!admin) {
        return NextResponse.json(
          { error: "Administrador não encontrado." },
          { status: 404 }
        );
      }

      if (admin.twoFactorEnabled) {
        return NextResponse.json(
          {
            error:
              "O 2FA já está ativado nesta conta. Desative-o com o código atual antes de gerar uma nova chave.",
          },
          { status: 409 }
        );
      }

      const secret = generateTotpSecret();
      const setupToken = createAdmin2faSetupToken(admin.id, secret);
      const otpauthUri = buildTotpOtpAuthUri({
        secret,
        email: admin.email,
        issuer: "Enquadra Admin",
      });
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
        width: 240,
        margin: 2,
        color: { dark: "#111114", light: "#FAFAFA" },
      });

      return NextResponse.json({
        setupToken,
        secret,
        otpauthUri,
        qrDataUrl,
      });
    }

    if (action === "confirm") {
      const rateLimit = await enforceRateLimits([
        {
          key: `rl:2fa:admin:${guard.admin.adminId}`,
          limit: 5,
          windowMs: ADMIN_2FA_WINDOW_MS,
        },
        {
          key: `rl:2fa:admin:ip:${meta.ipAddress}`,
          limit: 15,
          windowMs: ADMIN_2FA_WINDOW_MS,
        },
      ]);
      if (!rateLimit.allowed) {
        return NextResponse.json(
          { error: "Muitas tentativas de verificação 2FA. Aguarde alguns minutos." },
          { status: 429, headers: buildRateLimitHeaders(rateLimit) }
        );
      }

      if (
        body &&
        typeof body === "object" &&
        "secret" in body &&
        (body as Record<string, unknown>).secret !== undefined
      ) {
        return NextResponse.json(
          {
            error:
              "Segredo TOTP não pode ser definido pelo cliente. Utilize o token assinado pelo servidor.",
          },
          { status: 400 }
        );
      }

      const parsed = adminTwoFactorConfirmSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error:
              parsed.error.errors[0]?.message ||
              "Informe o código de 6 dígitos do aplicativo autenticador.",
          },
          { status: 400 }
        );
      }

      if (guard.admin.twoFactorEnabled) {
        return NextResponse.json(
          {
            error:
              "O 2FA já está ativado nesta conta. Desative-o antes de reconfigurar.",
          },
          { status: 409 }
        );
      }

      const tokenCheck = verifyAdmin2faSetupToken(
        parsed.data.setupToken,
        guard.admin.adminId
      );
      if (!tokenCheck.ok) {
        return NextResponse.json({ error: tokenCheck.error }, { status: 400 });
      }

      if (
        !(await verifyAndConsumeTotpCode({
          scope: `admin:${guard.admin.adminId}`,
          secret: tokenCheck.secret,
          code: parsed.data.code,
        }))
      ) {
        return NextResponse.json(
          {
            error:
              "Código 2FA inválido ou fora da janela de 30s. Confira a chave no aplicativo e tente novamente.",
          },
          { status: 400 }
        );
      }

      const updated = await db.platformAdmin.updateMany({
        where: {
          id: guard.admin.adminId,
          twoFactorEnabled: false,
        },
        data: {
          twoFactorEnabled: true,
          twoFactorSecretEncrypted: encryptSecret(tokenCheck.secret),
          sessionVersion: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        return NextResponse.json(
          {
            error:
              "O 2FA já está ativado nesta conta ou o administrador não foi encontrado.",
          },
          { status: 409 }
        );
      }

      await recordAdminAuditLog({
        adminId: guard.admin.adminId,
        adminEmail: guard.admin.email,
        action: "ADMIN_2FA_ENABLED",
        targetType: "PLATFORM_ADMIN",
        targetId: guard.admin.adminId,
        summary: "Autenticação em duas etapas (2FA TOTP) ativada na conta.",
        ...meta,
      });

      return NextResponse.json({ ok: true, twoFactorEnabled: true });
    }

    return NextResponse.json({ error: "Ação 2FA inválida." }, { status: 400 });
  } catch (err) {
    console.error("[admin/security/2fa] Erro em POST:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar autenticação 2FA." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const guard = await requireAdminApiSession();
    if (!guard.ok) return guard.response;

    const meta = extractRequestClientMeta(request);
    const rateLimit = await enforceRateLimits([
      {
        key: `rl:2fa:admin:${guard.admin.adminId}`,
        limit: 5,
        windowMs: ADMIN_2FA_WINDOW_MS,
      },
      {
        key: `rl:2fa:admin:ip:${meta.ipAddress}`,
        limit: 15,
        windowMs: ADMIN_2FA_WINDOW_MS,
      },
    ]);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas de verificação 2FA. Aguarde alguns minutos." },
        { status: 429, headers: buildRateLimitHeaders(rateLimit) }
      );
    }

    const body = await request.json().catch(() => ({}));
    const code = typeof body?.code === "string" ? body.code : "";

    const admin = await db.platformAdmin.findUnique({
      where: { id: guard.admin.adminId },
      select: {
        id: true,
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: true,
      },
    });

    if (!admin) {
      return NextResponse.json(
        { error: "Administrador não encontrado." },
        { status: 404 }
      );
    }

    if (admin.twoFactorEnabled && admin.twoFactorSecretEncrypted) {
      const secret = decryptSecret(admin.twoFactorSecretEncrypted);
      if (
        !(await verifyAndConsumeTotpCode({
          scope: `admin:${admin.id}`,
          secret,
          code,
        }))
      ) {
        return NextResponse.json(
          {
            error:
              "Para desativar o 2FA, confirme o código atual de 6 dígitos do aplicativo autenticador.",
          },
          { status: 400 }
        );
      }
    }

    await db.platformAdmin.update({
      where: { id: admin.id },
      data: {
        twoFactorEnabled: false,
        twoFactorSecretEncrypted: null,
        sessionVersion: { increment: 1 },
      },
    });

    await recordAdminAuditLog({
      adminId: guard.admin.adminId,
      adminEmail: guard.admin.email,
      action: "ADMIN_2FA_DISABLED",
      targetType: "PLATFORM_ADMIN",
      targetId: guard.admin.adminId,
      summary: "Autenticação em duas etapas (2FA TOTP) desativada na conta.",
      ...meta,
    });

    return NextResponse.json({ ok: true, twoFactorEnabled: false });
  } catch (err) {
    console.error("[admin/security/2fa] Erro em DELETE:", err);
    return NextResponse.json(
      { error: "Erro interno ao desativar autenticação 2FA." },
      { status: 500 }
    );
  }
}

