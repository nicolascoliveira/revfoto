import crypto from "node:crypto";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import {
  buildFinalTreatedPhotoKey,
  buildOriginalPhotoKey,
  extractPublicKeyFromUrl,
  headStorageObject,
  putStorageObjectBuffer,
} from "@/lib/r2";
import {
  closeImageQueueHandles,
  processPhotoJob,
} from "@/lib/queues";
import { invalidatePlatformDefaultsCache } from "@/services/admin.service";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";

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

import {
  createGalleryAction,
  updateGalleryAction,
} from "@/app/(dashboard)/galleries/actions";
import { POST as finalsConfirmPOST } from "@/app/api/galleries/[id]/finals/confirm/route";
import { POST as photosConfirmPOST } from "@/app/api/galleries/[id]/photos/confirm/route";
import { POST as uploadUrlsPOST } from "@/app/api/galleries/[id]/upload-urls/route";
import {
  DELETE as watermarkDELETE,
  POST as watermarkPOST,
} from "@/app/api/photographer/watermark/route";
import { PUT as r2LocalPresignPUT } from "@/app/api/r2-local/presign/route";

describe("Segurança — Correção 3: Limites de Plano, Cota Real R2 e Congelamento Comercial", () => {
  const createdPhotographerIds: string[] = [];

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

  async function seedStudioWithClient(options?: {
    planTier?: "START" | "PRO" | "STUDIO";
    storageLimitBytes?: bigint;
    storageUsedBytes?: bigint;
  }) {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo Correção 3",
        studioName: "Studio Correção 3",
        email: `sec3_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990033",
        planTier: options?.planTier ?? "START",
        storageLimitBytes: options?.storageLimitBytes ?? BigInt(10_000_000),
        storageUsedBytes: options?.storageUsedBytes ?? BigInt(0),
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Correção 3",
        email: `client3_${uniq}@test.local`,
        phone: "5511988880033",
      },
    });

    return { photographer, client, uniq };
  }

  async function createSampleImageBuffer(): Promise<Buffer> {
    return sharp({
      create: {
        width: 120,
        height: 90,
        channels: 3,
        background: { r: 30, g: 120, b: 200 },
      },
    })
      .jpeg({ quality: 85 })
      .toBuffer();
  }

  async function createSampleWatermarkPng(): Promise<Buffer> {
    return sharp({
      create: {
        width: 100,
        height: 40,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0.8 },
      },
    })
      .png()
      .toBuffer();
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockSessionPhotographerId = null;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    mockSessionPhotographerId = null;
    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      createdPhotographerIds.length = 0;
      await db.gallery.deleteMany({ where: { photographerId: { in: ids } } });
      await db.client.deleteMany({ where: { photographerId: { in: ids } } });
      await db.photographer.deleteMany({ where: { id: { in: ids } } });
    }
  });

  afterAll(async () => {
    await closeImageQueueHandles();
    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
  });

  it("createGalleryAction impõe maxMonthlyGalleries configurável no plano START (ignora mês anterior e bloqueia concorrência)", async () => {
    const { photographer, client } = await seedStudioWithClient({ planTier: "START" });
    mockSessionPhotographerId = photographer.id;

    const startPlanBefore = await db.saasPlanConfig.findUnique({
      where: { tier: "START" },
      select: { maxMonthlyGalleries: true },
    });
    const originalMaxMonthly = startPlanBefore?.maxMonthlyGalleries ?? null;
    const enforcedLimit = 3;

    await db.saasPlanConfig.update({
      where: { tier: "START" },
      data: { maxMonthlyGalleries: enforcedLimit },
    });
    invalidatePlatformDefaultsCache();

    try {
      // Cria 2 galerias no mês anterior (NÃO devem contar para o limite do mês atual)
      const now = new Date();
      const prevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
      await db.gallery.createMany({
        data: [
          {
            photographerId: photographer.id,
            clientId: client.id,
            title: "Galeria Mês Anterior 1",
            mode: "PROOFING_FIRST",
            includedPhotosLimit: 10,
            baseExtraPhotoPrice: "30.00",
            createdAt: prevMonth,
          },
          {
            photographerId: photographer.id,
            clientId: client.id,
            title: "Galeria Mês Anterior 2",
            mode: "PROOFING_FIRST",
            includedPhotosLimit: 10,
            baseExtraPhotoPrice: "30.00",
            createdAt: prevMonth,
          },
        ],
      });

      // Pré-popula (enforcedLimit - 1) galerias no mês atual
      await db.gallery.createMany({
        data: Array.from({ length: enforcedLimit - 1 }, (_, i) => ({
          photographerId: photographer.id,
          clientId: client.id,
          title: `Galeria Atual ${i + 1}`,
          mode: "PROOFING_FIRST",
          includedPhotosLimit: 10,
          baseExtraPhotoPrice: "30.00",
        })),
      });

      const basePayload = {
        clientId: client.id,
        contractId: "",
        title: "Galeria Concorrente",
        mode: "PROOFING_FIRST" as const,
        accessPin: "",
        selectionDeadline: "",
        includedPhotosLimit: 20,
        baseExtraPhotoPrice: 35,
        requireContractPaidToDownload: true,
        applyWatermark: true,
        pricingTiers: [],
      };

      // Duas tentativas simultâneas quando resta apenas 1 vaga no mês: somente 1 pode passar
      const [r1, r2] = await Promise.all([
        createGalleryAction({ ...basePayload, title: "Galeria Vaga Final A" }),
        createGalleryAction({ ...basePayload, title: "Galeria Vaga Final B" }),
      ]);

      const okCount = [r1, r2].filter((r) => r.ok).length;
      const failCount = [r1, r2].filter((r) => !r.ok).length;
      expect(okCount).toBe(1);
      expect(failCount).toBe(1);

      // Plano STUDIO (maxMonthlyGalleries = null no padrão) não bloqueia criação
      const studio = await seedStudioWithClient({ planTier: "STUDIO" });
      mockSessionPhotographerId = studio.photographer.id;
      const studioRes = await createGalleryAction({
        ...basePayload,
        clientId: studio.client.id,
        title: "Galeria Studio Ilimitado",
      });
      expect(studioRes.ok).toBe(true);
    } finally {
      await db.saasPlanConfig.update({
        where: { tier: "START" },
        data: { maxMonthlyGalleries: originalMaxMonthly },
      });
      invalidatePlatformDefaultsCache();
    }
  });

  it("updateGalleryAction congela campos comerciais após pedido de extras ou entrega, permitindo apenas metadados", async () => {
    const { photographer, client } = await seedStudioWithClient();
    mockSessionPhotographerId = photographer.id;

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Ensaio Inicial",
        mode: "PROOFING_FIRST",
        status: "DRAFT",
        includedPhotosLimit: 15,
        baseExtraPhotoPrice: "40.00",
        requireContractPaidToDownload: true,
        applyWatermark: true,
        pricingTiers: {
          create: [{ minExtraCount: 5, maxExtraCount: 10, pricePerPhoto: "30.00" }],
        },
      },
    });

    // Em DRAFT sem pedido ativo, edição comercial funciona normalmente
    const draftEdit = await updateGalleryAction(gallery.id, {
      clientId: client.id,
      contractId: "",
      title: "Ensaio Editado em Draft",
      mode: "READY_TO_DOWNLOAD",
      accessPin: "1234",
      selectionDeadline: "",
      includedPhotosLimit: 20,
      baseExtraPhotoPrice: 35,
      requireContractPaidToDownload: true,
      applyWatermark: true,
      pricingTiers: [{ minExtraCount: 5, maxExtraCount: null, pricePerPhoto: 28 }],
    });
    expect(draftEdit.ok).toBe(true);

    // Cria ExtraPhotoOrder ativo (PENDING) e move para PENDING_EXTRA_PAY
    await db.gallery.update({
      where: { id: gallery.id },
      data: { status: "PENDING_EXTRA_PAY" },
    });
    await db.extraPhotoOrder.create({
      data: {
        galleryId: gallery.id,
        extraPhotosCount: 3,
        unitPriceApplied: "35.00",
        totalAmount: "105.00",
        status: "PENDING",
        photoIdsJson: "[]",
      },
    });

    // Tentar alterar preço extra, franquia, modo ou tiers deve falhar
    const commercialChangeBlocked = await updateGalleryAction(gallery.id, {
      clientId: client.id,
      contractId: "",
      title: "Ensaio Editado em Draft",
      mode: "READY_TO_DOWNLOAD",
      accessPin: "1234",
      selectionDeadline: "",
      includedPhotosLimit: 99,
      baseExtraPhotoPrice: 1,
      requireContractPaidToDownload: false,
      applyWatermark: true,
      pricingTiers: [{ minExtraCount: 1, maxExtraCount: null, pricePerPhoto: 1 }],
    });
    expect(commercialChangeBlocked.ok).toBe(false);

    // Tentar alterar APENAS título/PIN mantendo valores comerciais iguais deve funcionar
    const metadataOnlyUpdate = await updateGalleryAction(gallery.id, {
      clientId: client.id,
      contractId: "",
      title: "Título Atualizado Sem Mexer em Preço",
      mode: "READY_TO_DOWNLOAD",
      accessPin: "5678",
      selectionDeadline: "",
      includedPhotosLimit: 20,
      baseExtraPhotoPrice: 35,
      requireContractPaidToDownload: true,
      applyWatermark: true,
      pricingTiers: [{ minExtraCount: 5, maxExtraCount: null, pricePerPhoto: 28 }],
    });
    expect(metadataOnlyUpdate.ok).toBe(true);

    const persisted = await db.gallery.findUnique({
      where: { id: gallery.id },
      select: {
        title: true,
        accessPin: true,
        includedPhotosLimit: true,
        baseExtraPhotoPrice: true,
      },
    });
    expect(persisted?.title).toBe("Título Atualizado Sem Mexer em Preço");
    expect(persisted?.includedPhotosLimit).toBe(20);
    expect(Number(persisted?.baseExtraPhotoPrice)).toBe(35);

    // Mesmo em AWAITING_SELECTION (ex: após pagamento parcial anterior), se existir ExtraPhotoOrder RECEIVED também congela
    await db.gallery.update({
      where: { id: gallery.id },
      data: { status: "AWAITING_SELECTION" },
    });
    await db.extraPhotoOrder.updateMany({
      where: { galleryId: gallery.id },
      data: { status: "RECEIVED" },
    });
    const blockedByPaidOrder = await updateGalleryAction(gallery.id, {
      clientId: client.id,
      contractId: "",
      title: "Título Atualizado Sem Mexer em Preço",
      mode: "PROOFING_FIRST",
      accessPin: "5678",
      selectionDeadline: "",
      includedPhotosLimit: 20,
      baseExtraPhotoPrice: 35,
      requireContractPaidToDownload: true,
      applyWatermark: true,
      pricingTiers: [{ minExtraCount: 5, maxExtraCount: null, pricePerPhoto: 28 }],
    });
    expect(blockedByPaidOrder.ok).toBe(false);
  });

  it("Presigned PUT URL vincula contentLength e local R2 rejeita tamanho adulterado", async () => {
    const { photographer, client } = await seedStudioWithClient({
      storageLimitBytes: BigInt(100_000),
    });
    mockSessionPhotographerId = photographer.id;

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Upload URL",
        mode: "READY_TO_DOWNLOAD",
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
      },
    });

    const res = await uploadUrlsPOST(
      new Request(`http://localhost:3000/api/galleries/${gallery.id}/upload-urls`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          files: [{ filename: "foto.jpg", contentType: "image/jpeg", sizeBytes: 120 }],
        }),
      }),
      { params: Promise.resolve({ id: gallery.id }) }
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      uploads: Array<{ putUrl: string }>;
    };
    const putUrl = data.uploads[0]!.putUrl;
    expect(putUrl).toContain("contentLength=120");

    // Tentativa de subir 500 bytes usando URL assinada para 120 bytes -> 413
    const oversizedPut = await r2LocalPresignPUT(
      new Request(`http://localhost:3000${putUrl}`, {
        method: "PUT",
        headers: { "Content-Type": "image/jpeg" },
        body: new Uint8Array(500),
      })
    );
    expect(oversizedPut.status).toBe(413);

    // Tentativa de adulterar parâmetro contentLength na query -> 403 assinatura inválida
    const tamperedUrl = putUrl.replace("contentLength=120", "contentLength=500");
    const tamperedPut = await r2LocalPresignPUT(
      new Request(`http://localhost:3000${tamperedUrl}`, {
        method: "PUT",
        headers: { "Content-Type": "image/jpeg" },
        body: new Uint8Array(500),
      })
    );
    expect(tamperedPut.status).toBe(403);
  });

  it("photos/confirm e processPhotoJob impõem cota real com FOR UPDATE (inclusive sob concorrência) e limpam excedentes", async () => {
    const imgBuffer = await createSampleImageBuffer();
    const initialQuotaLimit = BigInt(100_000);

    const { photographer, client } = await seedStudioWithClient({
      storageLimitBytes: initialQuotaLimit,
      storageUsedBytes: BigInt(0),
    });
    mockSessionPhotographerId = photographer.id;

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Cota Concorrente",
        mode: "READY_TO_DOWNLOAD",
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
        applyWatermark: false,
      },
    });

    // Teste 1: confirmando uma foto cujo original por si só excede toda a cota -> 413 + arquivo excluído
    const hugePhotoId = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const hugeKey = buildOriginalPhotoKey(photographer.id, gallery.id, hugePhotoId, "jpg");
    const bigBuffer = Buffer.concat([imgBuffer, Buffer.alloc(Number(initialQuotaLimit) + 5000)]);
    await putStorageObjectBuffer({
      bucket: "private",
      key: hugeKey,
      buffer: bigBuffer,
      contentType: "image/jpeg",
    });

    const overRes = await photosConfirmPOST(
      new Request(`http://localhost:3000/api/galleries/${gallery.id}/photos/confirm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          photoId: hugePhotoId,
          originalKey: hugeKey,
          originalFilename: "huge.jpg",
          fileSizeBytes: 1,
        }),
      }),
      { params: Promise.resolve({ id: gallery.id }) }
    );
    expect(overRes.status).toBe(413);
    const hugeHead = await headStorageObject("private", hugeKey);
    expect(hugeHead.exists).toBe(false);

    // Calibra exatamente quantos bytes ocupa 1 foto processada (original + thumb + preview WebP)
    const ph0 = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const k0 = buildOriginalPhotoKey(photographer.id, gallery.id, ph0, "jpg");
    await putStorageObjectBuffer({
      bucket: "private",
      key: k0,
      buffer: imgBuffer,
      contentType: "image/jpeg",
    });
    const ph0Result = await processPhotoJob({
      galleryId: gallery.id,
      photographerId: photographer.id,
      photoId: ph0,
      originalKey: k0,
      originalFilename: "f0.jpg",
      fileSizeBytes: imgBuffer.length,
    });

    // Ajusta o limite para caber EXATAMENTE mais 1 foto igual (total de 2 fotos + 10 bytes de folga)
    await db.photographer.update({
      where: { id: photographer.id },
      data: {
        storageLimitBytes: BigInt(ph0Result.totalStoredBytes * 2 + 10),
      },
    });

    // Teste 2: 2 chamadas simultâneas (Promise.all) em processPhotoJob quando resta cota apenas para 1
    const ph1 = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const ph2 = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const k1 = buildOriginalPhotoKey(photographer.id, gallery.id, ph1, "jpg");
    const k2 = buildOriginalPhotoKey(photographer.id, gallery.id, ph2, "jpg");

    await Promise.all([
      putStorageObjectBuffer({
        bucket: "private",
        key: k1,
        buffer: imgBuffer,
        contentType: "image/jpeg",
      }),
      putStorageObjectBuffer({
        bucket: "private",
        key: k2,
        buffer: imgBuffer,
        contentType: "image/jpeg",
      }),
    ]);

    const settled = await Promise.allSettled([
      processPhotoJob({
        galleryId: gallery.id,
        photographerId: photographer.id,
        photoId: ph1,
        originalKey: k1,
        originalFilename: "f1.jpg",
        fileSizeBytes: imgBuffer.length,
      }),
      processPhotoJob({
        galleryId: gallery.id,
        photographerId: photographer.id,
        photoId: ph2,
        originalKey: k2,
        originalFilename: "f2.jpg",
        fileSizeBytes: imgBuffer.length,
      }),
    ]);

    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const freshPhotographer = await db.photographer.findUnique({
      where: { id: photographer.id },
      select: { storageUsedBytes: true, storageLimitBytes: true },
    });
    expect(freshPhotographer!.storageUsedBytes <= freshPhotographer!.storageLimitBytes).toBe(
      true
    );

    const savedPhotos = await db.galleryPhoto.count({
      where: { galleryId: gallery.id },
    });
    expect(savedPhotos).toBe(2);
  });

  it("finals/confirm bloqueia com HTTP 413 e remove objeto quando foto final ultrapassa cota", async () => {
    const { photographer, client } = await seedStudioWithClient({
      storageLimitBytes: BigInt(1000),
      storageUsedBytes: BigInt(800),
    });
    mockSessionPhotographerId = photographer.id;

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Galeria Finais",
        mode: "PROOFING_FIRST",
        status: "IN_POST_PRODUCTION",
        includedPhotosLimit: 5,
        baseExtraPhotoPrice: "20.00",
      },
    });

    const photoId = `ph_${crypto.randomBytes(8).toString("hex")}`;
    const origKey = buildOriginalPhotoKey(photographer.id, gallery.id, photoId, "jpg");
    await db.galleryPhoto.create({
      data: {
        id: photoId,
        galleryId: gallery.id,
        originalFilename: "orig.jpg",
        fileSizeBytes: BigInt(500),
        thumbUrl: "/api/r2-local/public/t.webp",
        previewWatermarkUrl: "/api/r2-local/public/p.webp",
        originalStorageKey: origKey,
      },
    });

    const finalKey = buildFinalTreatedPhotoKey(photographer.id, gallery.id, photoId, "jpg");
    await putStorageObjectBuffer({
      bucket: "private",
      key: finalKey,
      buffer: Buffer.alloc(400), // 800 + 400 = 1200 > 1000
      contentType: "image/jpeg",
    });

    const res = await finalsConfirmPOST(
      new Request(`http://localhost:3000/api/galleries/${gallery.id}/finals/confirm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ photoId, finalKey, fileSizeBytes: 1 }),
      }),
      { params: Promise.resolve({ id: gallery.id }) }
    );
    expect(res.status).toBe(413);

    const head = await headStorageObject("private", finalKey);
    expect(head.exists).toBe(false);

    const updatedPhoto = await db.galleryPhoto.findUnique({
      where: { id: photoId },
      select: { finalTreatedKey: true },
    });
    expect(updatedPhoto?.finalTreatedKey).toBeNull();
  });

  it("photographer/watermark verifica cota R2 (413 se estourar) e contabiliza uso em POST e DELETE", async () => {
    const pngBuffer = await createSampleWatermarkPng();

    // 1. Cota minúscula -> POST rejeita com 413 e não altera storageUsedBytes nem watermarkImageUrl
    const tinyStudio = await seedStudioWithClient({
      storageLimitBytes: BigInt(100),
      storageUsedBytes: BigInt(0),
    });
    mockSessionPhotographerId = tinyStudio.photographer.id;

    const failForm = new FormData();
    failForm.append("file", new File([new Uint8Array(pngBuffer)], "wm.png", { type: "image/png" }));
    const failRes = await watermarkPOST(
      new Request("http://localhost:3000/api/photographer/watermark", {
        method: "POST",
        body: failForm,
      })
    );
    expect(failRes.status).toBe(413);

    const tinyAfter = await db.photographer.findUnique({
      where: { id: tinyStudio.photographer.id },
      select: { watermarkImageUrl: true, storageUsedBytes: true },
    });
    expect(tinyAfter?.watermarkImageUrl).toBeNull();
    expect(tinyAfter?.storageUsedBytes).toBe(BigInt(0));

    // 2. Cota suficiente -> POST contabiliza tamanho real e DELETE libera
    const okStudio = await seedStudioWithClient({
      storageLimitBytes: BigInt(5_000_000),
      storageUsedBytes: BigInt(0),
    });
    mockSessionPhotographerId = okStudio.photographer.id;

    const okForm = new FormData();
    okForm.append("file", new File([new Uint8Array(pngBuffer)], "wm.png", { type: "image/png" }));
    const okRes = await watermarkPOST(
      new Request("http://localhost:3000/api/photographer/watermark", {
        method: "POST",
        body: okForm,
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { watermarkImageUrl: string };
    const wmKey = extractPublicKeyFromUrl(okJson.watermarkImageUrl);
    expect(wmKey).toBeTruthy();

    const afterPost = await db.photographer.findUnique({
      where: { id: okStudio.photographer.id },
      select: { storageUsedBytes: true, watermarkImageUrl: true },
    });
    expect(afterPost!.storageUsedBytes > BigInt(0)).toBe(true);

    const delRes = await watermarkDELETE();
    expect(delRes.status).toBe(200);

    const afterDel = await db.photographer.findUnique({
      where: { id: okStudio.photographer.id },
      select: { storageUsedBytes: true, watermarkImageUrl: true },
    });
    expect(afterDel?.watermarkImageUrl).toBeNull();
    expect(afterDel?.storageUsedBytes).toBe(BigInt(0));

    if (wmKey) {
      const wmHead = await headStorageObject("public", wmKey);
      expect(wmHead.exists).toBe(false);
    }
  });
});

