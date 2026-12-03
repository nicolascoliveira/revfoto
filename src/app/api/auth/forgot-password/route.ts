import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/evolution";
import { generateUuidV4 } from "@/lib/idempotency";
import { createPasswordResetToken } from "@/lib/password-reset";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import {
  isResendConfigured,
  ResendEmailError,
  sendResendEmail,
} from "@/lib/resend";
import { forgotPasswordSchema } from "@/lib/validators";

const FORGOT_WINDOW_MS = 15 * 60 * 1000;

const GENERIC_SUCCESS_MESSAGE =
  "Se existir uma conta ativa para este e-mail, enviaremos o link de redefinição de senha nos próximos instantes.";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = forgotPasswordSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Informe um e-mail profissional válido.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const emailNormalized = parsed.data.email.toLowerCase();
    const clientIp = extractClientIp(request);

    const rateLimit = await enforceRateLimits([
      {
        key: `rl:auth:forgot:ip:${clientIp}`,
        limit: 10,
        windowMs: FORGOT_WINDOW_MS,
      },
      {
        key: `rl:auth:forgot:email:${emailNormalized}`,
        limit: 3,
        windowMs: FORGOT_WINDOW_MS,
      },
    ]);

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error:
            "Muitas solicitações de recuperação de senha em sequência. Aguarde alguns minutos e tente novamente.",
        },
        {
          status: 429,
          headers: buildRateLimitHeaders(rateLimit),
        }
      );
    }

    const photographer = await db.photographer.findUnique({
      where: { email: emailNormalized },
      select: {
        id: true,
        name: true,
        studioName: true,
        email: true,
        passwordHash: true,
        accountStatus: true,
      },
    });

    if (photographer && photographer.accountStatus === "ACTIVE") {
      const resetToken = createPasswordResetToken({
        photographerId: photographer.id,
        passwordHash: photographer.passwordHash,
      });
      const resetUrl = `${getAppBaseUrl()}/redefinir-senha?token=${encodeURIComponent(resetToken)}`;
      const studioLabel =
        photographer.studioName?.trim() || photographer.name;

      const dispatchResetEmail = async () => {
        let emailStatus: "DELIVERED" | "FAILED" = "DELIVERED";
        let errorMessage: string | null = null;

        try {
          await sendResendEmail({
            to: photographer.email,
            subject: "Redefinição de senha · Enquadra",
            text: [
              `Olá, ${studioLabel}!`,
              "",
              "Recebemos uma solicitação para redefinir a senha de acesso ao seu estúdio no Enquadra.",
              "Para cadastrar uma nova senha (link válido por 30 minutos e uso único), acesse:",
              resetUrl,
              "",
              "Se você não solicitou esta alteração, basta ignorar este e-mail — sua senha atual permanece protegida.",
            ].join("\n"),
            idempotencyKey: generateUuidV4(),
          });

          if (!isResendConfigured() && process.env.NODE_ENV !== "production") {
            console.info(
              `[Enquadra Auth Dev] Link de redefinição para ${photographer.email}: ${resetUrl}`
            );
          }
        } catch (err) {
          emailStatus = "FAILED";
          errorMessage =
            err instanceof ResendEmailError
              ? err.message
              : "Falha ao enviar e-mail de recuperação via Resend.";
        }

        // Nunca armazena o token/URL no MessageLog para impedir acesso ao link no painel administrativo
        await db.messageLog
          .create({
            data: {
              photographerId: photographer.id,
              channel: "EMAIL",
              recipientEmail: photographer.email,
              triggerEvent: "PASSWORD_RESET_REQUEST",
              contentSent: `Solicitação de redefinição de senha processada para ${photographer.email} (validade: 30 min).`,
              status: emailStatus,
              errorMessage,
            },
          })
          .catch(() => {});
      };

      if (process.env.VITEST) {
        await dispatchResetEmail();
      } else {
        void dispatchResetEmail();
      }
    }

    return NextResponse.json({
      ok: true,
      message: GENERIC_SUCCESS_MESSAGE,
    });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível processar a solicitação de recuperação." },
      { status: 500 }
    );
  }
}
