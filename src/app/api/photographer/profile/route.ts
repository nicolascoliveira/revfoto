import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { withPhotographerDb, withServiceDb } from "@/lib/db";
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

      const updated = await withPhotographerDb(photographerId, async (tx) =>
        tx.photographer.update({
          where: { id: photographerId },
          data: {
            name: nameClean,
            studioName: studioNameClean,
            email: emailNormalized,
            phone: phoneE164,
            bankCode: bankCodeClean,
            bankAgency: bankAgencyClean,
            bankAccount: bankAccountClean,
            bankAccountDigit: bankAccountDigitClean,
          },
          select: {
            id: true,
            name: true,
            studioName: true,
            email: true,
            phone: true,
            bankCode: true,
            bankAgency: true,
            bankAccount: true,
            bankAccountDigit: true,
          },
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
    await withPhotographerDb(photographerId, async (tx) =>
      tx.photographer.update({
        where: { id: photographerId },
        data: { passwordHash: nextHash },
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
