import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { computeHighResExpirationDate } from "@/lib/plan-retention";
import { closeImageQueueHandles, processPhotoJob } from "@/lib/queues";
import {
  buildFinalTreatedPhotoKey,
  buildOriginalPhotoKey,
  deleteStorageObjects,
  extractPublicKeyFromUrl,
  headStorageObject,
  putStorageObjectBuffer,
  type StorageBucketKind,
} from "@/lib/r2";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import {
  DEFAULT_PLATFORM_CONFIG,
  DEFAULT_SAAS_PLANS,
  ensurePlatformDefaults,
} from "@/services/admin.service";
import { archiveDeliveredGalleryCore } from "@/services/gallery.service";
import { runScheduledNotificationSweep } from "@/services/scheduler.service";

let mockSessionPhotographerId: string | null = null;

vi.mock("@/auth", () => ({
  auth: vi.fn(async () =>
    mockSessionPhotographerId
      ? {
          user: {
            id: mockSessionPhotographerId,
            role: "PHOTOGRAPHER",
            photographerId: mockSessionPhotographerId,
          },
        }
      : null
  ),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as finalsConfirmPOST } from "@/app/api/galleries/[id]/finals/confirm/route";
import { POST as reapplyWatermarkPOST } from "@/app/api/galleries/[id]/reapply-watermark/route";

describe("Founder Pack — Planos 0%, Economia R2 no Modo A, Cota Justa e Reciclagem Automática", () => {
  const createdPhotographerIds: string[] = [];
  const storageCleanup: Array<{ bucket: StorageBucketKind; key: string }> = [];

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

  async function seedStudio(planTier: "START" | "PRO" | "STUDIO" = "START") {
    const uniq = crypto.randomBytes(4).toString("hex");
    const passwordHash = await bcrypt.hash("SenhaForte123!", 10);
    const photographer = await db.photographer.create({
      data: {
        name: `Estúdio Founder ${uniq}`,
        studioName: `Atelier Founder ${uniq}`,
        email: `founder_${uniq}@test.local`,
        passwordHash,
        cpfCnpj: generateValidCpf(),
        phone: `551199${crypto.randomInt(1000000, 9999999)}`,
        planTier,
        platformFeePercent: "0.00",
        storageLimitBytes: BigInt(30) * BigInt(1024) * BigInt(1024) * BigInt(1024),
        storageUsedBytes: BigInt(0),
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: `Cliente Founder ${uniq}`,
        phone: "5511988887777",
        email: `cliente_${uniq}@test.local`,
      },
    });

    return { photographer, client, uniq };
  }

  async function createNoisyHighResJpeg(width = 2400, height = 1600): Promise<Buffer> {
    return sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 128, g: 128, b: 128 },
        noise: {
          type: "gaussian",
          mean: 128,
          sigma: 45,
        },
      },
    })
      .jpeg({ quality: 98 })
      .toBuffer();
  }

  afterEach(() => {
    mockSessionPhotographerId = null;
  });

  afterAll(async () => {
    await deleteStorageObjects(storageCleanup).catch(() => undefined);
    if (createdPhotographerIds.length > 0) {
      await db.photographer
        .deleteMany({
          where: { id: { in: createdPhotographerIds } },
        })
        .catch(() => undefined);
    }
    await closeImageQueueHandles();
    await closeWhatsappQueueHandles();
    await closeWebhookQueueHandles();
  });

  it("Escada de planos validada no Founder Pack: R$ 29,90 / 49,90 / 89,90 · 30 / 120 / 350 GB · 0% comissão · galerias ilimitadas", async () => {
    expect(DEFAULT_PLATFORM_CONFIG.defaultPlatformFeePercent).toBe("0.00");
    expect(DEFAULT_PLATFORM_CONFIG.defaultStartStorageGb).toBe(30);

    const startDef = DEFAULT_SAAS_PLANS.find((p) => p.tier === "START");
    const proDef = DEFAULT_SAAS_PLANS.find((p) => p.tier === "PRO");
    const studioDef = DEFAULT_SAAS_PLANS.find((p) => p.tier === "STUDIO");

    expect(startDef?.monthlyPrice).toBe("29.90");
    expect(startDef?.defaultStorageGb).toBe(30);
    expect(startDef?.defaultPlatformFeePercent).toBe("0.00");
    expect(startDef?.maxMonthlyGalleries).toBeNull();

    expect(proDef?.monthlyPrice).toBe("49.90");
    expect(proDef?.defaultStorageGb).toBe(120);
    expect(proDef?.defaultPlatformFeePercent).toBe("0.00");
    expect(proDef?.isFeatured).toBe(true);

    expect(studioDef?.monthlyPrice).toBe("89.90");
    expect(studioDef?.defaultStorageGb).toBe(350);
    expect(studioDef?.defaultPlatformFeePercent).toBe("0.00");

    const liveDefaults = await ensurePlatformDefaults();
    const livePro = liveDefaults.plans.find((p) => p.tier === "PRO");
    const liveStart = liveDefaults.plans.find((p) => p.tier === "START");
    const liveStudio = liveDefaults.plans.find((p) => p.tier === "STUDIO");

    expect(liveStart?.monthlyPrice).toBe(29.9);
    expect(liveStart?.defaultStorageGb).toBe(30);
    expect(liveStart?.defaultPlatformFeePercent).toBe(0);
    expect(liveStart?.maxMonthlyGalleries).toBeNull();

    expect(livePro?.monthlyPrice).toBe(49.9);
    expect(livePro?.defaultStorageGb).toBe(120);
    expect(livePro?.defaultPlatformFeePercent).toBe(0);

    expect(liveStudio?.monthlyPrice).toBe(89.9);
    expect(liveStudio?.defaultStorageGb).toBe(350);
    expect(liveStudio?.defaultPlatformFeePercent).toBe(0);
    expect(liveDefaults.config.defaultPlatformFeePercent).toBe(0);
    expect(liveDefaults.config.defaultStartStorageGb).toBe(30);
  });

  it("Modo A compacta original de prova em WebP 1600px, cobra 0 bytes na cota, preserva reaplicação de marca d'água e recicla finais no arquivamento", async () => {
    const { photographer, client } = await seedStudio("START");
    mockSessionPhotographerId = photographer.id;

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Ensaio Modo A Compacto",
        mode: "PROOFING_FIRST",
        status: "DRAFT",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "30.00",
        applyWatermark: true,
      },
    });

    const heavyOriginal = await createNoisyHighResJpeg(2400, 1600);
    const photoId = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const originalKey = buildOriginalPhotoKey(
      photographer.id,
      gallery.id,
      photoId,
      "jpg"
    );

    await putStorageObjectBuffer({
      bucket: "private",
      key: originalKey,
      buffer: heavyOriginal,
      contentType: "image/jpeg",
    });
    storageCleanup.push({ bucket: "private", key: originalKey });

    const jobResult = await processPhotoJob({
      galleryId: gallery.id,
      photographerId: photographer.id,
      photoId,
      originalKey,
      originalFilename: "ensaio_01.jpg",
      fileSizeBytes: heavyOriginal.length,
    });

    const thumbKey = extractPublicKeyFromUrl(jobResult.thumbUrl);
    const previewKey = extractPublicKeyFromUrl(jobResult.previewWatermarkUrl);
    if (thumbKey) storageCleanup.push({ bucket: "public", key: thumbKey });
    if (previewKey) storageCleanup.push({ bucket: "public", key: previewKey });

    // Modo A: prova WebP 1600px substitui o JPEG pesado e cobra 0 bytes da cota do estúdio
    expect(jobResult.totalStoredBytes).toBe(0);
    const compactedPrivateHead = await headStorageObject("private", originalKey);
    expect(compactedPrivateHead.exists).toBe(true);
    expect(compactedPrivateHead.contentLength).toBeGreaterThan(0);
    expect(compactedPrivateHead.contentLength).toBeLessThan(heavyOriginal.length);

    const [photoAfterProof, studioAfterProof] = await Promise.all([
      db.galleryPhoto.findUnique({
        where: { id: photoId },
        select: { fileSizeBytes: true, width: true, height: true },
      }),
      db.photographer.findUnique({
        where: { id: photographer.id },
        select: { storageUsedBytes: true },
      }),
    ]);

    expect(photoAfterProof?.fileSizeBytes).toBe(BigInt(0));
    expect(studioAfterProof?.storageUsedBytes).toBe(BigInt(0));

    // Reaplica marca d'água com sucesso mesmo após compactação da prova no private
    const reapplyRes = await reapplyWatermarkPOST(
      new Request(
        `http://localhost:3000/api/galleries/${gallery.id}/reapply-watermark`,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: gallery.id }) }
    );
    expect(reapplyRes.status).toBe(200);
    const reapplyJson = await reapplyRes.json();
    expect(reapplyJson.ok).toBe(true);
    expect(reapplyJson.reprocessedCount).toBe(1);

    // Sobe final tratada em alta resolução -> entra na cota e atualiza photo.fileSizeBytes
    const finalBuf = Buffer.alloc(12_345, 7);
    const finalKey = buildFinalTreatedPhotoKey(
      photographer.id,
      gallery.id,
      photoId,
      "jpg"
    );
    await putStorageObjectBuffer({
      bucket: "private",
      key: finalKey,
      buffer: finalBuf,
      contentType: "image/jpeg",
    });
    storageCleanup.push({ bucket: "private", key: finalKey });

    const confirmFinalRes = await finalsConfirmPOST(
      new Request(
        `http://localhost:3000/api/galleries/${gallery.id}/finals/confirm`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            photoId,
            finalKey,
            fileSizeBytes: finalBuf.length,
          }),
        }
      ),
      { params: Promise.resolve({ id: gallery.id }) }
    );
    expect(confirmFinalRes.status).toBe(200);

    const [photoAfterFinal, studioAfterFinal] = await Promise.all([
      db.galleryPhoto.findUnique({
        where: { id: photoId },
        select: { fileSizeBytes: true, finalTreatedKey: true },
      }),
      db.photographer.findUnique({
        where: { id: photographer.id },
        select: { storageUsedBytes: true },
      }),
    ]);

    expect(photoAfterFinal?.finalTreatedKey).toBe(finalKey);
    expect(photoAfterFinal?.fileSizeBytes).toBe(BigInt(finalBuf.length));
    expect(studioAfterFinal?.storageUsedBytes).toBe(BigInt(finalBuf.length));

    // Marca como DELIVERED e arquiva -> remove finais privadas, zera cota e mantém álbum WebP público
    await db.gallery.update({
      where: { id: gallery.id },
      data: { status: "DELIVERED", deliveredAt: new Date() },
    });

    const archived = await archiveDeliveredGalleryCore({
      galleryId: gallery.id,
      photographerId: photographer.id,
    });
    expect(archived.ok).toBe(true);
    if (archived.ok) {
      expect(archived.freedBytes).toBe(finalBuf.length);
    }

    const [studioAfterArchive, finalPrivateHead, publicPreviewHead] =
      await Promise.all([
        db.photographer.findUnique({
          where: { id: photographer.id },
          select: { storageUsedBytes: true },
        }),
        headStorageObject("private", finalKey),
        previewKey
          ? headStorageObject("public", previewKey)
          : Promise.resolve({ exists: false, contentLength: 0 }),
      ]);

    expect(studioAfterArchive?.storageUsedBytes).toBe(BigInt(0));
    expect(finalPrivateHead.exists).toBe(false);
    expect(publicPreviewHead.exists).toBe(true);
  });

  it("Modo B cobra exatamente apenas o tamanho do arquivo original (sem cobrar thumb + preview WebP na cota)", async () => {
    const { photographer, client } = await seedStudio("PRO");

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Entrega Pronta Modo B",
        mode: "READY_TO_DOWNLOAD",
        status: "DRAFT",
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
        applyWatermark: false,
      },
    });

    const originalBuf = await createNoisyHighResJpeg(1200, 900);
    const photoId = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const originalKey = buildOriginalPhotoKey(
      photographer.id,
      gallery.id,
      photoId,
      "jpg"
    );

    await putStorageObjectBuffer({
      bucket: "private",
      key: originalKey,
      buffer: originalBuf,
      contentType: "image/jpeg",
    });
    storageCleanup.push({ bucket: "private", key: originalKey });

    const jobResult = await processPhotoJob({
      galleryId: gallery.id,
      photographerId: photographer.id,
      photoId,
      originalKey,
      originalFilename: "evento_01.jpg",
      fileSizeBytes: originalBuf.length,
    });

    const thumbKey = extractPublicKeyFromUrl(jobResult.thumbUrl);
    const previewKey = extractPublicKeyFromUrl(jobResult.previewWatermarkUrl);
    if (thumbKey) storageCleanup.push({ bucket: "public", key: thumbKey });
    if (previewKey) storageCleanup.push({ bucket: "public", key: previewKey });

    expect(jobResult.totalStoredBytes).toBe(originalBuf.length);
    const [photoRow, studioRow, privateHead] = await Promise.all([
      db.galleryPhoto.findUnique({
        where: { id: photoId },
        select: { fileSizeBytes: true },
      }),
      db.photographer.findUnique({
        where: { id: photographer.id },
        select: { storageUsedBytes: true },
      }),
      headStorageObject("private", originalKey),
    ]);

    expect(photoRow?.fileSizeBytes).toBe(BigInt(originalBuf.length));
    expect(studioRow?.storageUsedBytes).toBe(BigInt(originalBuf.length));
    expect(privateHead.contentLength).toBe(originalBuf.length);
  });

  it("Scheduler avisa cliente 7 dias antes e recicla automaticamente alta resolução vencida mantendo álbum WebP no ar", async () => {
    const { photographer, client } = await seedStudio("START");
    const fixedNow = new Date("2026-11-19T12:00:00.000Z");

    // 1) Galeria DELIVERED entregue há 175 dias -> vence em 5 dias (dentro da janela de 7 dias do Start = 180d)
    const delivered175DaysAgo = new Date(
      fixedNow.getTime() - 175 * 24 * 60 * 60 * 1000
    );
    const expiringGallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Casamento Prestes a Arquivar",
        mode: "READY_TO_DOWNLOAD",
        status: "DELIVERED",
        deliveredAt: delivered175DaysAgo,
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
      },
    });

    // 2) Galeria DELIVERED entregue há 185 dias -> vencida no Start (180d) -> deve arquivar automaticamente
    const delivered185DaysAgo = new Date(
      fixedNow.getTime() - 185 * 24 * 60 * 60 * 1000
    );
    const expiredGallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Ensaio Alta Res Vencida",
        mode: "READY_TO_DOWNLOAD",
        status: "DELIVERED",
        deliveredAt: delivered185DaysAgo,
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
      },
    });

    const expiredPhotoId = `ph_${crypto.randomBytes(6).toString("hex")}`;
    const expiredOrigKey = buildOriginalPhotoKey(
      photographer.id,
      expiredGallery.id,
      expiredPhotoId,
      "jpg"
    );
    const expiredOrigBuf = await createNoisyHighResJpeg(800, 600);
    await putStorageObjectBuffer({
      bucket: "private",
      key: expiredOrigKey,
      buffer: expiredOrigBuf,
      contentType: "image/jpeg",
    });
    storageCleanup.push({ bucket: "private", key: expiredOrigKey });

    const processedExpired = await processPhotoJob({
      galleryId: expiredGallery.id,
      photographerId: photographer.id,
      photoId: expiredPhotoId,
      originalKey: expiredOrigKey,
      originalFilename: "vencida_01.jpg",
      fileSizeBytes: expiredOrigBuf.length,
    });
    const expThumb = extractPublicKeyFromUrl(processedExpired.thumbUrl);
    const expPrev = extractPublicKeyFromUrl(processedExpired.previewWatermarkUrl);
    if (expThumb) storageCleanup.push({ bucket: "public", key: expThumb });
    if (expPrev) storageCleanup.push({ bucket: "public", key: expPrev });

    expect(
      computeHighResExpirationDate(delivered175DaysAgo, "START").getTime()
    ).toBeGreaterThan(fixedNow.getTime());

    const sweep = await runScheduledNotificationSweep({
      now: fixedNow,
      awaitCompletion: false,
    });

    expect(sweep.reconciled.archivedDeliveredGalleries).toBeGreaterThanOrEqual(1);
    expect(sweep.queued.highResExpirationWarning).toBeGreaterThanOrEqual(1);

    const [
      expiringLog,
      archivedGalleryRow,
      archivedPhotoRow,
      studioAfterSweep,
      expiredOrigHead,
      expiredPrevHead,
    ] = await Promise.all([
      db.messageLog.findFirst({
        where: {
          photographerId: photographer.id,
          triggerEvent: "GALLERY_HIGHRES_EXPIRING",
        },
      }),
      db.gallery.findUnique({
        where: { id: expiredGallery.id },
        select: { status: true, archivedAt: true },
      }),
      db.galleryPhoto.findUnique({
        where: { id: expiredPhotoId },
        select: { isUnlockedForDownload: true, fileSizeBytes: true },
      }),
      db.photographer.findUnique({
        where: { id: photographer.id },
        select: { storageUsedBytes: true },
      }),
      headStorageObject("private", expiredOrigKey),
      expPrev
        ? headStorageObject("public", expPrev)
        : Promise.resolve({ exists: false, contentLength: 0 }),
    ]);

    expect(expiringLog).not.toBeNull();
    expect(expiringLog?.contentSent).toContain(expiringGallery.title);
    expect(archivedGalleryRow?.status).toBe("ARCHIVED");
    expect(archivedGalleryRow?.archivedAt).not.toBeNull();
    expect(archivedPhotoRow?.isUnlockedForDownload).toBe(false);
    expect(archivedPhotoRow?.fileSizeBytes).toBe(BigInt(0));
    expect(studioAfterSweep?.storageUsedBytes).toBe(BigInt(0));
    expect(expiredOrigHead.exists).toBe(false);
    expect(expiredPrevHead.exists).toBe(true);
  });
});
