import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveNextAuthSecret, resolveRequestOrigin } from "@/auth.config";
import { verifyAsaasWebhookRequest } from "@/lib/asaas";
import { generateSignedContractPdfBuffer } from "@/lib/contract-pdf";
import { db } from "@/lib/db";
import { verifyEvolutionWebhookRequest } from "@/lib/evolution";
import { verifyMercadoPagoWebhookRequest } from "@/lib/mercadopago";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";
import { syncDeliveredGalleryUnlockState } from "@/services/gallery.service";
import {
  createContractEntryCharge,
  PaymentServiceError,
  processAsaasWebhookEvent,
} from "@/services/payment.service";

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

import { GET as cronGET } from "@/app/api/cron/notifications/route";
import { POST as extraOrderReopenPOST } from "@/app/api/g/[galleryToken]/extra-order/reopen/route";
import { POST as galleryFinalizePOST } from "@/app/api/g/[galleryToken]/finalize/route";
import { GET as publicPhotoDownloadGET } from "@/app/api/g/[galleryToken]/photos/[photoId]/download/route";
import { PATCH as gallerySelectionPATCH } from "@/app/api/g/[galleryToken]/selection/route";
import {
  POST as mpConnectPOST,
  resolveRequestOrigin as resolveMpRequestOrigin,
} from "@/app/api/payments/mercadopago/connect/route";
import { POST as planPOST } from "@/app/api/photographer/plan/route";
import { GET as proposalPaymentStatusGET } from "@/app/api/proposals/[proposalToken]/payment-status/route";

describe("Auditoria de Segurança — Lote 1 (Críticos e Bloqueadores)", () => {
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

      await db.adminAuditLog.deleteMany({
        where: { targetId: { in: ids } },
      });
      await db.studioNotification.deleteMany({
        where: { photographerId: { in: ids } },
      });
      await db.messageLog.deleteMany({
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
      await db.photographer.deleteMany({
        where: { id: { in: ids } },
      });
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

  async function seedPhotographerAndClient() {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Estúdio Teste",
        studioName: "Estúdio Teste",
        email: `sec_lote1_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999991111",
        planTier: "START",
        storageLimitBytes: BigInt(30) * BigInt(1024 * 1024 * 1024),
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Teste",
        email: `cli_${uniq}@test.local`,
        phone: "5511988882222",
      },
    });

    return { uniq, photographer, client };
  }

  it("C-01: bloqueia configure_oauth em /api/payments/mercadopago/connect com 403 sem alterar .env ou process.env", async () => {
    const { photographer } = await seedPhotographerAndClient();
    mockSessionPhotographerId = photographer.id;

    const envPath = path.resolve(process.cwd(), ".env");
    const envBefore = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : null;
    const prevAppId = process.env.MERCADOPAGO_APP_ID;
    const prevClientSecret = process.env.MERCADOPAGO_CLIENT_SECRET;

    const res = await mpConnectPOST(
      new Request("http://localhost/api/payments/mercadopago/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "configure_oauth",
          appId: "9999999999999999",
          clientSecret: "attacker-secret-value-123456",
        }),
      })
    );

    expect(res.status).toBe(403);
    expect(process.env.MERCADOPAGO_APP_ID).toBe(prevAppId);
    expect(process.env.MERCADOPAGO_CLIENT_SECRET).toBe(prevClientSecret);
    if (envBefore !== null) {
      expect(fs.readFileSync(envPath, "utf8")).toBe(envBefore);
    }
  });

  it("C-02: bloqueia upgrade gratuito START -> STUDIO em POST /api/photographer/plan com 402", async () => {
    const { photographer } = await seedPhotographerAndClient();
    mockSessionPhotographerId = photographer.id;

    const res = await planPOST(
      new Request("http://localhost/api/photographer/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetTier: "STUDIO", billingMethod: "PIX" }),
      })
    );

    expect(res.status).toBe(402);

    const fresh = await db.photographer.findUnique({
      where: { id: photographer.id },
      select: { planTier: true, storageLimitBytes: true },
    });
    expect(fresh?.planTier).toBe("START");
    expect(fresh?.storageLimitBytes).toBe(photographer.storageLimitBytes);
  });

  it("C-03: bloqueia liquidação de cobrança CANCELED após extra-order/reopen e impede desbloqueio de fotos extras não pagas", async () => {
    const { uniq, photographer, client } = await seedPhotographerAndClient();

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Galeria C03 ${uniq}`,
        mode: "READY_TO_DOWNLOAD",
        status: "AWAITING_SELECTION",
        includedPhotosLimit: 1,
        baseExtraPhotoPrice: "30.00",
        requireContractPaidToDownload: false,
      },
    });

    const [p1, p2, p3] = await Promise.all([
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "IMG_1.jpg",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "/t1.webp",
          previewWatermarkUrl: "/p1.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/p1.jpg`,
          selectionState: "SELECTED_INCLUDED",
          selectedAt: new Date(Date.now() - 3000),
        },
      }),
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "IMG_2.jpg",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "/t2.webp",
          previewWatermarkUrl: "/p2.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/p2.jpg`,
          selectionState: "SELECTED_EXTRA",
          selectedAt: new Date(Date.now() - 2000),
        },
      }),
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "IMG_3.jpg",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "/t3.webp",
          previewWatermarkUrl: "/p3.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/p3.jpg`,
          selectionState: "UNSELECTED",
        },
      }),
    ]);

    // 1) Finaliza com 1 extra (p2)
    const finRes = await galleryFinalizePOST(
      new Request(`http://localhost/api/g/${gallery.publicToken}/finalize`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(finRes.status).toBe(200);
    const finJson = (await finRes.json()) as { order: { id: string } };
    const canceledOrderId = finJson.order.id;

    const txBefore = await db.paymentTransaction.findUnique({
      where: { extraPhotoOrderId: canceledOrderId },
      select: { id: true },
    });
    expect(txBefore?.id).toBeTruthy();

    // 2) Reabre seleção (cancela pedido/transação) e seleciona p3 como extra adicional
    const reopenRes = await extraOrderReopenPOST(
      new Request(`http://localhost/api/g/${gallery.publicToken}/extra-order/reopen`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(reopenRes.status).toBe(200);

    const selRes = await gallerySelectionPATCH(
      new Request(`http://localhost/api/g/${gallery.publicToken}/selection`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: p3.id, selected: true }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(selRes.status).toBe(200);

    // 3) Webhook tardio tentando liquidar a transação já CANCELED deve ser rejeitado
    const whRes = await processAsaasWebhookEvent({
      event: "PAYMENT_RECEIVED",
      payment: {
        id: `pay_canceled_${uniq}`,
        externalReference: `extra_order_${canceledOrderId}`,
        status: "RECEIVED",
      },
    });
    expect("canceledRejected" in whRes && whRes.canceledRejected).toBe(true);

    const [freshGallery, freshTx, freshOrder, freshPhotos] = await Promise.all([
      db.gallery.findUnique({ where: { id: gallery.id } }),
      db.paymentTransaction.findUnique({ where: { id: txBefore!.id } }),
      db.extraPhotoOrder.findUnique({ where: { id: canceledOrderId } }),
      db.galleryPhoto.findMany({
        where: { id: { in: [p1.id, p2.id, p3.id] } },
      }),
    ]);

    expect(freshGallery?.status).toBe("AWAITING_SELECTION");
    expect(freshTx?.status).toBe("CANCELED");
    expect(freshOrder?.status).toBe("CANCELED");
    expect(freshPhotos.every((ph) => ph.isUnlockedForDownload === false)).toBe(true);
  });

  it("C-04 & A-06: bloqueia PATCH /selection pós-DELIVERED, restringe syncDeliveredGalleryUnlockState e valida download individual", async () => {
    const { uniq, photographer, client } = await seedPhotographerAndClient();

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Galeria C04 ${uniq}`,
        mode: "READY_TO_DOWNLOAD",
        status: "DELIVERED",
        includedPhotosLimit: 1,
        baseExtraPhotoPrice: "30.00",
        requireContractPaidToDownload: false,
      },
    });

    const [includedPhoto, unpaidExtraPhoto, unselectedPhoto] = await Promise.all([
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "INC_1.jpg",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "/inc.webp",
          previewWatermarkUrl: "/inc_p.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/inc.jpg`,
          selectionState: "SELECTED_INCLUDED",
          isUnlockedForDownload: false,
        },
      }),
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "EXT_UNPAID.jpg",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "/ext.webp",
          previewWatermarkUrl: "/ext_p.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/ext.jpg`,
          selectionState: "SELECTED_EXTRA",
          isUnlockedForDownload: false,
        },
      }),
      db.galleryPhoto.create({
        data: {
          galleryId: gallery.id,
          originalFilename: "UNSEL.jpg",
          fileSizeBytes: BigInt(1000),
          thumbUrl: "/uns.webp",
          previewWatermarkUrl: "/uns_p.webp",
          originalStorageKey: `tenants/${photographer.id}/galleries/${gallery.id}/originals/uns.jpg`,
          selectionState: "UNSELECTED",
          isUnlockedForDownload: true, // legado inconsistente
        },
      }),
    ]);

    // 1) PATCH /selection após DELIVERED retorna 409
    const lateSelRes = await gallerySelectionPATCH(
      new Request(`http://localhost/api/g/${gallery.publicToken}/selection`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: unselectedPhoto.id, selected: true }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(lateSelRes.status).toBe(409);

    // 2) syncDeliveredGalleryUnlockState libera apenas SELECTED_INCLUDED, nunca SELECTED_EXTRA sem ExtraPhotoOrder pago
    await syncDeliveredGalleryUnlockState(db, {
      galleryId: gallery.id,
      mode: "READY_TO_DOWNLOAD",
      status: "DELIVERED",
      contractSettled: true,
    });

    const [incAfter, extAfter] = await Promise.all([
      db.galleryPhoto.findUnique({ where: { id: includedPhoto.id } }),
      db.galleryPhoto.findUnique({ where: { id: unpaidExtraPhoto.id } }),
    ]);
    expect(incAfter?.isUnlockedForDownload).toBe(true);
    expect(extAfter?.isUnlockedForDownload).toBe(false);

    // 3) Download individual bloqueia SELECTED_EXTRA não paga (403) e UNSELECTED (403)
    const dlExtraRes = await publicPhotoDownloadGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/photos/${unpaidExtraPhoto.id}/download`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken, photoId: unpaidExtraPhoto.id }) }
    );
    expect(dlExtraRes.status).toBe(403);

    const dlUnselRes = await publicPhotoDownloadGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/photos/${unselectedPhoto.id}/download`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken, photoId: unselectedPhoto.id }) }
    );
    expect(dlUnselRes.status).toBe(403);

    // 4) Quando a galeria não está DELIVERED (ex.: reaberta / arquivada), download individual bloqueia com 409 mesmo com isUnlockedForDownload = true
    await db.gallery.update({
      where: { id: gallery.id },
      data: { status: "AWAITING_SELECTION" },
    });
    const dlReopenedRes = await publicPhotoDownloadGET(
      new Request(`http://localhost/api/g/${gallery.publicToken}/photos/${includedPhoto.id}/download`),
      { params: Promise.resolve({ galleryToken: gallery.publicToken, photoId: includedPhoto.id }) }
    );
    expect(dlReopenedRes.status).toBe(409);

    // 5) Desmarcar foto em AWAITING_SELECTION revoga isUnlockedForDownload = false
    const uncheckRes = await gallerySelectionPATCH(
      new Request(`http://localhost/api/g/${gallery.publicToken}/selection`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: includedPhoto.id, selected: false }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(uncheckRes.status).toBe(200);
    const unchecked = await db.galleryPhoto.findUnique({
      where: { id: includedPhoto.id },
      select: { selectionState: true, isUnlockedForDownload: true },
    });
    expect(unchecked?.selectionState).toBe("UNSELECTED");
    expect(unchecked?.isUnlockedForDownload).toBe(false);
  });

  it("A-04: bloqueia emissão de cobrança, payment-status e reativação via webhook para contrato CANCELED", async () => {
    const { uniq, photographer, client } = await seedPhotographerAndClient();

    const proposal = await db.proposal.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Proposta Cancelada ${uniq}`,
        status: "CANCELED",
        validUntil: new Date(Date.now() + 86400000),
        totalAmount: "1000.00",
        includedPhotosCount: 20,
        extraPhotoUnitPrice: "25.00",
        calculatedEntryAmount: "500.00",
      },
    });

    const contract = await db.contract.create({
      data: {
        proposalId: proposal.id,
        photographerId: photographer.id,
        clientId: client.id,
        renderedContent: "Contrato cancelado",
        contentHashSha256: crypto.createHash("sha256").update("x").digest("hex"),
        status: "CANCELED",
        totalAmount: "1000.00",
        paidAmount: "0.00",
      },
    });

    // 1) createContractEntryCharge deve lançar PaymentServiceError 409
    await expect(
      createContractEntryCharge({
        proposalToken: proposal.publicToken,
        method: "PIX",
      })
    ).rejects.toMatchObject({
      name: PaymentServiceError.name,
      status: 409,
    });

    // 2) GET /payment-status retorna 410
    const statusRes = await proposalPaymentStatusGET(
      new Request(`http://localhost/api/proposals/${proposal.publicToken}/payment-status`),
      { params: Promise.resolve({ proposalToken: proposal.publicToken }) }
    );
    expect(statusRes.status).toBe(410);

    // 3) Webhook sobre transação de entrada vinculada a contrato CANCELED não reativa para ACTIVE
    const entryTx = await db.paymentTransaction.create({
      data: {
        photographerId: photographer.id,
        contractId: contract.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        status: "PENDING",
        grossAmount: "500.00",
        netPhotographerAmount: "500.00",
        dueDate: new Date(),
      },
    });

    const whRes = await processAsaasWebhookEvent({
      event: "PAYMENT_RECEIVED",
      payment: {
        id: `pay_contract_canceled_${uniq}`,
        externalReference: `contract_entry_${entryTx.id}`,
        status: "RECEIVED",
      },
    });
    expect("canceledRejected" in whRes && whRes.canceledRejected).toBe(true);

    const freshContract = await db.contract.findUnique({
      where: { id: contract.id },
      select: { status: true },
    });
    expect(freshContract?.status).toBe("CANCELED");
  });

  it("A-05: Mercado Pago webhook falha fechado sem segredo, rejeita ts não numérico e rejeita divergência query/body de data.id", () => {
    const mpId = "123456789";
    const reqId = "req-abc-123";
    const ts = String(Math.floor(Date.now() / 1000));
    const secret = "mp_real_webhook_secret_xyz";

    const buildSig = (id: string, timestamp: string) => {
      const manifest = `id:${id.toLowerCase()};request-id:${reqId};ts:${timestamp};`;
      const v1 = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
      return `ts=${timestamp},v1=${v1}`;
    };

    // Sem segredo (e fora de VITEST) falha fechado
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VITEST", "");
    const noSecret = verifyMercadoPagoWebhookRequest({
      xSignature: buildSig(mpId, ts),
      xRequestId: reqId,
      dataIdFromQuery: mpId,
      dataIdFromBody: mpId,
    });
    expect(noSecret.ok).toBe(false);

    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", secret);

    // Divergência entre query e body é rejeitada mesmo com HMAC válido para query
    const mismatch = verifyMercadoPagoWebhookRequest({
      xSignature: buildSig(mpId, ts),
      xRequestId: reqId,
      dataIdFromQuery: mpId,
      dataIdFromBody: "999999999",
    });
    expect(mismatch.ok).toBe(false);

    // Timestamp não numérico é rejeitado
    const badTs = verifyMercadoPagoWebhookRequest({
      xSignature: buildSig(mpId, "not-a-number"),
      xRequestId: reqId,
      dataIdFromQuery: mpId,
      dataIdFromBody: mpId,
    });
    expect(badTs.ok).toBe(false);

    // Coincidência válida passa
    const ok = verifyMercadoPagoWebhookRequest({
      xSignature: buildSig(mpId, ts),
      xRequestId: reqId,
      dataIdFromQuery: mpId,
      dataIdFromBody: mpId,
    });
    expect(ok.ok).toBe(true);
    expect(ok.dataId).toBe(mpId);
  });

  it("A-09: segredos placeholder públicos do .env.example são rejeitados em Cron, Asaas HMAC, Evolution e AuthConfig", async () => {
    vi.stubEnv("CRON_SECRET", "segredo-forte-para-endpoint-cron-notifications");
    const cronRes = await cronGET(
      new Request("http://localhost/api/cron/notifications", {
        headers: {
          authorization: "Bearer segredo-forte-para-endpoint-cron-notifications",
        },
      })
    );
    expect(cronRes.status).toBe(503);

    vi.stubEnv("ASAAS_WEBHOOK_SECRET", "");
    vi.stubEnv("ASAAS_WEBHOOK_HMAC_SECRET", "segredo-hmac-asaas-opcional");
    const rawAsaas = JSON.stringify({ event: "PAYMENT_RECEIVED" });
    const asaasSig = crypto
      .createHmac("sha256", "segredo-hmac-asaas-opcional")
      .update(rawAsaas)
      .digest("hex");
    expect(
      verifyAsaasWebhookRequest(
        new Request("http://localhost/api/webhooks/asaas", {
          method: "POST",
          headers: { "asaas-signature": asaasSig },
        }),
        rawAsaas
      ).ok
    ).toBe(false);

    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "token-webhook-evolution");
    expect(
      verifyEvolutionWebhookRequest(
        new Request("http://localhost/api/webhooks/evolution", {
          method: "POST",
          headers: { "x-webhook-secret": "token-webhook-evolution" },
        }),
        "{}"
      ).ok
    ).toBe(false);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "");
    vi.stubEnv("NEXTAUTH_SECRET", "chave-secreta-gerada-com-openssl");
    vi.stubEnv("AUTH_SECRET", "");
    expect(() => resolveNextAuthSecret()).toThrow();
  });

  it("M-01: escapa delimitadores PDF resultantes de decomposição NFKD (U+FF08/U+FF09/U+FF3C)", () => {
    const pdfBuf = generateSignedContractPdfBuffer({
      contractId: "ctr_test_nfkd_1234",
      proposalTitle: "Ensaio （Teste）＼ PDF",
      studioDisplayName: "Estúdio Segura",
      photographerEmail: "estudio@test.local",
      photographerPhone: "5511999990000",
      clientName: "Cliente ） /F1 99 Tf (Injetado",
      clientCpf: "52998224725",
      clientEmail: "cli@test.local",
      totalAmount: 1000,
      paidAmount: 500,
      renderedContent: "Cláusula ）＼（ única",
      contentHashSha256: "a".repeat(64),
      signedAtIso: new Date().toISOString(),
      signerIp: "127.0.0.1",
      signerUserAgent: "Agent ）＼（",
    });

    const pdfText = pdfBuf.toString("latin1");
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    // Verifica que todas as ocorrências de parênteses/barra vindas dos caracteres NFKD foram escapadas
    expect(pdfText).toContain("\\) /F1 99 Tf \\(Injetado");
    expect(pdfText).toContain("\\(Teste\\)\\\\ PDF");
  });

  it("M-02: resolveRequestOrigin ignora X-Forwarded-Host malicioso quando NEXTAUTH_URL está definida", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://revelo.com.br");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    const evilHeaders = new Headers({
      "x-forwarded-host": "evil.com",
      "x-forwarded-proto": "https",
      host: "evil.com",
    });

    const authOrigin = resolveRequestOrigin({
      headers: evilHeaders,
      nextUrl: new URL("https://revelo.com.br/dashboard"),
    });
    expect(authOrigin).toBe("https://revelo.com.br");

    const mpOrigin = resolveMpRequestOrigin(
      new Request("https://revelo.com.br/api/payments/mercadopago/connect", {
        headers: evilHeaders,
      }),
      new URL("https://revelo.com.br/api/payments/mercadopago/connect")
    );
    expect(mpOrigin).toBe("https://revelo.com.br");
  });
});
