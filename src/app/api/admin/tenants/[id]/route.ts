import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import {
  getEvolutionInstanceName,
  logoutEvolutionInstance,
} from "@/lib/evolution";
import { withApiIdempotency } from "@/lib/idempotency";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { adminUpdateTenantSchema } from "@/lib/validators";
import {
  bytesToGbNumber,
  ensurePlatformDefaults,
  gbToBytesBigInt,
  getAdminTenantDetail,
  recordAdminAuditLog,
} from "@/services/admin.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const detail = await getAdminTenantDetail(id);
  if (!detail) {
    return NextResponse.json(
      { error: "Estúdio não encontrado na plataforma." },
      { status: 404 }
    );
  }

  return NextResponse.json(detail);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const existing = await db.photographer.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      studioName: true,
      email: true,
      planTier: true,
      storageLimitBytes: true,
      storageUsedBytes: true,
      platformFeePercent: true,
      customMonthlyPrice: true,
      accountStatus: true,
      suspendedReason: true,
      evolutionInstanceName: true,
      evolutionConnected: true,
      asaasOnboardingStatus: true,
    },
  });

  if (!existing) {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = adminUpdateTenantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Parâmetros administrativos inválidos.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const meta = extractRequestClientMeta(request);
  const label = existing.studioName || existing.name;

  return withApiIdempotency(
    request,
    {
      scope: `PATCH:/api/admin/tenants/${id}:admin_${guard.admin.adminId}`,
      body: parsed.data,
    },
    async () => {
      // Ação 1: Recalcular armazenamento R2 real somando GalleryPhoto do banco
  if (parsed.data.action === "recalculate_storage") {
    const agg = await db.galleryPhoto.aggregate({
      where: { gallery: { photographerId: id } },
      _sum: { fileSizeBytes: true },
      _count: { id: true },
    });
    const realBytes = agg._sum.fileSizeBytes ?? BigInt(0);
    await db.photographer.update({
      where: { id },
      data: { storageUsedBytes: realBytes },
    });

    await recordAdminAuditLog({
      adminId: guard.admin.adminId,
      adminEmail: guard.admin.email,
      action: "ADMIN_TENANT_STORAGE_RECALCULATED",
      targetType: "PHOTOGRAPHER",
      targetId: id,
      summary: `Storage R2 recalculado para ${label}: ${bytesToGbNumber(realBytes)} GB em ${agg._count.id} foto(s).`,
      metadata: {
        previousBytes: Number(existing.storageUsedBytes),
        recalculatedBytes: Number(realBytes),
        photosCount: agg._count.id,
      },
      ...meta,
    });

    return NextResponse.json({
      ok: true,
      storageUsedBytes: Number(realBytes),
    });
  }

  // Ação 2: Desconectar / Resetar instância WhatsApp remotamente
  if (parsed.data.action === "reset_whatsapp") {
    const instanceName =
      existing.evolutionInstanceName || getEvolutionInstanceName(id);
    try {
      await logoutEvolutionInstance(instanceName);
    } catch {
      // Segue mesmo se instância já tiver sido removida remotamente
    }

    await db.photographer.update({
      where: { id },
      data: {
        evolutionConnected: false,
        evolutionInstanceName: null,
      },
    });

    await recordAdminAuditLog({
      adminId: guard.admin.adminId,
      adminEmail: guard.admin.email,
      action: "ADMIN_TENANT_WHATSAPP_RESET",
      targetType: "PHOTOGRAPHER",
      targetId: id,
      summary: `Instância WhatsApp (${instanceName}) desconectada e resetada administrativamente para ${label}.`,
      ...meta,
    });

    return NextResponse.json({ ok: true, evolutionConnected: false });
  }

  // Ação 3: Homologação sandbox manual da subconta Asaas (apenas fora de produção)
  if (parsed.data.action === "approve_asaas_sandbox") {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        {
          error:
            "Aprovação manual sandbox da subconta Asaas está bloqueada em ambiente de produção.",
        },
        { status: 403 }
      );
    }

    await db.$transaction(async (tx) => {
      await tx.photographer.update({
        where: { id },
        data: { asaasOnboardingStatus: "APPROVED" },
      });

      await tx.gatewayConnection.updateMany({
        where: { photographerId: id, provider: "ASAAS" },
        data: { status: "APPROVED" },
      });
    });

    await recordAdminAuditLog({
      adminId: guard.admin.adminId,
      adminEmail: guard.admin.email,
      action: "ADMIN_TENANT_ASAAS_APPROVED",
      targetType: "PHOTOGRAPHER",
      targetId: id,
      summary: `Onboarding Asaas aprovado administrativamente (sandbox) para ${label}.`,
      ...meta,
    });

    return NextResponse.json({ ok: true, asaasOnboardingStatus: "APPROVED" });
  }

  // Atualização de Plano, Cota R2, Split Fee, Mensalidade Custom e Status (ACTIVE/SUSPENDED)
  const { plans } = await ensurePlatformDefaults();
  const data: Prisma.PhotographerUpdateInput = {};
  const changes: string[] = [];

  const targetTier = parsed.data.planTier ?? existing.planTier;
  if (parsed.data.planTier && parsed.data.planTier !== existing.planTier) {
    data.planTier = parsed.data.planTier;
    changes.push(`plano ${existing.planTier} → ${parsed.data.planTier}`);
  }

  if (parsed.data.applyPlanDefaults) {
    const planCfg = plans.find((p) => p.tier === targetTier);
    if (planCfg) {
      data.storageLimitBytes = gbToBytesBigInt(planCfg.defaultStorageGb);
      data.platformFeePercent = planCfg.defaultPlatformFeePercent.toFixed(2);
      changes.push(
        `padrões do plano aplicados (${planCfg.defaultStorageGb} GB, split ${planCfg.defaultPlatformFeePercent.toFixed(2)}%)`
      );
    }
  } else {
    if (parsed.data.storageLimitGb !== undefined) {
      data.storageLimitBytes = gbToBytesBigInt(parsed.data.storageLimitGb);
      changes.push(`cota R2 = ${parsed.data.storageLimitGb} GB`);
    }
    if (parsed.data.platformFeePercent !== undefined) {
      data.platformFeePercent = parsed.data.platformFeePercent.toFixed(2);
      changes.push(`split = ${parsed.data.platformFeePercent.toFixed(2)}%`);
    }
  }

  if (parsed.data.customMonthlyPrice !== undefined) {
    if (
      parsed.data.customMonthlyPrice === null ||
      parsed.data.customMonthlyPrice === ""
    ) {
      data.customMonthlyPrice = null;
      changes.push("mensalidade customizada removida (preço do plano)");
    } else {
      const val = Number(parsed.data.customMonthlyPrice);
      data.customMonthlyPrice = val.toFixed(2);
      changes.push(`mensalidade customizada = R$ ${val.toFixed(2)}`);
    }
  }

  if (
    parsed.data.accountStatus &&
    parsed.data.accountStatus !== existing.accountStatus
  ) {
    data.accountStatus = parsed.data.accountStatus;
    if (parsed.data.accountStatus === "SUSPENDED") {
      data.suspendedAt = new Date();
      data.suspendedReason =
        parsed.data.suspendedReason?.trim() ||
        "Conta suspensa administrativamente pelo operador da plataforma.";
      changes.push("conta SUSPENSA");
    } else {
      data.suspendedAt = null;
      data.suspendedReason = null;
      changes.push("conta REATIVADA");
    }
  } else if (
    parsed.data.suspendedReason !== undefined &&
    existing.accountStatus === "SUSPENDED"
  ) {
    data.suspendedReason = parsed.data.suspendedReason.trim() || null;
  }

  if (parsed.data.adminNotes !== undefined) {
    data.adminNotes = parsed.data.adminNotes.trim() || null;
  }

  const updated = await db.photographer.update({
    where: { id },
    data,
    select: {
      id: true,
      planTier: true,
      accountStatus: true,
      storageLimitBytes: true,
      platformFeePercent: true,
      customMonthlyPrice: true,
      suspendedReason: true,
      adminNotes: true,
    },
  });

  await recordAdminAuditLog({
    adminId: guard.admin.adminId,
    adminEmail: guard.admin.email,
    action: "ADMIN_TENANT_UPDATED",
    targetType: "PHOTOGRAPHER",
    targetId: id,
    summary:
      changes.length > 0
        ? `Governança atualizada em ${label}: ${changes.join(", ")}.`
        : `Observações administrativas atualizadas em ${label}.`,
    metadata: {
      planTier: updated.planTier,
      accountStatus: updated.accountStatus,
      storageLimitGb: bytesToGbNumber(updated.storageLimitBytes),
      platformFeePercent: Number(updated.platformFeePercent),
    },
    ...meta,
  });

  return NextResponse.json({
    ok: true,
    tenant: {
      id: updated.id,
      planTier: updated.planTier,
      accountStatus: updated.accountStatus,
      storageLimitBytes: Number(updated.storageLimitBytes),
      platformFeePercent: Number(updated.platformFeePercent),
      customMonthlyPrice:
        updated.customMonthlyPrice !== null
          ? Number(updated.customMonthlyPrice)
          : null,
      suspendedReason: updated.suspendedReason,
      adminNotes: updated.adminNotes,
    },
  });
    }
  );
}

