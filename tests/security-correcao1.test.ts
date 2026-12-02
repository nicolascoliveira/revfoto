import crypto from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidAsaasWebhookToken, verifyAsaasWebhookRequest } from "@/lib/asaas";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { verifyEvolutionWebhookRequest } from "@/lib/evolution";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import {
  signGalleryPinToken,
  verifySignedGalleryPinToken,
} from "@/lib/gallery-access";
import {
  createPresignedDownloadGetUrl,
  createPresignedOriginalPutUrl,
  deleteStorageObjects,
  getPublicAssetUrl,
  getStorageObjectBuffer,
  headStorageObject,
  putStorageObjectBuffer,
  resolveLocalFilePath,
  signLocalPresignParams,
  verifyLocalPresignParams,
} from "@/lib/r2";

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

import { POST as extraPayPOST } from "@/app/api/g/[galleryToken]/extra-order/pay/route";
import { GET as r2LocalPresignGET, PUT as r2LocalPresignPUT } from "@/app/api/r2-local/presign/route";
import { GET as r2LocalPublicGET } from "@/app/api/r2-local/public/[...key]/route";
import { GET as whatsappGET, POST as whatsappPOST } from "@/app/api/settings/whatsapp/route";

describe("Segurança — Correção 1: Sandbox Gates, Placeholders e Fallbacks em Produção", () => {
  const createdPhotographerIds: string[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockSessionPhotographerId = null;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      createdPhotographerIds.length = 0;
      await db.messageLog.deleteMany({ where: { photographerId: { in: ids } } });
      await db.gallery.deleteMany({ where: { photographerId: { in: ids } } });
      await db.client.deleteMany({ where: { photographerId: { in: ids } } });
      await db.photographer.deleteMany({ where: { id: { in: ids } } });
    }
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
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

  it("Asaas webhook: rejeita token vazio ou placeholders do .env.example e aceita segredo real", () => {
    const placeholders = [
      "",
      "token-secreto-para-validar-webhook-asaas",
      "sua-chave-asaas",
      "seu-token-asaas",
      "changeme",
    ];

    for (const secret of placeholders) {
      vi.stubEnv("ASAAS_WEBHOOK_SECRET", secret);
      vi.stubEnv("ASAAS_WEBHOOK_HMAC_SECRET", "");

      expect(isValidAsaasWebhookToken(secret || "anything")).toBe(false);

      const rawBody = JSON.stringify({ id: "evt_1", event: "PAYMENT_RECEIVED" });
      const res = verifyAsaasWebhookRequest(
        new Request("http://localhost:3000/api/webhooks/asaas", {
          method: "POST",
          headers: { "asaas-access-token": secret || "anything" },
          body: rawBody,
        }),
        rawBody
      );
      expect(res.ok).toBe(false);
    }

    vi.stubEnv("ASAAS_WEBHOOK_SECRET", "whsec_real_asaas_9a8b7c6d5e");
    vi.stubEnv("ASAAS_WEBHOOK_HMAC_SECRET", "");
    expect(isValidAsaasWebhookToken("whsec_real_asaas_9a8b7c6d5e")).toBe(true);
    expect(isValidAsaasWebhookToken("wrong_token")).toBe(false);
  });

  it("Evolution webhook: falha fechado (ok=false) sem segredo e rejeita placeholders em dev/test/prod", () => {
    const rawBody = JSON.stringify({ event: "connection.update", instance: "studio_1" });

    // Sem segredos configurados (em test/dev ou production) -> sempre fail closed
    for (const envName of ["test", "development", "production"]) {
      vi.stubEnv("NODE_ENV", envName);
      vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "");
      vi.stubEnv("EVOLUTION_WEBHOOK_HMAC_SECRET", "");
      vi.stubEnv("EVOLUTION_GLOBAL_API_KEY", "");

      const res = verifyEvolutionWebhookRequest(
        new Request("http://localhost:3000/api/webhooks/evolution", {
          method: "POST",
          body: rawBody,
        }),
        rawBody
      );
      expect(res.ok).toBe(false);
    }

    // Placeholders em qualquer variável -> rejeitado mesmo com header idêntico
    const placeholders = [
      "sua-global-api-key-evolution",
      "seu-segredo-evolution",
      "token-secreto-para-validar-webhook-evolution",
      "changeme",
    ];
    for (const ph of placeholders) {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", ph);
      vi.stubEnv("EVOLUTION_WEBHOOK_HMAC_SECRET", "");
      vi.stubEnv("EVOLUTION_GLOBAL_API_KEY", "");

      const res = verifyEvolutionWebhookRequest(
        new Request("http://localhost:3000/api/webhooks/evolution", {
          method: "POST",
          headers: { "x-webhook-secret": ph },
          body: rawBody,
        }),
        rawBody
      );
      expect(res.ok).toBe(false);
    }

    // Segredo real funciona normalmente
    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "evo_real_secret_xyz_123");
    const validRes = verifyEvolutionWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/evolution", {
        method: "POST",
        headers: { "x-webhook-secret": "evo_real_secret_xyz_123" },
        body: rawBody,
      }),
      rawBody
    );
    expect(validRes.ok).toBe(true);
  });

  it("crypto.ts: lança erro em produção se ENCRYPTION_KEY estiver ausente ou for placeholder", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTAUTH_SECRET", "real-nextauth-secret-ignored-in-prod-crypto");

    const invalidKeys = [
      "",
      "chave-32-bytes-para-criptografar-api-keys-dos-tenants",
      "chave-secreta-gerada-com-openssl",
      "changeme",
      "fotogem-dev-aes256-fallback-key",
      "sua-chave-secreta",
    ];

    for (const bad of invalidKeys) {
      vi.stubEnv("ENCRYPTION_KEY", bad);
      expect(() => encryptSecret("$aact_real_subaccount_key")).toThrow();
    }

    vi.stubEnv("ENCRYPTION_KEY", crypto.randomBytes(32).toString("hex"));
    expect(() => encryptSecret("$aact_real_subaccount_key")).not.toThrow();
  });

  it("gallery-access.ts: lança erro em produção sem segredo válido (nunca usa fallback fotogem-dev-*)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTAUTH_SECRET", "chave-secreta-gerada-com-openssl");
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("ENCRYPTION_KEY", "chave-32-bytes-para-criptografar-api-keys-dos-tenants");

    expect(() =>
      signGalleryPinToken({
        galleryId: "gal_1",
        publicToken: "tok_1",
        accessPin: "1234",
      })
    ).toThrow();

    expect(() =>
      verifySignedGalleryPinToken({
        tokenValue: "9999999999999.deadbeef",
        galleryId: "gal_1",
        publicToken: "tok_1",
        accessPin: "1234",
      })
    ).toThrow();

    vi.stubEnv("NEXTAUTH_SECRET", "prod-nextauth-signing-secret-32chars!");
    const signed = signGalleryPinToken({
      galleryId: "gal_1",
      publicToken: "tok_1",
      accessPin: "1234",
    });
    expect(
      verifySignedGalleryPinToken({
        tokenValue: signed,
        galleryId: "gal_1",
        publicToken: "tok_1",
        accessPin: "1234",
      })
    ).toBe(true);
  });

  it("r2.ts e /api/r2-local/*: bloqueiam fallback local em produção quando R2 não está configurado", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("R2_ACCOUNT_ID", "");
    vi.stubEnv("R2_ACCESS_KEY_ID", "");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "");
    vi.stubEnv("NEXTAUTH_SECRET", "prod-real-secret-for-test-only-1234");

    expect(() =>
      signLocalPresignParams({
        method: "GET",
        bucket: "private",
        key: "tenants/p1/galleries/g1/originals/a.jpg",
        expires: Math.floor(Date.now() / 1000) + 60,
      })
    ).toThrow();

    expect(
      verifyLocalPresignParams({
        method: "GET",
        bucket: "private",
        key: "tenants/p1/galleries/g1/originals/a.jpg",
        expires: Math.floor(Date.now() / 1000) + 60,
        signature: "abcd",
      })
    ).toBe(false);

    expect(() =>
      resolveLocalFilePath("private", "tenants/p1/galleries/g1/originals/a.jpg")
    ).toThrow();

    await expect(
      createPresignedOriginalPutUrl({
        key: "tenants/p1/galleries/g1/originals/a.jpg",
        contentType: "image/jpeg",
      })
    ).rejects.toThrow();

    await expect(
      createPresignedDownloadGetUrl({
        key: "tenants/p1/galleries/g1/originals/a.jpg",
        filename: "a.jpg",
      })
    ).rejects.toThrow();

    await expect(
      headStorageObject("private", "tenants/p1/galleries/g1/originals/a.jpg")
    ).rejects.toThrow();

    await expect(
      getStorageObjectBuffer("private", "tenants/p1/galleries/g1/originals/a.jpg")
    ).rejects.toThrow();

    await expect(
      putStorageObjectBuffer({
        bucket: "public",
        key: "tenants/p1/galleries/g1/thumbs/a.webp",
        buffer: Buffer.from("webp"),
        contentType: "image/webp",
      })
    ).rejects.toThrow();

    await expect(
      deleteStorageObjects([
        { bucket: "private", key: "tenants/p1/galleries/g1/originals/a.jpg" },
      ])
    ).rejects.toThrow();

    expect(() =>
      getPublicAssetUrl("tenants/p1/galleries/g1/thumbs/a.webp")
    ).toThrow();

    const putRes = await r2LocalPresignPUT(
      new Request("http://localhost:3000/api/r2-local/presign", { method: "PUT" })
    );
    expect(putRes.status).toBe(404);

    const getRes = await r2LocalPresignGET(
      new Request("http://localhost:3000/api/r2-local/presign", { method: "GET" })
    );
    expect(getRes.status).toBe(404);

    const pubRes = await r2LocalPublicGET(
      new Request("http://localhost:3000/api/r2-local/public/tenants/p1/galleries/g1/thumbs/a.webp"),
      {
        params: Promise.resolve({
          key: ["tenants", "p1", "galleries", "g1", "thumbs", "a.webp"],
        }),
      }
    );
    expect(pubRes.status).toBe(404);
  });

  it("POST /api/g/[galleryToken]/extra-order/pay: bloqueia action confirm_sandbox com HTTP 403 em produção", async () => {
    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo Sandbox Gate",
        studioName: "Studio Gate",
        email: `gate_extra_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990011",
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Gate",
        email: `c_gate_${uniq}@test.local`,
        phone: "5511988880011",
      },
    });

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Galeria Gate ${uniq}`,
        mode: "READY_TO_DOWNLOAD",
        status: "PENDING_EXTRA_PAY",
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
      },
    });

    const order = await db.extraPhotoOrder.create({
      data: {
        galleryId: gallery.id,
        extraPhotosCount: 2,
        unitPriceApplied: "25.00",
        totalAmount: "50.00",
        status: "PENDING",
        photoIdsJson: "[]",
      },
    });

    vi.stubEnv("NODE_ENV", "production");

    const res = await extraPayPOST(
      new Request(`http://localhost:3000/api/g/${gallery.publicToken}/extra-order/pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          method: "PIX",
          action: "confirm_sandbox",
        }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );

    expect(res.status).toBe(403);

    const updatedOrder = await db.extraPhotoOrder.findUnique({
      where: { id: order.id },
      select: { status: true },
    });
    expect(updatedOrder?.status).toBe("PENDING");
  });

  it("GET/POST /api/settings/whatsapp: bloqueia simulate_open com HTTP 403 e oculta sandboxMode em produção", async () => {
    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo WA Gate",
        studioName: "Studio WA Gate",
        email: `gate_wa_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990022",
      },
    });
    createdPhotographerIds.push(photographer.id);
    mockSessionPhotographerId = photographer.id;

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EVOLUTION_API_URL", "");
    vi.stubEnv("EVOLUTION_GLOBAL_API_KEY", "");

    const getRes = await whatsappGET();
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { sandboxMode?: boolean };
    expect(getBody.sandboxMode).toBe(false);

    const postRes = await whatsappPOST(
      new Request("http://localhost:3000/api/settings/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "simulate_open" }),
      })
    );
    expect(postRes.status).toBe(403);

    const connectProdRes = await whatsappPOST(
      new Request("http://localhost:3000/api/settings/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect" }),
      })
    );
    expect(connectProdRes.status).toBe(503);
  });
});
