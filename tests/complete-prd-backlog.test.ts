import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, withServiceDb } from "@/lib/db";
import {
  getGalleryPinCookieName,
  signGalleryPinToken,
} from "@/lib/gallery-access";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import {
  deleteStorageObjects,
  putStorageObjectBuffer,
} from "@/lib/r2";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { buildSignedContractPdfStorageKey } from "@/services/contract-pdf.service";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
  adminId?: string;
};

let mockSessionUser: MockSessionUser | null = null;
const mockCookieMap = new Map<string, string>();
let mockHeaderIp = "198.51.100.88";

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

import { GET as galleryDownloadZipGET } from "@/app/api/g/[galleryToken]/download-zip/route";
import {
  GET as notificationTemplatesGET,
  PATCH as notificationTemplatesPATCH,
} from "@/app/api/photographer/notifications/templates/route";
import { PATCH as profilePATCH } from "@/app/api/photographer/profile/route";
import { POST as signProposalPOST } from "@/app/api/proposals/[proposalToken]/sign/route";
import { updateContractStatusAction } from "@/app/(dashboard)/contracts/actions";
import { isGoogleOAuthConfigured } from "@/lib/auth-credentials";
import { createQueuedNotificationLog } from "@/services/notification.service";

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

describe("Fechamento Completo PRD & Pendências Finais", () => {
  const createdPhotographerIds: string[] = [];
  const createdScopePrefixes: string[] = [];
  const createdPrivateStorageKeys: string[] = [];
  const rateLimitKeysToClean = new Set<string>();
  const originalEnv = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  };

  beforeEach(() => {
    mockSessionUser = null;
    mockCookieMap.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env.GOOGLE_CLIENT_ID = originalEnv.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_SECRET = originalEnv.GOOGLE_CLIENT_SECRET;
  });

  afterAll(async () => {
    for (const key of rateLimitKeysToClean) {
      await resetRateLimitKeys([key]).catch(() => {});
    }

    if (createdPrivateStorageKeys.length > 0) {
      await deleteStorageObjects(
        createdPrivateStorageKeys.map((key) => ({ bucket: "private", key }))
      ).catch(() => {});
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
        await tx.client.deleteMany({ where: { photographerId: { in: ids } } });
        await tx.gatewayConnection.deleteMany({
          where: { photographerId: { in: ids } },
        });
        await tx.photographer.deleteMany({ where: { id: { in: ids } } });
      }
    });

    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
    await closeRateLimitRedis();
    await db.$disconnect();
  });

  it("ZIP Batch Download: aplica PIN, status DELIVERED e quitação contratual e gera PKZIP válido", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaZip123!", 10);

    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo ZIP",
        studioName: "Estúdio ZIP",
        email: `zip_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511988881111",
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Álbum",
        email: `cli_zip_${suffix}@fotogem.test`,
        phone: "5511977771111",
        cpf: generateValidCpf(),
      },
    });

    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: "Casamento ZIP",
        validUntil: new Date(Date.now() + 5 * 24 * 3600 * 1000),
        status: "ACCEPTED",
        totalAmount: "1000.00",
        includedPhotosCount: 10,
        extraPhotoUnitPrice: "50.00",
        entryPaymentType: "FULL_AMOUNT",
        entryValueConfig: "1000.00",
        calculatedEntryAmount: "1000.00",
      },
    });

    const contract = await db.contract.create({
      data: {
        photographerId: photographer.id,
        proposalId: proposal.id,
        clientId: client.id,
        renderedContent: "Contrato ZIP",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "1000.00",
        paidAmount: "400.00",
        status: "ACTIVE",
        signedAt: new Date(),
      },
    });

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        contractId: contract.id,
        title: "Ensaio Floripa 2026",
        mode: "READY_TO_DOWNLOAD",
        status: "AWAITING_SELECTION",
        accessPin: "4321",
        requireContractPaidToDownload: true,
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "50.00",
      },
    });

    const keyPhoto1 = `tenants/${photographer.id}/galleries/${gallery.id}/orig-1.jpg`;
    const keyPhoto2 = `tenants/${photographer.id}/galleries/${gallery.id}/orig-2.jpg`;
    createdPrivateStorageKeys.push(keyPhoto1, keyPhoto2);

    const bytes1 = Buffer.from(`JPEG_DATA_1_${suffix}`, "utf8");
    const bytes2 = Buffer.from(`JPEG_DATA_2_${suffix}`, "utf8");

    await Promise.all([
      putStorageObjectBuffer({
        bucket: "private",
        key: keyPhoto1,
        buffer: bytes1,
        contentType: "image/jpeg",
      }),
      putStorageObjectBuffer({
        bucket: "private",
        key: keyPhoto2,
        buffer: bytes2,
        contentType: "image/jpeg",
      }),
    ]);

    await db.galleryPhoto.createMany({
      data: [
        {
          galleryId: gallery.id,
          originalFilename: "IMG_001.JPG",
          fileSizeBytes: BigInt(bytes1.length),
          thumbUrl: "https://cdn.example/t1.webp",
          previewWatermarkUrl: "https://cdn.example/p1.webp",
          originalStorageKey: keyPhoto1,
          selectionState: "SELECTED_INCLUDED",
          isUnlockedForDownload: true,
        },
        {
          galleryId: gallery.id,
          originalFilename: "IMG_002.JPG",
          fileSizeBytes: BigInt(bytes2.length),
          thumbUrl: "https://cdn.example/t2.webp",
          previewWatermarkUrl: "https://cdn.example/p2.webp",
          originalStorageKey: keyPhoto2,
          selectionState: "UNSELECTED",
          isUnlockedForDownload: false,
        },
      ],
    });

    // 1) Sem cookie PIN -> 403
    const resNoPin = await galleryDownloadZipGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(resNoPin.status).toBe(403);

    // 2) Com PIN válido, mas status ainda AWAITING_SELECTION -> 409
    mockCookieMap.set(
      getGalleryPinCookieName(gallery.id),
      signGalleryPinToken({
        galleryId: gallery.id,
        publicToken: gallery.publicToken,
        accessPin: "4321",
      })
    );
    const resNotDelivered = await galleryDownloadZipGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(resNotDelivered.status).toBe(409);

    // 3) DELIVERED, porém contrato com saldo pendente -> 403
    await db.gallery.update({
      where: { id: gallery.id },
      data: { status: "DELIVERED" },
    });
    const resUnsettled = await galleryDownloadZipGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(resUnsettled.status).toBe(403);

    // 4) Contrato quitado -> 200 application/zip válido com PKZIP headers
    await withServiceDb((tx) =>
      tx.contract.update({
        where: { id: contract.id },
        data: { paidAmount: "1000.00" },
      })
    );

    const resZip = await galleryDownloadZipGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/download-zip`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(resZip.status).toBe(200);
    expect(resZip.headers.get("content-type")).toBe("application/zip");
    expect(resZip.headers.get("content-disposition")).toContain(".zip");

    const zipBuf = Buffer.from(await resZip.arrayBuffer());
    // Assinatura PKZIP Local File Header (0x50 0x4b 0x03 0x04) e EOCD (0x50 0x4b 0x05 0x06)
    expect(zipBuf.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    expect(zipBuf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
    expect(zipBuf.includes(Buffer.from("IMG_001.JPG", "utf8"))).toBe(true);
    expect(zipBuf.includes(bytes1)).toBe(true);
    // Foto UNSELECTED não deve entrar no ZIP
    expect(zipBuf.includes(Buffer.from("IMG_002.JPG", "utf8"))).toBe(false);
  });

  it("Templates de Mensagem: salva override por estúdio em /api/photographer/notifications/templates e renderiza no disparo", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaMsg123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafa Mensagens",
        studioName: "Luz & Arte",
        email: `tpl_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511966662222",
      },
    });
    createdPhotographerIds.push(p.id);

    // Sem sessão -> 401
    const unauthGet = await notificationTemplatesGET();
    expect(unauthGet.status).toBe(401);

    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    const customBody =
      "Oi {{cliente_nome}}, {{estudio_nome}} mandou {{titulo}} ({{valor_total}} / ent {{valor_entrada}}) em {{link}}";

    const patchRes = await notificationTemplatesPATCH(
      new Request("http://localhost/api/photographer/notifications/templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templates: {
            PROPOSAL_SENT: customBody,
            INVALID_EVENT_KEY: "Deve ser ignorado",
          },
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.templates.PROPOSAL_SENT).toBe(customBody);
    expect(patchJson.templates.INVALID_EVENT_KEY).toBeUndefined();

    const getRes = await notificationTemplatesGET();
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.templates.PROPOSAL_SENT).toBe(customBody);

    const job = await createQueuedNotificationLog(db, {
      photographerId: p.id,
      dedupKey: `test_custom_tpl_${suffix}`,
      recipientRole: "CLIENT",
      recipientName: "Marina Costa",
      recipientPhone: "5511988887766",
      recipientEmail: `marina_${suffix}@fotogem.test`,
      triggerEvent: "PROPOSAL_SENT",
      subject: "Sua proposta",
      messageText: "Texto padrão que deve ser substituído",
      templateVars: {
        cliente_nome: "Marina",
        estudio_nome: "Luz & Arte",
        titulo: "Ensaio Gestante",
        valor_total: "R$ 1.800,00",
        valor_entrada: "R$ 540,00",
        link: "https://fotogem.test/p/abc",
      },
    });

    expect(job).not.toBeNull();
    expect(job!.messageText).toBe(
      "Oi Marina, Luz & Arte mandou Ensaio Gestante (R$ 1.800,00 / ent R$ 540,00) em https://fotogem.test/p/abc"
    );

    const savedLog = await db.messageLog.findFirst({
      where: { photographerId: p.id, triggerEvent: "PROPOSAL_SENT" },
    });
    expect(savedLog?.contentSent).toBe(job!.messageText);
  });

  it("Contrato Cancelar/Concluir: bloqueia conclusão com saldo pendente, conclui quando quitado e cancela cobranças em aberto", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaCtr123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafo Contratos",
        email: `ctr_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511955553333",
      },
    });
    createdPhotographerIds.push(p.id);

    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Cliente Contrato",
        email: `cli_ctr_${suffix}@fotogem.test`,
        phone: "5511944442222",
      },
    });

    const p1 = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Proposta Concluir",
        validUntil: new Date(Date.now() + 86400_000),
        status: "ACCEPTED",
        totalAmount: "1200.00",
        includedPhotosCount: 20,
        extraPhotoUnitPrice: "30.00",
        entryPaymentType: "FIXED_VALUE",
        entryValueConfig: "600.00",
        calculatedEntryAmount: "600.00",
      },
    });
    const c1 = await db.contract.create({
      data: {
        photographerId: p.id,
        proposalId: p1.id,
        clientId: client.id,
        renderedContent: "Contrato 1",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "1200.00",
        paidAmount: "600.00",
        status: "ACTIVE",
        signedAt: new Date(),
      },
    });

    const p2 = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Proposta Cancelar",
        validUntil: new Date(Date.now() + 86400_000),
        status: "ACCEPTED",
        totalAmount: "1500.00",
        includedPhotosCount: 30,
        extraPhotoUnitPrice: "30.00",
        entryPaymentType: "FIXED_VALUE",
        entryValueConfig: "500.00",
        calculatedEntryAmount: "500.00",
      },
    });
    const c2 = await db.contract.create({
      data: {
        photographerId: p.id,
        proposalId: p2.id,
        clientId: client.id,
        renderedContent: "Contrato 2",
        contentHashSha256: crypto.randomBytes(32).toString("hex"),
        totalAmount: "1500.00",
        paidAmount: "500.00",
        status: "ACTIVE",
        signedAt: new Date(),
      },
    });
    await db.paymentTransaction.createMany({
      data: [
        {
          photographerId: p.id,
          contractId: c2.id,
          origin: "CONTRACT_ENTRY",
          method: "PIX",
          status: "CONFIRMED",
          grossAmount: "500.00",
          netPhotographerAmount: "500.00",
          dueDate: new Date(),
          paidAt: new Date(),
        },
        {
          photographerId: p.id,
          contractId: c2.id,
          origin: "CONTRACT_INSTALLMENT",
          method: "PIX",
          status: "PENDING",
          grossAmount: "1000.00",
          netPhotographerAmount: "1000.00",
          dueDate: new Date(Date.now() + 7 * 86400_000),
        },
      ],
    });

    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    // Tentativa de concluir contrato com saldo em aberto -> erro
    const failComplete = await updateContractStatusAction(c1.id, "COMPLETED");
    expect(failComplete.success).toBe(false);

    // Quita saldo e conclui com sucesso
    await withServiceDb((tx) =>
      tx.contract.update({
        where: { id: c1.id },
        data: { paidAmount: "1200.00" },
      })
    );
    const okComplete = await updateContractStatusAction(c1.id, "COMPLETED");
    expect(okComplete.success).toBe(true);
    const c1After = await db.contract.findUnique({ where: { id: c1.id } });
    expect(c1After?.status).toBe("COMPLETED");

    // Cancela c2 -> cancela contrato, proposta e parcela PENDING sem alterar PAID
    const okCancel = await updateContractStatusAction(c2.id, "CANCELED");
    expect(okCancel.success).toBe(true);

    const [c2After, p2After, c2Payments] = await Promise.all([
      db.contract.findUnique({ where: { id: c2.id } }),
      db.proposal.findUnique({ where: { id: p2.id } }),
      db.paymentTransaction.findMany({
        where: { contractId: c2.id },
        orderBy: { origin: "asc" },
      }),
    ]);
    expect(c2After?.status).toBe("CANCELED");
    expect(p2After?.status).toBe("CANCELED");
    const entryTx = c2Payments.find((t) => t.origin === "CONTRACT_ENTRY");
    const instTx = c2Payments.find((t) => t.origin === "CONTRACT_INSTALLMENT");
    expect(entryTx?.status).toBe("CONFIRMED");
    expect(instTx?.status).toBe("CANCELED");
  });

  it("Opcionais na Proposta Pública: recalcula total, entrada PERCENTAGE e persiste Contract + PDF ao assinar", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaAddon123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafa Addons",
        studioName: "Atelier Addons",
        email: `addons_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511944449999",
      },
    });
    createdPhotographerIds.push(p.id);

    const client = await db.client.create({
      data: {
        photographerId: p.id,
        name: "Noiva Beatriz",
        email: `bia_${suffix}@fotogem.test`,
        phone: "5511933338888",
      },
    });

    const optionalAddons = [
      {
        id: "addon-album",
        title: "Álbum Panorâmico 30x30",
        description: "Capa em linho",
        price: 500,
      },
      {
        id: "addon-drone",
        title: "Cobertura com Drone",
        description: "Imagens aéreas",
        price: 300,
      },
    ];

    const proposal = await db.proposal.create({
      data: {
        photographerId: p.id,
        clientId: client.id,
        title: "Cobertura Casamento",
        validUntil: new Date(Date.now() + 7 * 86400_000),
        status: "SENT",
        totalAmount: "2000.00",
        includedPhotosCount: 100,
        extraPhotoUnitPrice: "40.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "25.00",
        calculatedEntryAmount: "500.00",
        remainingInstallments: 2,
        optionalAddonsJson: JSON.stringify(optionalAddons),
      },
    });

    createdScopePrefixes.push(`POST:/api/proposals/${proposal.publicToken}/sign`);

    const signRes = await signProposalPOST(
      new Request(`http://localhost/api/proposals/${proposal.publicToken}/sign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
          "x-forwarded-for": "198.51.100.42",
        },
        body: JSON.stringify({
          name: "Beatriz Almeida",
          email: `bia_${suffix}@fotogem.test`,
          phone: "(11) 93333-8888",
          cpf: generateValidCpf(),
          rg: "12.345.678-9",
          zipCode: "01310-100",
          address: "Av. Paulista, 1000",
          city: "São Paulo",
          state: "SP",
          acceptedTerms: true,
          selectedAddonIds: ["addon-album", "addon-drone", "fake-addon-id"],
        }),
      }),
      { params: Promise.resolve({ proposalToken: proposal.publicToken }) }
    );

    expect(signRes.status).toBe(201);
    const signJson = await signRes.json();
    const contractId = signJson.contract.id as string;
    createdPrivateStorageKeys.push(
      buildSignedContractPdfStorageKey(p.id, contractId)
    );

    const updatedProposal = await db.proposal.findUnique({
      where: { id: proposal.id },
      include: { contract: true },
    });

    // Base 2000 + 500 + 300 = 2800; entrada 25% = 700
    expect(Number(updatedProposal?.totalAmount)).toBe(2800);
    expect(Number(updatedProposal?.calculatedEntryAmount)).toBe(700);
    expect(JSON.parse(updatedProposal?.selectedAddonIdsJson ?? "[]")).toEqual([
      "addon-album",
      "addon-drone",
    ]);
    expect(updatedProposal?.status).toBe("ACCEPTED");
    expect(Number(updatedProposal?.contract?.totalAmount)).toBe(2800);
    expect(updatedProposal?.contract?.renderedContent).toContain(
      "Álbum Panorâmico 30x30"
    );
    expect(updatedProposal?.contract?.renderedContent).toContain(
      "Cobertura com Drone"
    );
  });

  it("Dados Bancários & Google OAuth Flag: persiste campos bancários em /api/photographer/profile e valida envs Google", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const passHash = await bcrypt.hash("SenhaBank123!", 10);

    const p = await db.photographer.create({
      data: {
        name: "Fotógrafo Banco",
        studioName: "Estúdio Banco",
        email: `bank_${suffix}@fotogem.test`,
        passwordHash: passHash,
        cpfCnpj: generateValidCpf(),
        phone: "5511922224444",
      },
    });
    createdPhotographerIds.push(p.id);

    mockSessionUser = {
      id: p.id,
      role: "PHOTOGRAPHER",
      photographerId: p.id,
    };

    const res = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: "Fotógrafo Banco Atualizado",
          studioName: "Estúdio Banco",
          email: `bank_${suffix}@fotogem.test`,
          phone: "(11) 92222-4444",
          bankCode: "260",
          bankAgency: "0001",
          bankAccount: "9876543",
          bankAccountDigit: "2",
        }),
      })
    );
    expect(res.status).toBe(200);

    const updated = await db.photographer.findUnique({ where: { id: p.id } });
    expect(updated?.bankCode).toBe("260");
    expect(updated?.bankAgency).toBe("0001");
    expect(updated?.bankAccount).toBe("9876543");
    expect(updated?.bankAccountDigit).toBe("2");

    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect(isGoogleOAuthConfigured()).toBe(false);

    vi.stubEnv("GOOGLE_CLIENT_ID", "google-client-id-123");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect(isGoogleOAuthConfigured()).toBe(false);

    vi.stubEnv("GOOGLE_CLIENT_ID", "google-client-id-123");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-client-secret-xyz");
    expect(isGoogleOAuthConfigured()).toBe(true);
  });
});
