import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as asaasWebhookPOST } from "@/app/api/webhooks/asaas/route";
import { POST as evolutionWebhookPOST } from "@/app/api/webhooks/evolution/route";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isUuidV4 } from "@/lib/idempotency";
import {
  closeWebhookQueueHandles,
  waitWebhookJobForTests,
} from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { processAsaasWebhookEvent } from "@/services/payment.service";
import { processRecordedWebhookEvent } from "@/services/webhook.service";

function hmacHex(secret: string, rawBody: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("hex");
}

describe("Webhooks: Assinatura Raw Body, Idempotência, Fila e Ordem de Chegada", () => {
  const createdPhotographerIds: string[] = [];
  const createdEventKeys: string[] = [];
  const createdScopePrefixes: string[] = [];

  const originalFetch = globalThis.fetch;
  const savedEnv = {
    ASAAS_WEBHOOK_SECRET: process.env.ASAAS_WEBHOOK_SECRET,
    ASAAS_WEBHOOK_HMAC_SECRET: process.env.ASAAS_WEBHOOK_HMAC_SECRET,
    ASAAS_MASTER_API_KEY: process.env.ASAAS_MASTER_API_KEY,
    ASAAS_MASTER_WALLET_ID: process.env.ASAAS_MASTER_WALLET_ID,
    EVOLUTION_WEBHOOK_SECRET: process.env.EVOLUTION_WEBHOOK_SECRET,
    EVOLUTION_WEBHOOK_HMAC_SECRET: process.env.EVOLUTION_WEBHOOK_HMAC_SECRET,
    EVOLUTION_API_URL: process.env.EVOLUTION_API_URL,
    EVOLUTION_GLOBAL_API_KEY: process.env.EVOLUTION_GLOBAL_API_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    WEBHOOK_WORKER_EXTERNAL: process.env.WEBHOOK_WORKER_EXTERNAL,
  };

  beforeAll(() => {
    process.env.ASAAS_WEBHOOK_SECRET = "wh_asaas_secret_test_123";
    process.env.ASAAS_WEBHOOK_HMAC_SECRET = "wh_asaas_hmac_secret_test_123";
    process.env.ASAAS_MASTER_API_KEY = "$aact_test_master_key";
    process.env.ASAAS_MASTER_WALLET_ID = "wal_master_test_999";
    process.env.EVOLUTION_WEBHOOK_SECRET = "wh_evo_secret_test_123";
    process.env.EVOLUTION_WEBHOOK_HMAC_SECRET = "wh_evo_hmac_secret_test_123";
    process.env.EVOLUTION_API_URL = "https://evolution.mock.local";
    process.env.EVOLUTION_GLOBAL_API_KEY = "evo_global_test_key";
    process.env.RESEND_API_KEY = "re_test_mock_key_123";
    process.env.WEBHOOK_WORKER_EXTERNAL = "true";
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
  });

  afterEach(async () => {
    await closeWebhookQueueHandles();
    globalThis.fetch = originalFetch;
    await cleanupFixtures();
  });

  async function cleanupFixtures() {
    if (createdEventKeys.length > 0) {
      await db.processedWebhookEvent.deleteMany({
        where: { eventKey: { in: [...createdEventKeys] } },
      });
      createdEventKeys.length = 0;
    }

    if (createdScopePrefixes.length > 0) {
      await db.apiIdempotencyRecord.deleteMany({
        where: {
          OR: createdScopePrefixes.map((prefix) => ({
            scope: { startsWith: prefix },
          })),
        },
      });
      createdScopePrefixes.length = 0;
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

  async function seedStudioWithContractFixture(suffix: string) {
    const uniq = `${suffix}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo Teste",
        studioName: "Studio Idempotente",
        email: `studio_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: `${Math.floor(10000000000 + Math.random() * 89999999999)}`,
        phone: "5511999990001",
        platformFeePercent: "5.00",
        asaasAccountId: `acc_test_${uniq}`,
        asaasWalletId: `wal_test_${uniq}`,
        asaasApiKeyEncrypted: encryptSecret(`$aact_test_sub_${uniq}`),
        asaasOnboardingStatus: "APPROVED",
        asaasOnboardingIdempotencyKey: crypto.randomUUID(),
        pixKeyType: "EMAIL",
        pixKey: `pix_${uniq}@test.local`,
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Teste",
        email: `cliente_${uniq}@test.local`,
        phone: "5511988887777",
        asaasCustomerId: `cus_test_${uniq}`,
        asaasCustomerIdempotencyKey: crypto.randomUUID(),
      },
    });

    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Ensaio ${uniq}`,
        validUntil: new Date(Date.now() + 86400000),
        status: "ACCEPTED",
        totalAmount: "2000.00",
        includedPhotosCount: 30,
        extraPhotoUnitPrice: "35.00",
        entryPaymentType: "FIXED_VALUE",
        entryValueConfig: "500.00",
        calculatedEntryAmount: "500.00",
        remainingInstallments: 2,
      },
    });

    const contract = await db.contract.create({
      data: {
        proposalId: proposal.id,
        photographerId: photographer.id,
        clientId: client.id,
        renderedContent: "Contrato teste",
        contentHashSha256: crypto.createHash("sha256").update(uniq).digest("hex"),
        status: "AWAITING_ENTRY_PAYMENT",
        totalAmount: "2000.00",
        paidAmount: "0.00",
      },
    });

    const entryTx = await db.paymentTransaction.create({
      data: {
        photographerId: photographer.id,
        contractId: contract.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        status: "PENDING",
        grossAmount: "500.00",
        platformSplitFee: "25.00",
        gatewayFee: "0.00",
        netPhotographerAmount: "475.00",
        dueDate: new Date(),
        asaasPaymentId: `pay_entry_${uniq}`,
        gatewayIdempotencyKey: crypto.randomUUID(),
      },
    });

    return { photographer, client, proposal, contract, entryTx, uniq };
  }

  function buildSignedAsaasRequest(rawBody: string, signatureOverride?: string): Request {
    const hmac = signatureOverride ?? hmacHex(process.env.ASAAS_WEBHOOK_HMAC_SECRET!, rawBody);
    return new Request("http://localhost:3000/api/webhooks/asaas", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "asaas-access-token": process.env.ASAAS_WEBHOOK_SECRET!,
        "x-asaas-signature": hmac,
      },
      body: rawBody,
    });
  }

  it("verifica assinatura sobre os bytes do rawBody ANTES de JSON.parse em Asaas e Evolution", async () => {
    const validRaw = JSON.stringify({
      id: "evt_sig_1",
      event: "PAYMENT_RECEIVED",
      payment: { id: "pay_any" },
    });
    const validHmac = hmacHex(process.env.ASAAS_WEBHOOK_HMAC_SECRET!, validRaw);
    const tamperedRaw = validRaw.replace("pay_any", "pay_xxx");

    // 1 byte adulterado falha na assinatura HMAC -> 401
    const resTampered = await asaasWebhookPOST(buildSignedAsaasRequest(tamperedRaw, validHmac));
    expect(resTampered.status).toBe(401);

    // Payload não-JSON com assinatura inválida deve falhar com 401 (prova verificação ANTES do JSON.parse)
    const malformedRes = await asaasWebhookPOST(
      buildSignedAsaasRequest("{not-valid-json", "deadbeef")
    );
    expect(malformedRes.status).toBe(401);

    // Evolution: body adulterado ou JSON malformado com assinatura ruim -> 401
    const evoBody = JSON.stringify({
      id: "evo_evt_1",
      event: "CONNECTION_UPDATE",
      instance: "tenant_none",
      data: { state: "open" },
    });
    const evoSig = hmacHex(process.env.EVOLUTION_WEBHOOK_HMAC_SECRET!, evoBody);

    const evoTampered = await evolutionWebhookPOST(
      new Request("http://localhost:3000/api/webhooks/evolution", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-secret": process.env.EVOLUTION_WEBHOOK_SECRET!,
          "x-webhook-signature": evoSig,
        },
        body: evoBody.replace("open", "close"),
      })
    );
    expect(evoTampered.status).toBe(401);

    const evoMalformed = await evolutionWebhookPOST(
      new Request("http://localhost:3000/api/webhooks/evolution", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-secret": process.env.EVOLUTION_WEBHOOK_SECRET!,
          "x-webhook-signature": "bad_sig",
        },
        body: "{bad-json",
      })
    );
    expect(evoMalformed.status).toBe(401);

    // Garante que nenhuma requisição inválida gravou ProcessedWebhookEvent
    const leaked = await db.processedWebhookEvent.count({
      where: { externalId: { in: ["evt_sig_1", "evo_evt_1"] } },
    });
    expect(leaked).toBe(0);
  });

  it("Asaas webhook repetido 2x em sequência responde 200 rápido via fila e aplica efeito apenas 1 vez", async () => {
    const fx = await seedStudioWithContractFixture("seq");
    const outgoingKeys: Array<{ url: string; idempotencyKey: string | null }> = [];
    let resendCalls = 0;
    let instCounter = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      outgoingKeys.push({
        url,
        idempotencyKey: headers.get("Idempotency-Key"),
      });

      if (url.includes(`/payments/${fx.entryTx.asaasPaymentId}`) && method === "GET") {
        return new Response(
          JSON.stringify({
            id: fx.entryTx.asaasPaymentId,
            status: "RECEIVED",
            value: 500,
            netValue: 485,
            split: [{ walletId: process.env.ASAAS_MASTER_WALLET_ID, totalValue: 25 }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/payments/") && url.endsWith("/pixQrCode")) {
        return new Response(
          JSON.stringify({ encodedImage: "base64qr", payload: "000201mock" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/payments") && method === "POST") {
        instCounter += 1;
        return new Response(
          JSON.stringify({
            id: `pay_inst_${instCounter}_${fx.uniq}`,
            status: "PENDING",
            invoiceUrl: `https://sandbox.asaas.com/i/${instCounter}`,
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.resend.com/emails")) {
        resendCalls += 1;
        return new Response(JSON.stringify({ id: `email_${resendCalls}` }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const eventId = `evt_seq_${fx.uniq}`;
    createdEventKeys.push(`asaas:${eventId}`);
    const rawBody = JSON.stringify({
      id: eventId,
      event: "PAYMENT_RECEIVED",
      payment: {
        id: fx.entryTx.asaasPaymentId,
        value: 500,
        netValue: 485,
      },
    });

    // Envio 1: reivindica na tabela única e responde 200 rápido com enfileiramento na BullMQ
    const res1 = await asaasWebhookPOST(buildSignedAsaasRequest(rawBody));
    expect(res1.status).toBe(200);
    const json1 = (await res1.json()) as Record<string, unknown>;
    expect(json1.ok).toBe(true);
    expect(json1.queued).toBe(true);
    expect(json1.viaQueue).toBe(true);
    expect(typeof json1.webhookEventId).toBe("string");

    // Contrato ainda não creditado no retorno síncrono da rota (trabalho pesado foi para fila!)
    const beforeWorker = await db.contract.findUnique({
      where: { id: fx.contract.id },
    });
    expect(Number(beforeWorker?.paidAmount)).toBe(0);

    // Envio 2 sequencial do MESMO evento: retorna 200 deduplicated: true imediatamente sem enfileirar nem processar
    const res2 = await asaasWebhookPOST(buildSignedAsaasRequest(rawBody));
    expect(res2.status).toBe(200);
    const json2 = (await res2.json()) as Record<string, unknown>;
    expect(json2.ok).toBe(true);
    expect(json2.deduplicated).toBe(true);

    // Executa o job enfileirado (simula worker executando) e garante 2ª execução direta no worker também idempotente
    const jobRes1 = await processRecordedWebhookEvent(String(json1.webhookEventId), {
      awaitNotifications: true,
    });
    expect(jobRes1.status).toBe("PROCESSED");

    const jobRes2 = await processRecordedWebhookEvent(String(json1.webhookEventId), {
      awaitNotifications: true,
    });
    expect(jobRes2.deduplicated).toBe(true);

    const updatedContract = await db.contract.findUnique({
      where: { id: fx.contract.id },
    });
    expect(updatedContract?.status).toBe("ACTIVE");
    expect(Number(updatedContract?.paidAmount)).toBe(500);

    const installments = await db.paymentTransaction.findMany({
      where: { contractId: fx.contract.id, origin: "CONTRACT_INSTALLMENT" },
    });
    expect(installments).toHaveLength(2);
    expect(installments.every((i) => isUuidV4(i.gatewayIdempotencyKey))).toBe(true);

    // Cada POST /payments enviado ao gateway para gerar parcelas teve Idempotency-Key UUID v4
    const paymentPostCalls = outgoingKeys.filter((c) => c.url.endsWith("/payments"));
    expect(paymentPostCalls).toHaveLength(2);
    expect(paymentPostCalls.every((c) => isUuidV4(c.idempotencyKey))).toBe(true);

    // Notificações enviadas apenas 1x (1 cliente + 1 fotógrafo)
    const msgCount = await db.messageLog.count({
      where: { photographerId: fx.photographer.id },
    });
    expect(msgCount).toBe(2);
    expect(resendCalls).toBe(2);

    // Confirma execução real via worker BullMQ quando fila é consumida
    const job = await waitWebhookJobForTests(String(json1.jobId));
    expect(job?.deduplicated).toBe(true);
  });

  it("Asaas webhook enviado 2x ao mesmo tempo (Promise.all) credita saldo, parcelas e notificações apenas 1 vez", async () => {
    const fx = await seedStudioWithContractFixture("conc");
    let resendCalls = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes(`/payments/${fx.entryTx.asaasPaymentId}`) && method === "GET") {
        return new Response(
          JSON.stringify({
            id: fx.entryTx.asaasPaymentId,
            status: "RECEIVED",
            value: 500,
            netValue: 485,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/payments") && method === "POST") {
        return new Response(
          JSON.stringify({ id: `pay_c_${crypto.randomBytes(4).toString("hex")}`, status: "PENDING" }),
          { status: 200 }
        );
      }
      if (url.includes("/pixQrCode")) {
        return new Response(JSON.stringify({ encodedImage: "qr", payload: "pix" }), { status: 200 });
      }
      if (url.includes("api.resend.com/emails")) {
        resendCalls += 1;
        return new Response(JSON.stringify({ id: `mail_${resendCalls}` }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const eventId = `evt_conc_${fx.uniq}`;
    createdEventKeys.push(`asaas:${eventId}`);
    const rawBody = JSON.stringify({
      id: eventId,
      event: "PAYMENT_RECEIVED",
      payment: { id: fx.entryTx.asaasPaymentId, value: 500 },
    });

    // Dispara 2 webhooks idênticos SIMULTANEAMENTE na rota HTTP
    const [r1, r2] = await Promise.all([
      asaasWebhookPOST(buildSignedAsaasRequest(rawBody)),
      asaasWebhookPOST(buildSignedAsaasRequest(rawBody)),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const b1 = (await r1.json()) as Record<string, unknown>;
    const b2 = (await r2.json()) as Record<string, unknown>;
    const queuedCount = [b1, b2].filter((b) => b.queued === true).length;
    const dedupCount = [b1, b2].filter((b) => b.deduplicated === true).length;
    expect(queuedCount).toBe(1);
    expect(dedupCount).toBe(1);

    const winnerId = String(b1.queued ? b1.webhookEventId : b2.webhookEventId);

    // Simula também 2 execuções concorrentes diretas do processador para o mesmo evento + evento distinto
    await Promise.all([
      processRecordedWebhookEvent(winnerId, { awaitNotifications: true }),
      processRecordedWebhookEvent(winnerId, { awaitNotifications: true }),
    ]);

    // Mesmo que o Asaas envie um event ID diferente para o mesmo pagamento simultaneamente, o lock FOR UPDATE protege
    await Promise.all([
      processAsaasWebhookEvent(
        {
          event: "PAYMENT_RECEIVED",
          payment: { id: fx.entryTx.asaasPaymentId ?? undefined },
        },
        { awaitNotifications: true }
      ),
      processAsaasWebhookEvent(
        {
          event: "PAYMENT_CONFIRMED",
          payment: { id: fx.entryTx.asaasPaymentId ?? undefined },
        },
        { awaitNotifications: true }
      ),
    ]);

    const contract = await db.contract.findUnique({ where: { id: fx.contract.id } });
    expect(Number(contract?.paidAmount)).toBe(500);
    expect(contract?.status).toBe("ACTIVE");

    const instCount = await db.paymentTransaction.count({
      where: { contractId: fx.contract.id, origin: "CONTRACT_INSTALLMENT" },
    });
    expect(instCount).toBe(2);

    const msgCount = await db.messageLog.count({
      where: { photographerId: fx.photographer.id },
    });
    expect(msgCount).toBe(2);
    expect(resendCalls).toBe(2);
  });

  it("não depende da ordem de chegada: busca objeto no gateway e impede regressão em pagamento e saque", async () => {
    const fx = await seedStudioWithContractFixture("ooo");

    // Cenário 1: Webhook PAYMENT_OVERDUE chega, mas ao consultar GET /payments/{id} o Asaas já diz RECEIVED!
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes(`/payments/${fx.entryTx.asaasPaymentId}`) && method === "GET") {
        return new Response(
          JSON.stringify({
            id: fx.entryTx.asaasPaymentId,
            status: "RECEIVED",
            value: 500,
            netValue: 490,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/payments") && method === "POST") {
        return new Response(
          JSON.stringify({ id: `pay_ooo_i_${crypto.randomBytes(3).toString("hex")}`, status: "PENDING" }),
          { status: 200 }
        );
      }
      if (url.includes("/pixQrCode")) {
        return new Response(JSON.stringify({ encodedImage: "qr", payload: "pix" }), { status: 200 });
      }
      if (url.includes("api.resend.com/emails")) {
        return new Response(JSON.stringify({ id: "mail_ooo" }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const overdueEvt = await processAsaasWebhookEvent(
      {
        event: "PAYMENT_OVERDUE",
        payment: { id: fx.entryTx.asaasPaymentId ?? undefined },
      },
      { awaitNotifications: true }
    );
    expect(overdueEvt.ok).toBe(true);

    const updatedTx = await db.paymentTransaction.findUnique({
      where: { id: fx.entryTx.id },
    });
    expect(updatedTx?.status).toBe("RECEIVED");

    const updatedContract = await db.contract.findUnique({
      where: { id: fx.contract.id },
    });
    expect(Number(updatedContract?.paidAmount)).toBe(500);
    expect(updatedContract?.status).toBe("ACTIVE");

    // Cenário 2: Saque já marcado como DONE não regride se TRANSFER_PENDING atrasado chegar depois
    const payout = await db.payoutRequest.create({
      data: {
        photographerId: fx.photographer.id,
        amount: "300.00",
        status: "DONE",
        asaasTransferId: `trf_ooo_${fx.uniq}`,
        gatewayIdempotencyKey: crypto.randomUUID(),
        destinationPixKey: "EMAIL: pix@test.local",
        completedAt: new Date(),
      },
    });

    globalThis.fetch = vi.fn(async () => {
      // Mesmo se uma resposta antiga de rede retornasse PENDING, o estado DONE é terminal
      return new Response(
        JSON.stringify({ id: payout.asaasTransferId, status: "PENDING" }),
        { status: 200 }
      );
    }) as typeof fetch;

    await processAsaasWebhookEvent({
      event: "TRANSFER_PENDING",
      transfer: { id: payout.asaasTransferId! },
    });

    const freshPayout = await db.payoutRequest.findUnique({ where: { id: payout.id } });
    expect(freshPayout?.status).toBe("DONE");
  });

  it("Asaas webhook EXTRA_PHOTOS_PAID simultâneo (2x) libera galeria Modo B e notifica apenas 1 vez", async () => {
    const fx = await seedStudioWithContractFixture("extra_mb");
    await Promise.all([
      db.paymentTransaction.update({
        where: { id: fx.entryTx.id },
        data: { status: "RECEIVED", paidAt: new Date() },
      }),
      db.contract.update({
        where: { id: fx.contract.id },
        data: { status: "COMPLETED", paidAmount: "2000.00" },
      }),
    ]);

    const gallery = await db.gallery.create({
      data: {
        photographerId: fx.photographer.id,
        clientId: fx.client.id,
        contractId: fx.contract.id,
        title: `Galeria Modo B ${fx.uniq}`,
        mode: "READY_TO_DOWNLOAD",
        status: "PENDING_EXTRA_PAY",
        includedPhotosLimit: 1,
        baseExtraPhotoPrice: "40.00",
        requireContractPaidToDownload: true,
      },
    });

    const [p1, p2] = await Promise.all([
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "IMG_001.JPG",
          fileSizeBytes: BigInt(100000),
          thumbUrl: "https://cdn.test/t1.webp",
          previewWatermarkUrl: "https://cdn.test/w1.webp",
          originalStorageKey: `tenants/${fx.photographer.id}/galleries/${gallery.id}/originals/1.jpg`,
          selectionState: "SELECTED_INCLUDED",
          isUnlockedForDownload: false,
        },
      }),
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "IMG_002.JPG",
          fileSizeBytes: BigInt(100000),
          thumbUrl: "https://cdn.test/t2.webp",
          previewWatermarkUrl: "https://cdn.test/w2.webp",
          originalStorageKey: `tenants/${fx.photographer.id}/galleries/${gallery.id}/originals/2.jpg`,
          selectionState: "SELECTED_EXTRA",
          isUnlockedForDownload: false,
        },
      }),
    ]);

    const extraOrder = await db.extraPhotoOrder.create({
      data: {
        galleryId: gallery.id,
        extraPhotosCount: 1,
        unitPriceApplied: "40.00",
        totalAmount: "40.00",
        status: "PENDING",
        photoIdsJson: JSON.stringify([p2.id]),
      },
    });

    const extraPayId = `pay_extra_${fx.uniq}`;
    await db.paymentTransaction.create({
      data: {
        photographerId: fx.photographer.id,
        extraPhotoOrderId: extraOrder.id,
        origin: "EXTRA_PHOTOS_ORDER",
        method: "PIX",
        status: "PENDING",
        grossAmount: "40.00",
        platformSplitFee: "2.00",
        gatewayFee: "0.00",
        netPhotographerAmount: "38.00",
        dueDate: new Date(),
        asaasPaymentId: extraPayId,
        gatewayIdempotencyKey: crypto.randomUUID(),
      },
    });

    let resendCount = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes(`/payments/${extraPayId}`) && method === "GET") {
        return new Response(
          JSON.stringify({ id: extraPayId, status: "RECEIVED", value: 40, netValue: 39 }),
          { status: 200 }
        );
      }
      if (url.includes("api.resend.com/emails")) {
        resendCount += 1;
        return new Response(JSON.stringify({ id: `mail_ex_${resendCount}` }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const eventId = `evt_extra_${fx.uniq}`;
    createdEventKeys.push(`asaas:${eventId}`);
    const rawBody = JSON.stringify({
      id: eventId,
      event: "PAYMENT_RECEIVED",
      payment: { id: extraPayId, value: 40 },
    });

    const [r1, r2] = await Promise.all([
      asaasWebhookPOST(buildSignedAsaasRequest(rawBody)),
      asaasWebhookPOST(buildSignedAsaasRequest(rawBody)),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const j1 = (await r1.json()) as Record<string, unknown>;
    const j2 = (await r2.json()) as Record<string, unknown>;
    expect([j1, j2].filter((j) => j.queued === true)).toHaveLength(1);
    expect([j1, j2].filter((j) => j.deduplicated === true)).toHaveLength(1);

    const winnerId = String(j1.queued ? j1.webhookEventId : j2.webhookEventId);
    await processRecordedWebhookEvent(winnerId, { awaitNotifications: true });

    const [updatedOrder, updatedGallery, unlockedPhotos, msgCount] = await Promise.all([
      db.extraPhotoOrder.findUnique({ where: { id: extraOrder.id } }),
      db.gallery.findUnique({ where: { id: gallery.id } }),
      db.galleryPhoto.count({
        where: { id: { in: [p1.id, p2.id] }, isUnlockedForDownload: true },
      }),
      db.messageLog.count({ where: { photographerId: fx.photographer.id } }),
    ]);

    expect(updatedOrder?.status).toBe("RECEIVED");
    expect(updatedGallery?.status).toBe("DELIVERED");
    expect(unlockedPhotos).toBe(2);
    expect(msgCount).toBe(2);
    expect(resendCount).toBe(2);
  });

  it("Evolution webhook repetido 2x em sequência e 2x simultaneamente deduplica corretamente e consulta estado real", async () => {
    const fx = await seedStudioWithContractFixture("evo");
    const instanceName = `tenant_${fx.photographer.id}`;

    let stateCalls = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/instance/connectionState/${instanceName}`)) {
        stateCalls += 1;
        return new Response(
          JSON.stringify({ instance: { instanceName, state: "open" } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const eventId = `evo_conn_${fx.uniq}`;
    createdEventKeys.push(`evolution:${eventId}`);
    // Envia payload dizendo "close" mesmo quando a API live já está "open" -> garante consulta autoritativa
    const rawBody = JSON.stringify({
      id: eventId,
      event: "CONNECTION_UPDATE",
      instance: instanceName,
      data: { state: "close" },
    });
    const sig = hmacHex(process.env.EVOLUTION_WEBHOOK_HMAC_SECRET!, rawBody);

    const mkReq = () =>
      new Request("http://localhost:3000/api/webhooks/evolution", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-secret": process.env.EVOLUTION_WEBHOOK_SECRET!,
          "x-webhook-signature": sig,
        },
        body: rawBody,
      });

    const [e1, e2] = await Promise.all([
      evolutionWebhookPOST(mkReq()),
      evolutionWebhookPOST(mkReq()),
    ]);
    expect(e1.status).toBe(200);
    expect(e2.status).toBe(200);

    const p1 = (await e1.json()) as Record<string, unknown>;
    const p2 = (await e2.json()) as Record<string, unknown>;
    expect([p1, p2].filter((x) => x.queued === true)).toHaveLength(1);
    expect([p1, p2].filter((x) => x.deduplicated === true)).toHaveLength(1);

    const winnerId = String(p1.queued ? p1.webhookEventId : p2.webhookEventId);
    await processRecordedWebhookEvent(winnerId);

    // Repetição sequencial após já processado -> 200 deduplicated
    const e3 = await evolutionWebhookPOST(mkReq());
    expect(e3.status).toBe(200);
    expect(((await e3.json()) as Record<string, unknown>).deduplicated).toBe(true);

    const updatedStudio = await db.photographer.findUnique({
      where: { id: fx.photographer.id },
      select: { evolutionConnected: true },
    });
    expect(updatedStudio?.evolutionConnected).toBe(true);
    expect(stateCalls).toBe(1);
  });
});
