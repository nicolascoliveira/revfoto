import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { decryptSecret } from "@/lib/crypto";
import { withPhotographerDb, withServiceDb } from "@/lib/db";
import { verifyAndConsumeTotpCode } from "@/lib/totp";
import {
  changePasswordSchema,
  photographerProfileSchema,
  toE164Brazil,
} from "@/lib/validators";

function safeRevalidateSettingsPaths(): void {
  try {
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    revalidatePath("/contracts");
  } catch {
    // Em testes fora do contexto HTTP do Next.js
  }
}

export async function PATCH(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body.action !== "string") {
    return NextResponse.json(
      { error: "Ação inválida para atualização de perfil." },
      { status: 400 }
    );
  }

  if (body.action === "update_profile") {
    const parsed = photographerProfileSchema.safeParse(body);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Revise os campos do perfil antes de salvar.",
          fieldErrors: flat,
        },
        { status: 400 }
      );
    }

    const emailNormalized = parsed.data.email.toLowerCase();
    const studioNameClean = parsed.data.studioName?.trim() || null;
    const phoneE164 = toE164Brazil(parsed.data.phone);
    const nameClean = parsed.data.name.trim();
    const bankCodeClean = parsed.data.bankCode?.trim() || null;
    const bankAgencyClean = parsed.data.bankAgency?.trim() || null;
    const bankAccountClean = parsed.data.bankAccount?.trim() || null;
    const bankAccountDigitClean = parsed.data.bankAccountDigit?.trim() || null;

    try {
      const current = await withServiceDb((tx) =>
        tx.photographer.findUnique({
          where: { id: photographerId },
          select: {
            email: true,
            passwordHash: true,
            twoFactorEnabled: true,
            twoFactorSecretEncrypted: true,
          },
        })
      );

      if (!current) {
        return NextResponse.json(
          { error: "Conta do estúdio não encontrada." },
          { status: 404 }
        );
      }

      const isEmailChanging = emailNormalized !== current.email.toLowerCase();

      if (isEmailChanging) {
        const providedPassword = parsed.data.currentPassword ?? "";
        const passwordMatches =
          providedPassword.length > 0 &&
          (await bcrypt.compare(providedPassword, current.passwordHash));

        if (!passwordMatches) {
          return NextResponse.json(
            {
              error:
                "Para alterar o e-mail de acesso, informe sua senha atual correta.",
              fieldErrors: {
                currentPassword: ["Informe sua senha atual para trocar o e-mail."],
              },
            },
            { status: 403 }
          );
        }

        if (current.twoFactorEnabled) {
          const cleanTotp = (parsed.data.totpCode ?? "").replace(/\D/g, "");
          const decryptedSecret = current.twoFactorSecretEncrypted
            ? decryptSecret(current.twoFactorSecretEncrypted)
            : null;
          const validTotp =
            Boolean(decryptedSecret) &&
            cleanTotp.length === 6 &&
            (await verifyAndConsumeTotpCode({
              scope: `photographer:${photographerId}`,
              secret: decryptedSecret!,
              code: cleanTotp,
            }));

          if (!validTotp) {
            return NextResponse.json(
              {
                error:
                  "2FA ativo: informe o código de 6 dígitos do autenticador para alterar seu e-mail.",
                fieldErrors: {
                  totpCode: ["Informe o código de 6 dígitos do autenticador."],
                },
              },
              { status: 403 }
            );
          }
        }
      }

      const duplicate = await withServiceDb(async (tx) =>
        tx.photographer.findFirst({
          where: {
            email: emailNormalized,
            id: { not: photographerId },
          },
          select: { id: true },
        })
      );

      if (duplicate) {
        return NextResponse.json(
          {
            error: "Este e-mail já está vinculado a outro estúdio.",
            fieldErrors: {
              email: ["Este e-mail já está em uso por outro estúdio."],
            },
          },
          { status: 409 }
        );
      }

      const updateProfileData = {
        name: nameClean,
        studioName: studioNameClean,
        email: emailNormalized,
        phone: phoneE164,
        bankCode: bankCodeClean,
        bankAgency: bankAgencyClean,
        bankAccount: bankAccountClean,
        bankAccountDigit: bankAccountDigitClean,
      };
      const profileSelect = {
        id: true,
        name: true,
        studioName: true,
        email: true,
        phone: true,
        bankCode: true,
        bankAgency: true,
        bankAccount: true,
        bankAccountDigit: true,
      };

      const updated = isEmailChanging
        ? await withServiceDb(async (tx) =>
            tx.photographer.update({
              where: { id: photographerId },
              data: {
                ...updateProfileData,
                sessionVersion: { increment: 1 },
              },
              select: profileSelect,
            })
          )
        : await withPhotographerDb(photographerId, async (tx) =>
            tx.photographer.update({
              where: { id: photographerId },
              data: updateProfileData,
              select: profileSelect,
            })
          );

      safeRevalidateSettingsPaths();
      return NextResponse.json({
        ok: true,
        profile: updated,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return NextResponse.json(
          {
            error: "Este e-mail já está vinculado a outro estúdio.",
            fieldErrors: {
              email: ["Este e-mail já está em uso por outro estúdio."],
            },
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "Não foi possível salvar as alterações de perfil." },
        { status: 500 }
      );
    }
  }

  if (body.action === "change_password") {
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Revise os campos da senha antes de salvar.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const currentRecord = await withPhotographerDb(photographerId, async (tx) =>
      tx.photographer.findUnique({
        where: { id: photographerId },
        select: { passwordHash: true },
      })
    );

    if (!currentRecord) {
      return NextResponse.json(
        { error: "Estúdio não encontrado." },
        { status: 404 }
      );
    }

    const passwordMatches = await bcrypt.compare(
      parsed.data.currentPassword,
      currentRecord.passwordHash
    );

    if (!passwordMatches) {
      return NextResponse.json(
        {
          error: "A senha atual informada está incorreta.",
          fieldErrors: {
            currentPassword: ["Senha atual incorreta."],
          },
        },
        { status: 403 }
      );
    }

    const nextHash = await bcrypt.hash(parsed.data.newPassword, 12);
    await withServiceDb((tx) =>
      tx.photographer.update({
        where: { id: photographerId },
        data: {
          passwordHash: nextHash,
          sessionVersion: { increment: 1 },
        },
      })
    );

    safeRevalidateSettingsPaths();
    return NextResponse.json({
      ok: true,
      message: "Senha atualizada com sucesso.",
    });
  }

  return NextResponse.json(
    { error: "Ação desconhecida para atualização de conta." },
    { status: 400 }
  );
}
