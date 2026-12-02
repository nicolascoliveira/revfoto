import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import { withApiIdempotency } from "@/lib/idempotency";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { adminUpdatePlanSchema } from "@/lib/validators";
import {
  ensurePlatformDefaults,
  gbToBytesBigInt,
  invalidatePlatformDefaultsCache,
  recordAdminAuditLog,
} from "@/services/admin.service";

export async function GET() {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const defaults = await ensurePlatformDefaults();
  return NextResponse.json(defaults);
}

export async function PATCH(request: Request) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const parsed = adminUpdatePlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Confira os parâmetros do plano antes de salvar.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;

  return withApiIdempotency(
    request,
    {
      scope: `PATCH:/api/admin/plans:admin_${guard.admin.adminId}`,
      body: data,
    },
    async () => {
      await ensurePlatformDefaults();
      const maxGalleries =
        data.maxMonthlyGalleries === "" || data.maxMonthlyGalleries === undefined
          ? null
          : data.maxMonthlyGalleries;

      const updatedCount = await db.$transaction(async (tx) => {
        await tx.saasPlanConfig.update({
          where: { tier: data.tier },
          data: {
            displayName: data.displayName.trim(),
            tagline: data.tagline?.trim() || null,
            monthlyPrice: data.monthlyPrice.toFixed(2),
            defaultStorageGb: data.defaultStorageGb,
            defaultPlatformFeePercent: data.defaultPlatformFeePercent.toFixed(2),
            maxMonthlyGalleries: maxGalleries,
            featuresJson: JSON.stringify(data.features),
            isFeatured: data.isFeatured,
            active: data.active,
          },
        });

        if (data.syncExistingTenants) {
          const res = await tx.photographer.updateMany({
            where: { planTier: data.tier },
            data: {
              storageLimitBytes: gbToBytesBigInt(data.defaultStorageGb),
              platformFeePercent: data.defaultPlatformFeePercent.toFixed(2),
            },
          });
          return res.count;
        }

        return 0;
      });

      const meta = extractRequestClientMeta(request);
      await recordAdminAuditLog({
        adminId: guard.admin.adminId,
        adminEmail: guard.admin.email,
        action: "ADMIN_PLAN_UPDATED",
        targetType: "SAAS_PLAN",
        targetId: data.tier,
        summary: `Plano ${data.tier} (${data.displayName}) atualizado: R$ ${data.monthlyPrice.toFixed(2)}/mês, ${data.defaultStorageGb} GB, split ${data.defaultPlatformFeePercent.toFixed(2)}%${data.syncExistingTenants ? ` (sincronizado com ${updatedCount} estúdio(s))` : ""}.`,
        metadata: {
          tier: data.tier,
          monthlyPrice: data.monthlyPrice,
          defaultStorageGb: data.defaultStorageGb,
          defaultPlatformFeePercent: data.defaultPlatformFeePercent,
          syncedTenantsCount: updatedCount,
        },
        ...meta,
      });

      invalidatePlatformDefaultsCache();
      const refreshed = await ensurePlatformDefaults();
      return NextResponse.json({
        ok: true,
        syncedTenantsCount: updatedCount,
        plans: refreshed.plans,
      });
    }
  );
}
