import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import { extractRequestClientMeta } from "@/lib/request-meta";
import {
  adminCreateTenantSchema,
  normalizeDigits,
  toE164Brazil,
} from "@/lib/validators";
import {
  ensurePlatformDefaults,
  gbToBytesBigInt,
  listAdminTenants,
  recordAdminAuditLog,
} from "@/services/admin.service";

export async function GET(request: Request) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const data = await listAdminTenants({
    search: url.searchParams.get("search") ?? undefined,
    planTier: url.searchParams.get("planTier") ?? undefined,
    accountStatus: url.searchParams.get("accountStatus") ?? undefined,
    asaasStatus: url.searchParams.get("asaasStatus") ?? undefined,
  });

  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const parsed = adminCreateTenantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Revise os dados do estúdio antes de provisionar.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const cpfCnpjDigits = normalizeDigits(parsed.data.cpfCnpj);
  const phoneE164 = toE164Brazil(parsed.data.phone);

  const existing = await db.photographer.findFirst({
    where: {
      OR: [{ email: emailNormalized }, { cpfCnpj: cpfCnpjDigits }],
    },
    select: { id: true, email: true, cpfCnpj: true },
  });

  if (existing) {
    return NextResponse.json(
      {
        error:
          existing.email === emailNormalized
            ? "Já existe um estúdio cadastrado com este e-mail."
            : "Já existe um estúdio cadastrado com este CPF/CNPJ.",
      },
      { status: 409 }
    );
  }

  const { plans } = await ensurePlatformDefaults();
  const targetPlan = plans.find((p) => p.tier === parsed.data.planTier);
  const storageGb =
    parsed.data.storageLimitGb ?? targetPlan?.defaultStorageGb ?? 50;
  const splitPercent =
    parsed.data.platformFeePercent ??
    targetPlan?.defaultPlatformFeePercent ??
    2.5;
  const customPrice =
    parsed.data.customMonthlyPrice === "" ||
    parsed.data.customMonthlyPrice === undefined
      ? null
      : Number(parsed.data.customMonthlyPrice);

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);

  try {
    const created = await db.photographer.create({
      data: {
        name: parsed.data.name.trim(),
        studioName: parsed.data.studioName?.trim() || null,
        email: emailNormalized,
        cpfCnpj: cpfCnpjDigits,
        phone: phoneE164,
        passwordHash,
        planTier: parsed.data.planTier,
        storageLimitBytes: gbToBytesBigInt(storageGb),
        platformFeePercent: splitPercent.toFixed(2),
        customMonthlyPrice:
          customPrice !== null ? customPrice.toFixed(2) : null,
        adminNotes: parsed.data.adminNotes?.trim() || null,
      },
      select: {
        id: true,
        name: true,
        studioName: true,
        email: true,
        planTier: true,
        platformFeePercent: true,
      },
    });

    const meta = extractRequestClientMeta(request);
    await recordAdminAuditLog({
      adminId: guard.admin.adminId,
      adminEmail: guard.admin.email,
      action: "ADMIN_TENANT_CREATED",
      targetType: "PHOTOGRAPHER",
      targetId: created.id,
      summary: `Estúdio provisionado manualmente: ${created.studioName || created.name} (${created.planTier}, Split ${splitPercent.toFixed(2)}%, ${storageGb} GB).`,
      metadata: {
        planTier: created.planTier,
        storageGb,
        splitPercent,
        customPrice,
      },
      ...meta,
    });

    return NextResponse.json(
      {
        tenant: {
          ...created,
          platformFeePercent: Number(created.platformFeePercent),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "E-mail ou CPF/CNPJ já está em uso por outro estúdio." },
        { status: 409 }
      );
    }
    throw error;
  }
}

