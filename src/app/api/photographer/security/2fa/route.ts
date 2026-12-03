import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db, withServiceDb } from "@/lib/db";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import {
  buildTotpOtpAuthUri,
  generateTotpSecret,
  verifyAndConsumeTotpCode,
} from "@/lib/totp";

const STUDIO_2FA_WINDOW_MS = 15 * 60 * 1000;

const STUDIO_2FA_SETUP_PURPOSE = "PHOTOGRAPHER_2FA_SETUP";
const STUDIO_2FA_SETUP_TTL_MS = 10 * 60 * 1000;

interface StudioTwoFactorSetupPayload {
  purpose: string;
  photographerId: string;
  secret: string;
  exp: number;
}

function createStudio2faSetupToken(
  photographerId: string,
  secret: string
): string {
  const payload: StudioTwoFactorSetupPayload = {
    purpose: STUDIO_2FA_SETUP_PURPOSE,
    photographerId,
    secret,
    exp: Date.now() + STUDIO_2FA_SETUP_TTL_MS,
  };
  return encryptSecret(JSON.stringify(payload));
}

function verifyStudio2faSetupToken(
  token: string,
  expectedPhotographerId: string
): { ok: true; secret: string } | { ok: false; error: string } {
  try {
    const raw = decryptSecret(token);
    const parsed = JSON.parse(raw) as Partial<StudioTwoFactorSetupPayload>;
    if (
      parsed.purpose !== STUDIO_2FA_SETUP_PURPOSE ||
      typeof parsed.photographerId !== "string" ||
      parsed.photographerId !== expectedPhotographerId ||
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

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  const photographer = await db.photographer.findUnique({
    where: { id: guard.photographer.photographerId },
    select: { email: true, twoFactorEnabled: true },
  });

  if (!photographer) {
    return NextResponse.json(
      { error: "Conta do fotógrafo não encontrada." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    enabled: photographer.twoFactorEnabled,
    email: photographer.email,
  });
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  const photographerId = guard.photographer.photographerId;
  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const action = typeof body.action === "string" ? body.action : "setup";
  const rawCode =
    typeof body.totpCode === "string"
      ? body.totpCode
      : typeof body.code === "string"
        ? body.code
        : "";
  const cleanCode = rawCode.replace(/\D/g, "");

  const photographer = await db.photographer.findUnique({
    where: { id: photographerId },
    select: {
      id: true,
      email: true,
      twoFactorEnabled: true,
      twoFactorSecretEncrypted: true,
    },
  });

  if (!photographer) {
    return NextResponse.json(
      { error: "Conta do fotógrafo não encontrada." },
      { status: 404 }
    );
  }

  if (action === "setup") {
    if (photographer.twoFactorEnabled) {
      return NextResponse.json(
        {
          error:
            "O 2FA já está ativo nesta conta. Desative-o antes de gerar uma nova chave.",
        },
        { status: 409 }
      );
    }

    const secret = generateTotpSecret();
    const setupToken = createStudio2faSetupToken(photographer.id, secret);
    const otpauthUri = buildTotpOtpAuthUri({
      secret,
      email: photographer.email,
      issuer: "Enquadra Estúdio",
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

  if (action === "enable" || action === "confirm") {
    const clientIp = extractClientIp(request);
    const rateLimit = await enforceRateLimits([
      {
        key: `rl:2fa:photographer:${photographer.id}`,
        limit: 5,
        windowMs: STUDIO_2FA_WINDOW_MS,
      },
      {
        key: `rl:2fa:photographer:ip:${clientIp}`,
        limit: 15,
        windowMs: STUDIO_2FA_WINDOW_MS,
      },
    ]);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas de verificação 2FA. Aguarde alguns minutos." },
        { status: 429, headers: buildRateLimitHeaders(rateLimit) }
      );
    }

    const setupToken =
      typeof body.setupToken === "string" ? body.setupToken.trim() : "";
    if (!setupToken) {
      return NextResponse.json(
        { error: "Token de configuração 2FA ausente." },
        { status: 400 }
      );
    }

    const check = verifyStudio2faSetupToken(setupToken, photographer.id);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    if (
      cleanCode.length !== 6 ||
      !(await verifyAndConsumeTotpCode({
        scope: `photographer:${photographer.id}`,
        secret: check.secret,
        code: cleanCode,
      }))
    ) {
      return NextResponse.json(
        {
          error:
            "Código 2FA de 6 dígitos inválido ou expirado. Confira seu autenticador.",
        },
        { status: 400 }
      );
    }

    const updated = await withServiceDb((tx) =>
      tx.photographer.updateMany({
        where: { id: photographer.id, twoFactorEnabled: false },
        data: {
          twoFactorEnabled: true,
          twoFactorSecretEncrypted: encryptSecret(check.secret),
          sessionVersion: { increment: 1 },
        },
      })
    );

    if (updated.count === 0) {
      return NextResponse.json(
        { error: "O 2FA já está ativo nesta conta." },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, twoFactorEnabled: true });
  }

  if (action === "disable") {
    const clientIp = extractClientIp(request);
    const rateLimit = await enforceRateLimits([
      {
        key: `rl:2fa:photographer:${photographer.id}`,
        limit: 5,
        windowMs: STUDIO_2FA_WINDOW_MS,
      },
      {
        key: `rl:2fa:photographer:ip:${clientIp}`,
        limit: 15,
        windowMs: STUDIO_2FA_WINDOW_MS,
      },
    ]);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas de verificação 2FA. Aguarde alguns minutos." },
        { status: 429, headers: buildRateLimitHeaders(rateLimit) }
      );
    }

    if (!photographer.twoFactorEnabled || !photographer.twoFactorSecretEncrypted) {
      return NextResponse.json(
        { error: "O 2FA não está ativo neste estúdio." },
        { status: 400 }
      );
    }

    const secret = decryptSecret(photographer.twoFactorSecretEncrypted);
    if (
      cleanCode.length !== 6 ||
      !(await verifyAndConsumeTotpCode({
        scope: `photographer:${photographer.id}`,
        secret,
        code: cleanCode,
      }))
    ) {
      return NextResponse.json(
        { error: "Informe um código 2FA válido para desativar a proteção." },
        { status: 403 }
      );
    }

    await withServiceDb((tx) =>
      tx.photographer.update({
        where: { id: photographer.id },
        data: {
          twoFactorEnabled: false,
          twoFactorSecretEncrypted: null,
          sessionVersion: { increment: 1 },
        },
      })
    );

    return NextResponse.json({ ok: true, twoFactorEnabled: false });
  }

  return NextResponse.json({ error: "Ação 2FA inválida." }, { status: 400 });
}
