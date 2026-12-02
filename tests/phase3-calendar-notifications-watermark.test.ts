import crypto from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, withPhotographerDb, withServiceDb } from "@/lib/db";
import {
  buildOriginalPhotoKey,
  deleteStorageObjects,
  extractPublicKeyFromUrl,
  putStorageObjectBuffer,
} from "@/lib/r2";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import {
  DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS,
  parsePhotographerNotificationPreferences,
  serializePhotographerNotificationPreferences,
} from "@/lib/studio-notifications";
import {
  buildEnquadraPlatformTiledWatermarkSvg,
  generateGalleryDerivatives,
} from "@/services/image-processing.service";
import {
  createPhotographerAlert,
  notifyProposalViewed,
} from "@/services/notification.service";
import { advanceGalleryAfterSelectionOrPayment } from "@/services/gallery.service";
import { processPhotoJob } from "@/lib/queues";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
};

let mockSessionUser: MockSessionUser | null = null;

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

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import {
  GET as notificationsGET,
  PATCH as notificationsPATCH,
} from "@/app/api/photographer/notifications/route";
import {
  GET as notifPrefsGET,
  PATCH as notifPrefsPATCH,
} from "@/app/api/photographer/notifications/preferences/route";
import { POST as reapplyWatermarkPOST } from "@/app/api/galleries/[id]/reapply-watermark/route";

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

async function countDiffPixelsInRegion(
  bufA: Buffer,
  bufB: Buffer,
  region: { left: number; top: number; width: number; height: number }
): Promise<number> {
  const [rawA, rawB] = await Promise.all([
    sharp(bufA).extract(region).ensureAlpha().raw().toBuffer(),
    sharp(bufB).extract(region).ensureAlpha().raw().toBuffer(),
  ]);

  let diffPixels = 0;
  for (let i = 0; i < rawA.length; i += 4) {
    const delta =
      Math.abs((rawA[i] ?? 0) - (rawB[i] ?? 0)) +
      Math.abs((rawA[i + 1] ?? 0) - (rawB[i + 1] ?? 0)) +
      Math.abs((rawA[i + 2] ?? 0) - (rawB[i + 2] ?? 0));
    if (delta > 6) diffPixels += 1;
  }
  return diffPixels;
}

describe("Fase 3 — Notificações Híbridas (In-App + WhatsApp/Preferências), Modo B e Marca d'Água Enquadra Repetida", () => {
  const createdPhotographerIds: string[] = [];
  const storageCleanup: Array<{ bucket: "private" | "public"; key: string }> = [];

  beforeEach(() => {
    mockSessionUser = null;
  });

  afterAll(async () => {
    await deleteStorageObjects(storageCleanup).catch(() => {});
    if (createdPhotographerIds.length > 0) {
      await withServiceDb(async (tx) => {
        const ids = [...createdPhotographerIds];
        createdPhotographerIds.length = 0;
        await tx.studioNotification.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.messageLog.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.galleryPhoto.deleteMany({
          where: { gallery: { photographerId: { in: ids } } },
        });
        await tx.gallery.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.client.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.photographer.deleteMany({
          where: { id: { in: ids } },
        });
      });
    }
    await closeWhatsappQueueHandles();
    await db.$disconnect();
  });

  async function seedStudio(suffix: string) {
    const uniq = `${Date.now()}_${suffix}_${crypto.randomBytes(3).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: `Fotógrafa ${suffix}`,
        studioName: `Estúdio ${suffix}`,
        email: `phase3_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990099",
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: `Cliente ${suffix}`,
        email: `client_${uniq}@test.local`,
        phone: "5511988880099",
      },
    });

    return { photographer, client, uniq };
  }

  it("Marca d'água oficial Enquadra cobre toda a foto (cantos + centro) nas provas 1600px e miniaturas 500px em todos os modos", async () => {
    const svg = buildEnquadraPlatformTiledWatermarkSvg({
      width: 1200,
      height: 800,
      opacityPercent: 45,
      scalePercent: 100,
      studioLabel: "Atelier Clara",
      includeStudioLine: true,
    });
    expect(svg).toContain("<pattern");
    expect(svg).toContain("ENQUADRA");
    expect(svg).toContain("ATELIER CLARA");

    const solidPhoto = await sharp({
      create: {
        width: 1200,
        height: 800,
        channels: 3,
        background: { r: 72, g: 82, b: 96 },
      },
    })
      .jpeg({ quality: 92 })
      .toBuffer();

    const customLogoPng = await sharp({
      create: {
        width: 180,
        height: 80,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const [clean, platformTiled, studioTiled, hybrid] = await Promise.all([
      generateGalleryDerivatives({
        originalBuffer: solidPhoto,
        applyWatermark: false,
      }),
      generateGalleryDerivatives({
        originalBuffer: solidPhoto,
        applyWatermark: true,
        watermarkOpacity: 50,
        watermarkPatternMode: "PLATFORM_TILED",
        watermarkScale: 100,
        watermarkLabel: "Atelier Clara",
      }),
      generateGalleryDerivatives({
        originalBuffer: solidPhoto,
        applyWatermark: true,
        watermarkBuffer: customLogoPng,
        watermarkOpacity: 50,
        watermarkPatternMode: "STUDIO_TILED",
        watermarkScale: 100,
        watermarkLabel: "Atelier Clara",
      }),
      generateGalleryDerivatives({
        originalBuffer: solidPhoto,
        applyWatermark: true,
        watermarkBuffer: customLogoPng,
        watermarkOpacity: 50,
        watermarkPatternMode: "HYBRID_CENTER_PLUS_TILED",
        watermarkScale: 100,
        watermarkLabel: "Atelier Clara",
      }),
    ]);

    // Verifica que a prova 1600px (1200x800) foi marcada nos 4 cantos + centro (não só no centro!)
    const previewRegions = [
      { left: 0, top: 0, width: 420, height: 280 },
      { left: 760, top: 500, width: 420, height: 280 },
      { left: 390, top: 260, width: 420, height: 280 },
    ];
    for (const region of previewRegions) {
      expect(
        await countDiffPixelsInRegion(clean.previewBuffer, platformTiled.previewBuffer, region)
      ).toBeGreaterThan(20);
      expect(
        await countDiffPixelsInRegion(clean.previewBuffer, studioTiled.previewBuffer, region)
      ).toBeGreaterThan(20);
      expect(
        await countDiffPixelsInRegion(clean.previewBuffer, hybrid.previewBuffer, region)
      ).toBeGreaterThan(20);
    }

    // Verifica que a miniatura 500px também recebe a marca d'água repetida
    const thumbDiff = await countDiffPixelsInRegion(
      clean.thumbBuffer,
      platformTiled.thumbBuffer,
      { left: 0, top: 0, width: 500, height: 333 }
    );
    expect(thumbDiff).toBeGreaterThan(50);
  });

  it("Notificações híbridas: respeita preferências WhatsApp vs In-App, isola RLS entre tenants e notifica Modo B sem extras", async () => {
    const studioA = await seedStudio("A");
    const studioB = await seedStudio("B");

    // Defaults: PROPOSAL_VIEWED é In-App (WhatsApp OFF), CONTRACT_SIGNED é WhatsApp ON
    expect(DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS.PROPOSAL_VIEWED).toBe(false);
    expect(DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS.CONTRACT_SIGNED).toBe(true);
    expect(DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS.INSTALLMENT_PAID).toBe(true);

    // 1. PROPOSAL_VIEWED cria StudioNotification no painel mas NÃO enfileira MessageLog externo por padrão
    await notifyProposalViewed({
      photographerId: studioA.photographer.id,
      photographerName: studioA.photographer.name,
      photographerPhone: studioA.photographer.phone,
      photographerEmail: studioA.photographer.email,
      proposalId: "prop_test_view_1",
      proposalTitle: "Ensaio Gestante",
      clientName: studioA.client.name,
    });

    const panelAlertsA = await db.studioNotification.findMany({
      where: { photographerId: studioA.photographer.id },
    });
    expect(panelAlertsA).toHaveLength(1);
    expect(panelAlertsA[0]?.triggerEvent).toBe("PROPOSAL_VIEWED");

    const externalViewLogs = await db.messageLog.findMany({
      where: {
        photographerId: studioA.photographer.id,
        triggerEvent: "PROPOSAL_VIEWED",
      },
    });
    expect(externalViewLogs).toHaveLength(0);

    // 2. Isolamento RLS: Studio B não enxerga alertas de Studio A via withPhotographerDb
    const bSeesA = await withPhotographerDb(studioB.photographer.id, (tx) =>
      tx.studioNotification.findMany({
        where: { photographerId: studioA.photographer.id },
      })
    );
    expect(bSeesA).toHaveLength(0);

    // 3. API GET / PATCH notifications + preferences autenticada como Studio A
    mockSessionUser = {
      id: studioA.photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: studioA.photographer.id,
    };

    const listRes = await notificationsGET(
      new Request("http://localhost:3000/api/photographer/notifications")
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.unreadCount).toBe(1);
    expect(listJson.notifications).toHaveLength(1);

    const markRes = await notificationsPATCH(
      new Request("http://localhost:3000/api/photographer/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_all_read" }),
      })
    );
    expect(markRes.status).toBe(200);
    const markJson = await markRes.json();
    expect(markJson.unreadCount).toBe(0);

    // Preferências: ativa PROPOSAL_VIEWED para WhatsApp/E-mail
    const prefPatch = await notifPrefsPATCH(
      new Request("http://localhost:3000/api/photographer/notifications/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: {
            ...DEFAULT_PHOTOGRAPHER_NOTIFICATION_PREFS,
            PROPOSAL_VIEWED: true,
          },
        }),
      })
    );
    expect(prefPatch.status).toBe(200);
    const prefGet = await notifPrefsGET();
    const prefData = await prefGet.json();
    expect(prefData.preferences.PROPOSAL_VIEWED).toBe(true);

    const parsedRoundTrip = parsePhotographerNotificationPreferences(
      serializePhotographerNotificationPreferences({ PROPOSAL_VIEWED: true })
    );
    expect(parsedRoundTrip.PROPOSAL_VIEWED).toBe(true);

    // 4. Modo B (READY_TO_DOWNLOAD) sem extras agora também gera alerta ao fotógrafo
    const galleryB = await db.gallery.create({
      data: {
        photographerId: studioA.photographer.id,
        clientId: studioA.client.id,
        title: "Casamento Modo B",
        mode: "READY_TO_DOWNLOAD",
        status: "AWAITING_SELECTION",
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
        requireContractPaidToDownload: false,
      },
    });
    await db.galleryPhoto.create({
      data: {
        galleryId: galleryB.id,
        originalFilename: "IMG_001.JPG",
        fileSizeBytes: BigInt(1024),
        thumbUrl: "/api/r2-local/public/tenants/x/galleries/y/thumbs/z.webp",
        previewWatermarkUrl:
          "/api/r2-local/public/tenants/x/galleries/y/previews/z.webp",
        originalStorageKey: "tenants/x/galleries/y/originals/z.jpg",
        selectionState: "SELECTED_INCLUDED",
      },
    });

    const advanced = await db.$transaction((tx) =>
      advanceGalleryAfterSelectionOrPayment(tx, {
        galleryId: galleryB.id,
        triggerEvent: "GALLERY_SELECTION_COMPLETED",
        dedupKeyPrefix: `test_mode_b:${galleryB.id}`,
      })
    );
    expect(advanced.status).toBe("DELIVERED");
    expect(
      advanced.notificationJobs.some((j) => j.recipientRole === "PHOTOGRAPHER")
    ).toBe(true);

    const modeBPanelAlert = await db.studioNotification.findFirst({
      where: {
        photographerId: studioA.photographer.id,
        entityId: galleryB.id,
        triggerEvent: "GALLERY_SELECTION_COMPLETED",
      },
    });
    expect(modeBPanelAlert).not.toBeNull();

    // 5. Deduplicação: createPhotographerAlert com mesmo dedupKey não duplica
    const dupJob = await createPhotographerAlert(db, {
      photographerId: studioA.photographer.id,
      photographerName: studioA.photographer.name,
      photographerPhone: studioA.photographer.phone,
      photographerEmail: studioA.photographer.email,
      category: "SALE",
      triggerEvent: "CONTRACT_COMPLETED",
      title: "Contrato quitado",
      body: "Quitação integral confirmada",
      dedupKey: `dup_check_${studioA.uniq}`,
    });
    const dupJobSecond = await createPhotographerAlert(db, {
      photographerId: studioA.photographer.id,
      photographerName: studioA.photographer.name,
      photographerPhone: studioA.photographer.phone,
      photographerEmail: studioA.photographer.email,
      category: "SALE",
      triggerEvent: "CONTRACT_COMPLETED",
      title: "Contrato quitado",
      body: "Quitação integral confirmada",
      dedupKey: `dup_check_${studioA.uniq}`,
    });
    expect(dupJob).not.toBeNull();
    expect(dupJobSecond).toBeNull();
  });

  it("Reaplica marca d'água nas fotos existentes de uma galeria preservando chaves R2 com cache-busting", async () => {
    const studio = await seedStudio("WM");
    const gallery = await db.gallery.create({
      data: {
        photographerId: studio.photographer.id,
        clientId: studio.client.id,
        title: "Galeria Reaplicação",
        mode: "PROOFING_FIRST",
        status: "DRAFT",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "30.00",
        applyWatermark: true,
      },
    });

    const photoId = `ph_${crypto.randomBytes(6).toString("hex")}`;
    const originalKey = buildOriginalPhotoKey(
      studio.photographer.id,
      gallery.id,
      photoId,
      "teste-enquadra.jpg"
    );
    const jpegBuf = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 100, g: 110, b: 120 },
      },
    })
      .jpeg({ quality: 90 })
      .toBuffer();

    await putStorageObjectBuffer({
      bucket: "private",
      key: originalKey,
      buffer: jpegBuf,
      contentType: "image/jpeg",
    });
    storageCleanup.push({ bucket: "private", key: originalKey });

    const processed = await processPhotoJob({
      galleryId: gallery.id,
      photographerId: studio.photographer.id,
      photoId,
      originalKey,
      originalFilename: "teste-enquadra.jpg",
      fileSizeBytes: jpegBuf.length,
    });
    const thumbKey = extractPublicKeyFromUrl(processed.thumbUrl);
    const previewKey = extractPublicKeyFromUrl(processed.previewWatermarkUrl);
    if (thumbKey) storageCleanup.push({ bucket: "public", key: thumbKey });
    if (previewKey) storageCleanup.push({ bucket: "public", key: previewKey });

    mockSessionUser = {
      id: studio.photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: studio.photographer.id,
    };

    const res = await reapplyWatermarkPOST(
      new Request(`http://localhost:3000/api/galleries/${gallery.id}/reapply-watermark`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: gallery.id }) }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.reprocessedCount).toBe(1);

    const updatedPhoto = await db.galleryPhoto.findUnique({
      where: { id: photoId },
      select: { thumbUrl: true, previewWatermarkUrl: true },
    });
    expect(updatedPhoto?.previewWatermarkUrl).toContain("?v=");
    expect(extractPublicKeyFromUrl(updatedPhoto!.previewWatermarkUrl)).toBe(
      previewKey
    );
  });
});
