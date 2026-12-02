import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, withServiceDb } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { isUuidV4 } from "@/lib/idempotency";
import {
  calculateClientPassThroughPricing,
} from "@/lib/payments/fees";
import { ensureValidMercadoPagoTokenForConnection } from "@/services/gateway-connection.service";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { processRecordedWebhookEvent } from "@/services/webhook.service";

let mockSessionPhotographerId: string | null = null;
const mockCookieMap = new Map<string, string>();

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

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const val = mockCookieMap.get(name);
      return val !== undefined ? { name, value: val } : undefined;
    },
  })),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as asaasOnboardingPOST } from "@/app/api/onboarding/asaas/route";
import { POST as asaasWebhookPOST } from "@/app/api/webhooks/asaas/route";
import { GET as mpConnectGET } from "@/app/api/payments/mercadopago/connect/route";
import { GET as mpCallbackGET } from "@/app/api/payments/mercadopago/callback/route";
import { POST as mpDisconnectPOST } from "@/app/api/payments/mercadopago/disconnect/route";
import { POST as mpWebhookPOST } from "@/app/api/webhooks/mercadopago/route";
import { GET as gatewayConnectionsGET } from "@/app/api/payments/connections/route";
import { POST as switchProviderPOST } from "@/app/api/payments/active-provider/route";
import { POST as proposalPaymentIntentPOST } from "@/app/api/proposals/[proposalToken]/payment-intent/route";
import { POST as installmentPaymentIntentPOST } from "@/app/api/proposals/[proposalToken]/installments/[transactionId]/payment-intent/route";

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

function buildMpWebhookHeaders(params: {
  dataId: string;
  requestId: string;
  ts: string;
  secret: string;
  tamper?: boolean;
}) {
  const manifest = `id:${params.dataId.toLowerCase()};request-id:${params.requestId};ts:${params.ts};`;
  const v1 = crypto
    .createHmac("sha256", params.secret)
    .update(manifest, "utf8")
    .digest("hex");
  const finalV1 = params.tamper ? `${v1.slice(0, -4)}0000` : v1;
  return {
    "Content-Type": "application/json",
    "x-request-id": params.requestId,
    "x-signature": `ts=${params.ts},v1=${finalV1}`,
  };
}

describe("Multi-Gateway (Asaas + Mercado Pago OAuth2, Strategy, Taxas & Webhooks)", () => {
  const createdPhotographerIds: string[] = [];
  const createdEventKeys: string[] = [];
  const createdIdempotencyPrefixes: string[] = [];
  const originalFetch = globalThis.fetch;

  const savedEnv = {
    ASAAS_MASTER_API_KEY: process.env.ASAAS_MASTER_API_KEY,
    ASAAS_MASTER_WALLET_ID: process.env.ASAAS_MASTER_WALLET_ID,
    ASAAS_WEBHOOK_SECRET: process.env.ASAAS_WEBHOOK_SECRET,
    ASAAS_WEBHOOK_HMAC_SECRET: process.env.ASAAS_WEBHOOK_HMAC_SECRET,
    MERCADOPAGO_APP_ID: process.env.MERCADOPAGO_APP_ID,
    MERCADOPAGO_CLIENT_SECRET: process.env.MERCADOPAGO_CLIENT_SECRET,
    MERCADOPAGO_WEBHOOK_SECRET: process.env.MERCADOPAGO_WEBHOOK_SECRET,
    MERCADOPAGO_OAUTH_STATE_SECRET: process.env.MERCADOPAGO_OAUTH_STATE_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    WEBHOOK_WORKER_EXTERNAL: process.env.WEBHOOK_WORKER_EXTERNAL,
  };

  beforeAll(() => {
    process.env.ASAAS_MASTER_API_KEY = "$aact_test_master_multi";
    process.env.ASAAS_MASTER_WALLET_ID = "wal_master_multi_01";
    process.env.ASAAS_WEBHOOK_SECRET = "wh_asaas_multi_sec";
    process.env.ASAAS_WEBHOOK_HMAC_SECRET = "wh_asaas_multi_hmac";
    process.env.MERCADOPAGO_APP_ID = "1234567890";
    process.env.MERCADOPAGO_CLIENT_SECRET = "mp_client_secret_test";
    process.env.MERCADOPAGO_WEBHOOK_SECRET = "mp_webhook_secret_test_123";
    process.env.MERCADOPAGO_OAUTH_STATE_SECRET = "mp_oauth_state_secret_test";
    process.env.RESEND_API_KEY = "re_test_multi_key";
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
    mockSessionPhotographerId = null;
    mockCookieMap.clear();
  });

  afterEach(async () => {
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

    if (createdIdempotencyPrefixes.length > 0) {
      await db.apiIdempotencyRecord.deleteMany({
        where: {
          OR: createdIdempotencyPrefixes.map((prefix) => ({
            scope: { startsWith: prefix },
          })),
        },
      });
      createdIdempotencyPrefixes.length = 0;
    }

    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      createdPhotographerIds.length = 0;
      await db.messageLog.deleteMany({ where: { photographerId: { in: ids } } });
      await db.payoutRequest.deleteMany({ where: { photographerId: { in: ids } } });
      await db.paymentTransaction.deleteMany({ where: { photographerId: { in: ids } } });
      await db.contract.deleteMany({ where: { photographerId: { in: ids } } });
      await db.proposal.deleteMany({ where: { photographerId: { in: ids } } });
      await db.client.deleteMany({ where: { photographerId: { in: ids } } });
      await db.gatewayConnection.deleteMany({ where: { photographerId: { in: ids } } });
      await db.photographer.deleteMany({ where: { id: { in: ids } } });
    }
  }

  async function seedPhotographer(suffix: string) {
    const uniq = `${suffix}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Estúdio Multi Gateway",
        studioName: `Estúdio ${suffix}`,
        email: `mg_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999991111",
        platformFeePercent: "2.50",
      },
    });
    createdPhotographerIds.push(photographer.id);
    return { photographer, uniq };
  }

  it("calcula taxas corretas por plataforma (Asaas vs Mercado Pago) com repasse integral ao cliente", () => {
    // 1. Asaas PIX: tarifa R$ 1,99 fixo + plataforma 2,50%
    const asaasPix = calculateClientPassThroughPricing({
      baseAmount: 500,
      provider: "ASAAS",
      method: "PIX",
      platformFeePercent: 2.5,
      gatewayConfigured: true,
    });
    expect(asaasPix.gatewayFee).toBe(1.99);
    expect(asaasPix.grossAmount).toBe(514.86);
    expect(asaasPix.platformSplitFee).toBe(12.87);
    expect(asaasPix.netPhotographerAmount).toBe(500);

    // 2. Asaas Cartão à vista: 2,99% + R$ 0,49 + plataforma 2,50%
    const asaasCard = calculateClientPassThroughPricing({
      baseAmount: 500,
      provider: "ASAAS",
      method: "CREDIT_CARD",
      platformFeePercent: 2.5,
      gatewayConfigured: true,
    });
    expect(asaasCard.appliedRule.fixedFeeBrl).toBe(0.49);
    expect(asaasCard.appliedRule.percentFee).toBe(2.99);
    expect(asaasCard.netPhotographerAmount).toBeGreaterThanOrEqual(500);
    expect(
      Number(
        (
          asaasCard.netPhotographerAmount +
          asaasCard.gatewayFee +
          asaasCard.platformSplitFee
        ).toFixed(2)
      )
    ).toBe(asaasCard.grossAmount);

    // 3. Mercado Pago PIX na hora: 0,99% + plataforma 2,50%
    const mpPix = calculateClientPassThroughPricing({
      baseAmount: 500,
      provider: "MERCADOPAGO",
      method: "PIX",
      platformFeePercent: 2.5,
      gatewayConfigured: true,
    });
    expect(mpPix.appliedRule.percentFee).toBe(0.99);
    expect(mpPix.grossAmount).toBe(518.08);
    expect(mpPix.netPhotographerAmount).toBeGreaterThanOrEqual(500);

    // 4. Mercado Pago Cartão na hora: 4,98% + plataforma 2,50%
    const mpCard = calculateClientPassThroughPricing({
      baseAmount: 500,
      provider: "MERCADOPAGO",
      method: "CREDIT_CARD",
      platformFeePercent: 2.5,
      gatewayConfigured: true,
    });
    expect(mpCard.appliedRule.percentFee).toBe(4.98);
    expect(mpCard.grossAmount).toBe(540.42);
    expect(mpCard.netPhotographerAmount).toBeGreaterThanOrEqual(500);
  });

  it("Fluxo A: cria subconta Asaas com chave cifrada em GatewayConnection e atualiza status KYC via webhook ACCOUNT_STATUS_*", async () => {
    const { photographer, uniq } = await seedPhotographer("asaas_kyc");
    mockSessionPhotographerId = photographer.id;
    createdIdempotencyPrefixes.push(`POST:/api/onboarding/asaas:tenant_${photographer.id}`);

    const plainSubKey = `$aact_sub_secret_${uniq}`;
    const extAccId = `acc_asaas_${uniq}`;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/accounts") && method === "POST") {
        return new Response(
          JSON.stringify({
            id: extAccId,
            walletId: `wal_asaas_${uniq}`,
            apiKey: plainSubKey,
            accountStatus: {
              commercialInfo: "AWAITING_APPROVAL",
              document: "PENDING",
              bankAccountInfo: "PENDING",
              general: "PENDING",
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const req = new Request("http://localhost:3000/api/onboarding/asaas", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        name: "Estúdio Asaas",
        studioName: "Estúdio Asaas Ltda",
        cpfCnpj: photographer.cpfCnpj,
        birthDate: "1992-08-15",
        companyType: "MEI",
        phone: "11988887777",
        incomeValue: 7500,
        postalCode: "01310100",
        address: "Av Paulista",
        addressNumber: "900",
        complement: "",
        province: "Bela Vista",
        pixKeyType: "EMAIL",
        pixKey: `pix_${uniq}@test.local`,
      }),
    });

    const onboardRes = await asaasOnboardingPOST(req);
    expect(onboardRes.status).toBe(200);

    // Chave nunca é salva em texto puro e API de overview não vaza o segredo
    const storedConn = await db.gatewayConnection.findUnique({
      where: {
        photographerId_provider: {
          photographerId: photographer.id,
          provider: "ASAAS",
        },
      },
    });
    expect(storedConn).not.toBeNull();
    expect(storedConn?.isActive).toBe(true);
    expect(storedConn?.status).toBe("UNDER_REVIEW");
    expect(storedConn?.apiKeyEncrypted).toMatch(/^enc:v1:/);
    expect(storedConn?.apiKeyEncrypted).not.toContain(plainSubKey);
    expect(decryptSecret(storedConn!.apiKeyEncrypted!)).toBe(plainSubKey);

    const connRes = await gatewayConnectionsGET();
    expect(connRes.status).toBe(200);
    const connText = await connRes.text();
    expect(connText).not.toContain(plainSubKey);
    expect(connText).not.toContain("enc:v1:");

    // Webhook KYC de aprovação geral no Asaas transita para APPROVED em tempo real
    const kycEvtId = `evt_kyc_${uniq}`;
    createdEventKeys.push(`asaas:${kycEvtId}`);
    const kycRaw = JSON.stringify({
      id: kycEvtId,
      event: "ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED",
      account: { id: extAccId },
      accountStatus: {
        commercialInfo: "APPROVED",
        document: "APPROVED",
        bankAccountInfo: "APPROVED",
        general: "APPROVED",
      },
    });
    const hmac = crypto
      .createHmac("sha256", process.env.ASAAS_WEBHOOK_HMAC_SECRET!)
      .update(kycRaw, "utf8")
      .digest("hex");

    const whRes = await asaasWebhookPOST(
      new Request("http://localhost:3000/api/webhooks/asaas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "asaas-access-token": process.env.ASAAS_WEBHOOK_SECRET!,
          "x-asaas-signature": hmac,
        },
        body: kycRaw,
      })
    );
    expect(whRes.status).toBe(200);
    const whJson = (await whRes.json()) as { webhookEventId: string };
    await processRecordedWebhookEvent(whJson.webhookEventId);

    const updatedConn = await db.gatewayConnection.findUnique({
      where: { id: storedConn!.id },
    });
    const updatedPh = await db.photographer.findUnique({
      where: { id: photographer.id },
    });
    expect(updatedConn?.status).toBe("APPROVED");
    expect(updatedPh?.asaasOnboardingStatus).toBe("APPROVED");
  });

  it("Fluxo B: OAuth2 Mercado Pago valida state anti-CSRF, criptografa tokens, renova token expirado e desconecta", async () => {
    const { photographer, uniq } = await seedPhotographer("mp_oauth");
    const { photographer: otherPhotographer } = await seedPhotographer("mp_other");
    mockSessionPhotographerId = photographer.id;
    createdIdempotencyPrefixes.push(`POST:/api/payments/mercadopago/disconnect:tenant_${photographer.id}`);

    // 1. Inicia OAuth2 e captura state + cookie nonce
    const initRes = await mpConnectGET(
      new Request("http://localhost:3000/api/payments/mercadopago/connect?mode=json")
    );
    expect(initRes.status).toBe(200);
    const { authorizeUrl } = (await initRes.json()) as { authorizeUrl: string };
    const authUrlObj = new URL(authorizeUrl);
    const state = authUrlObj.searchParams.get("state")!;
    expect(authUrlObj.searchParams.get("client_id")).toBe("1234567890");
    expect(state).toBeTruthy();

    // Extrai cookie gravado na resposta
    const setCookieHeader = initRes.headers.get("set-cookie") || "";
    const nonceMatch = /fotogem_mp_oauth_nonce=([^;]+)/.exec(setCookieHeader);
    expect(nonceMatch?.[1]).toBeTruthy();
    mockCookieMap.set("fotogem_mp_oauth_nonce", nonceMatch![1]!);

    // 2a. State adulterado deve ser bloqueado (403)
    const tamperedRes = await mpCallbackGET(
      new Request(
        `http://localhost:3000/api/payments/mercadopago/callback?code=CODE_1&state=${encodeURIComponent(state + "x")}`
      )
    );
    expect(tamperedRes.status).toBe(403);

    // 2b. State válido replayado por outro usuário/sessão deve ser bloqueado (403)
    mockSessionPhotographerId = otherPhotographer.id;
    const wrongTenantRes = await mpCallbackGET(
      new Request(
        `http://localhost:3000/api/payments/mercadopago/callback?code=CODE_1&state=${encodeURIComponent(state)}`
      )
    );
    expect(wrongTenantRes.status).toBe(403);

    // 2c. State válido com cookie CSRF válido troca code por access_token & refresh_token criptografados
    mockSessionPhotographerId = photographer.id;
    const mpAccess1 = `APP_USR_ACCESS_1_${uniq}`;
    const mpRefresh1 = `TG_REFRESH_1_${uniq}`;
    const mpAccess2 = `APP_USR_ACCESS_2_${uniq}`;
    const mpRefresh2 = `TG_REFRESH_2_${uniq}`;
    const mpUserId = "998877665";

    let oauthCallGrant = "";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/oauth/token")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { grant_type: string };
        oauthCallGrant = parsed.grant_type;
        if (parsed.grant_type === "authorization_code") {
          return new Response(
            JSON.stringify({
              access_token: mpAccess1,
              refresh_token: mpRefresh1,
              expires_in: 21600,
              user_id: mpUserId,
              scope: "offline_access read write",
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            access_token: mpAccess2,
            refresh_token: mpRefresh2,
            expires_in: 21600,
            user_id: mpUserId,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/users/me")) {
        return new Response(
          JSON.stringify({
            id: Number(mpUserId),
            email: `vendedor_${uniq}@mercadopago.test`,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const okCbRes = await mpCallbackGET(
      new Request(
        `http://localhost:3000/api/payments/mercadopago/callback?code=CODE_VALID&state=${encodeURIComponent(state)}&format=json`
      )
    );
    expect(okCbRes.status).toBe(200);
    expect(oauthCallGrant).toBe("authorization_code");

    const connAfterConnect = await db.gatewayConnection.findUnique({
      where: {
        photographerId_provider: {
          photographerId: photographer.id,
          provider: "MERCADOPAGO",
        },
      },
    });
    expect(connAfterConnect?.isActive).toBe(true);
    expect(connAfterConnect?.status).toBe("APPROVED");
    expect(connAfterConnect?.externalAccountId).toBe(mpUserId);
    expect(connAfterConnect?.accessTokenEncrypted).toMatch(/^enc:v1:/);
    expect(connAfterConnect?.refreshTokenEncrypted).toMatch(/^enc:v1:/);
    expect(connAfterConnect?.accessTokenEncrypted).not.toContain(mpAccess1);
    expect(decryptSecret(connAfterConnect!.accessTokenEncrypted!)).toBe(mpAccess1);
    expect(decryptSecret(connAfterConnect!.refreshTokenEncrypted!)).toBe(mpRefresh1);

    // 3. Simula token expirando em 5 min (< buffer de 15 min) -> auto-refresh transparente
    await withServiceDb((tx) =>
      tx.gatewayConnection.update({
        where: { id: connAfterConnect!.id },
        data: { tokenExpiresAt: new Date(Date.now() + 5 * 60 * 1000) },
      })
    );

    const validToken = await ensureValidMercadoPagoTokenForConnection(
      connAfterConnect!.id
    );
    expect(validToken).toBe(mpAccess2);
    expect(oauthCallGrant).toBe("refresh_token");

    const connAfterRefresh = await db.gatewayConnection.findUnique({
      where: { id: connAfterConnect!.id },
    });
    expect(decryptSecret(connAfterRefresh!.accessTokenEncrypted!)).toBe(mpAccess2);
    expect(decryptSecret(connAfterRefresh!.refreshTokenEncrypted!)).toBe(mpRefresh2);

    // 4. Desconexão segura limpa tokens cifrados do banco
    const discRes = await mpDisconnectPOST(
      new Request("http://localhost:3000/api/payments/mercadopago/disconnect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({}),
      })
    );
    expect(discRes.status).toBe(200);

    const connAfterDisc = await db.gatewayConnection.findUnique({
      where: { id: connAfterConnect!.id },
    });
    expect(connAfterDisc?.status).toBe("DISCONNECTED");
    expect(connAfterDisc?.isActive).toBe(false);
    expect(connAfterDisc?.accessTokenEncrypted).toBeNull();
    expect(connAfterDisc?.refreshTokenEncrypted).toBeNull();
  });

  it("Strategy + Checkout + Webhooks Idempotentes: alterna Asaas -> Mercado Pago sem quebrar parcelas e concilia pagamentos", async () => {
    const { photographer, uniq } = await seedPhotographer("strategy");
    mockSessionPhotographerId = photographer.id;
    createdIdempotencyPrefixes.push(`POST:/api/payments/active-provider:tenant_${photographer.id}`);

    const mpSellerId = `776655_${uniq}`;
    const mpToken = `APP_USR_STRAT_${uniq}`;
    const asaasSubKey = `$aact_test_strat_${uniq}`;

    // Provisiona ambas as conexões (Asaas ativo inicialmente, Mercado Pago conectado inativo)
    await withServiceDb(async (tx) => {
      await tx.gatewayConnection.create({
        data: {
          photographerId: photographer.id,
          provider: "ASAAS",
          isActive: true,
          status: "APPROVED",
          externalAccountId: `acc_strat_${uniq}`,
          externalWalletId: `wal_strat_${uniq}`,
          apiKeyEncrypted: encryptSecret(asaasSubKey),
          connectedAt: new Date(),
        },
      });
      await tx.gatewayConnection.create({
        data: {
          photographerId: photographer.id,
          provider: "MERCADOPAGO",
          isActive: false,
          status: "APPROVED",
          externalAccountId: mpSellerId,
          externalEmail: `seller_${uniq}@mp.test`,
          accessTokenEncrypted: encryptSecret(mpToken),
          refreshTokenEncrypted: encryptSecret(`RF_STRAT_${uniq}`),
          tokenExpiresAt: new Date(Date.now() + 5 * 3600 * 1000),
          connectedAt: new Date(),
        },
      });
      await tx.photographer.update({
        where: { id: photographer.id },
        data: {
          activePaymentProvider: "ASAAS",
          asaasAccountId: `acc_strat_${uniq}`,
          asaasWalletId: `wal_strat_${uniq}`,
          asaasApiKeyEncrypted: encryptSecret(asaasSubKey),
          asaasOnboardingStatus: "APPROVED",
        },
      });
    });

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Juliana Ribeiro",
        email: `ju_${uniq}@test.local`,
        phone: "5511977778888",
        cpf: generateValidCpf(),
      },
    });
    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Ensaio Editorial ${uniq}`,
        validUntil: new Date(Date.now() + 86400000),
        status: "ACCEPTED",
        totalAmount: "1000.00",
        includedPhotosCount: 25,
        extraPhotoUnitPrice: "35.00",
        calculatedEntryAmount: "500.00",
        remainingInstallments: 1,
        allowCreditCard: true,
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
        totalAmount: "1000.00",
        paidAmount: "0.00",
      },
    });
    createdIdempotencyPrefixes.push(`POST:/api/proposals/${proposal.publicToken}/`);

    // 1. Entrada emitida com provedor ASAAS -> cobra R$ 514,86 (cliente paga R$ 1,99 Pix + split R$ 12,87)
    const capturedAsaas = { body: null as Record<string, unknown> | null };
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/customers")) {
        return new Response(JSON.stringify({ id: `cus_strat_${uniq}` }), { status: 200 });
      }
      if (url.endsWith("/payments")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        capturedAsaas.body = parsed;
        return new Response(
          JSON.stringify({
            id: `pay_asaas_entry_${uniq}`,
            status: "PENDING",
            value: parsed.value,
            invoiceUrl: `https://sandbox.asaas.com/i/${uniq}`,
          }),
          { status: 200 }
        );
      }
      if (url.includes("/pixQrCode")) {
        return new Response(
          JSON.stringify({ encodedImage: "qr_asaas_b64", payload: "000201ASAAS" }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: "mail_ok" }), { status: 200 });
    }) as typeof fetch;

    const entryRes = await proposalPaymentIntentPOST(
      new Request(`http://localhost:3000/api/proposals/${proposal.publicToken}/payment-intent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ method: "PIX" }),
      }),
      { params: Promise.resolve({ proposalToken: proposal.publicToken }) }
    );
    expect(entryRes.status).toBe(200);
    const entryJson = (await entryRes.json()) as {
      paymentIntent: {
        id: string;
        gatewayProvider: string;
        baseAmount: number;
        grossAmount: number;
        gatewayFee: number;
        platformSplitFee: number;
      };
    };
    expect(entryJson.paymentIntent.gatewayProvider).toBe("ASAAS");
    expect(entryJson.paymentIntent.baseAmount).toBe(500);
    expect(entryJson.paymentIntent.grossAmount).toBe(514.86);
    expect(entryJson.paymentIntent.gatewayFee).toBe(1.99);
    expect(capturedAsaas.body?.value).toBe(514.86);

    // 2. Liquidação da entrada Asaas cria 1 parcela restante (principal R$ 500)
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`pay_asaas_entry_${uniq}`)) {
        return new Response(
          JSON.stringify({
            id: `pay_asaas_entry_${uniq}`,
            status: "RECEIVED",
            value: 514.86,
            netValue: 500,
            split: [{ totalValue: 12.87 }],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/payments")) {
        return new Response(
          JSON.stringify({
            id: `pay_asaas_inst_${uniq}`,
            status: "PENDING",
            value: 514.86,
          }),
          { status: 200 }
        );
      }
      if (url.includes("/pixQrCode")) {
        return new Response(
          JSON.stringify({ encodedImage: "qr_inst_b64", payload: "000201INST" }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: "mail_ok" }), { status: 200 });
    }) as typeof fetch;

    const entryEvtId = `evt_asaas_entry_${uniq}`;
    createdEventKeys.push(`asaas:${entryEvtId}`);
    const entryRaw = JSON.stringify({
      id: entryEvtId,
      event: "PAYMENT_RECEIVED",
      payment: { id: `pay_asaas_entry_${uniq}`, value: 514.86 },
    });
    const asaasHmac = crypto
      .createHmac("sha256", process.env.ASAAS_WEBHOOK_HMAC_SECRET!)
      .update(entryRaw, "utf8")
      .digest("hex");

    const whAsaasRes = await asaasWebhookPOST(
      new Request("http://localhost:3000/api/webhooks/asaas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "asaas-access-token": process.env.ASAAS_WEBHOOK_SECRET!,
          "x-asaas-signature": asaasHmac,
        },
        body: entryRaw,
      })
    );
    const whAsaasJson = (await whAsaasRes.json()) as { webhookEventId: string };
    await processRecordedWebhookEvent(whAsaasJson.webhookEventId, {
      awaitNotifications: true,
    });

    const contractAfterEntry = await db.contract.findUnique({
      where: { id: contract.id },
    });
    expect(contractAfterEntry?.status).toBe("ACTIVE");
    expect(Number(contractAfterEntry?.paidAmount)).toBe(500);

    // 3. Fotógrafo troca provedor ativo para MERCADOPAGO via API
    const switchRes = await switchProviderPOST(
      new Request("http://localhost:3000/api/payments/active-provider", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ provider: "MERCADOPAGO" }),
      })
    );
    expect(switchRes.status).toBe(200);
    const activeConns = await db.gatewayConnection.findMany({
      where: { photographerId: photographer.id, isActive: true },
    });
    expect(activeConns).toHaveLength(1);
    expect(activeConns[0]?.provider).toBe("MERCADOPAGO");

    // 4. Cliente paga a parcela restante via Cartão no novo provedor MERCADOPAGO (Checkout Pro + taxa MP 4,98%)
    const installmentTx = await db.paymentTransaction.findFirst({
      where: { contractId: contract.id, origin: "CONTRACT_INSTALLMENT" },
    });
    expect(installmentTx).not.toBeNull();

    const capturedMp = {
      prefPayload: null as Record<string, unknown> | null,
      idempotencyHeader: null as string | null,
    };

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url.endsWith(`/payments/pay_asaas_inst_${uniq}`) && init?.method === "DELETE") {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      if (url.endsWith("/checkout/preferences") && init?.method === "POST") {
        capturedMp.prefPayload = JSON.parse(String(init?.body ?? "{}"));
        capturedMp.idempotencyHeader = headers.get("X-Idempotency-Key");
        return new Response(
          JSON.stringify({
            id: `pref_mp_${uniq}`,
            init_point: `https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref_mp_${uniq}`,
            sandbox_init_point: `https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=pref_mp_${uniq}`,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: "mail_ok" }), { status: 200 });
    }) as typeof fetch;

    const instRes = await installmentPaymentIntentPOST(
      new Request(
        `http://localhost:3000/api/proposals/${proposal.publicToken}/installments/${installmentTx!.id}/payment-intent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({ method: "CREDIT_CARD" }),
        }
      ),
      {
        params: Promise.resolve({
          proposalToken: proposal.publicToken,
          transactionId: installmentTx!.id,
        }),
      }
    );
    expect(instRes.status).toBe(200);
    const instJson = (await instRes.json()) as {
      installment: {
        gatewayProvider: string;
        baseAmount: number;
        grossAmount: number;
        checkoutUrl: string;
      };
    };
    expect(instJson.installment.gatewayProvider).toBe("MERCADOPAGO");
    expect(instJson.installment.baseAmount).toBe(500);
    expect(instJson.installment.grossAmount).toBe(540.42);
    expect(instJson.installment.checkoutUrl).toContain("mercadopago.com.br");
    expect(isUuidV4(capturedMp.idempotencyHeader)).toBe(true);
    expect(
      (capturedMp.prefPayload?.items as Array<{ unit_price: number }> | undefined)?.[0]
        ?.unit_price
    ).toBe(540.42);

    // 5. Webhook Mercado Pago valida x-signature (rejeita assinatura inválida -> 401; deduplica 2x simultâneo -> 1 efeito)
    const mpPayId = `99112233_${uniq}`;
    const ts = String(Math.floor(Date.now() / 1000));
    const reqId = crypto.randomUUID();
    const mpBody = JSON.stringify({
      id: `mp_notif_${uniq}`,
      type: "payment",
      action: "payment.updated",
      user_id: mpSellerId,
      data: { id: mpPayId },
    });

    const badMpWhRes = await mpWebhookPOST(
      new Request(
        `http://localhost:3000/api/webhooks/mercadopago?data.id=${mpPayId}`,
        {
          method: "POST",
          headers: buildMpWebhookHeaders({
            dataId: mpPayId,
            requestId: reqId,
            ts,
            secret: process.env.MERCADOPAGO_WEBHOOK_SECRET!,
            tamper: true,
          }),
          body: mpBody,
        }
      )
    );
    expect(badMpWhRes.status).toBe(401);

    createdEventKeys.push(`mercadopago:mp_notif_${uniq}`);
    const mkValidMpReq = () =>
      new Request(
        `http://localhost:3000/api/webhooks/mercadopago?data.id=${mpPayId}`,
        {
          method: "POST",
          headers: buildMpWebhookHeaders({
            dataId: mpPayId,
            requestId: reqId,
            ts,
            secret: process.env.MERCADOPAGO_WEBHOOK_SECRET!,
          }),
          body: mpBody,
        }
      );

    const [mpWh1, mpWh2] = await Promise.all([
      mpWebhookPOST(mkValidMpReq()),
      mpWebhookPOST(mkValidMpReq()),
    ]);
    expect(mpWh1.status).toBe(200);
    expect(mpWh2.status).toBe(200);
    const mj1 = (await mpWh1.json()) as { queued?: boolean; deduplicated?: boolean; webhookEventId?: string };
    const mj2 = (await mpWh2.json()) as { queued?: boolean; deduplicated?: boolean; webhookEventId?: string };
    expect([mj1, mj2].filter((x) => x.queued === true)).toHaveLength(1);
    expect([mj1, mj2].filter((x) => x.deduplicated === true)).toHaveLength(1);

    let mpPaymentGetCalls = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/v1/payments/${mpPayId}`)) {
        mpPaymentGetCalls += 1;
        return new Response(
          JSON.stringify({
            id: mpPayId,
            status: "approved",
            payment_type_id: "credit_card",
            payment_method_id: "visa",
            transaction_amount: 540.42,
            external_reference: `installment_${installmentTx!.id}`,
            date_approved: new Date().toISOString(),
            transaction_details: { net_received_amount: 500.0 },
            fee_details: [
              { type: "mercadopago_fee", amount: 26.91 },
              { type: "application_fee", amount: 13.51 },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: "mail_ok" }), { status: 200 });
    }) as typeof fetch;

    const winnerWebhookId = String(mj1.queued ? mj1.webhookEventId : mj2.webhookEventId);
    await processRecordedWebhookEvent(winnerWebhookId, {
      awaitNotifications: true,
    });
    expect(mpPaymentGetCalls).toBe(1);

    const [finalTx, finalContract] = await Promise.all([
      db.paymentTransaction.findUnique({ where: { id: installmentTx!.id } }),
      db.contract.findUnique({ where: { id: contract.id } }),
    ]);

    expect(finalTx?.status).toBe("RECEIVED");
    expect(finalTx?.gatewayProvider).toBe("MERCADOPAGO");
    expect(finalTx?.externalPaymentId).toBe(mpPayId);
    expect(Number(finalTx?.gatewayFee)).toBe(26.91);
    expect(Number(finalTx?.platformSplitFee)).toBe(13.51);
    expect(Number(finalTx?.netPhotographerAmount)).toBe(500);

    // Contract.paidAmount somou os R$ 500 da entrada + R$ 500 da parcela -> R$ 1000 COMPLETED!
    expect(Number(finalContract?.paidAmount)).toBe(1000);
    expect(finalContract?.status).toBe("COMPLETED");
  });
});
