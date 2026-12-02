import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, withServiceDb } from "@/lib/db";
import {
  deleteStorageObjects,
  putStorageObjectBuffer,
} from "@/lib/r2";
import { closeRateLimitRedis } from "@/lib/rate-limit";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
  adminId?: string;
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

import { duplicateContractTemplateAction } from "@/app/(dashboard)/contracts/actions";
import { deleteGalleryPhotosBatchAction } from "@/app/(dashboard)/galleries/actions";
import {
  duplicateProposalAction,
  duplicateServicePackageAction,
} from "@/app/(dashboard)/proposals/actions";
import { getStudioDashboardAnalytics } from "@/services/dashboard.service";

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

describe("Fase 1 Quick Wins — Radar, Duplicação & Exclusão em Lote", () => {
  const createdPhotographerIds: string[] = [];
  const storageKeysToClean: Array<{
    bucket: "private" | "public";
    key: string;
  }> = [];

  beforeEach(() => {
    mockSessionUser = null;
  });

  afterAll(async () => {
    if (storageKeysToClean.length > 0) {
      await deleteStorageObjects(storageKeysToClean).catch(() => {});
    }

    await withServiceDb(async (tx) => {
      if (createdPhotographerIds.length > 0) {
        const ids = [...createdPhotographerIds];
        createdPhotographerIds.length = 0;

        await tx.messageLog.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.paymentTransaction.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.extraPhotoOrder.deleteMany({
          where: { gallery: { photographerId: { in: ids } } },
        });
        await tx.galleryPhoto.deleteMany({
          where: { gallery: { photographerId: { in: ids } } },
        });
        await tx.gallery.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.contract.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.proposal.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.contractTemplate.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.servicePackage.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.client.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.photographer.deleteMany({ where: { id: { in: ids } } });
      }
    });

    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
    await closeRateLimitRedis();
    await db.$disconnect();
  });

  it("Radar dos Próximos 7 Dias & Falhas de Mensagem em getStudioDashboardAnalytics", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaRadar123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafa Radar",
        studioName: "Studio Radar",
        email: `radar_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511977776655",
      },
    });
    createdPhotographerIds.push(p.id);

    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Cliente Radar",
        email: `cli_radar_${suffix}@fotogem.test`,
        phone: "5511966665544",
      },
    });

    const now = Date.now();
    const in2Days = new Date(now + 2 * 24 * 3600 * 1000);
    const in3Days = new Date(now + 3 * 24 * 3600 * 1000);
    const in4Days = new Date(now + 4 * 24 * 3600 * 1000);
    const yesterday = new Date(now - 24 * 3600 * 1000);

    // 1) Proposta aceita com ensaio em 3 dias
    const acceptedProp = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Ensaio Família Ibirapuera",
        eventDate: in3Days,
        eventLocation: "Parque Ibirapuera",
        validUntil: in4Days,
        status: "ACCEPTED",
        totalAmount: "1200.00",
        includedPhotosCount: 30,
        extraPhotoUnitPrice: "40.00",
        entryPaymentType: "FIXED_VALUE",
        entryValueConfig: "400.00",
        calculatedEntryAmount: "400.00",
      },
    });

    const contract = await db.contract.create({
      data: {
        photographerId: p.id,
        proposalId: acceptedProp.id,
        clientId: client.id,
        renderedContent: "Contrato Radar",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "1200.00",
        paidAmount: "400.00",
        status: "ACTIVE",
        signedAt: new Date(),
      },
    });

    // 2) Proposta VIEWED prestes a vencer em 2 dias
    await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Casamento Civil",
        validUntil: in2Days,
        status: "VIEWED",
        totalAmount: "2000.00",
        includedPhotosCount: 50,
        extraPhotoUnitPrice: "35.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "30.00",
        calculatedEntryAmount: "600.00",
      },
    });

    // 3) Galeria aguardando seleção com prazo em 4 dias
    await db.gallery.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        contractId: contract.id,
        title: "Galeria Radar Seleção",
        mode: "PROOFING_FIRST",
        status: "AWAITING_SELECTION",
        selectionDeadline: in4Days,
        includedPhotosLimit: 30,
        baseExtraPhotoPrice: "40.00",
      },
    });

    // 4) Cobranças (OVERDUE + PENDING vencendo em 3 dias)
    await db.paymentTransaction.createMany({
      data: [
        {
          photographerId: p.id,
          contractId: contract.id,
          origin: "CONTRACT_INSTALLMENT",
          method: "PIX",
          status: "OVERDUE",
          grossAmount: "400.00",
          netPhotographerAmount: "400.00",
          dueDate: yesterday,
        },
        {
          photographerId: p.id,
          contractId: contract.id,
          origin: "CONTRACT_INSTALLMENT",
          method: "BOLETO",
          status: "PENDING",
          grossAmount: "400.00",
          netPhotographerAmount: "400.00",
          dueDate: in3Days,
        },
      ],
    });

    // 5) Notificação com status FAILED
    await db.messageLog.create({
      data: {
        photographerId: p.id,
        channel: "WHATSAPP_EVOLUTION",
        recipientPhone: "5511966665544",
        triggerEvent: "PROPOSAL_SENT",
        contentSent: "Falha de teste",
        status: "FAILED",
        errorMessage: "Instância desconectada",
      },
    });

    const analytics = await getStudioDashboardAnalytics(p.id);
    expect(analytics.counts.failedMessagesCount).toBe(1);
    expect(analytics.weeklyRadar.upcomingShoots).toHaveLength(1);
    expect(analytics.weeklyRadar.upcomingShoots[0]?.title).toBe(
      "Ensaio Família Ibirapuera"
    );
    expect(analytics.weeklyRadar.expiringProposals).toHaveLength(1);
    expect(analytics.weeklyRadar.expiringProposals[0]?.status).toBe("VIEWED");
    expect(analytics.weeklyRadar.expiringGalleries).toHaveLength(1);
    expect(analytics.weeklyRadar.dueOrOverduePayments).toHaveLength(2);
    expect(
      analytics.weeklyRadar.dueOrOverduePayments.some(
        (tx) => tx.status === "OVERDUE"
      )
    ).toBe(true);
  });

  it("Duplicação (Pacote, Proposta e Template) respeita cópia de campos e isolamento multi-tenant", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaDup123!", 10);

    const pA = await db.photographer.create({
      data: {
        name: "Estúdio A",
        email: `dupa_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511911112222",
      },
    });
    const pB = await db.photographer.create({
      data: {
        name: "Estúdio B",
        email: `dupb_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511911113333",
      },
    });
    createdPhotographerIds.push(pA.id, pB.id);

    const clientA = await db.client.create({
      data: {
        photographerId: pA.id,
        name: "Cliente A",
        phone: "5511900001111",
      },
    });

    const pkgA = await db.servicePackage.create({
      data: {
        photographerId: pA.id,
        name: "Pacote Newborn",
        basePrice: "1500.00",
        includedPhotosCount: 25,
        defaultExtraPhotoPrice: "45.00",
        optionalAddonsJson: JSON.stringify([
          { id: "a1", title: "Álbum 20x20", price: 350 },
        ]),
        active: false,
      },
    });

    const tplA = await db.contractTemplate.create({
      data: {
        photographerId: pA.id,
        title: "Contrato Padrão",
        bodyMarkdown: "Cláusula 1: prestação de serviço fotográfico.",
        isDefault: true,
      },
    });

    const propA = await db.proposal.create({
      data: {
        photographerId: pA.id,
        clientId: clientA.id,
        title: "Proposta Newborn",
        validUntil: new Date(Date.now() - 2 * 86400_000),
        status: "EXPIRED",
        totalAmount: "1500.00",
        includedPhotosCount: 25,
        extraPhotoUnitPrice: "45.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "30.00",
        calculatedEntryAmount: "450.00",
        selectedAddonIdsJson: JSON.stringify(["a1"]),
        contractTemplateId: tplA.id,
      },
    });

    // Tenant B não pode duplicar registros de Tenant A
    mockSessionUser = {
      id: pB.id,
      role: "PHOTOGRAPHER",
      photographerId: pB.id,
    };
    const crossPkg = await duplicateServicePackageAction(pkgA.id);
    const crossProp = await duplicateProposalAction(propA.id);
    const crossTpl = await duplicateContractTemplateAction(tplA.id);
    expect(crossPkg.success).toBe(false);
    expect(crossProp.success).toBe(false);
    expect(crossTpl.success).toBe(false);

    // Tenant A duplica com sucesso
    mockSessionUser = {
      id: pA.id,
      role: "PHOTOGRAPHER",
      photographerId: pA.id,
    };

    const dupPkg = await duplicateServicePackageAction(pkgA.id);
    expect(dupPkg.success).toBe(true);
    const pkgCopy = await db.servicePackage.findUnique({
      where: { id: dupPkg.data!.id },
    });
    expect(pkgCopy?.name).toBe("Pacote Newborn (Cópia)");
    expect(pkgCopy?.active).toBe(true);
    expect(pkgCopy?.optionalAddonsJson).toContain("Álbum 20x20");

    const dupTpl = await duplicateContractTemplateAction(tplA.id);
    expect(dupTpl.success).toBe(true);
    const tplCopy = await db.contractTemplate.findUnique({
      where: { id: dupTpl.data!.id },
    });
    expect(tplCopy?.title).toBe("Contrato Padrão (Cópia)");
    expect(tplCopy?.isDefault).toBe(false);

    const dupProp = await duplicateProposalAction(propA.id);
    expect(dupProp.success).toBe(true);
    const propCopy = await db.proposal.findUnique({
      where: { id: dupProp.data!.id },
    });
    expect(propCopy?.title).toBe("Proposta Newborn (Cópia)");
    expect(propCopy?.status).toBe("SENT");
    expect(propCopy?.selectedAddonIdsJson).toBeNull();
    expect(propCopy!.validUntil.getTime()).toBeGreaterThan(Date.now());
  });

  it("Exclusão em lote na Galeria bloqueia fotos em pedidos extras pagos e libera cota R2", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaBatch123!", 10);

    const buf1 = Buffer.from(`ORIG_1_${suffix}`);
    const buf2 = Buffer.from(`ORIG_2_${suffix}`);
    const buf3 = Buffer.from(`ORIG_3_${suffix}`);
    const totalUsed = BigInt(buf1.length + buf2.length + buf3.length);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafo Lote",
        email: `batch_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511922228888",
        storageUsedBytes: totalUsed,
      },
    });
    createdPhotographerIds.push(p.id);

    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Cliente Lote",
        phone: "5511933339999",
      },
    });

    const gallery = await db.gallery.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Galeria Lote",
        mode: "READY_TO_DOWNLOAD",
        status: "AWAITING_SELECTION",
        includedPhotosLimit: 1,
        baseExtraPhotoPrice: "40.00",
        totalSelectedCount: 2,
        extraSelectedCount: 1,
        extraPhotosTotalAmount: "40.00",
      },
    });

    const k1 = `tenants/${p.id}/galleries/${gallery.id}/orig-1.jpg`;
    const k2 = `tenants/${p.id}/galleries/${gallery.id}/orig-2.jpg`;
    const k3 = `tenants/${p.id}/galleries/${gallery.id}/orig-3.jpg`;
    storageKeysToClean.push(
      { bucket: "private", key: k1 },
      { bucket: "private", key: k2 },
      { bucket: "private", key: k3 }
    );

    await Promise.all([
      putStorageObjectBuffer({
        bucket: "private",
        key: k1,
        buffer: buf1,
        contentType: "image/jpeg",
      }),
      putStorageObjectBuffer({
        bucket: "private",
        key: k2,
        buffer: buf2,
        contentType: "image/jpeg",
      }),
      putStorageObjectBuffer({
        bucket: "private",
        key: k3,
        buffer: buf3,
        contentType: "image/jpeg",
      }),
    ]);

    const photo1 = await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "IMG_1.JPG",
        fileSizeBytes: BigInt(buf1.length),
        thumbUrl: "https://cdn.example/t1.webp",
        previewWatermarkUrl: "https://cdn.example/p1.webp",
        originalStorageKey: k1,
        selectionState: "SELECTED_INCLUDED",
      },
    });
    const photo2 = await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "IMG_2.JPG",
        fileSizeBytes: BigInt(buf2.length),
        thumbUrl: "https://cdn.example/t2.webp",
        previewWatermarkUrl: "https://cdn.example/p2.webp",
        originalStorageKey: k2,
        selectionState: "UNSELECTED",
      },
    });
    const photo3 = await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "IMG_3.JPG",
        fileSizeBytes: BigInt(buf3.length),
        thumbUrl: "https://cdn.example/t3.webp",
        previewWatermarkUrl: "https://cdn.example/p3.webp",
        originalStorageKey: k3,
        selectionState: "SELECTED_EXTRA",
      },
    });

    await db.extraPhotoOrder.create({
      data: {
        galleryId: gallery.id,
        extraPhotosCount: 1,
        unitPriceApplied: "40.00",
        totalAmount: "40.00",
        status: "CONFIRMED",
        photoIdsJson: JSON.stringify([photo3.id]),
        paidAt: new Date(),
      },
    });

    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    // Tentativa incluindo photo3 (em pedido extra pago) -> bloqueado
    const blockedRes = await deleteGalleryPhotosBatchAction(gallery.id, [
      photo2.id,
      photo3.id,
    ]);
    expect(blockedRes.ok).toBe(false);

    // Excluir photo1 e photo2 -> sucesso, atualiza cota e contadores (photo3 vira inclusa na franquia de 1)
    const okRes = await deleteGalleryPhotosBatchAction(gallery.id, [
      photo1.id,
      photo2.id,
    ]);
    expect(okRes.ok).toBe(true);

    const [pAfter, galAfter, remainingPhotos] = await Promise.all([
      db.photographer.findUnique({ where: { id: p.id } }),
      db.gallery.findUnique({ where: { id: gallery.id } }),
      db.galleryPhoto.findMany({ where: { galleryId: gallery.id } }),
    ]);

    expect(pAfter?.storageUsedBytes).toBe(BigInt(buf3.length));
    expect(remainingPhotos).toHaveLength(1);
    expect(remainingPhotos[0]?.id).toBe(photo3.id);
    expect(remainingPhotos[0]?.selectionState).toBe("SELECTED_INCLUDED");
    expect(galAfter?.totalSelectedCount).toBe(1);
    expect(galAfter?.extraSelectedCount).toBe(0);
    expect(Number(galAfter?.extraPhotosTotalAmount)).toBe(0);
  });
});
