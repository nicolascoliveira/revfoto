import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db, withServiceDb } from "@/lib/db";
import { extractRequestClientMeta } from "@/lib/request-meta";
import { photographerSelfPlanSchema } from "@/lib/validators";
import {
  ensurePlatformDefaults,
  gbToBytesBigInt,
} from "@/services/admin.service";

function getUtcMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

function safeRevalidatePlanPaths(): void {
  try {
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    revalidatePath("/galleries");
  } catch {
    // Em testes sem contexto HTTP do Next.js
  }
}

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const [defaults, photographer, monthlyGalleriesCount] = await Promise.all([
    ensurePlatformDefaults(),
    db.photographer.findUnique({
      where: { id: photographerId },
      select: {
        planTier: true,
        storageUsedBytes: true,
        storageLimitBytes: true,
        platformFeePercent: true,
        customMonthlyPrice: true,
        planSubscriptionStatus: true,
        planBillingMethod: true,
        planCurrentPeriodEnd: true,
        planLastInvoiceAmount: true,
        planLastInvoicePaidAt: true,
      },
    }),
    db.gallery.count({
      where: {
        photographerId,
        createdAt: { gte: getUtcMonthStart() },
      },
    }),
  ]);

  if (!photographer) {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    currentPlanTier: photographer.planTier,
    storageUsedBytes: Number(photographer.storageUsedBytes),
    storageLimitBytes: Number(photographer.storageLimitBytes),
    platformFeePercent: Number(photographer.platformFeePercent),
    monthlyGalleriesCount,
    plans: defaults.plans.filter((p) => p.active),
    subscription: {
      status: photographer.planSubscriptionStatus,
      billingMethod: photographer.planBillingMethod,
      currentPeriodEnd: photographer.planCurrentPeriodEnd
        ? photographer.planCurrentPeriodEnd.toISOString()
        : null,
      lastInvoiceAmount:
        photographer.planLastInvoiceAmount !== null
          ? Number(photographer.planLastInvoiceAmount)
          : null,
      lastInvoicePaidAt: photographer.planLastInvoicePaidAt
        ? photographer.planLastInvoicePaidAt.toISOString()
        : null,
      customMonthlyPrice:
        photographer.customMonthlyPrice !== null
          ? Number(photographer.customMonthlyPrice)
          : null,
    },
    supportEmail: defaults.config.supportEmail,
    supportWhatsapp: defaults.config.supportWhatsapp,
  });
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = photographerSelfPlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Selecione um plano válido para continuar." },
      { status: 400 }
    );
  }

  const defaults = await ensurePlatformDefaults();
  const targetPlan = defaults.plans.find(
    (p) => p.tier === parsed.data.targetTier && p.active
  );

  if (!targetPlan) {
    return NextResponse.json(
      { error: "O plano selecionado não está disponível no momento." },
      { status: 404 }
    );
  }

  const newLimitBytes = gbToBytesBigInt(targetPlan.defaultStorageGb);
  const meta = extractRequestClientMeta(request);

  const txResult = await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;

    const existing = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: {
        id: true,
        email: true,
        name: true,
        studioName: true,
        planTier: true,
        storageUsedBytes: true,
        storageLimitBytes: true,
        platformFeePercent: true,
        customMonthlyPrice: true,
        planSubscriptionStatus: true,
        planBillingMethod: true,
        planCurrentPeriodEnd: true,
        planLastInvoiceAmount: true,
        planLastInvoicePaidAt: true,
      },
    });

    if (!existing) {
      return { kind: "NOT_FOUND" as const };
    }

    const billingMethod = parsed.data.billingMethod ?? existing.planBillingMethod;

    if (existing.planTier === targetPlan.tier) {
      if (parsed.data.billingMethod && parsed.data.billingMethod !== existing.planBillingMethod) {
        await tx.photographer.update({
          where: { id: photographerId },
          data: { planBillingMethod: billingMethod },
        });

        return {
          kind: "UPDATED" as const,
          planTier: existing.planTier,
          storageLimitBytes: Number(existing.storageLimitBytes),
          platformFeePercent: Number(existing.platformFeePercent),
          subscription: {
            status: existing.planSubscriptionStatus,
            billingMethod,
            currentPeriodEnd: existing.planCurrentPeriodEnd
              ? existing.planCurrentPeriodEnd.toISOString()
              : null,
            lastInvoiceAmount:
              existing.planLastInvoiceAmount !== null
                ? Number(existing.planLastInvoiceAmount)
                : null,
            lastInvoicePaidAt: existing.planLastInvoicePaidAt
              ? existing.planLastInvoicePaidAt.toISOString()
              : null,
          },
        };
      }
      return { kind: "SAME_PLAN" as const };
    }

    const currentPlan = defaults.plans.find((p) => p.tier === existing.planTier);
    const currentMonthlyPrice = currentPlan?.monthlyPrice ?? 0;
    const currentStorageGb =
      currentPlan?.defaultStorageGb ??
      Math.floor(Number(existing.storageLimitBytes) / (1024 * 1024 * 1024));
    const isPaidUpgrade =
      targetPlan.monthlyPrice > currentMonthlyPrice ||
      targetPlan.defaultStorageGb > currentStorageGb;

    if (isPaidUpgrade) {
      return { kind: "UPGRADE_PAYMENT_REQUIRED" as const };
    }

    if (existing.storageUsedBytes > newLimitBytes) {
      return {
        kind: "OVER_QUOTA" as const,
        requiredGb: targetPlan.defaultStorageGb,
      };
    }

    const nextPlatformFeePercent = Math.max(
      Number(existing.platformFeePercent),
      targetPlan.defaultPlatformFeePercent
    );

    await tx.photographer.update({
      where: { id: photographerId },
      data: {
        planTier: targetPlan.tier,
        storageLimitBytes: newLimitBytes,
        platformFeePercent: nextPlatformFeePercent.toFixed(2),
        planBillingMethod: billingMethod,
      },
    });

    await tx.adminAuditLog.create({
      data: {
        adminId: null,
        adminEmail: existing.email,
        action: "PHOTOGRAPHER_SELF_PLAN_CHANGED",
        targetType: "PHOTOGRAPHER",
        targetId: photographerId,
        summary: `Estúdio (${existing.studioName || existing.name}) realizou downgrade em autoatendimento: ${existing.planTier} → ${targetPlan.tier} (${targetPlan.defaultStorageGb} GB, split ${nextPlatformFeePercent.toFixed(2)}%, ${billingMethod}).`,
        metadataJson: JSON.stringify({
          previousTier: existing.planTier,
          targetTier: targetPlan.tier,
          storageGb: targetPlan.defaultStorageGb,
          platformFeePercent: nextPlatformFeePercent,
          billingMethod,
        }),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      kind: "UPDATED" as const,
      planTier: targetPlan.tier,
      storageLimitBytes: Number(newLimitBytes),
      platformFeePercent: nextPlatformFeePercent,
      subscription: {
        status: existing.planSubscriptionStatus,
        billingMethod,
        currentPeriodEnd: existing.planCurrentPeriodEnd
          ? existing.planCurrentPeriodEnd.toISOString()
          : null,
        lastInvoiceAmount:
          existing.planLastInvoiceAmount !== null
            ? Number(existing.planLastInvoiceAmount)
            : null,
        lastInvoicePaidAt: existing.planLastInvoicePaidAt
          ? existing.planLastInvoicePaidAt.toISOString()
          : null,
      },
    };
  });

  if (txResult.kind === "NOT_FOUND") {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  if (txResult.kind === "UPGRADE_PAYMENT_REQUIRED") {
    return NextResponse.json(
      {
        error:
          "Upgrade para planos superiores exige pagamento confirmado ou liberação administrativa. Entre em contato com o suporte para concluir a assinatura.",
      },
      { status: 402 }
    );
  }

  if (txResult.kind === "SAME_PLAN") {
    return NextResponse.json(
      { error: "Seu estúdio já está operando neste plano." },
      { status: 400 }
    );
  }

  if (txResult.kind === "OVER_QUOTA") {
    return NextResponse.json(
      {
        error: `Seu uso atual de armazenamento excede a cota de ${txResult.requiredGb} GB do plano selecionado. Libere espaço em R2 ou escolha um plano maior.`,
      },
      { status: 409 }
    );
  }

  safeRevalidatePlanPaths();
  return NextResponse.json({
    ok: true,
    planTier: txResult.planTier,
    storageLimitBytes: txResult.storageLimitBytes,
    platformFeePercent: txResult.platformFeePercent,
    subscription: txResult.subscription,
  });
}
