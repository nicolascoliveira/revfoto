import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "@/lib/crypto";
import { refundAsaasPayment } from "@/lib/asaas";
import { db } from "@/lib/db";
import { isUuidV4 } from "@/lib/idempotency";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { requestPhotographerPayout } from "@/services/payment.service";

let mockSessionPhotographerId: string | null = null;
let mockHeadSize = 50000;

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

vi.mock("@/lib/r2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/r2")>();
  return {
    ...actual,
    headStorageObject: vi.fn(async () => ({
      exists: true,
      contentLength: mockHeadSize,
    })),
  };
});

import { POST as payoutPOST } from "@/app/api/finance/payouts/route";
import { POST as extraPayPOST } from "@/app/api/g/[galleryToken]/extra-order/pay/route";
import { POST as finalizePOST } from "@/app/api/g/[galleryToken]/finalize/route";
import { POST as finalsConfirmPOST } from "@/app/api/galleries/[id]/finals/confirm/route";
import { POST as onboardingPOST } from "@/app/api/onboarding/asaas/route";
import { POST as paymentIntentPOST } from "@/app/api/proposals/[proposalToken]/payment-intent/route";
import { POST as proposalSignPOST } from "@/app/api/proposals/[proposalToken]/sign/route";

describe("Endpoints de Pagamento/Pedido e Gateway: Header Idempotency-Key + Retry UUID v4 + Lock Concorrente", () => {
  const createdPhotographerIds: string[] = [];
  const createdIdempotencyKeys: string[] = [];

  const originalFetch = globalThis.fetch;
  const savedEnv = {
    ASAAS_MASTER_API_KEY: process.env.ASAAS_MASTER_API_KEY,
    ASAAS_MASTER_WALLET_ID: process.env.ASAAS_MASTER_WALLET_ID,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    WHATSAPP_WORKER_EXTERNAL: process.env.WHATSAPP_WORKER_EXTERNAL,
  };

  beforeAll(() => {
    process.env.ASAAS_MASTER_API_KEY = "$aact_test_master_endpoints";
    process.env.ASAAS_MASTER_WALLET_ID = "wal_master_endpoints_999";
    process.env.RESEND_API_KEY = "re_test_endpoints_key";
  });

  afterAll(async () => {
    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
    globalThis.fetch = originalFetch;

    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }

    await cleanupFixtures();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    mockSessionPhotographerId = null;
    mockHeadSize = 50000;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await cleanupFixtures();
  });

  async function cleanupFixtures() {
    if (createdIdempotencyKeys.length > 0) {
      await db.apiIdempotencyRecord.deleteMany({
        where: { idempotencyKey: { in: [...createdIdempotencyKeys] } },
      });
      createdIdempotencyKeys.length = 0;
    }

    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      createdPhotographerIds.length = 0;
      await db.paymentTransaction.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.payoutRequest.deleteMany({
        where: { photographerId: { in: ids } },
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
  }

  function generateValidCpf(): string {
    const base = Array.from({ length: 9 }, () => crypto.randomInt(0, 9));
    // Evita sequências repetidas como 111111111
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

  async function seedStudio(suffix: string, options?: { simulated?: boolean }) {
    const uniq = `${suffix}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const apiKey = options?.simulated
      ? `$aact_local_sim_${uniq}`
      : `$aact_test_sub_${uniq}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo Teste Endpoints",
        studioName: "Studio Fotográfico Teste",
        email: `end_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990002",
        platformFeePercent: "5.00",
        asaasAccountId: `acc_end_${uniq}`,
        asaasWalletId: `wal_end_${uniq}`,
        asaasApiKeyEncrypted: encryptSecret(apiKey),
        asaasOnboardingStatus: "APPROVED",
        asaasOnboardingIdempotencyKey: crypto.randomUUID(),
        pixKeyType: "EMAIL",
        pixKey: `pix_end_${uniq}@test.local`,
      },
    });
    createdPhotographerIds.push(photographer.id);
    return { photographer, uniq };
  }

  function trackKey(key = crypto.randomUUID()): string {
    createdIdempotencyKeys.push(key);
    return key;
  }

  it("rejeita PII no header Idempotency-Key com HTTP 400", async () => {
    const { photographer, uniq } = await seedStudio("pii");
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente PII",
        email: `c_${uniq}@test.local`,
        phone: "5511988886666",
      },
    });
    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Proposta PII ${uniq}`,
        validUntil: new Date(Date.now() + 86400000),
        totalAmount: "1000.00",
        includedPhotosCount: 20,
        extraPhotoUnitPrice: "30.00",
        calculatedEntryAmount: "300.00",
      },
    });

    const piiPayloads = ["cliente@dominio.com", "52998224725", "529.982.247-25"];
    for (const badKey of piiPayloads) {
      const res = await paymentIntentPOST(
        new Request(`http://localhost:3000/api/proposals/${proposal.publicToken}/payment-intent`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": badKey,
          },
          body: JSON.stringify({ method: "PIX" }),
        }),
        { params: Promise.resolve({ proposalToken: proposal.publicToken }) }
      );
      expect(res.status).toBe(400);
    }
  });

  it("POST /api/proposals/[proposalToken]/sign: 2x sequencial e 2x simultâneo (Promise.all) retornam mesma resposta e detectam divergência (422)", async () => {
    const { photographer, uniq } = await seedStudio("sign");
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Ana Paula",
        email: `ana_${uniq}@test.local`,
        phone: "5511988881111",
      },
    });
    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Casamento ${uniq}`,
        validUntil: new Date(Date.now() + 86400000),
        totalAmount: "2000.00",
        includedPhotosCount: 40,
        extraPhotoUnitPrice: "35.00",
        calculatedEntryAmount: "600.00",
      },
    });

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: "email_sign_ok" }), { status: 200 })
    ) as typeof fetch;

    const signBody = {
      name: "Ana Paula Souza",
      email: `ana_${uniq}@test.local`,
      phone: "11988881111",
      cpf: "52998224725",
      rg: "123456789",
      zipCode: "01310100",
      address: "Av Paulista, 1000, Bela Vista",
      city: "São Paulo",
      state: "SP",
      acceptedTerms: true as const,
    };

    const key = trackKey();
    const mkReq = (override?: Record<string, unknown>) =>
      new Request(`http://localhost:3000/api/proposals/${proposal.publicToken}/sign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(override ? { ...signBody, ...override } : signBody),
      });

    // 2x simultâneo com a MESMA chave
    const [s1, s2] = await Promise.all([
      proposalSignPOST(mkReq(), { params: Promise.resolve({ proposalToken: proposal.publicToken }) }),
      proposalSignPOST(mkReq(), { params: Promise.resolve({ proposalToken: proposal.publicToken }) }),
    ]);

    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);
    const j1 = (await s1.json()) as { contract: { id: string } };
    const j2 = (await s2.json()) as { contract: { id: string } };
    expect(j1.contract.id).toBe(j2.contract.id);
    expect(
      [s1.headers.get("X-Idempotency-Replayed"), s2.headers.get("X-Idempotency-Replayed")].sort()
    ).toEqual(["false", "true"]);

    // Repetição sequencial -> replay idêntico
    const s3 = await proposalSignPOST(mkReq(), {
      params: Promise.resolve({ proposalToken: proposal.publicToken }),
    });
    expect(s3.status).toBe(201);
    expect(s3.headers.get("X-Idempotency-Replayed")).toBe("true");
    const j3 = (await s3.json()) as { contract: { id: string } };
    expect(j3.contract.id).toBe(j1.contract.id);

    // Mesma chave com payload diferente -> 422
    const mismatch = await proposalSignPOST(mkReq({ address: "Outro Endereço, 999" }), {
      params: Promise.resolve({ proposalToken: proposal.publicToken }),
    });
    expect(mismatch.status).toBe(422);

    const contractCount = await db.contract.count({ where: { proposalId: proposal.id } });
    expect(contractCount).toBe(1);
  });

  it("POST payment-intent & refund: gera UUID v4 antes da chamada, reaproveita na nova tentativa após erro 503 e deduplica 2x simultâneo", async () => {
    const { photographer, uniq } = await seedStudio("intent");
    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Bruno Lima",
        email: `bruno_${uniq}@test.local`,
        phone: "5511977771111",
      },
    });
    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Evento ${uniq}`,
        validUntil: new Date(Date.now() + 86400000),
        status: "ACCEPTED",
        totalAmount: "1500.00",
        includedPhotosCount: 30,
        extraPhotoUnitPrice: "30.00",
        calculatedEntryAmount: "450.00",
      },
    });
    const contract = await db.contract.create({
      data: {
        proposalId: proposal.id,
        photographerId: photographer.id,
        clientId: client.id,
        renderedContent: "Contrato",
        contentHashSha256: crypto.createHash("sha256").update(uniq).digest("hex"),
        status: "AWAITING_ENTRY_PAYMENT",
        totalAmount: "1500.00",
      },
    });

    const paymentPostKeys: string[] = [];
    const refundPostKeys: string[] = [];
    let paymentAttempt = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      const idem = headers.get("Idempotency-Key");

      if (url.endsWith("/customers") && method === "POST") {
        expect(isUuidV4(idem)).toBe(true);
        expect(idem).not.toContain("@");
        return new Response(JSON.stringify({ id: `cus_new_${uniq}` }), { status: 200 });
      }
      if (url.endsWith("/payments") && method === "POST") {
        paymentAttempt += 1;
        paymentPostKeys.push(String(idem));
        if (paymentAttempt === 1) {
          return new Response(JSON.stringify({ errors: [{ description: "Gateway timeout" }] }), {
            status: 503,
          });
        }
        return new Response(
          JSON.stringify({
            id: `pay_created_${uniq}`,
            status: "PENDING",
            invoiceUrl: "https://sandbox.asaas.com/i/created",
          }),
          { status: 200 }
        );
      }
      if (url.includes("/pixQrCode")) {
        return new Response(JSON.stringify({ encodedImage: "qr_b64", payload: "000201" }), {
          status: 200,
        });
      }
      if (url.endsWith("/refund") && method === "POST") {
        refundPostKeys.push(String(idem));
        return new Response(JSON.stringify({ id: `pay_created_${uniq}`, status: "REFUNDED" }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const clientKey = trackKey();
    const mkIntentReq = () =>
      new Request(`http://localhost:3000/api/proposals/${proposal.publicToken}/payment-intent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": clientKey,
        },
        body: JSON.stringify({ method: "PIX" }),
      });

    // 1ª chamada falha com 502 porque o gateway retornou 503 -> chave de gateway fica gravada na tx pendente!
    const failRes = await paymentIntentPOST(mkIntentReq(), {
      params: Promise.resolve({ proposalToken: proposal.publicToken }),
    });
    expect(failRes.status).toBe(502);
    expect(paymentPostKeys).toHaveLength(1);
    expect(isUuidV4(paymentPostKeys[0])).toBe(true);

    // 2ª chamada (nova tentativa após 5xx) reaproveita EXATAMENTE a mesma Idempotency-Key UUID v4 no gateway!
    const okRes = await paymentIntentPOST(mkIntentReq(), {
      params: Promise.resolve({ proposalToken: proposal.publicToken }),
    });
    expect(okRes.status).toBe(200);
    expect(paymentPostKeys).toHaveLength(2);
    expect(paymentPostKeys[1]).toBe(paymentPostKeys[0]);

    // Repetição 2x simultânea com nova Idempotency-Key também reaproveita cobrança ativa sem chamar POST /payments novamente
    const keySim = trackKey();
    const mkSimReq = () =>
      new Request(`http://localhost:3000/api/proposals/${proposal.publicToken}/payment-intent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": keySim,
        },
        body: JSON.stringify({ method: "PIX" }),
      });

    const [pA, pB] = await Promise.all([
      paymentIntentPOST(mkSimReq(), {
        params: Promise.resolve({ proposalToken: proposal.publicToken }),
      }),
      paymentIntentPOST(mkSimReq(), {
        params: Promise.resolve({ proposalToken: proposal.publicToken }),
      }),
    ]);
    expect(pA.status).toBe(200);
    expect(pB.status).toBe(200);
    expect(paymentPostKeys).toHaveLength(2); // Não criou outra cobrança no gateway

    const txCount = await db.paymentTransaction.count({
      where: { contractId: contract.id, origin: "CONTRACT_ENTRY" },
    });
    expect(txCount).toBe(1);

    // Reembolso direto envia UUID v4 reaproveitado em nova tentativa
    const refundKey = crypto.randomUUID();
    await refundAsaasPayment(`$aact_test_sub_${uniq}`, `pay_created_${uniq}`, {
      value: 450,
      idempotencyKey: refundKey,
    });
    await refundAsaasPayment(`$aact_test_sub_${uniq}`, `pay_created_${uniq}`, {
      value: 450,
      idempotencyKey: refundKey,
    });
    expect(refundPostKeys).toEqual([refundKey, refundKey]);
    expect(isUuidV4(refundKey)).toBe(true);
  });

  it("POST /api/finance/payouts: bloqueia saque duplo simultâneo, aplica cache 2x e reaproveita UUID v4 em retry de transferência", async () => {
    const { photographer, uniq } = await seedStudio("payout", { simulated: false });
    mockSessionPhotographerId = photographer.id;

    // Credita R$ 1000,00 líquidos recebidos
    await db.paymentTransaction.create({
      data: {
        photographerId: photographer.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        status: "RECEIVED",
        grossAmount: "1000.00",
        platformSplitFee: "50.00",
        gatewayFee: "0.00",
        netPhotographerAmount: "950.00",
        dueDate: new Date(),
        paidAt: new Date(),
        gatewayIdempotencyKey: crypto.randomUUID(),
      },
    });

    const transferKeys: string[] = [];
    let remoteBalance = 950;
    let failFirstTransfer = false;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      if (url.endsWith("/finance/balance") && method === "GET") {
        return new Response(JSON.stringify({ balance: remoteBalance }), { status: 200 });
      }
      if (url.endsWith("/transfers") && method === "POST") {
        transferKeys.push(String(headers.get("Idempotency-Key")));
        if (failFirstTransfer) {
          failFirstTransfer = false;
          return new Response(JSON.stringify({ errors: [{ description: "Transient 503" }] }), {
            status: 503,
          });
        }
        remoteBalance = Math.max(0, remoteBalance - 600);
        return new Response(
          JSON.stringify({
            id: `trf_live_${transferKeys.length}_${uniq}`,
            status: "PENDING",
            value: 600,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    // 1. Repetição 2x simultânea com a MESMA Idempotency-Key -> apenas 1 transferência no Asaas e mesma resposta 201
    const sameKey = trackKey();
    const mkPayoutReq = (k: string) =>
      new Request("http://localhost:3000/api/finance/payouts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": k,
        },
        body: JSON.stringify({ amount: 600, description: "Saque 1" }),
      });

    const [po1, po2] = await Promise.all([
      payoutPOST(mkPayoutReq(sameKey)),
      payoutPOST(mkPayoutReq(sameKey)),
    ]);

    expect(po1.status).toBe(201);
    expect(po2.status).toBe(201);
    const pj1 = (await po1.json()) as { payout: { id: string; gatewayIdempotencyKey?: string } };
    const pj2 = (await po2.json()) as { payout: { id: string } };
    expect(pj1.payout.id).toBe(pj2.payout.id);
    expect(transferKeys).toHaveLength(1);
    expect(isUuidV4(transferKeys[0])).toBe(true);

    // 2. Duas requisições SIMULTÂNEAS de R$ 600 com chaves DISTINTAS quando só restam R$ 350 -> nenhuma passa!
    const diffKeyA = trackKey();
    const diffKeyB = trackKey();
    const [dbl1, dbl2] = await Promise.all([
      payoutPOST(mkPayoutReq(diffKeyA)),
      payoutPOST(mkPayoutReq(diffKeyB)),
    ]);
    expect(dbl1.status).toBe(422);
    expect(dbl2.status).toBe(422);
    expect(transferKeys).toHaveLength(1);

    // 3. Retry de transferência após 503 reaproveita exatamente a mesma UUID v4 persistida em PayoutRequest
    remoteBalance = 500;
    failFirstTransfer = true;
    await expect(
      requestPhotographerPayout(photographer.id, { amount: 250, description: "Retry pix" })
    ).rejects.toThrow();

    const failedRow = await db.payoutRequest.findFirst({
      where: { photographerId: photographer.id, status: "FAILED" },
    });
    expect(failedRow).not.toBeNull();
    const retried = await requestPhotographerPayout(
      photographer.id,
      { amount: 250, description: "Retry pix" },
      { retryPayoutId: failedRow!.id }
    );
    expect(retried.status).toBe("PROCESSING");
    // Os 2 disparos desse retry enviaram o MESMO UUID v4
    expect(transferKeys[1]).toBe(failedRow!.gatewayIdempotencyKey);
    expect(transferKeys[2]).toBe(failedRow!.gatewayIdempotencyKey);
  });

  it("POST /api/onboarding/asaas: reaproveita UUID v4 de subconta após falha 503 e responde replay idêntico", async () => {
    const uniq = `onb_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const validCpf = generateValidCpf();
    const photographer = await db.photographer.create({
      data: {
        name: "Onboarding Studio",
        studioName: "Atelier Luz",
        email: `onb_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: validCpf,
        phone: "5511999991111",
        platformFeePercent: "2.50",
      },
    });
    createdPhotographerIds.push(photographer.id);
    mockSessionPhotographerId = photographer.id;

    const accountKeys: string[] = [];
    let attempt = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/accounts")) {
        attempt += 1;
        accountKeys.push(String(new Headers(init?.headers).get("Idempotency-Key")));
        if (attempt === 1) {
          return new Response(JSON.stringify({ errors: [{ description: "Asaas 503" }] }), {
            status: 503,
          });
        }
        return new Response(
          JSON.stringify({
            id: `acc_live_${uniq}`,
            walletId: `wal_live_${uniq}`,
            apiKey: `$aact_live_${uniq}`,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const body = {
      name: "Atelier Luz Ltda",
      studioName: "Atelier Luz",
      cpfCnpj: validCpf,
      birthDate: "1990-05-20",
      companyType: "MEI",
      phone: "11999991111",
      incomeValue: 8000,
      postalCode: "01310100",
      address: "Av Paulista",
      addressNumber: "1000",
      complement: "",
      province: "Bela Vista",
      pixKeyType: "EMAIL" as const,
      pixKey: `pix_${uniq}@test.local`,
    };

    const key = trackKey();
    const mkReq = () =>
      new Request("http://localhost:3000/api/onboarding/asaas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(body),
      });

    const first = await onboardingPOST(mkReq());
    expect(first.status).toBe(502);
    expect(accountKeys).toHaveLength(1);
    expect(isUuidV4(accountKeys[0])).toBe(true);

    const retry = await onboardingPOST(mkReq());
    expect(retry.status).toBe(200);
    expect(accountKeys).toHaveLength(2);
    expect(accountKeys[1]).toBe(accountKeys[0]);

    // Replay subsequente retorna resposta cacheada sem chamar Asaas novamente
    const replay = await onboardingPOST(mkReq());
    expect(replay.status).toBe(200);
    expect(replay.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect(accountKeys).toHaveLength(2);
  });

  it("finalize, extra-order/pay (confirm_sandbox) e finals/confirm são idempotentes em execuções simultâneas (2x)", async () => {
    const { photographer, uniq } = await seedStudio("gal", { simulated: true });
    mockSessionPhotographerId = photographer.id;

    // Simula sem asaasApiKeyEncrypted para testar confirm_sandbox do fluxo de fotos extras
    await db.photographer.update({
      where: { id: photographer.id },
      data: { asaasApiKeyEncrypted: null, storageUsedBytes: BigInt(1000) },
    });

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Galeria",
        email: `gal_${uniq}@test.local`,
        phone: "5511966664444",
      },
    });

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Galeria ${uniq}`,
        mode: "READY_TO_DOWNLOAD",
        status: "AWAITING_SELECTION",
        includedPhotosLimit: 1,
        baseExtraPhotoPrice: "25.00",
        requireContractPaidToDownload: false,
      },
    });

    const [p1, p2] = await Promise.all([
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "F1.JPG",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "https://cdn.test/1.webp",
          previewWatermarkUrl: "https://cdn.test/1w.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/p1.jpg`,
          selectionState: "SELECTED_INCLUDED",
        },
      }),
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "F2.JPG",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "https://cdn.test/2.webp",
          previewWatermarkUrl: "https://cdn.test/2w.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/p2.jpg`,
          selectionState: "SELECTED_EXTRA",
        },
      }),
    ]);

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: "mail_gal" }), { status: 200 })
    ) as typeof fetch;

    // 1. /finalize 2x simultâneo -> apenas 1 ExtraPhotoOrder criado
    const finKey = trackKey();
    const mkFinReq = () =>
      new Request(`http://localhost:3000/api/g/${gallery.publicToken}/finalize`, {
        method: "POST",
        headers: { "Idempotency-Key": finKey },
      });

    const [f1, f2] = await Promise.all([
      finalizePOST(mkFinReq(), { params: Promise.resolve({ galleryToken: gallery.publicToken }) }),
      finalizePOST(mkFinReq(), { params: Promise.resolve({ galleryToken: gallery.publicToken }) }),
    ]);

    expect(f1.status).toBe(200);
    expect(f2.status).toBe(200);
    const fj1 = (await f1.json()) as { order: { id: string } };
    const fj2 = (await f2.json()) as { order: { id: string } };
    expect(fj1.order.id).toBe(fj2.order.id);
    expect(
      await db.extraPhotoOrder.count({ where: { galleryId: gallery.id } })
    ).toBe(1);

    // 2. /extra-order/pay confirm_sandbox 2x simultâneo -> desbloqueia uma única vez
    const payKey = trackKey();
    const mkExtraPayReq = () =>
      new Request(`http://localhost:3000/api/g/${gallery.publicToken}/extra-order/pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": payKey,
        },
        body: JSON.stringify({ method: "PIX", action: "confirm_sandbox" }),
      });

    const [ep1, ep2] = await Promise.all([
      extraPayPOST(mkExtraPayReq(), {
        params: Promise.resolve({ galleryToken: gallery.publicToken }),
      }),
      extraPayPOST(mkExtraPayReq(), {
        params: Promise.resolve({ galleryToken: gallery.publicToken }),
      }),
    ]);
    expect(ep1.status).toBe(200);
    expect(ep2.status).toBe(200);

    const unlockedCount = await db.galleryPhoto.count({
      where: { galleryId: gallery.id, isUnlockedForDownload: true },
    });
    expect(unlockedCount).toBe(2);

    // 3. /finals/confirm 2x simultâneo + 1x com outra Idempotency-Key -> storageUsedBytes soma 50000 uma única vez
    const finalKeyPath = `tenants/${photographer.id}/galleries/${gallery.id}/finals/${p1.id}.jpg`;
    const finalsKey1 = trackKey();
    const finalsKey2 = trackKey();
    const mkFinalsReq = (k: string) =>
      new Request(`http://localhost:3000/api/galleries/${gallery.id}/finals/confirm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": k,
        },
        body: JSON.stringify({
          photoId: p1.id,
          finalKey: finalKeyPath,
          fileSizeBytes: mockHeadSize,
        }),
      });

    const [fc1, fc2] = await Promise.all([
      finalsConfirmPOST(mkFinalsReq(finalsKey1), { params: Promise.resolve({ id: gallery.id }) }),
      finalsConfirmPOST(mkFinalsReq(finalsKey1), { params: Promise.resolve({ id: gallery.id }) }),
    ]);
    expect(fc1.status).toBe(200);
    expect(fc2.status).toBe(200);

    const fc3 = await finalsConfirmPOST(mkFinalsReq(finalsKey2), {
      params: Promise.resolve({ id: gallery.id }),
    });
    expect(fc3.status).toBe(200);
    const fc3Json = (await fc3.json()) as { storageIncremented: boolean };
    expect(fc3Json.storageIncremented).toBe(false);

    const updatedStudio = await db.photographer.findUnique({
      where: { id: photographer.id },
      select: { storageUsedBytes: true },
    });
    expect(updatedStudio?.storageUsedBytes).toBe(BigInt(51000));
  });
});
