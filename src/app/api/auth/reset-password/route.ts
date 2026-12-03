import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { withServiceDb } from "@/lib/db";
import {
  computePasswordFingerprint,
  verifyPasswordResetToken,
} from "@/lib/password-reset";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import { resetPasswordSchema } from "@/lib/validators";

const RESET_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    const rateLimit = await enforceRateLimits([
      {
        key: `rl:auth:reset:ip:${clientIp}`,
        limit: 10,
        windowMs: RESET_WINDOW_MS,
      },
    ]);

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error:
            "Muitas tentativas de redefinição de senha. Aguarde alguns minutos e tente novamente.",
        },
        {
          status: 429,
          headers: buildRateLimitHeaders(rateLimit),
        }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = resetPasswordSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Revise os campos da nova senha antes de continuar.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const verified = verifyPasswordResetToken(parsed.data.token);
    if (!verified.valid) {
      return NextResponse.json(
        {
          error:
            verified.reason === "EXPIRED"
              ? "Este link de redefinição expirou (limite de 30 minutos). Solicite um novo link."
              : "Este link de redefinição é inválido ou foi corrompido.",
        },
        { status: 400 }
      );
    }

    const nextHash = await bcrypt.hash(parsed.data.password, 12);

    const outcome = await withServiceDb(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${verified.photographerId} FOR UPDATE`;

      const photographer = await tx.photographer.findUnique({
        where: { id: verified.photographerId },
        select: {
          id: true,
          email: true,
          passwordHash: true,
          accountStatus: true,
        },
      });

      if (!photographer) {
        return { ok: false as const, status: 400, error: "Conta não encontrada para este link." };
      }

      if (photographer.accountStatus === "SUSPENDED") {
        return {
          ok: false as const,
          status: 403,
          error: "Este estúdio encontra-se suspenso pela administração.",
        };
      }

      const currentFp = computePasswordFingerprint(photographer.passwordHash);
      if (currentFp !== verified.pwdFp) {
        return {
          ok: false as const,
          status: 400,
          error:
            "Este link já foi utilizado ou substituído por outra redefinição. Solicite um novo link se precisar alterar novamente.",
        };
      }

      await tx.photographer.update({
        where: { id: photographer.id },
        data: {
          passwordHash: nextHash,
          sessionVersion: { increment: 1 },
        },
      });

      await tx.messageLog
        .create({
          data: {
            photographerId: photographer.id,
            channel: "SYSTEM_PANEL",
            recipientEmail: photographer.email,
            triggerEvent: "PASSWORD_RESET_COMPLETED",
            contentSent: `Senha de acesso redefinida com sucesso para ${photographer.email}.`,
            status: "DELIVERED",
          },
        })
        .catch(() => {});

      return { ok: true as const };
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.error },
        { status: outcome.status }
      );
    }

    return NextResponse.json({
      ok: true,
      message: "Sua senha foi redefinida com sucesso.",
    });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível redefinir a senha neste momento." },
      { status: 500 }
    );
  }
}
