import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, withServiceDb } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import {
  buildGalleryZipArchiveKey,
} from "@/workers/zip.worker";
import {
  buildOriginalPhotoKey,
  deleteStorageObjects,
  headStorageObject,
  putStorageObjectBuffer,
} from "@/lib/r2";
import { generateTotpToken } from "@/lib/totp";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
  adminId?: string;
};

let mockSessionUser: MockSessionUser | null = null;
const mockCookieMap = new Map<string, string>();
const mockHeaderIp = "198.51.100.88";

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

import { GET as planGET, POST as planPOST } from "@/app/api/photographer/plan/route";
import { GET as agendaGET, POST as agendaPOST } from "@/app/api/photographer/agenda/route";
import { GET as calendarFeedGET } from "@/app/api/calendar/[token]/feed.ics/route";
import {
  createProposalAction,
} from "@/app/(dashboard)/proposals/actions";
import {
  archiveDeliveredGalleryAction,
  updateGalleryEditorialAction,
} from "@/app/(dashboard)/galleries/actions";
import {
  GET as downloadZipGET,
  POST as downloadZipPOST,
} from "@/app/api/g/[galleryToken]/download-zip/route";
import { POST as studio2faPOST, GET as studio2faGET } from "@/app/api/photographer/security/2fa/route";
import { GET as lgpdGET, POST as lgpdPOST } from "@/app/api/clients/[id]/lgpd/route";
import { POST as adminWebhookRetryPOST } from "@/app/api/admin/webhooks/[id]/retry/route";
import { loadPublicGalleryData } from "@/lib/public-gallery";
import { getStudioDashboardAnalytics } from "@/services/dashboard.service";
import { requestPhotographerPayout, PaymentServiceError } from "@/services/payment.service";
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

describe("Fase 2 — Evolução de Core (SaaS Billing, Agenda/.ics, ZIP Cache, Editorial/Arquivamento, Analytics, 2FA, LGPD & Webhook Retry)", () => {
  const createdPhotographerIds: string[] = [];
  const createdAdminIds: string[] = [];
  const createdWebhookIds: string[] = [];
  const storageCleanup: Array<{ bucket: "private" | "public"; key: string }> = [];

  beforeEach(() => {
    mockSessionUser = null;
    mockCookieMap.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await deleteStorageObjects(storageCleanup).catch(() => {});
    await resetRateLimitKeys([`ip:${mockHeaderIp}`]).catch(() => {});

    await withServiceDb(async (tx) => {
      if (createdWebhookIds.length > 0) {
        await tx.adminAuditLog.deleteMany({
          where: {
            targetType: "PROCESSED_WEBHOOK_EVENT",
            targetId: { in: createdWebhookIds },
          },
        });
        await tx.processedWebhookEvent.deleteMany({
          where: { id: { in: createdWebhookIds } },
        });
      }

      if (createdPhotographerIds.length > 0) {
        const ids = [...createdPhotographerIds];
        createdPhotographerIds.length = 0;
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

  it("Fluxo 1: atualiza plano SaaS com método de cobrança e reconcilia parcelas vencidas e propostas expiradas no cron", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaForte123!", 10);

    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafa Billing",
        studioName: "Estúdio Horizonte",
        email: `billing_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511988887701",
      },
    });
    createdPhotographerIds.push(photographer.id);

    mockSessionUser = {
      id: photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: photographer.id,
    };

    // Upgrade gratuito START -> PRO sem cobrança confirmada deve retornar 402
    const blockedUpgradeRes = await planPOST(
      new Request("http://localhost/api/photographer/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetTier: "PRO",
          billingMethod: "CREDIT_CARD",
        }),
      })
    );
    expect(blockedUpgradeRes.status).toBe(402);

    // Atualização do método de cobrança no plano atual deve retornar 200 sem conceder upgrade
    const planRes = await planPOST(
      new Request("http://localhost/api/photographer/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetTier: "START",
          billingMethod: "CREDIT_CARD",
        }),
      })
    );
    expect(planRes.status).toBe(200);
    const planJson = await planRes.json();
    expect(planJson.ok).toBe(true);
    expect(planJson.planTier).toBe("START");
    expect(planJson.subscription.status).toBe("ACTIVE");
    expect(planJson.subscription.billingMethod).toBe("CREDIT_CARD");

    const getRes = await planGET();
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.subscription.billingMethod).toBe("CREDIT_CARD");

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Reconciliação",
        phone: "5511977776601",
      },
    });

    const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const expiredProposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Ensaio Expirado ${suffix}`,
        totalAmount: 1500,
        calculatedEntryAmount: 1500,
        entryPaymentType: "FULL_AMOUNT",
        status: "SENT",
        validUntil: pastDate,
        includedPhotosCount: 30,
        extraPhotoUnitPrice: 25,
      },
    });

    const overdueTx = await withServiceDb((tx) =>
      tx.paymentTransaction.create({
        data: {
          photographerId: photographer.id,
          origin: "CONTRACT_INSTALLMENT",
          method: "PIX",
          gatewayProvider: "ASAAS",
          baseAmount: 500,
          grossAmount: 500,
          gatewayFee: 0,
          platformSplitFee: 12.5,
          netPhotographerAmount: 487.5,
          status: "PENDING",
          dueDate: pastDate,
        },
      })
    );

    const report = await runScheduledNotificationSweep({
      now: new Date(),
      awaitCompletion: true,
    });
    expect(report.reconciled.expiredProposalsMarked).toBeGreaterThanOrEqual(1);
    expect(report.reconciled.overduePaymentsMarked).toBeGreaterThanOrEqual(1);

    const [updatedProposal, updatedTx] = await Promise.all([
      db.proposal.findUnique({
        where: { id: expiredProposal.id },
        select: { status: true },
      }),
      db.paymentTransaction.findUnique({
        where: { id: overdueTx.id },
        select: { status: true },
      }),
    ]);

    expect(updatedProposal?.status).toBe("EXPIRED");
    expect(updatedTx?.status).toBe("OVERDUE");
  });

  it("Fluxo 2: bloqueia datas na Agenda, impede orçamento em data bloqueada, detecta conflitos e gera feed .ics", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaForte123!", 10);

    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafa Agenda",
        studioName: "Luz & Tempo Studio",
        email: `agenda_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511988887702",
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Helena Agenda",
        phone: "5511977776602",
      },
    });

    mockSessionUser = {
      id: photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: photographer.id,
    };

    const blockRes = await agendaPOST(
      new Request("http://localhost/api/photographer/agenda", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_blocked_date",
          date: "2027-07-18",
          reason: "Congresso Brasileiro de Fotografia",
        }),
      })
    );
    expect(blockRes.status).toBe(200);
    const blockJson = await blockRes.json();
    expect(blockJson.ok).toBe(true);
    expect(blockJson.blockedDates).toHaveLength(1);

    // Tentativa de criar proposta na data bloqueada deve falhar
    const blockedProposal = await createProposalAction({
      clientId: client.id,
      title: "Casamento em Data Bloqueada",
      eventDate: "2027-07-18",
      eventLocation: "Campinas/SP",
      totalAmount: 4200,
      entryPaymentType: "FULL_AMOUNT",
      entryValueConfig: 100,
      remainingInstallments: 1,
      allowCreditCard: true,
      maxCardInstallments: 6,
      optionalAddons: [],
      validUntil: "2027-07-10",
      includedPhotosCount: 80,
      extraPhotoUnitPrice: 20,
      sendNow: false,
    });
    expect(blockedProposal.success).toBe(false);
    expect(blockedProposal.error).toContain("bloqueada na agenda");

    // Cria dois eventos aceitos no mesmo dia 2027-08-14 para testar detector de double-booking
    await db.proposal.createMany({
      data: [
        {
          photographerId: photographer.id,
          clientId: client.id,
          title: "Ensaio Gestante Manhã",
          eventDate: new Date("2027-08-14T12:00:00.000Z"),
          eventLocation: "Parque Ibirapuera",
          totalAmount: 1800,
          calculatedEntryAmount: 1800,
          entryPaymentType: "FULL_AMOUNT",
          status: "ACCEPTED",
          validUntil: new Date("2027-08-01T12:00:00.000Z"),
          includedPhotosCount: 40,
          extraPhotoUnitPrice: 25,
        },
        {
          photographerId: photographer.id,
          clientId: client.id,
          title: "Casamento Tarde",
          eventDate: new Date("2027-08-14T12:00:00.000Z"),
          eventLocation: "Espaço Vila Nova",
          totalAmount: 5400,
          calculatedEntryAmount: 5400,
          entryPaymentType: "FULL_AMOUNT",
          status: "ACCEPTED",
          validUntil: new Date("2027-08-01T12:00:00.000Z"),
          includedPhotosCount: 120,
          extraPhotoUnitPrice: 25,
        },
      ],
    });

    const agendaRes = await agendaGET();
    expect(agendaRes.status).toBe(200);
    const agendaJson = await agendaRes.json();
    expect(agendaJson.calendarFeedToken).toBeTruthy();
    expect(agendaJson.conflicts["2027-08-14"]).toContain(
      "2 ensaios confirmados na mesma data"
    );

    // Sem sessão autenticada, o feed público tokenizado deve responder text/calendar
    mockSessionUser = null;
    const icsRes = await calendarFeedGET(
      new Request(`http://localhost/api/calendar/${agendaJson.calendarFeedToken}/feed.ics`),
      { params: Promise.resolve({ token: agendaJson.calendarFeedToken }) }
    );
    expect(icsRes.status).toBe(200);
    expect(icsRes.headers.get("Content-Type")).toContain("text/calendar");
    const icsBody = await icsRes.text();
    expect(icsBody).toContain("BEGIN:VCALENDAR");
    expect(icsBody).toContain("Congresso Brasileiro de Fotografia");
    expect(icsBody).toContain("Casamento Tarde");
  });

  it("Fluxo 3: gera e reutiliza cache .ZIP em R2, personaliza capa/boas-vindas editorial e arquiva galeria liberando R2", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaForte123!", 10);

    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafa Editorial",
        studioName: "Atelier Luz Clara",
        email: `editorial_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511988887703",
        storageUsedBytes: BigInt(10000),
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Marina Editorial",
        phone: "5511977776603",
      },
    });

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Ensaio Campo ${suffix}`,
        mode: "READY_TO_DOWNLOAD",
        status: "DELIVERED",
        requireContractPaidToDownload: false,
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: 20,
        deliveredAt: new Date(),
      },
    });

    const p1Id = `p1_${suffix}`;
    const p2Id = `p2_${suffix}`;
    const key1 = buildOriginalPhotoKey(photographer.id, gallery.id, p1Id, "jpg");
    const key2 = buildOriginalPhotoKey(photographer.id, gallery.id, p2Id, "jpg");
    const imgBuf1 = Buffer.from(`fake-jpeg-data-1-${suffix}`, "utf8");
    const imgBuf2 = Buffer.from(`fake-jpeg-data-2-${suffix}`, "utf8");

    await putStorageObjectBuffer({
      bucket: "private",
      key: key1,
      buffer: imgBuf1,
      contentType: "image/jpeg",
    });
    await putStorageObjectBuffer({
      bucket: "private",
      key: key2,
      buffer: imgBuf2,
      contentType: "image/jpeg",
    });
    storageCleanup.push(
      { bucket: "private", key: key1 },
      { bucket: "private", key: key2 }
    );

    const [photo1, photo2] = await Promise.all([
      db.galleryPhoto.create({
        data: {
          id: p1Id,
          galleryId: gallery.id,
          originalFilename: "DSC_0001.jpg",
          originalStorageKey: key1,
          thumbUrl: `/api/r2-public/tenants/${photographer.id}/galleries/${gallery.id}/thumbs/${p1Id}.webp`,
          previewWatermarkUrl: `/api/r2-public/tenants/${photographer.id}/galleries/${gallery.id}/previews/${p1Id}.webp`,
          fileSizeBytes: BigInt(4000),
          selectionState: "SELECTED_INCLUDED",
          isUnlockedForDownload: true,
        },
      }),
      db.galleryPhoto.create({
        data: {
          id: p2Id,
          galleryId: gallery.id,
          originalFilename: "DSC_0002.jpg",
          originalStorageKey: key2,
          thumbUrl: `/api/r2-public/tenants/${photographer.id}/galleries/${gallery.id}/thumbs/${p2Id}.webp`,
          previewWatermarkUrl: `/api/r2-public/tenants/${photographer.id}/galleries/${gallery.id}/previews/${p2Id}.webp`,
          fileSizeBytes: BigInt(6000),
          selectionState: "SELECTED_INCLUDED",
          isUnlockedForDownload: true,
        },
      }),
    ]);

    // 3a) Cache .ZIP via POST (MISS -> HIT) e GET (HIT)
    const prep1 = await downloadZipPOST(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`, {
        method: "POST",
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(prep1.status).toBe(200);
    const prep1Json = await prep1.json();
    expect(prep1Json.ok).toBe(true);
    expect(prep1Json.cached).toBe(false);
    expect(prep1Json.filesCount).toBe(2);
    storageCleanup.push({ bucket: "private", key: prep1Json.archiveKey });

    const prep2 = await downloadZipPOST(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`, {
        method: "POST",
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    const prep2Json = await prep2.json();
    expect(prep2Json.cached).toBe(true);
    expect(prep2Json.archiveKey).toBe(prep1Json.archiveKey);

    const zipDownload = await downloadZipGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(zipDownload.status).toBe(200);
    expect(zipDownload.headers.get("X-Zip-Cache")).toBe("HIT");
    expect(zipDownload.headers.get("Content-Type")).toBe("application/zip");
    const zipBytes = Buffer.from(await zipDownload.arrayBuffer());
    expect(zipBytes.length).toBeGreaterThan(30);

    // 3b) Personalização editorial (capa + mensagem de boas-vindas)
    mockSessionUser = {
      id: photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: photographer.id,
    };

    const editorialRes = await updateGalleryEditorialAction(gallery.id, {
      coverPhotoId: photo2.id,
      welcomeMessage: "Que alegria celebrar esse dia com vocês!",
    });
    expect(editorialRes.ok).toBe(true);

    const publicView = await loadPublicGalleryData(gallery.publicToken);
    expect(publicView?.coverBannerUrl).toBe(photo2.previewWatermarkUrl);
    expect(publicView?.welcomeMessage).toBe(
      "Que alegria celebrar esse dia com vocês!"
    );

    // 3c) Arquivamento da galeria entregue apaga originais + ZIP no bucket privado e libera cota
    const archiveRes = await archiveDeliveredGalleryAction(gallery.id);
    expect(archiveRes.ok).toBe(true);
    expect(archiveRes.freedBytes).toBe(10000);
    expect(archiveRes.removedFilesCount).toBeGreaterThanOrEqual(3);

    const [head1, head2, updatedGallery, updatedPhoto1, updatedPhotographer] =
      await Promise.all([
        headStorageObject("private", key1),
        headStorageObject("private", key2),
        db.gallery.findUnique({
          where: { id: gallery.id },
          select: { status: true, archivedAt: true, zipArchiveKey: true },
        }),
        db.galleryPhoto.findUnique({
          where: { id: photo1.id },
          select: { isUnlockedForDownload: true },
        }),
        db.photographer.findUnique({
          where: { id: photographer.id },
          select: { storageUsedBytes: true },
        }),
      ]);

    expect(head1.exists).toBe(false);
    expect(head2.exists).toBe(false);
    expect(updatedGallery?.status).toBe("ARCHIVED");
    expect(updatedGallery?.archivedAt).not.toBeNull();
    expect(updatedGallery?.zipArchiveKey).toBeNull();
    expect(updatedPhoto1?.isUnlockedForDownload).toBe(false);
    expect(Number(updatedPhotographer?.storageUsedBytes ?? -1)).toBe(0);

    // Garantir cleanup de eventual key de cache extra
    storageCleanup.push({
      bucket: "private",
      key: buildGalleryZipArchiveKey(photographer.id, gallery.id, "noop"),
    });
  });

  it("Fluxo 4: ativa 2FA TOTP do estúdio, exige código nos saques, exporta/anonimiza LGPD e reprocessa webhook no Admin + Analytics", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaForte123!", 10);

    const [photographer, otherPhotographer, admin] = await Promise.all([
      db.photographer.create({
        data: {
          name: "Fotógrafa Segura",
          studioName: "Estúdio Cofre",
          email: `segura_${suffix}@fotogem.test`,
          passwordHash: passHash,
          cpfCnpj: generateValidCpf(),
          phone: "5511988887704",
          pixKeyType: "EMAIL",
          pixKey: `pix_${suffix}@fotogem.test`,
        },
      }),
      db.photographer.create({
        data: {
          name: "Fotógrafa Estranha",
          email: `estranha_${suffix}@fotogem.test`,
          passwordHash: passHash,
          cpfCnpj: generateValidCpf(),
          phone: "5511988887705",
        },
      }),
      db.platformAdmin.create({
        data: {
          name: "Admin Auditoria",
          email: `admin_${suffix}@fotogem.test`,
          passwordHash: passHash,
          isActive: true,
        },
      }),
    ]);
    createdPhotographerIds.push(photographer.id, otherPhotographer.id);
    createdAdminIds.push(admin.id);

    mockSessionUser = {
      id: photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: photographer.id,
    };

    // 4a) Setup + Enable 2FA Estúdio
    const setupRes = await studio2faPOST(
      new Request("http://localhost/api/photographer/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      })
    );
    expect(setupRes.status).toBe(200);
    const setupJson = await setupRes.json();
    expect(setupJson.setupToken).toBeTruthy();
    expect(setupJson.secret).toBeTruthy();
    expect(setupJson.qrDataUrl).toContain("data:image/png;base64,");

    const liveCode = generateTotpToken({ secret: setupJson.secret });
    const enableRes = await studio2faPOST(
      new Request("http://localhost/api/photographer/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "enable",
          setupToken: setupJson.setupToken,
          totpCode: liveCode,
        }),
      })
    );
    expect(enableRes.status).toBe(200);
    expect((await enableRes.json()).twoFactorEnabled).toBe(true);

    const status2faRes = await studio2faGET();
    expect((await status2faRes.json()).enabled).toBe(true);

    // Tentativa de saque sem TOTP ou com código errado deve falhar com 403
    await expect(
      requestPhotographerPayout(photographer.id, {
        amount: 150,
        description: "Saque sem TOTP",
      })
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      requestPhotographerPayout(photographer.id, {
        amount: 150,
        description: "Saque TOTP inválido",
        totpCode: "000000",
      })
    ).rejects.toThrow(PaymentServiceError);

    // Replay imediato com o mesmo código usado no enable deve ser bloqueado com 403
    const replayDisableRes = await studio2faPOST(
      new Request("http://localhost/api/photographer/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "disable",
          totpCode: liveCode,
        }),
      })
    );
    expect(replayDisableRes.status).toBe(403);

    // Desativa 2FA com código válido do próximo passo TOTP (sem replay)
    const nextStepCode = generateTotpToken({
      secret: setupJson.secret,
      timestampMs: Date.now() + 30_000,
    });
    const disableRes = await studio2faPOST(
      new Request("http://localhost/api/photographer/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "disable",
          totpCode: nextStepCode,
        }),
      })
    );
    expect(disableRes.status).toBe(200);
    expect((await disableRes.json()).twoFactorEnabled).toBe(false);

    // 4b) Exportação e Anonimização LGPD de Cliente + Isolamento Multi-Tenant
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Juliana Portabilidade",
        email: `juliana_${suffix}@cliente.test`,
        phone: "5511966665544",
        cpf: generateValidCpf(),
        address: "Rua das Acácias, 120",
        city: "São Paulo",
        state: "SP",
      },
    });

    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Ensaio Família Parque",
        totalAmount: 2000,
        calculatedEntryAmount: 2000,
        entryPaymentType: "FULL_AMOUNT",
        status: "ACCEPTED",
        validUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        includedPhotosCount: 40,
        extraPhotoUnitPrice: 30,
      },
    });

    await withServiceDb((tx) =>
      tx.paymentTransaction.create({
        data: {
          photographerId: photographer.id,
          origin: "CONTRACT_ENTRY",
          method: "PIX",
          gatewayProvider: "ASAAS",
          baseAmount: 2000,
          grossAmount: 2000,
          gatewayFee: 1.99,
          platformSplitFee: 50,
          netPhotographerAmount: 1948.01,
          status: "RECEIVED",
          dueDate: new Date(),
          paidAt: new Date(),
        },
      })
    );

    // Outro fotógrafo não pode exportar nem anonimizar cliente alheio
    mockSessionUser = {
      id: otherPhotographer.id,
      role: "PHOTOGRAPHER",
      photographerId: otherPhotographer.id,
    };
    const crossExport = await lgpdGET(
      new Request(`http://localhost/api/clients/${client.id}/lgpd`),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(crossExport.status).toBe(404);

    // Dono do estúdio exporta JSON LGPD e anonimiza PII preservando contrato/orçamento
    mockSessionUser = {
      id: photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: photographer.id,
    };
    const ownExport = await lgpdGET(
      new Request(`http://localhost/api/clients/${client.id}/lgpd`),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(ownExport.status).toBe(200);
    expect(ownExport.headers.get("Content-Disposition")).toContain(
      `lgpd-cliente-${client.id}.json`
    );
    const exportedJson = await ownExport.json();
    expect(exportedJson.client.name).toBe("Juliana Portabilidade");
    expect(exportedJson.proposals).toHaveLength(1);

    const anonRes = await lgpdPOST(
      new Request(`http://localhost/api/clients/${client.id}/lgpd`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(anonRes.status).toBe(200);
    const anonJson = await anonRes.json();
    expect(anonJson.client.name).toBe("Titular Anonimizado (LGPD)");
    expect(anonJson.client.email).toBeNull();
    expect(anonJson.client.cpf).toBeNull();

    const preservedProposal = await db.proposal.findUnique({
      where: { id: proposal.id },
      select: { id: true, totalAmount: true },
    });
    expect(Number(preservedProposal?.totalAmount)).toBe(2000);

    // 4c) Analytics Comercial Breakdown
    const analytics = await getStudioDashboardAnalytics(photographer.id);
    expect(analytics.commercialBreakdown.byMethod[0]?.method).toBe("PIX");
    expect(analytics.commercialBreakdown.byMethod[0]?.grossRevenue).toBe(2000);
    expect(analytics.commercialBreakdown.byGateway[0]?.provider).toBe("ASAAS");

    // 4d) Admin Webhook Retry + Trilha de Auditoria
    const failedEvent = await db.processedWebhookEvent.create({
      data: {
        eventKey: `asaas:retry_test_${suffix}`,
        provider: "asaas",
        externalId: `evt_${suffix}`,
        eventType: "PAYMENT_RECEIVED",
        payloadHash: crypto.createHash("sha256").update(`{}`).digest("hex"),
        payloadJson: JSON.stringify({
          id: `evt_${suffix}`,
          event: "PAYMENT_RECEIVED",
          payment: { id: `pay_nonexistent_${suffix}` },
        }),
        status: "FAILED",
        attempts: 1,
        lastError: "Timeout simulado",
      },
    });
    createdWebhookIds.push(failedEvent.id);

    mockSessionUser = {
      id: admin.id,
      role: "SUPER_ADMIN",
      adminId: admin.id,
    };
    const retryRes = await adminWebhookRetryPOST(
      new Request(`http://localhost/api/admin/webhooks/${failedEvent.id}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: failedEvent.id }) }
    );
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.ok).toBe(true);

    const updatedEvent = await db.processedWebhookEvent.findUnique({
      where: { id: failedEvent.id },
      select: { attempts: true, status: true },
    });
    expect(updatedEvent?.attempts).toBe(2);
    expect(updatedEvent?.status).not.toBe("FAILED");
  });
});
