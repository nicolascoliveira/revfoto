import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminApiSession } from "@/lib/auth-session";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { adminPlatformConfigSchema } from "@/lib/validators";
import {
  ensurePlatformDefaults,
  invalidatePlatformDefaultsCache,
  recordAdminAuditLog,
} from "@/services/admin.service";

export async function GET() {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const { config } = await ensurePlatformDefaults();
  return NextResponse.json({ config });
}

export async function PATCH(request: Request) {
  const guard = await requireAdminApiSession();
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const parsed = adminPlatformConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Confira as configurações globais informadas.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  await ensurePlatformDefaults();
  const data = parsed.data;

  const updated = await db.platformConfig.update({
    where: { id: "global" },
    data: {
      platformName: data.platformName.trim(),
      allowPublicSignups: data.allowPublicSignups,
      maintenanceMode: data.maintenanceMode,
      maintenanceMessage: data.maintenanceMessage?.trim() || null,
      defaultPlatformFeePercent: data.defaultPlatformFeePercent.toFixed(2),
      defaultStartStorageGb: data.defaultStartStorageGb,
      supportEmail: data.supportEmail?.trim() || null,
      supportWhatsapp: data.supportWhatsapp?.trim() || null,
    },
  });

  invalidatePlatformDefaultsCache();

  const meta = extractRequestClientMeta(request);
  await recordAdminAuditLog({
    adminId: guard.admin.adminId,
    adminEmail: guard.admin.email,
    action: "ADMIN_PLATFORM_CONFIG_UPDATED",
    targetType: "PLATFORM_CONFIG",
    targetId: "global",
    summary: `Configurações globais atualizadas: cadastros públicos ${updated.allowPublicSignups ? "abertos" : "pausados"}, modo manutenção ${updated.maintenanceMode ? "ATIVO" : "desligado"}, split padrão ${Number(updated.defaultPlatformFeePercent).toFixed(2)}%.`,
    ...meta,
  });

  return NextResponse.json({
    ok: true,
    config: {
      id: updated.id,
      platformName: updated.platformName,
      allowPublicSignups: updated.allowPublicSignups,
      maintenanceMode: updated.maintenanceMode,
      maintenanceMessage: updated.maintenanceMessage,
      defaultPlatformFeePercent: Number(updated.defaultPlatformFeePercent),
      defaultStartStorageGb: updated.defaultStartStorageGb,
      supportEmail: updated.supportEmail,
      supportWhatsapp: updated.supportWhatsapp,
      updatedAt: updated.updatedAt.toISOString(),
    },
  });
}

