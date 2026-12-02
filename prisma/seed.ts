import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient, PlanTier } from "@prisma/client";

const prisma = new PrismaClient();

function resolveSeedPassword(envName: string): {
  password: string;
  generated: boolean;
} {
  const configured = process.env[envName]?.trim();
  if (configured) {
    if (configured.length < 12) {
      throw new Error(
        `${envName} deve possuir pelo menos 12 caracteres para garantir segurança.`
      );
    }
    return { password: configured, generated: false };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Defina ${envName} via variável de ambiente antes de executar seed em produção.`
    );
  }

  // Em desenvolvimento/local gera senha aleatória forte sem expor credencial literal no código
  return {
    password: `Fg!${crypto.randomBytes(18).toString("base64url")}`,
    generated: true,
  };
}

async function main() {
  const isProduction = process.env.NODE_ENV === "production";

  // 1. Planos SaaS padrão e configuração global (idempotentes em qualquer ambiente)
  const defaultPlans = [
    {
      tier: PlanTier.START,
      displayName: "Start",
      tagline:
        "Para fotógrafos independentes lucrarem com fotos extras sem comissão.",
      monthlyPrice: "29.90",
      defaultStorageGb: 30,
      defaultPlatformFeePercent: "0.00",
      maxMonthlyGalleries: null,
      featuresJson: JSON.stringify([
        "30 GB de Espaço Ativo (provas WebP Modo A fora da cota)",
        "0% de comissão do Enquadra nas vendas",
        "Galerias e contratos digitais SHA-256 ilimitados",
        "180 dias em alta resolução + Álbum WebP permanente",
        "Avisos por e-mail oficial + links WhatsApp 1-clique",
      ]),
      isFeatured: false,
      active: true,
    },
    {
      tier: PlanTier.PRO,
      displayName: "Pro",
      tagline:
        "O favorito de quem fatura com fotos extras e precisa de 1 ano em alta resolução.",
      monthlyPrice: "49.90",
      defaultStorageGb: 120,
      defaultPlatformFeePercent: "0.00",
      maxMonthlyGalleries: null,
      featuresJson: JSON.stringify([
        "120 GB de Espaço Ativo (provas WebP Modo A fora da cota)",
        "0% de comissão do Enquadra em contratos e fotos extras",
        "1 ano (365 dias) em alta resolução + Álbum WebP permanente",
        "Faixas progressivas de desconto e liberação pós-Pix",
        "Garantia de retorno em 60 dias ou dinheiro de volta",
      ]),
      isFeatured: true,
      active: true,
    },
    {
      tier: PlanTier.STUDIO,
      displayName: "Studio",
      tagline:
        "Para casamentos, eventos de alto volume e estúdios com equipe.",
      monthlyPrice: "89.90",
      defaultStorageGb: 350,
      defaultPlatformFeePercent: "0.00",
      maxMonthlyGalleries: null,
      featuresJson: JSON.stringify([
        "350 GB de Espaço Ativo (provas WebP Modo A fora da cota)",
        "0% de comissão do Enquadra + galerias ilimitadas",
        "2 anos (730 dias) em alta resolução + Álbum WebP permanente",
        "Gestão completa de despesas, equipe e múltiplos eventos",
        "Expansível com Cofre Permanente (+100 GB por R$ 19,90/mês)",
      ]),
      isFeatured: false,
      active: true,
    },
  ];

  for (const plan of defaultPlans) {
    await prisma.saasPlanConfig.upsert({
      where: { tier: plan.tier },
      update: {},
      create: plan,
    });
  }

  await prisma.platformConfig.upsert({
    where: { id: "global" },
    update: {},
    create: {
      id: "global",
      platformName: "Enquadra",
      allowPublicSignups: true,
      maintenanceMode: false,
      defaultPlatformFeePercent: "0.00",
      defaultStartStorageGb: 30,
      supportEmail: "suporte@enquadra.com.br",
    },
  });

  // 2. Fotógrafa de demonstração (somente fora de produção ou se explicitamente solicitado via env)
  const demoEmail =
    process.env.SEED_DEMO_PHOTOGRAPHER_EMAIL?.trim().toLowerCase() ||
    "clara@ateliefotogem.com.br";
  const shouldSeedDemo =
    !isProduction || Boolean(process.env.SEED_DEMO_PHOTOGRAPHER_PASSWORD?.trim());

  if (shouldSeedDemo) {
    const existingDemo = await prisma.photographer.findUnique({
      where: { email: demoEmail },
      select: { id: true, email: true, studioName: true },
    });

    if (!existingDemo) {
      const demoCred = resolveSeedPassword("SEED_DEMO_PHOTOGRAPHER_PASSWORD");
      const passwordHash = await bcrypt.hash(demoCred.password, 12);

      const photographer = await prisma.photographer.create({
        data: {
          name: "Clara Moreira",
          studioName: "Atelier Clara Moreira",
          email: demoEmail,
          passwordHash,
          cpfCnpj: "52998224725",
          phone: "5511999998888",
          planTier: PlanTier.PRO,
          storageLimitBytes: BigInt(120) * BigInt(1024) * BigInt(1024) * BigInt(1024),
          platformFeePercent: "0.00",
        },
        select: { id: true, email: true, studioName: true },
      });

      console.log("Fotógrafa de demonstração criada:", {
        ...photographer,
        temporaryPassword: demoCred.generated
          ? demoCred.password
          : "[definida via SEED_DEMO_PHOTOGRAPHER_PASSWORD]",
      });
    } else {
      console.log("Fotógrafa de demonstração já existente:", existingDemo);
    }
  }

  // 3. Super Admin inicial
  const adminEmail =
    process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ||
    "admin@fotogem.com.br";
  const existingAdmin = await prisma.platformAdmin.findUnique({
    where: { email: adminEmail },
    select: { id: true, email: true, twoFactorEnabled: true },
  });

  if (!existingAdmin) {
    const adminCred = resolveSeedPassword("SEED_SUPER_ADMIN_PASSWORD");
    const adminPasswordHash = await bcrypt.hash(adminCred.password, 12);

    const superAdmin = await prisma.platformAdmin.create({
      data: {
        name: "Operador Mestre Enquadra",
        email: adminEmail,
        passwordHash: adminPasswordHash,
        isActive: true,
        twoFactorEnabled: false,
      },
      select: { id: true, email: true, twoFactorEnabled: true },
    });

    console.log("Super Admin semeado:", {
      ...superAdmin,
      temporaryPassword: adminCred.generated
        ? adminCred.password
        : "[definida via SEED_SUPER_ADMIN_PASSWORD]",
    });
  } else {
    console.log("Super Admin já existente:", existingAdmin);
  }
}

main()
  .catch((error) => {
    console.error("Erro ao rodar seed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
