import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, withServiceDb } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { getGalleryPinCookieName, signGalleryPinToken } from "@/lib/gallery-access";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
  adminId?: string;
};

let mockSessionUser: MockSessionUser | null = null;
const mockCookieMap = new Map<string, string>();
let mockHeaderIp = "198.51.100.77";

vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {
    type?: string;
    code?: string;
  },
}));

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => (mockSessionUser ? { user: mockSessionUser } : null)),
  signIn: vi.fn(async () => undefined),
  signOut: vi.fn(async () => undefined),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const val = mockCookieMap.get(name);
      return val !== undefined ? { name, value: val } : undefined;
    },
  })),
  headers: vi.fn(async () => new Headers({ "x-forwarded-for": mockHeaderIp })),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { registerPhotographerAction } from "@/app/(auth)/actions";
import { resendProposalNotificationAction } from "@/app/(dashboard)/proposals/actions";
import { PATCH as profilePATCH } from "@/app/api/photographer/profile/route";
import { GET as planGET, POST as planPOST } from "@/app/api/photographer/plan/route";
import { PATCH as gallerySelectionPATCH } from "@/app/api/g/[galleryToken]/selection/route";
import { POST as galleryFinalizePOST } from "@/app/api/g/[galleryToken]/finalize/route";
import { POST as extraOrderPayPOST } from "@/app/api/g/[galleryToken]/extra-order/pay/route";
import { GET as photoDownloadGET } from "@/app/api/galleries/[id]/photos/[photoId]/download/route";
import { POST as proposalPaymentIntentPOST } from "@/app/api/proposals/[proposalToken]/payment-intent/route";
import { PATCH as adminTenantPATCH } from "@/app/api/admin/tenants/[id]/route";
import { POST as cronNotificationsPOST } from "@/app/api/cron/notifications/route";
import { runScheduledNotificationSweep } from "@/services/scheduler.service";

function generateValidCpf(): string {
  const base = Array.from({ length: 9 }, () => crypto.randomInt(0, 9));
  if (base.every((d) => d === base[0])) base[8] = (base[8]! + 1) % 10;
  const calcDigit = (digits: number[], factor: number) => {
    const sum = digits.reduce((acc, d, idx) => acc + d * (factor - idx), 0);
    const rem = (sum * 10) % 11;
    return rem >= 10 ? 0 : rem;
  };
  const d1 = calcDigit(base, 10);
  const d2 = calcDigit([...base, d1], 11);
  return [...base, d1, d2].join("");
}

describe("Pendências de Prioridade Média — Fluxo Completo e Integração", () => {
  const createdPhotographerIds: string[] = [];
  const createdAdminIds: string[] = [];
  const createdScopePrefixes: string[] = [];
  const rateLimitKeysToClean = new Set<string>();
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    CRON_SECRET: process.env.CRON_SECRET,
  };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockSessionUser = null;
    mockCookieMap.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    process.env.CRON_SECRET = originalEnv.CRON_SECRET;
  });

  afterAll(async () => {
    for (const key of rateLimitKeysToClean) {
      await resetRateLimitKeys([key]).catch(() => {});
    }

    await withServiceDb(async (tx) => {
      if (createdScopePrefixes.length > 0) {
        await tx.apiIdempotencyRecord.deleteMany({
          where: {
            OR: createdScopePrefixes.map((prefix) => ({
              scope: { startsWith: prefix },
            })),
          },
        });
      }

      if (createdPhotographerIds.length > 0) {
        const ids = [...createdPhotographerIds];
        createdPhotographerIds.length = 0;
        await tx.adminAuditLog.deleteMany({
          where: {
            targetType: "PHOTOGRAPHER",
            targetId: { in: ids },
          },
        });
        await tx.messageLog.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.paymentTransaction.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.extraPhotoOrder.deleteMany({
          where: { gallery: { photographerId: { in: ids } } },
        });
        await tx.galleryPhoto.deleteMany({
          where: { gallery: { photographerId: { in: ids } } },
        });
        await tx.gallery.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.contract.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.proposal.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.client.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.gatewayConnection.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.photographer.deleteMany({ where: { id: { in: ids } } });
      }

      if (createdAdminIds.length > 0) {
        await tx.adminAuditLog.deleteMany({
          where: { adminId: { in: createdAdminIds } },
        });
        await tx.platformAdmin.deleteMany({
          where: { id: { in: createdAdminIds } },
        });
      }
    });

    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
    await closeRateLimitRedis();
    await db.$disconnect();
  });

  it("Bloco 1: edita perfil e altera senha em /api/photographer/profile bloqueando e-mail duplicado e senha atual errada", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaAtual123!", 10);

    const p1 = await db.photographer.create({
      data: {
        name: "Fotógrafa Perfil",
        studioName: "Atelier Inicial",
        email: `perfil1_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511991112233",
      },
    });
    const p2 = await db.photographer.create({
      data: {
        name: "Outro Estúdio",
        email: `perfil2_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511991112244",
      },
    });
    createdPhotographerIds.push(p1.id, p2.id);

    mockSessionUser = {
      id: p1.id,
      role: "PHOTOGRAPHER",
      photographerId: p1.id,
    };

    // Bloqueia e-mail em uso por outro estúdio
    const dupRes = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: "Fotógrafa Perfil",
          studioName: "Atelier Inicial",
          email: p2.email,
          phone: "11991112233",
          currentPassword: "SenhaAtual123!",
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Atualiza perfil com sucesso
    const okProfileRes = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: "Fotógrafa Atualizada",
          studioName: "Studio Novo Horizonte",
          email: `perfil1_novo_${suffix}@fotogem.test`,
          phone: "(11) 98888-7766",
          currentPassword: "SenhaAtual123!",
        }),
      })
    );
    expect(okProfileRes.status).toBe(200);

    // Rejeita senha atual errada
    const badPassRes = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          currentPassword: "SenhaErrada999",
          newPassword: "NovaSenhaForte99!",
          confirmNewPassword: "NovaSenhaForte99!",
        }),
      })
    );
    expect(badPassRes.status).toBe(403);

    // Atualiza senha corretamente
    const okPassRes = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          currentPassword: "SenhaAtual123!",
          newPassword: "NovaSenhaForte99!",
          confirmNewPassword: "NovaSenhaForte99!",
        }),
      })
    );
    expect(okPassRes.status).toBe(200);

    const refreshed = await db.photographer.findUniqueOrThrow({
      where: { id: p1.id },
      select: { name: true, studioName: true, email: true, phone: true, passwordHash: true },
    });
    expect(refreshed.name).toBe("Fotógrafa Atualizada");
    expect(refreshed.studioName).toBe("Studio Novo Horizonte");
    expect(refreshed.email).toBe(`perfil1_novo_${suffix}@fotogem.test`);
    expect(refreshed.phone).toBe("5511988887766");
    expect(await bcrypt.compare("NovaSenhaForte99!", refreshed.passwordHash)).toBe(true);
  });

  it("Bloco 1: aplica rate limit no registerPhotographerAction após 5 tentativas do mesmo IP", async () => {
    const testIp = `203.0.113.${crypto.randomInt(20, 240)}`;
    mockHeaderIp = testIp;
    rateLimitKeysToClean.add(`rl:auth:register:ip:${testIp}`);
    await resetRateLimitKeys([`rl:auth:register:ip:${testIp}`]);

    // 5 tentativas inválidas consomem o orçamento da janela de 1h
    for (let i = 0; i < 5; i += 1) {
      const attempt = await registerPhotographerAction({
        name: "A",
        email: "invalido",
        cpfCnpj: "123",
        phone: "11",
        password: "123",
        confirmPassword: "123",
      });
      expect(attempt.error).not.toContain("Muitas tentativas");
    }

    const blocked = await registerPhotographerAction({
      name: "Fotógrafa Bloqueada",
      email: "teste@fotogem.test",
      cpfCnpj: generateValidCpf(),
      phone: "11999990000",
      password: "PasswordStrong123!",
      confirmPassword: "PasswordStrong123!",
    });
    expect(blocked.error).toContain("Muitas tentativas");
  });

  it("Bloco 2: bloqueia seleção e finalização quando selectionDeadline já expirou e permite download apenas de foto liberada", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("Senha123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafo Prazo",
        email: `prazo_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511977776655",
      },
    });
    createdPhotographerIds.push(p.id);

    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Cliente Prazo",
        email: `cli_prazo_${suffix}@fotogem.test`,
        phone: "5511966665544",
      },
    });

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const gallery = await db.gallery.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Ensaio com Prazo Vencido",
        mode: "PROOFING_FIRST",
        status: "AWAITING_SELECTION",
        selectionDeadline: yesterday,
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "35.00",
        accessPin: "2468",
      },
    });

    const photoUnlocked = await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "IMG_001.jpg",
        originalStorageKey: `tenants/${p.id}/galleries/${gallery.id}/originals/001.jpg`,
        thumbUrl: "https://cdn.example/thumb1.webp",
        previewWatermarkUrl: "https://cdn.example/prev1.webp",
        fileSizeBytes: 102400,
        selectionState: "SELECTED_INCLUDED",
        isUnlockedForDownload: true,
      },
    });
    const photoLocked = await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "IMG_002.jpg",
        originalStorageKey: `tenants/${p.id}/galleries/${gallery.id}/originals/002.jpg`,
        thumbUrl: "https://cdn.example/thumb2.webp",
        previewWatermarkUrl: "https://cdn.example/prev2.webp",
        fileSizeBytes: 102400,
        selectionState: "UNSELECTED",
        isUnlockedForDownload: false,
      },
    });

    const pinCookie = signGalleryPinToken({
      galleryId: gallery.id,
      publicToken: gallery.publicToken,
      accessPin: "2468",
    });
    mockCookieMap.set(getGalleryPinCookieName(gallery.id), pinCookie);

    const selRes = await gallerySelectionPATCH(
      new Request(`http://localhost/api/g/${gallery.publicToken}/selection`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: photoLocked.id, selected: true }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(selRes.status).toBe(409);
    const selJson = await selRes.json();
    expect(selJson.error).toContain("prazo limite");

    createdScopePrefixes.push(`POST:/api/g/${gallery.publicToken}/finalize`);
    const finRes = await galleryFinalizePOST(
      new Request(`http://localhost/api/g/${gallery.publicToken}/finalize`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(finRes.status).toBe(409);

    // Download pelo fotógrafo só é liberado quando isUnlockedForDownload = true
    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    const lockedDlRes = await photoDownloadGET(
      new Request(`http://localhost/api/galleries/${gallery.id}/photos/${photoLocked.id}/download`),
      { params: Promise.resolve({ id: gallery.id, photoId: photoLocked.id }) }
    );
    expect(lockedDlRes.status).toBe(403);

    const unlockedDlRes = await photoDownloadGET(
      new Request(`http://localhost/api/galleries/${gallery.id}/photos/${photoUnlocked.id}/download`),
      { params: Promise.resolve({ id: gallery.id, photoId: photoUnlocked.id }) }
    );
    expect(unlockedDlRes.status).toBe(200);
    const dlJson = await unlockedDlRes.json();
    expect(typeof dlJson.downloadUrl).toBe("string");
  });

  it("Bloco 4: reenvia notificação de proposta e processa pagamento via BOLETO no Asaas e Mercado Pago com taxa oficial", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("Senha123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafa Boleto",
        studioName: "Boleto Studio",
        email: `boleto_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511955554433",
        platformFeePercent: "2.50",
        activePaymentProvider: "ASAAS",
        asaasApiKeyEncrypted: encryptSecret("$aact_local_sim_boleto"),
        asaasAccountId: `acc_sim_${suffix}`,
        asaasWalletId: `wal_sim_${suffix}`,
        asaasOnboardingStatus: "APPROVED",
      },
    });
    createdPhotographerIds.push(p.id);

    await db.gatewayConnection.create({
      data: {
        photographerId: p.id,
        provider: "ASAAS",
        isActive: true,
        status: "APPROVED",
        externalAccountId: `acc_sim_${suffix}`,
        externalWalletId: `wal_sim_${suffix}`,
        apiKeyEncrypted: encryptSecret("$aact_local_sim_boleto"),
      },
    });

    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Cliente Boleto",
        email: `cli_boleto_${suffix}@fotogem.test`,
        phone: "5511944443322",
        cpf: generateValidCpf(),
      },
    });

    const validFuture = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const proposal = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Casamento Editorial",
        validUntil: validFuture,
        status: "SENT",
        totalAmount: "2000.00",
        includedPhotosCount: 50,
        extraPhotoUnitPrice: "40.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "30.00",
        calculatedEntryAmount: "600.00",
        remainingInstallments: 2,
      },
    });

    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    const resendRes = await resendProposalNotificationAction(proposal.id);
    expect(resendRes.success).toBe(true);

    const resendLog = await db.messageLog.findFirst({
      where: {
        photographerId: p.id,
        triggerEvent: "PROPOSAL_SENT",
      },
    });
    expect(resendLog).not.toBeNull();

    // Contrato assinado aguardando entrada
    await db.proposal.update({
      where: { id: proposal.id },
      data: { status: "ACCEPTED" },
    });
    await db.contract.create({
      data: {
        photographerId: p.id,
        proposalId: proposal.id,
        clientId: client.id,
        renderedContent: "Contrato teste",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "2000.00",
        status: "AWAITING_ENTRY_PAYMENT",
        signedAt: new Date(),
      },
    });

    // Cliente escolhe BOLETO para a entrada (Asaas Boleto R$ 1,99)
    createdScopePrefixes.push(`POST:/api/proposals/${proposal.publicToken}/payment-intent`);
    const entryIntentRes = await proposalPaymentIntentPOST(
      new Request(`http://localhost/api/proposals/${proposal.publicToken}/payment-intent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ method: "BOLETO" }),
      }),
      { params: Promise.resolve({ proposalToken: proposal.publicToken }) }
    );
    expect(entryIntentRes.status).toBe(200);
    const entryJson = await entryIntentRes.json();
    expect(entryJson.paymentIntent.method).toBe("BOLETO");
    expect(entryJson.paymentIntent.gatewayFee).toBe(1.99);

    // Testa também BOLETO em Pedido de Fotos Extras via Mercado Pago (R$ 3,49)
    await db.gatewayConnection.updateMany({
      where: { photographerId: p.id },
      data: { isActive: false },
    });
    await db.gatewayConnection.create({
      data: {
        photographerId: p.id,
        provider: "MERCADOPAGO",
        isActive: true,
        status: "APPROVED",
        externalAccountId: `mp_acc_${suffix}`,
        accessTokenEncrypted: encryptSecret("TEST_LOCAL_SIM_MP_BOLETO"),
        tokenExpiresAt: new Date(Date.now() + 3600 * 1000),
      },
    });
    await withServiceDb(async (tx) =>
      tx.photographer.update({
        where: { id: p.id },
        data: { activePaymentProvider: "MERCADOPAGO" },
      })
    );

    const gallery = await db.gallery.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Galeria Boleto MP",
        mode: "READY_TO_DOWNLOAD",
        status: "PENDING_EXTRA_PAY",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "50.00",
      },
    });
    const extraOrder = await db.extraPhotoOrder.create({
      data: {
        galleryId: gallery.id,
        extraPhotosCount: 2,
        unitPriceApplied: "50.00",
        totalAmount: "100.00",
        status: "PENDING",
        photoIdsJson: JSON.stringify([]),
      },
    });

    const galPin = signGalleryPinToken({
      galleryId: gallery.id,
      publicToken: gallery.publicToken,
      accessPin: "0000",
    });
    mockCookieMap.set(getGalleryPinCookieName(gallery.id), galPin);
    createdScopePrefixes.push(`POST:/api/g/${gallery.publicToken}/extra-order/pay`);

    const extraBoletoRes = await extraOrderPayPOST(
      new Request(`http://localhost/api/g/${gallery.publicToken}/extra-order/pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ method: "BOLETO", action: "create_intent" }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(extraBoletoRes.status).toBe(200);
    const extraBoletoJson = await extraBoletoRes.json();
    expect(extraBoletoJson.order.method).toBe("BOLETO");
    expect(extraBoletoJson.order.gatewayProvider).toBe("MERCADOPAGO");
    expect(extraBoletoJson.order.gatewayFee).toBe(3.49);
    expect(extraBoletoJson.order.checkoutUrl).toContain("mercadopago");
    expect(extraOrder.id).toBeTruthy();
  });

  it("Bloco 5: bloqueia approve_asaas_sandbox em produção, aplica upgrade de plano e dispara lembretes cron com deduplicação", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("Senha123!", 10);

    const admin = await db.platformAdmin.create({
      data: {
        name: "Admin Prod Gate",
        email: `admin_gate_${suffix}@fotogem.test`,
        passwordHash: passHash,
      },
    });
    createdAdminIds.push(admin.id);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafo Plano Cron",
        studioName: "Studio Cron",
        email: `cron_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511933332211",
        planTier: "START",
        storageLimitBytes: BigInt(50) * BigInt(1024 * 1024 * 1024),
        storageUsedBytes: BigInt(100) * BigInt(1024 * 1024 * 1024), // 100 GB usados
      },
    });
    createdPhotographerIds.push(p.id);

    // 1) Bloqueia approve_asaas_sandbox quando NODE_ENV=production
    vi.stubEnv("NODE_ENV", "production");
    mockSessionUser = {
      id: admin.id,
      role: "SUPER_ADMIN",
      adminId: admin.id,
    };

    const prodSandboxRes = await adminTenantPATCH(
      new Request(`http://localhost/api/admin/tenants/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve_asaas_sandbox" }),
      }),
      { params: Promise.resolve({ id: p.id }) }
    );
    expect(prodSandboxRes.status).toBe(403);
    vi.unstubAllEnvs();

    // 2) Self-Service Plan Upgrade & Over-Quota check
    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    const planListRes = await planGET();
    expect(planListRes.status).toBe(200);
    const planListJson = await planListRes.json();
    expect(planListJson.plans.length).toBeGreaterThanOrEqual(3);

    // Tentativa de upgrade gratuito START -> PRO deve bloquear com 402 e preservar START
    const upRes = await planPOST(
      new Request("http://localhost/api/photographer/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetTier: "PRO" }),
      })
    );
    expect(upRes.status).toBe(402);
    const afterAttempt = await db.photographer.findUnique({
      where: { id: p.id },
      select: { planTier: true },
    });
    expect(afterAttempt?.planTier).toBe("START");

    // Promove administrativamente para PRO (simulando liberação paga) e testa bloqueio de downgrade sobre cota
    await db.photographer.update({
      where: { id: p.id },
      data: {
        planTier: "PRO",
        storageLimitBytes: BigInt(120) * BigInt(1024 * 1024 * 1024),
      },
    });

    // Tentativa de downgrade para START (30 GB < 100 GB usados) deve bloquear com 409
    const downRes = await planPOST(
      new Request("http://localhost/api/photographer/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetTier: "START" }),
      })
    );
    expect(downRes.status).toBe(409);

    // 3) Lembretes agendados do PRD (todos os 5 eventos) + Autenticação CRON_SECRET + Deduplicação
    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Cliente Lembretes",
        email: `cli_cron_${suffix}@fotogem.test`,
        phone: "5511922221100",
      },
    });

    const now = new Date();
    const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const ago36h = new Date(now.getTime() - 36 * 60 * 60 * 1000);

    // Evento 1: Proposta expirando em 24h
    await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Proposta Vencendo",
        validUntil: in24h,
        status: "SENT",
        totalAmount: "900.00",
        includedPhotosCount: 15,
        extraPhotoUnitPrice: "30.00",
        entryPaymentType: "FULL_AMOUNT",
        entryValueConfig: "100.00",
        calculatedEntryAmount: "900.00",
      },
    });

    // Evento 2: Contrato assinado >24h sem pagamento de entrada
    const pendingProp = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Proposta Pendente Entrada",
        validUntil: new Date(now.getTime() + 10 * 24 * 3600 * 1000),
        status: "ACCEPTED",
        totalAmount: "1500.00",
        includedPhotosCount: 25,
        extraPhotoUnitPrice: "35.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "30.00",
        calculatedEntryAmount: "450.00",
      },
    });
    await db.contract.create({
      data: {
        photographerId: p.id,
        proposalId: pendingProp.id,
        clientId: client.id,
        renderedContent: "Contrato A",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "1500.00",
        status: "AWAITING_ENTRY_PAYMENT",
        signedAt: ago36h,
      },
    });

    // Evento 3 + 5: Evento em 24h + Parcela vencendo em 24h
    const activeProp = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Casamento Amanhã",
        eventDate: in24h,
        eventLocation: "Sítio das Flores",
        validUntil: new Date(now.getTime() + 10 * 24 * 3600 * 1000),
        status: "ACCEPTED",
        totalAmount: "3000.00",
        includedPhotosCount: 80,
        extraPhotoUnitPrice: "40.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "50.00",
        calculatedEntryAmount: "1500.00",
      },
    });
    const activeContract = await db.contract.create({
      data: {
        photographerId: p.id,
        proposalId: activeProp.id,
        clientId: client.id,
        renderedContent: "Contrato B",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "3000.00",
        paidAmount: "1500.00",
        status: "ACTIVE",
        signedAt: ago36h,
      },
    });
    await db.paymentTransaction.create({
      data: {
        photographerId: p.id,
        contractId: activeContract.id,
        origin: "CONTRACT_INSTALLMENT",
        method: "PIX",
        status: "PENDING",
        grossAmount: "1500.00",
        netPhotographerAmount: "1500.00",
        dueDate: in24h,
      },
    });

    // Evento 4: Galeria com selectionDeadline em 24h
    await db.gallery.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Galeria Lembrete Prazo",
        mode: "PROOFING_FIRST",
        status: "AWAITING_SELECTION",
        selectionDeadline: in24h,
        includedPhotosLimit: 20,
        baseExtraPhotoPrice: "30.00",
      },
    });

    process.env.CRON_SECRET = "super-secret-cron-test-123";

    const unauthCron = await cronNotificationsPOST(
      new Request("http://localhost/api/cron/notifications", {
        method: "POST",
        headers: { Authorization: "Bearer errado" },
      })
    );
    expect(unauthCron.status).toBe(401);

    const cronRes = await cronNotificationsPOST(
      new Request("http://localhost/api/cron/notifications", {
        method: "POST",
        headers: { Authorization: "Bearer super-secret-cron-test-123" },
      })
    );
    expect(cronRes.status).toBe(200);
    const cronJson = await cronRes.json();
    expect(cronJson.queued.proposalExpiring).toBeGreaterThanOrEqual(1);
    expect(cronJson.queued.contractPendingEntry).toBeGreaterThanOrEqual(1);
    expect(cronJson.queued.eventReminder).toBeGreaterThanOrEqual(2);
    expect(cronJson.queued.selectionDeadlineWarning).toBeGreaterThanOrEqual(1);
    expect(cronJson.queued.installmentDueReminder).toBeGreaterThanOrEqual(1);

    // Segunda execução no mesmo ciclo não deve duplicar notificações deste estúdio
    const secondSweep = await runScheduledNotificationSweep({ now });
    const logsForPhotographer = await db.messageLog.findMany({
      where: {
        photographerId: p.id,
        triggerEvent: {
          in: [
            "PROPOSAL_EXPIRING",
            "CONTRACT_SIGNED_PENDING_ENTRY",
            "EVENT_REMINDER",
            "SELECTION_DEADLINE_WARNING",
            "INSTALLMENT_DUE_REMINDER",
          ],
        },
      },
    });
    expect(logsForPhotographer.length).toBe(6);
    expect(secondSweep.queued).toBeDefined();
  });
});
