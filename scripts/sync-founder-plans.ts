import { db } from "@/lib/db";
import {
  DEFAULT_PLATFORM_CONFIG,
  DEFAULT_SAAS_PLANS,
  gbToBytesBigInt,
  invalidatePlatformDefaultsCache,
} from "@/services/admin.service";

function renderProgressBar(current: number, total: number, label: string): void {
  const pct = Math.round((current / total) * 100);
  const filled = Math.round((pct / 100) * 10);
  const bar = `${"█".repeat(filled)}${"░".repeat(10 - filled)}`;
  console.log(`[${bar}] ${pct}% (${current}/${total}) - ${label}`);
}

async function main() {
  const totalSteps = DEFAULT_SAAS_PLANS.length + 2;
  let step = 0;

  for (const plan of DEFAULT_SAAS_PLANS) {
    step += 1;
    await db.saasPlanConfig.upsert({
      where: { tier: plan.tier },
      update: {
        displayName: plan.displayName,
        tagline: plan.tagline,
        monthlyPrice: plan.monthlyPrice,
        defaultStorageGb: plan.defaultStorageGb,
        defaultPlatformFeePercent: plan.defaultPlatformFeePercent,
        maxMonthlyGalleries: plan.maxMonthlyGalleries,
        featuresJson: plan.featuresJson,
        isFeatured: plan.isFeatured,
        active: true,
      },
      create: {
        ...plan,
        active: true,
      },
    });
    renderProgressBar(
      step,
      totalSteps,
      `Plano ${plan.displayName} (${plan.monthlyPrice} · ${plan.defaultStorageGb} GB · ${plan.defaultPlatformFeePercent}%) sincronizado`
    );
  }

  step += 1;
  await db.platformConfig.upsert({
    where: { id: "global" },
    update: {
      defaultPlatformFeePercent: DEFAULT_PLATFORM_CONFIG.defaultPlatformFeePercent,
      defaultStartStorageGb: DEFAULT_PLATFORM_CONFIG.defaultStartStorageGb,
    },
    create: { ...DEFAULT_PLATFORM_CONFIG },
  });
  renderProgressBar(
    step,
    totalSteps,
    `PlatformConfig atualizado (${DEFAULT_PLATFORM_CONFIG.defaultPlatformFeePercent}% split · ${DEFAULT_PLATFORM_CONFIG.defaultStartStorageGb} GB Start)`
  );

  step += 1;
  const demoEmail =
    process.env.SEED_DEMO_PHOTOGRAPHER_EMAIL?.trim().toLowerCase() ||
    "clara@ateliefotogem.com.br";
  const demo = await db.photographer.findUnique({
    where: { email: demoEmail },
    select: {
      id: true,
      planTier: true,
      platformFeePercent: true,
      storageLimitBytes: true,
    },
  });

  if (demo) {
    const legacyFee = Number(demo.platformFeePercent) === 2.5;
    const legacy50Gb =
      demo.storageLimitBytes === BigInt(50) * BigInt(1024) * BigInt(1024) * BigInt(1024);
    const proPlan = DEFAULT_SAAS_PLANS.find((p) => p.tier === demo.planTier);
    const targetStorageBytes = proPlan
      ? gbToBytesBigInt(proPlan.defaultStorageGb)
      : gbToBytesBigInt(120);

    if (legacyFee || legacy50Gb) {
      await db.photographer.update({
        where: { id: demo.id },
        data: {
          ...(legacyFee ? { platformFeePercent: "0.00" } : {}),
          ...(legacy50Gb ? { storageLimitBytes: targetStorageBytes } : {}),
        },
      });
    }
    renderProgressBar(step, totalSteps, `Estúdio demo ${demoEmail} verificado`);
  } else {
    renderProgressBar(step, totalSteps, "Estúdio demo não encontrado (nenhuma alteração necessária)");
  }

  invalidatePlatformDefaultsCache();
}

main()
  .catch((error) => {
    console.error("Erro ao sincronizar planos Founder:", error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
