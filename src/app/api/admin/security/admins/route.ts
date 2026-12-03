import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { adminCreatePlatformAdminSchema } from "@/lib/validators";
import {
  getAdminAuditAndSecurityData,
  recordAdminAuditLog,
} from "@/services/admin.service";

export async function GET() {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const data = await getAdminAuditAndSecurityData(guard.admin.adminId);
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const parsed = adminCreatePlatformAdminSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Confira os dados do novo Super Admin.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const exists = await db.platformAdmin.findUnique({
    where: { email: emailNormalized },
    select: { id: true },
  });
  if (exists) {
    return NextResponse.json(
      { error: "Já existe um Super Admin cadastrado com este e-mail." },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const created = await db.platformAdmin.create({
    data: {
      name: parsed.data.name.trim(),
      email: emailNormalized,
      passwordHash,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
      twoFactorEnabled: true,
      createdAt: true,
    },
  });

  const meta = extractRequestClientMeta(request);
  await recordAdminAuditLog({
    adminId: guard.admin.adminId,
    adminEmail: guard.admin.email,
    action: "ADMIN_OPERATOR_CREATED",
    targetType: "PLATFORM_ADMIN",
    targetId: created.id,
    summary: `Novo operador Super Admin criado: ${created.name} (${created.email}).`,
    ...meta,
  });

  return NextResponse.json(
    {
      admin: {
        ...created,
        createdAt: created.createdAt.toISOString(),
      },
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const targetId = typeof body?.adminId === "string" ? body.adminId : "";
  const nextActive = typeof body?.isActive === "boolean" ? body.isActive : null;

  if (!targetId || nextActive === null) {
    return NextResponse.json(
      { error: "Informe o operador alvo e o novo status." },
      { status: 400 }
    );
  }

  if (targetId === guard.admin.adminId && !nextActive) {
    return NextResponse.json(
      { error: "Não é permitido desativar sua própria sessão ativa de Super Admin." },
      { status: 400 }
    );
  }

  const txResult = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "PlatformAdmin" WHERE "isActive" = true FOR UPDATE`;

    const target = await tx.platformAdmin.findUnique({
      where: { id: targetId },
      select: { id: true, name: true, email: true, isActive: true },
    });

    if (!target) {
      return {
        kind: "error" as const,
        status: 404,
        error: "Operador não encontrado.",
      };
    }

    if (!nextActive && target.isActive) {
      const activeCount = await tx.platformAdmin.count({
        where: { isActive: true },
      });
      if (activeCount <= 1) {
        return {
          kind: "error" as const,
          status: 400,
          error:
            "É obrigatório manter ao menos um Super Admin ativo na plataforma.",
        };
      }
    }

    await tx.platformAdmin.update({
      where: { id: targetId },
      data: { isActive: nextActive },
    });

    return { kind: "ok" as const, target };
  });

  if (txResult.kind === "error") {
    return NextResponse.json(
      { error: txResult.error },
      { status: txResult.status }
    );
  }

  const target = txResult.target;

  const meta = extractRequestClientMeta(request);
  await recordAdminAuditLog({
    adminId: guard.admin.adminId,
    adminEmail: guard.admin.email,
    action: nextActive ? "ADMIN_OPERATOR_ACTIVATED" : "ADMIN_OPERATOR_DISABLED",
    targetType: "PLATFORM_ADMIN",
    targetId,
    summary: `Operador ${target.email} foi ${nextActive ? "ativado" : "desativado"}.`,
    ...meta,
  });

  return NextResponse.json({ ok: true, isActive: nextActive });
}

