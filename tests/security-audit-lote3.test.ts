import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  encryptSecret,
  generatePublicBearerToken,
} from "@/lib/crypto";
import { escapeCsvCell } from "@/lib/csv";
import { db } from "@/lib/db";
import { loadPublicGalleryData } from "@/lib/public-gallery";
import { processPhotoJob } from "@/lib/queues";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import { extractClientIpFromHeaders } from "@/lib/request-meta";
import { closeTotpRedis } from "@/lib/totp";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { connectMercadoPagoByAccessToken } from "@/services/gateway-connection.service";
import {
  processAsaasWebhookEvent,
  processMercadoPagoWebhookEvent,
} from "@/services/payment.service";
import { processRecordedWebhookEvent } from "@/services/webhook.service";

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

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
  headers: vi.fn(async () => new Headers()),
}));

import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as lgpdPOST } from "@/app/api/clients/[id]/lgpd/route";
import { PATCH as profilePATCH } from "@/app/api/photographer/profile/route";
import { GET as contractPdfGET } from "@/app/api/proposals/[proposalToken]/contract-pdf/route";
import { GET as proposalPaymentStatusGET } from "@/app/api/proposals/[proposalToken]/payment-status/route";

describe("Auditoria de Segurança — Lote 3 (Médios e Baixos Restantes)", () => {
  const createdPhotographerIds: string[] = [];
  const createdWebhookIds: string[] = [];
  const rateLimitKeysToClean: string[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockSessionPhotographerId = null;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (rateLimitKeysToClean.length > 0) {
      await resetRateLimitKeys([...rateLimitKeysToClean]).catch(() => undefined);
      rateLimitKeysToClean.length = 0;
    }

    if (createdWebhookIds.length > 0) {
      const wIds = [...createdWebhookIds];
      createdWebhookIds.length = 0;
      await db.processedWebhookEvent.deleteMany({
        where: { id: { in: wIds } },
      });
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
      await db.gatewayConnection.deleteMany({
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

  async function seedPhotographerAndContract(options?: { grossAmount?: string }) {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Estúdio Lote 3",
        studioName: "Estúdio Lote 3",
        email: `sec_lote3_${uniq}@test.local`,
        passwordHash: await bcrypt.hash("SenhaForte123!", 10),
        cpfCnpj: generateValidCpf(),
        phone: "5511999993333",
        planTier: "START",
        storageLimitBytes: BigInt(30) * BigInt(1024 * 1024 * 1024),
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Titular Teste",
        email: `cliente_${uniq}@test.local`,
        phone: "5511988883333",
        cpf: generateValidCpf(),
      },
    });

    const proposalToken = generatePublicBearerToken();
    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        publicToken: proposalToken,
        title: "Ensaio Casamento",
        includedPhotosCount: 20,
        extraPhotoUnitPrice: "25.00",
        totalAmount: "1000.00",
        entryPaymentType: "PERCENTAGE",
        entryValueConfig: "50.00",
        calculatedEntryAmount: options?.grossAmount ?? "500.00",
        remainingInstallments: 1,
        validUntil: new Date(Date.now() + 86_400_000),
        status: "ACCEPTED",
      },
    });

    const contract = await db.contract.create({
      data: {
        proposalId: proposal.id,
        photographerId: photographer.id,
        clientId: client.id,
        renderedContent: "Contrato completo de prestação de serviços.",
        contentHashSha256: crypto
          .createHash("sha256")
          .update(`hash_${uniq}`)
          .digest("hex"),
        status: "AWAITING_ENTRY_PAYMENT",
        signedAt: new Date(),
        signerIp: "127.0.0.1",
        signerUserAgent: "Vitest",
        totalAmount: "1000.00",
        paidAmount: "0.00",
      },
    });

    return { uniq, photographer, client, proposal, contract };
  }

  it("M-03: ignora divergência de valor no Asaas e Mercado Pago (e moeda != BRL) e bloqueia TEST- em produção", async () => {
    const { photographer, contract, uniq } = await seedPhotographerAndContract({
      grossAmount: "500.00",
    });

    const asaasTx = await db.paymentTransaction.create({
      data: {
        contractId: contract.id,
        photographerId: photographer.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        gatewayProvider: "ASAAS",
        status: "PENDING",
        baseAmount: "500.00",
        grossAmount: "500.00",
        platformSplitFee: "0.00",
        gatewayFee: "0.00",
        netPhotographerAmount: "500.00",
        dueDate: new Date(),
        asaasPaymentId: `pay_local_${uniq}`,
        externalPaymentId: `pay_local_${uniq}`,
      },
    });

    const asaasMismatch = await processAsaasWebhookEvent({
      event: "PAYMENT_RECEIVED",
      payment: {
        id: asaasTx.asaasPaymentId!,
        value: 1.0,
        status: "RECEIVED",
      },
    });
    expect(asaasMismatch).toMatchObject({
      ok: true,
      ignored: true,
      reason: "AMOUNT_MISMATCH",
    });

    const asaasStillPending = await db.paymentTransaction.findUnique({
      where: { id: asaasTx.id },
      select: { status: true },
    });
    expect(asaasStillPending?.status).toBe("PENDING");

    const mpConn = await db.gatewayConnection.create({
      data: {
        photographerId: photographer.id,
        provider: "MERCADOPAGO",
        status: "APPROVED",
        isActive: true,
        externalAccountId: `mp_user_${uniq}`,
        accessTokenEncrypted: encryptSecret(`APP_USR-valid-token-${uniq}`),
        tokenExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const mpTx = await db.paymentTransaction.create({
      data: {
        contractId: contract.id,
        photographerId: photographer.id,
        gatewayConnectionId: mpConn.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        gatewayProvider: "MERCADOPAGO",
        status: "PENDING",
        baseAmount: "500.00",
        grossAmount: "500.00",
        platformSplitFee: "0.00",
        gatewayFee: "0.00",
        netPhotographerAmount: "500.00",
        dueDate: new Date(),
        externalPaymentId: `mp_pay_${uniq}`,
      },
    });

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: mpTx.externalPaymentId,
            status: "approved",
            currency_id: "USD",
            transaction_amount: 500.0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: mpTx.externalPaymentId,
            status: "approved",
            currency_id: "BRL",
            transaction_amount: 10.0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const mpCurrencyMismatch = await processMercadoPagoWebhookEvent({
      type: "payment",
      user_id: mpConn.externalAccountId!,
      data: { id: mpTx.externalPaymentId! },
    });
    expect(mpCurrencyMismatch).toMatchObject({
      ok: true,
      ignored: true,
      reason: "CURRENCY_MISMATCH",
    });

    const mpAmountMismatch = await processMercadoPagoWebhookEvent({
      type: "payment",
      user_id: mpConn.externalAccountId!,
      data: { id: mpTx.externalPaymentId! },
    });
    expect(mpAmountMismatch).toMatchObject({
      ok: true,
      ignored: true,
      reason: "AMOUNT_MISMATCH",
    });

    vi.stubEnv("NODE_ENV", "production");
    await expect(
      connectMercadoPagoByAccessToken({
        photographerId: photographer.id,
        accessToken: "TEST-12345678901234567890",
      })
    ).rejects.toMatchObject({ status: 400 });
  });

  it("M-06: anonimização LGPD rotaciona token da proposta, limpa MessageLog e bloqueia PDF com 410", async () => {
    const { photographer, client, proposal } = await seedPhotographerAndContract();
    const oldToken = proposal.publicToken;

    const log = await db.messageLog.create({
      data: {
        photographerId: photographer.id,
        channel: "WHATSAPP",
        recipientPhone: client.phone,
        recipientEmail: client.email,
        triggerEvent: "PROPOSAL_SENT",
        contentSent: "Oi Titular Teste, acesse sua proposta!",
        status: "DELIVERED",
      },
    });

    mockSessionPhotographerId = photographer.id;

    const anonRes = await lgpdPOST(
      new Request(`http://localhost/api/clients/${client.id}/lgpd`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(anonRes.status).toBe(200);

    const updatedProposal = await db.proposal.findUnique({
      where: { id: proposal.id },
      select: { publicToken: true },
    });
    expect(updatedProposal?.publicToken).not.toBe(oldToken);
    expect(updatedProposal?.publicToken.startsWith("anon_")).toBe(true);

    const updatedLog = await db.messageLog.findUnique({
      where: { id: log.id },
      select: {
        recipientPhone: true,
        recipientEmail: true,
        contentSent: true,
      },
    });
    expect(updatedLog?.recipientPhone).toBeNull();
    expect(updatedLog?.recipientEmail).toBeNull();
    expect(updatedLog?.contentSent).toBe("[Conteúdo anonimizado via LGPD]");

    const pdfOldToken = await contractPdfGET(
      new Request(`http://localhost/api/proposals/${oldToken}/contract-pdf`),
      { params: Promise.resolve({ proposalToken: oldToken }) }
    );
    expect(pdfOldToken.status).toBe(404);

    const pdfNewToken = await contractPdfGET(
      new Request(
        `http://localhost/api/proposals/${updatedProposal!.publicToken}/contract-pdf`
      ),
      { params: Promise.resolve({ proposalToken: updatedProposal!.publicToken }) }
    );
    expect(pdfNewToken.status).toBe(410);
  });

  it("M-07: impõe rate limit (429) no payment-status GET e exige TRUST_PROXY=true em produção", async () => {
    const { proposal } = await seedPhotographerAndContract();
    const ip = `10.20.30.${crypto.randomInt(2, 250)}`;
    rateLimitKeysToClean.push(`rl:proposal-status:${proposal.publicToken}:${ip}`);

    let hit429 = false;
    for (let i = 0; i < 31; i++) {
      const res = await proposalPaymentStatusGET(
        new Request(
          `http://localhost/api/proposals/${proposal.publicToken}/payment-status`,
          { headers: { "x-forwarded-for": ip } }
        ),
        { params: Promise.resolve({ proposalToken: proposal.publicToken }) }
      );
      if (res.status === 429) {
        hit429 = true;
      }
    }
    expect(hit429).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRUST_PROXY", "");
    expect(
      extractClientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.9" }))
    ).toBe("127.0.0.1");

    vi.stubEnv("TRUST_PROXY", "true");
    expect(
      extractClientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.9" }))
    ).toBe("203.0.113.9");
  });

  it("M-08: exige currentPassword na troca de e-mail (+ sessionVersion) e evita enumeração de campo no register", async () => {
    const { photographer, uniq } = await seedPhotographerAndContract();
    mockSessionPhotographerId = photographer.id;

    const noPassRes = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: photographer.name,
          studioName: photographer.studioName ?? "",
          email: `novo_${uniq}@test.local`,
          phone: "11999993333",
        }),
      })
    );
    expect(noPassRes.status).toBe(403);

    const okEmailRes = await profilePATCH(
      new Request("http://localhost/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: photographer.name,
          studioName: photographer.studioName ?? "",
          email: `novo_${uniq}@test.local`,
          phone: "11999993333",
          currentPassword: "SenhaForte123!",
        }),
      })
    );
    expect(okEmailRes.status).toBe(200);

    const refreshed = await db.photographer.findUnique({
      where: { id: photographer.id },
      select: { email: true, sessionVersion: true },
    });
    expect(refreshed?.email).toBe(`novo_${uniq}@test.local`);
    expect(refreshed?.sessionVersion).toBe(2);

    const regIp = `10.20.40.${crypto.randomInt(2, 250)}`;
    rateLimitKeysToClean.push(`rl:auth:register:ip:${regIp}`);

    const dupRegRes = await registerPOST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": regIp,
        },
        body: JSON.stringify({
          name: "Outro Fotógrafo",
          studioName: "Outro Studio",
          email: refreshed!.email,
          cpfCnpj: generateValidCpf(),
          phone: "11988887777",
          password: "SenhaForte123!",
          confirmPassword: "SenhaForte123!",
        }),
      })
    );
    expect(dupRegRes.status).toBe(409);
    const dupBody = (await dupRegRes.json()) as Record<string, unknown>;
    expect("fieldErrors" in dupBody).toBe(false);
  });

  it("M-09: omite metadados financeiros e contatos no loadPublicGalleryData antes da validação do PIN", async () => {
    const { photographer, client } = await seedPhotographerAndContract();
    const galleryToken = generatePublicBearerToken();

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        publicToken: galleryToken,
        title: "Galeria Privada",
        mode: "PROOFING_FIRST",
        status: "AWAITING_SELECTION",
        accessPin: "4829",
        includedPhotosLimit: 25,
        baseExtraPhotoPrice: "35.00",
        welcomeMessage: "Mensagem confidencial do estúdio",
      },
    });
    await db.galleryPhoto.create({
      data: {
        galleryId: gallery.id,
        originalFilename: "secreta.jpg",
        originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/secreta.jpg`,
        thumbUrl: "https://cdn.example.local/t.webp",
        previewWatermarkUrl: "https://cdn.example.local/p.webp",
        fileSizeBytes: BigInt(100),
      },
    });

    const data = await loadPublicGalleryData(galleryToken);
    expect(data).not.toBeNull();
    expect(data?.requiresPin).toBe(true);
    expect(data?.isPinAuthorized).toBe(false);
    expect(data?.photos).toEqual([]);
    expect(data?.welcomeMessage).toBeNull();
    expect(data?.includedPhotosLimit).toBe(0);
    expect(data?.baseExtraPhotoPrice).toBe(0);
    expect(data?.clientName).toBe("Cliente");
    expect(data?.studioEmail).toBe("");
    expect(data?.contractBlockingReason).toBeNull();
  });

  it("B-01, B-02 & B-03: gera token CSPRNG, limpa controle ASCII em CSV, recupera webhook preso e valida photoId", async () => {
    const token = generatePublicBearerToken();
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);

    expect(escapeCsvCell("\x07=CMD|'/C calc'!A0")).toBe(`"'=CMD|'/C calc'!A0"`);

    const staleWebhook = await db.processedWebhookEvent.create({
      data: {
        eventKey: `asaas:stale_${crypto.randomBytes(6).toString("hex")}`,
        provider: "asaas",
        externalId: `stale_${crypto.randomBytes(6).toString("hex")}`,
        eventType: "PAYMENT_RECEIVED",
        payloadHash: crypto.createHash("sha256").update("{}").digest("hex"),
        payloadJson: JSON.stringify({ event: "UNKNOWN_IGNORED" }),
        status: "PROCESSING",
        attempts: 1,
        updatedAt: new Date(Date.now() - 10 * 60 * 1000),
      },
    });
    createdWebhookIds.push(staleWebhook.id);

    const recovered = await processRecordedWebhookEvent(staleWebhook.id);
    expect(recovered.deduplicated).not.toBe(true);

    await expect(
      processPhotoJob({
        photoId: "../evil",
        galleryId: "gal_1",
        photographerId: "photog_1",
        originalKey: "tenants/p/g/originals/a.jpg",
        originalFilename: "a.jpg",
        fileSizeBytes: 100,
      })
    ).rejects.toThrow(/Identificador de foto inválido/);
  });
});
