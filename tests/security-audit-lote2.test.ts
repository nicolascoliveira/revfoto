import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyPhotographerLoginCredentials } from "@/lib/auth-credentials";
import { buildStudioCalendarIcs } from "@/lib/calendar-ics";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { renderStudioMessageTemplate } from "@/lib/message-templates";
import {
  deleteStorageObjects,
  headStorageObject,
  putStorageObjectBuffer,
} from "@/lib/r2";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import {
  closeTotpRedis,
  generateTotpSecret,
  generateTotpToken,
} from "@/lib/totp";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { sanitizeZipEntryFilename } from "@/lib/zip";
import {
  assertSafeRasterImageBuffer,
  normalizePhotographerWatermarkPng,
} from "@/services/image-processing.service";
import {
  retryPayoutTransferAsAdmin,
  updatePhotographerPixKey,
} from "@/services/payment.service";

let mockSessionPhotographerId: string | null = null;
let mockSessionVersion: number | undefined = undefined;

vi.mock("@/auth", () => ({
  auth: vi.fn(async () =>
    mockSessionPhotographerId
      ? {
          user: {
            id: mockSessionPhotographerId,
            role: "PHOTOGRAPHER",
            photographerId: mockSessionPhotographerId,
            ...(typeof mockSessionVersion === "number"
              ? { sessionVersion: mockSessionVersion }
              : {}),
          },
        }
      : null
  ),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { updateGalleryAction } from "@/app/(dashboard)/galleries/actions";
import { GET as calendarFeedGET } from "@/app/api/calendar/[token]/feed.ics/route";
import { POST as payoutsPOST } from "@/app/api/finance/payouts/route";
import { POST as downloadZipPOST } from "@/app/api/g/[galleryToken]/download-zip/route";
import { POST as finalsConfirmPOST } from "@/app/api/galleries/[id]/finals/confirm/route";
import { POST as proposalSignPOST } from "@/app/api/proposals/[proposalToken]/sign/route";

describe("Auditoria de Segurança — Lote 2 (Altas, Médias e Baixas)", () => {
  const createdPhotographerIds: string[] = [];
  const rateLimitKeysToClean: string[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockSessionPhotographerId = null;
    mockSessionVersion = undefined;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (rateLimitKeysToClean.length > 0) {
      await resetRateLimitKeys([...rateLimitKeysToClean]).catch(() => undefined);
      rateLimitKeysToClean.length = 0;
    }

    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      createdPhotographerIds.length = 0;

      await db.adminAuditLog.deleteMany({
        where: { targetId: { in: ids } },
      });
      await db.studioNotification.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.messageLog.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.payoutRequest.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.paymentTransaction.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.extraPhotoOrder.deleteMany({
        where: { gallery: { photographerId: { in: ids } } },
      });
      await db.galleryPhoto.deleteMany({
        where: { gallery: { photographerId: { in: ids } } },
      });
      await db.gallery.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.contract.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.proposal.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.client.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.photographer.deleteMany({
        where: { id: { in: ids } },
      });
    }
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeTotpRedis();
    await closeRateLimitRedis();
    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
  });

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

  async function seedPhotographer(overrides?: {
    storageLimitBytes?: bigint;
    storageUsedBytes?: bigint;
    accountStatus?: "ACTIVE" | "SUSPENDED";
  }) {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Estúdio Lote 2",
        studioName: "Estúdio Lote 2",
        email: `sec_lote2_${uniq}@test.local`,
        passwordHash: await bcrypt.hash("SenhaForte123!", 10),
        cpfCnpj: generateValidCpf(),
        phone: "5511999992222",
        planTier: "START",
        accountStatus: overrides?.accountStatus ?? "ACTIVE",
        storageLimitBytes:
          overrides?.storageLimitBytes ?? BigInt(30) * BigInt(1024 * 1024 * 1024),
        storageUsedBytes: overrides?.storageUsedBytes ?? BigInt(0),
      },
    });
    createdPhotographerIds.push(photographer.id);
    return photographer;
  }

  it("A-01: exige 2FA TOTP no login do fotógrafo e bloqueia reuso do mesmo código (anti-replay)", async () => {
    const secret = generateTotpSecret();
    const photographer = await seedPhotographer();
    await db.photographer.update({
      where: { id: photographer.id },
      data: {
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: encryptSecret(secret),
      },
    });

    const ip = `10.10.2.${crypto.randomInt(2, 250)}`;
    rateLimitKeysToClean.push(
      `rl:auth:photographer:ip:${ip}`,
      `rl:auth:photographer:email:${photographer.email}`
    );

    const noTotp = await verifyPhotographerLoginCredentials(
      { email: photographer.email, password: "SenhaForte123!" },
      { headers: new Headers({ "x-forwarded-for": ip }) }
    );
    expect(noTotp.ok).toBe(false);
    if (!noTotp.ok) {
      expect(noTotp.errorCode).toBe("two_factor_required");
    }

    const baseTimeMs = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(baseTimeMs);
    const liveCode = generateTotpToken({ secret, timestampMs: baseTimeMs });

    const firstAttempt = await verifyPhotographerLoginCredentials(
      {
        email: photographer.email,
        password: "SenhaForte123!",
        totpCode: liveCode,
      },
      { headers: new Headers({ "x-forwarded-for": ip }) }
    );
    expect(firstAttempt.ok).toBe(true);
    if (firstAttempt.ok) {
      expect(firstAttempt.user.twoFactorEnabled).toBe(true);
      expect(firstAttempt.user.sessionVersion).toBe(1);
    }

    const replayAttempt = await verifyPhotographerLoginCredentials(
      {
        email: photographer.email,
        password: "SenhaForte123!",
        totpCode: liveCode,
      },
      { headers: new Headers({ "x-forwarded-for": ip }) }
    );
    expect(replayAttempt.ok).toBe(false);
    if (!replayAttempt.ok) {
      expect(replayAttempt.errorCode).toBe("invalid_two_factor");
    }

    const nextStepMs = baseTimeMs + 30_000;
    vi.spyOn(Date, "now").mockReturnValue(nextStepMs);
    const nextCode = generateTotpToken({ secret, timestampMs: nextStepMs });
    const nextAttempt = await verifyPhotographerLoginCredentials(
      {
        email: photographer.email,
        password: "SenhaForte123!",
        totpCode: nextCode,
      },
      { headers: new Headers({ "x-forwarded-for": ip }) }
    );
    expect(nextAttempt.ok).toBe(true);
  });

  it("A-01: exige TOTP ao alterar chave Pix e usa destinationPixKey congelada em retryPayoutTransferAsAdmin", async () => {
    const secret = generateTotpSecret();
    const photographer = await seedPhotographer();
    const initialCpf = generateValidCpf();
    const newCpf = generateValidCpf();

    await db.photographer.update({
      where: { id: photographer.id },
      data: {
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: encryptSecret(secret),
        pixKeyType: "CPF",
        pixKey: initialCpf,
        asaasAccountId: "acc_test_lote2",
        asaasApiKeyEncrypted: encryptSecret("$aact_local_sim_lote2"),
      },
    });

    await expect(
      updatePhotographerPixKey(photographer.id, {
        pixKeyType: "CPF",
        pixKey: newCpf,
      })
    ).rejects.toMatchObject({ status: 403 });

    const nowMs = 1_700_000_120_000;
    vi.spyOn(Date, "now").mockReturnValue(nowMs);
    const code = generateTotpToken({ secret, timestampMs: nowMs });

    const updatedPix = await updatePhotographerPixKey(photographer.id, {
      pixKeyType: "CPF",
      pixKey: newCpf,
      totpCode: code,
    });
    expect(updatedPix.pixKey).toBe(newCpf);

    const payout = await db.payoutRequest.create({
      data: {
        photographerId: photographer.id,
        amount: "150.00",
        status: "FAILED",
        destinationPixKey: `CPF: ${initialCpf}`,
        gatewayIdempotencyKey: crypto.randomUUID(),
        failureReason: "Timeout temporário",
      },
    });

    const retried = await retryPayoutTransferAsAdmin(payout.id);
    expect(retried.payout.destinationPixKey).toBe(`CPF: ${initialCpf}`);
  });

  it("A-01: aplica rate limit (HTTP 429) no POST /api/finance/payouts", async () => {
    const photographer = await seedPhotographer();
    mockSessionPhotographerId = photographer.id;
    const ip = `10.10.3.${crypto.randomInt(2, 250)}`;
    rateLimitKeysToClean.push(
      `rl:payouts:photographer:${photographer.id}`,
      `rl:payouts:ip:${ip}`
    );

    let lastStatus = 200;
    for (let i = 0; i < 9; i++) {
      const res = await payoutsPOST(
        new Request("http://localhost/api/finance/payouts", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": ip,
          },
          body: JSON.stringify({ amount: 50 }),
        })
      );
      lastStatus = res.status;
    }

    expect(lastStatus).toBe(429);
  });

  it("A-03: invalida sessão antiga (HTTP 401) quando sessionVersion é incrementada", async () => {
    const photographer = await seedPhotographer();
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Sessão",
        email: `cli_${Date.now()}@test.local`,
        phone: "5511988887777",
      },
    });
    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Sessão",
        publicToken: `gal_${crypto.randomBytes(8).toString("hex")}`,
        mode: "PROOFING_FIRST",
        status: "IN_POST_PRODUCTION",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "20.00",
      },
    });

    mockSessionPhotographerId = photographer.id;
    mockSessionVersion = 1;

    await db.photographer.update({
      where: { id: photographer.id },
      data: { sessionVersion: { increment: 1 } },
    });

    const res = await finalsConfirmPOST(
      new Request(`http://localhost/api/galleries/${gallery.id}/finals/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          photoId: "foto-inexistente",
          finalKey: `tenants/${photographer.id}/galleries/${gallery.id}/finals/f1.jpg`,
          fileSizeBytes: 100,
        }),
      }),
      { params: Promise.resolve({ id: gallery.id }) }
    );

    expect(res.status).toBe(401);
  });

  it("A-07: finals/confirm cobra delta de cota no re-upload, retorna 413 e exclui arquivo anterior", async () => {
    const photographer = await seedPhotographer({
      storageLimitBytes: BigInt(300),
      storageUsedBytes: BigInt(100),
    });
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Cota",
        email: `cli_quota_${Date.now()}@test.local`,
        phone: "5511988887777",
      },
    });
    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Cota",
        publicToken: `gal_${crypto.randomBytes(8).toString("hex")}`,
        mode: "PROOFING_FIRST",
        status: "IN_POST_PRODUCTION",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "20.00",
      },
    });
    const origKey = `tenants/${photographer.id}/galleries/${gallery.id}/originals/orig.jpg`;
    const photo = await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "orig.jpg",
        originalStorageKey: origKey,
        thumbUrl: "https://cdn.example.local/t.webp",
        previewWatermarkUrl: "https://cdn.example.local/p.webp",
        fileSizeBytes: BigInt(100),
      },
    });

    const finalKey1 = `tenants/${photographer.id}/galleries/${gallery.id}/finals/${photo.id}.v1.jpg`;
    const finalKey2 = `tenants/${photographer.id}/galleries/${gallery.id}/finals/${photo.id}.v2.jpg`;
    const finalKey3 = `tenants/${photographer.id}/galleries/${gallery.id}/finals/${photo.id}.v3.jpg`;

    await putStorageObjectBuffer({
      bucket: "private",
      key: finalKey1,
      buffer: Buffer.alloc(100, 1),
      contentType: "image/jpeg",
    });
    await putStorageObjectBuffer({
      bucket: "private",
      key: finalKey2,
      buffer: Buffer.alloc(400, 2),
      contentType: "image/jpeg",
    });
    await putStorageObjectBuffer({
      bucket: "private",
      key: finalKey3,
      buffer: Buffer.alloc(150, 3),
      contentType: "image/jpeg",
    });

    mockSessionPhotographerId = photographer.id;

    try {
      const res1 = await finalsConfirmPOST(
        new Request(`http://localhost/api/galleries/${gallery.id}/finals/confirm`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            photoId: photo.id,
            finalKey: finalKey1,
            fileSizeBytes: 100,
          }),
        }),
        { params: Promise.resolve({ id: gallery.id }) }
      );
      expect(res1.status).toBe(200);

      // Re-upload com delta +300 (total usado iria a 500 > limite 300) => 413 e apaga finalKey2
      const res2 = await finalsConfirmPOST(
        new Request(`http://localhost/api/galleries/${gallery.id}/finals/confirm`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            photoId: photo.id,
            finalKey: finalKey2,
            fileSizeBytes: 400,
          }),
        }),
        { params: Promise.resolve({ id: gallery.id }) }
      );
      expect(res2.status).toBe(413);
      const head2 = await headStorageObject("private", finalKey2);
      expect(head2.exists).toBe(false);

      // Re-upload dentro da cota (delta +50 => usado 250 <= 300) => 200 e exclui finalKey1
      const res3 = await finalsConfirmPOST(
        new Request(`http://localhost/api/galleries/${gallery.id}/finals/confirm`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            photoId: photo.id,
            finalKey: finalKey3,
            fileSizeBytes: 150,
          }),
        }),
        { params: Promise.resolve({ id: gallery.id }) }
      );
      expect(res3.status).toBe(200);

      const head1After = await headStorageObject("private", finalKey1);
      expect(head1After.exists).toBe(false);

      const refreshedPhotographer = await db.photographer.findUnique({
        where: { id: photographer.id },
        select: { storageUsedBytes: true },
      });
      expect(refreshedPhotographer?.storageUsedBytes).toBe(BigInt(250));
    } finally {
      await deleteStorageObjects([
        { bucket: "private", key: finalKey1 },
        { bucket: "private", key: finalKey2 },
        { bucket: "private", key: finalKey3 },
      ]).catch(() => undefined);
    }
  });

  it("A-07: updateGalleryAction bloqueia troca de mode após existência de fotos", async () => {
    const photographer = await seedPhotographer();
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Modo",
        email: `cli_mode_${Date.now()}@test.local`,
        phone: "5511988887777",
      },
    });
    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Modo Travado",
        publicToken: `gal_${crypto.randomBytes(8).toString("hex")}`,
        mode: "PROOFING_FIRST",
        status: "AWAITING_SELECTION",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "20.00",
      },
    });
    await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "foto.jpg",
        originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/foto.jpg`,
        thumbUrl: "https://cdn.example.local/t.webp",
        previewWatermarkUrl: "https://cdn.example.local/p.webp",
        fileSizeBytes: BigInt(100),
      },
    });

    mockSessionPhotographerId = photographer.id;

    const result = await updateGalleryAction(gallery.id, {
      title: "Galeria Modo Travado",
      clientId: client.id,
      mode: "READY_TO_DOWNLOAD",
      includedPhotosLimit: 5,
      baseExtraPhotoPrice: 20,
      requireContractPaidToDownload: false,
      applyWatermark: true,
      pricingTiers: [],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("modo da galeria");
    }
  });

  it("A-08: rejeita SVG em Sharp, sanitiza '..' no ZIP e omite archiveKey do POST download-zip", async () => {
    const svgBuffer = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>`,
      "utf8"
    );
    await expect(assertSafeRasterImageBuffer(svgBuffer)).rejects.toThrow();
    await expect(normalizePhotographerWatermarkPng(svgBuffer)).rejects.toThrow();

    expect(sanitizeZipEntryFilename("../evil.txt")).toBe("evil.txt");
    expect(sanitizeZipEntryFilename("..")).toBe("arquivo.bin");
    expect(sanitizeZipEntryFilename(".")).toBe("arquivo.bin");

    const photographer = await seedPhotographer();
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Zip",
        email: `cli_zip_${Date.now()}@test.local`,
        phone: "5511988887777",
      },
    });
    const publicToken = `gal_${crypto.randomBytes(8).toString("hex")}`;
    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Zip Seguro",
        publicToken,
        mode: "READY_TO_DOWNLOAD",
        status: "DELIVERED",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "20.00",
        requireContractPaidToDownload: false,
      },
    });
    const photoKey = `tenants/${photographer.id}/galleries/${gallery.id}/originals/foto1.jpg`;
    await putStorageObjectBuffer({
      bucket: "private",
      key: photoKey,
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      contentType: "image/jpeg",
    });
    await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "foto1.jpg",
        originalStorageKey: photoKey,
        thumbUrl: "https://cdn.example.local/t.webp",
        previewWatermarkUrl: "https://cdn.example.local/p.webp",
        fileSizeBytes: BigInt(4),
        selectionState: "SELECTED_INCLUDED",
        isUnlockedForDownload: true,
      },
    });

    const ip = `10.10.4.${crypto.randomInt(2, 250)}`;
    rateLimitKeysToClean.push(`rl:gallery-zip-prepare:${publicToken}:${ip}`);

    try {
      const res = await downloadZipPOST(
        new Request(`http://localhost/api/g/${publicToken}/download-zip`, {
          method: "POST",
          headers: { "x-forwarded-for": ip },
        }),
        { params: Promise.resolve({ galleryToken: publicToken }) }
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.ok).toBe(true);
      expect("archiveKey" in body).toBe(false);
    } finally {
      const updatedGallery = await db.gallery.findUnique({
        where: { id: gallery.id },
        select: { zipArchiveKey: true },
      });
      await deleteStorageObjects([
        { bucket: "private", key: photoKey },
        ...(updatedGallery?.zipArchiveKey
          ? [{ bucket: "private" as const, key: updatedGallery.zipArchiveKey }]
          : []),
      ]).catch(() => undefined);
    }
  });

  it("M-04: bloqueia assinatura de proposta em status DRAFT ou expirada sob lock transacional", async () => {
    const photographer = await seedPhotographer();
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Proposta",
        email: `cli_prop_${Date.now()}@test.local`,
        phone: "5511988887777",
      },
    });

    const draftToken = `prop_draft_${crypto.randomBytes(6).toString("hex")}`;
    await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        publicToken: draftToken,
        title: "Ensaio Rascunho",
        includedPhotosCount: 10,
        extraPhotoUnitPrice: "20.00",
        totalAmount: "500.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "50.00",
        calculatedEntryAmount: "250.00",
        remainingInstallments: 1,
        validUntil: new Date(Date.now() + 86_400_000),
        status: "DRAFT",
      },
    });

    const expiredToken = `prop_exp_${crypto.randomBytes(6).toString("hex")}`;
    await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        publicToken: expiredToken,
        title: "Ensaio Expirado",
        includedPhotosCount: 10,
        extraPhotoUnitPrice: "20.00",
        totalAmount: "500.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "50.00",
        calculatedEntryAmount: "250.00",
        remainingInstallments: 1,
        validUntil: new Date(Date.now() - 86_400_000),
        status: "SENT",
      },
    });

    const payload = {
      name: "Cliente Proposta",
      email: `cli_prop_${Date.now()}@test.local`,
      phone: "11999998888",
      cpf: generateValidCpf(),
      address: "Rua Teste, 123",
      city: "São Paulo",
      state: "SP",
      zipCode: "01001000",
      acceptedTerms: true,
    };

    const resDraft = await proposalSignPOST(
      new Request(`http://localhost/api/proposals/${draftToken}/sign`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ proposalToken: draftToken }) }
    );
    expect(resDraft.status).toBe(409);

    const resExpired = await proposalSignPOST(
      new Request(`http://localhost/api/proposals/${expiredToken}/sign`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ proposalToken: expiredToken }) }
    );
    expect(resExpired.status).toBe(410);
  });

  it("M-05 & B-03: escapa CR em .ics, retorna 404 para conta SUSPENDED no feed.ics e ignora chaves de prototype em templates", async () => {
    const ics = buildStudioCalendarIcs({
      studioName: "Estúdio\rINJECTED:LINE",
      shoots: [
        {
          id: "s1",
          title: "Ensaio\rFAKE:PROP",
          clientName: "Ana",
          date: "2026-12-20",
          status: "ACCEPTED",
        },
      ],
      galleries: [],
      payments: [],
      blockedDates: [],
    });
    expect(ics).toContain("X-WR-CALNAME:Estúdio\\nINJECTED:LINE - Agendo Enquadra");
    expect(ics).not.toContain("\rINJECTED");
    expect(ics).not.toContain("\rFAKE");

    const feedToken = `feed_${crypto.randomBytes(12).toString("hex")}`;
    const photographer = await seedPhotographer({ accountStatus: "SUSPENDED" });
    await db.photographer.update({
      where: { id: photographer.id },
      data: { calendarFeedToken: feedToken },
    });

    const feedRes = await calendarFeedGET(
      new Request(`http://localhost/api/calendar/${feedToken}/feed.ics`),
      { params: Promise.resolve({ token: feedToken }) }
    );
    expect(feedRes.status).toBe(404);

    const rendered = renderStudioMessageTemplate(
      "Oi {{client_name}}! {{constructor}} {{toString}} {{__proto__}}",
      { client_name: "Lucas" }
    );
    expect(rendered).toBe(
      "Oi Lucas! {{constructor}} {{toString}} {{__proto__}}"
    );
  });
});
