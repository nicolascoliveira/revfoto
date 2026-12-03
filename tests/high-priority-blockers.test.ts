import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { isUuidV4 } from "@/lib/idempotency";
import { generateSignedContractPdfBuffer } from "@/lib/contract-pdf";
import {
  computePasswordFingerprint,
  createPasswordResetToken,
  verifyPasswordResetToken,
} from "@/lib/password-reset";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import { closeWebhookQueueHandles } from "@/lib/webhook-queue";
import { closeWhatsappQueueHandles } from "@/lib/whatsapp-queue";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
  adminId?: string;
};

let mockSessionUser: MockSessionUser | null = null;

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => (mockSessionUser ? { user: mockSessionUser } : null)),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as forgotPasswordPOST } from "@/app/api/auth/forgot-password/route";
import { POST as resetPasswordPOST } from "@/app/api/auth/reset-password/route";
import { GET as contractPdfClientGET } from "@/app/api/proposals/[proposalToken]/contract-pdf/route";
import { GET as contractPdfPhotographerGET } from "@/app/api/contracts/[id]/pdf/route";
import { POST as installmentPaymentIntentPOST } from "@/app/api/proposals/[proposalToken]/installments/[transactionId]/payment-intent/route";
import { GET as proposalPaymentStatusGET } from "@/app/api/proposals/[proposalToken]/payment-status/route";
import { PATCH as adminPayoutPATCH } from "@/app/api/admin/payouts/[id]/route";
import { ensureSignedContractPdfBuffer } from "@/services/contract-pdf.service";
import { processAsaasWebhookEvent } from "@/services/payment.service";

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

describe("Bloqueadores de Prioridade Alta (1 a 6) — Auditoria Ponta a Ponta", () => {
  const createdPhotographerIds: string[] = [];
  const createdAdminIds: string[] = [];
  const createdScopePrefixes: string[] = [];
  const rateLimitKeysToClean = new Set<string>();

  const originalFetch = globalThis.fetch;
  const savedEnv = {
    ASAAS_MASTER_API_KEY: process.env.ASAAS_MASTER_API_KEY,
    ASAAS_MASTER_WALLET_ID: process.env.ASAAS_MASTER_WALLET_ID,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
  };

  beforeAll(() => {
    process.env.ASAAS_MASTER_API_KEY = "$aact_test_master_hp";
    process.env.ASAAS_MASTER_WALLET_ID = "wal_master_hp_01";
    process.env.RESEND_API_KEY = "re_test_mock_hp_123";
  });

  beforeEach(() => {
    mockSessionUser = null;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;

    if (rateLimitKeysToClean.size > 0) {
      await resetRateLimitKeys(Array.from(rateLimitKeysToClean));
      rateLimitKeysToClean.clear();
    }

    for (const prefix of createdScopePrefixes) {
      await db.apiIdempotencyRecord.deleteMany({
        where: { scope: { startsWith: prefix } },
      });
    }
    createdScopePrefixes.length = 0;

    if (createdAdminIds.length > 0) {
      await db.adminAuditLog.deleteMany({
        where: { adminId: { in: createdAdminIds } },
      });
      await db.platformAdmin.deleteMany({
        where: { id: { in: createdAdminIds } },
      });
      createdAdminIds.length = 0;
    }

    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      await db.messageLog.deleteMany({ where: { photographerId: { in: ids } } });
      await db.payoutRequest.deleteMany({ where: { photographerId: { in: ids } } });
      await db.paymentTransaction.deleteMany({ where: { photographerId: { in: ids } } });
      await db.contract.deleteMany({ where: { photographerId: { in: ids } } });
      await db.proposal.deleteMany({ where: { photographerId: { in: ids } } });
      await db.client.deleteMany({ where: { photographerId: { in: ids } } });
      await db.photographer.deleteMany({ where: { id: { in: ids } } });

      for (const pid of ids) {
        const localTenantDir = path.resolve(
          process.cwd(),
          ".storage",
          "private",
          "tenants",
          pid
        );
        await fs.rm(localTenantDir, { recursive: true, force: true }).catch(() => {});
      }
      createdPhotographerIds.length = 0;
    }
  });

  afterAll(async () => {
    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
    await closeRateLimitRedis();
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  async function seedStudioContractFixture(suffix: string) {
    const uniq = `${suffix}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: `Fotógrafo HP ${suffix}`,
        studioName: `Estúdio Luz & Grão ${suffix}`,
        email: `hp_p_${uniq}@test.local`,
        passwordHash: await bcrypt.hash("SenhaInicial!2026", 10),
        cpfCnpj: generateValidCpf(),
        phone: "5511988887766",
        asaasAccountId: `acc_${uniq}`,
        asaasWalletId: `wal_${uniq}`,
        asaasApiKeyEncrypted: encryptSecret(`$aact_sub_${uniq}`),
        asaasOnboardingStatus: "APPROVED",
        pixKeyType: "CPF",
        pixKey: generateValidCpf(),
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: `Cliente Contratante ${suffix}`,
        email: `hp_c_${uniq}@test.local`,
        phone: "5511977776655",
        cpf: generateValidCpf(),
        asaasCustomerId: `cus_${uniq}`,
      },
    });

    const proposal = await db.proposal.create({
      data: {
        publicToken: `prop_${uniq}`,
        photographerId: photographer.id,
        clientId: client.id,
        title: `Ensaio Gestação Editorial ${suffix}`,
        validUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "ACCEPTED",
        totalAmount: "1500.00",
        includedPhotosCount: 25,
        extraPhotoUnitPrice: "35.00",
        entryPaymentType: "FIXED_VALUE",
        entryValueConfig: "500.00",
        calculatedEntryAmount: "500.00",
        remainingInstallments: 2,
        allowCreditCard: true,
        maxCardInstallments: 6,
      },
    });

    const renderedText = [
      "# Contrato de Serviços Fotográficos — Edição & Seleção",
      "",
      "Cláusula 1ª: Contratação com acentuação integral (ação, seção, coração, R$ 1.500,00).",
      "- 25 fotografias incluídas no pacote base;",
      "- Entrega em alta resolução após quitação.",
    ].join("\n");
    const hash = crypto.createHash("sha256").update(renderedText, "utf8").digest("hex");

    const contract = await db.contract.create({
      data: {
        proposalId: proposal.id,
        photographerId: photographer.id,
        clientId: client.id,
        renderedContent: renderedText,
        contentHashSha256: hash,
        status: "ACTIVE",
        signedAt: new Date("2026-10-15T18:30:00.000Z"),
        signerIp: "200.150.10.20",
        signerUserAgent: "Mozilla/5.0 FotogemQA",
        totalAmount: "1500.00",
        paidAmount: "500.00",
      },
    });

    const entryTx = await db.paymentTransaction.create({
      data: {
        photographerId: photographer.id,
        contractId: contract.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        status: "RECEIVED",
        grossAmount: "500.00",
        platformSplitFee: "12.50",
        gatewayFee: "0.00",
        netPhotographerAmount: "487.50",
        dueDate: new Date("2026-10-15T18:30:00.000Z"),
        paidAt: new Date("2026-10-15T18:35:00.000Z"),
        asaasPaymentId: `pay_entry_${uniq}`,
      },
    });

    const inst1 = await db.paymentTransaction.create({
      data: {
        photographerId: photographer.id,
        contractId: contract.id,
        origin: "CONTRACT_INSTALLMENT",
        method: "PIX",
        status: "PENDING",
        grossAmount: "500.00",
        platformSplitFee: "12.50",
        gatewayFee: "0.00",
        netPhotographerAmount: "487.50",
        dueDate: new Date("2026-11-15T12:00:00.000Z"),
        asaasPaymentId: `pay_inst1_${uniq}`,
        pixQrCodeBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        pixCopyPastePayload: `000201010212INST1_${uniq}`,
      },
    });

    const inst2 = await db.paymentTransaction.create({
      data: {
        photographerId: photographer.id,
        contractId: contract.id,
        origin: "CONTRACT_INSTALLMENT",
        method: "PIX",
        status: "PENDING",
        grossAmount: "500.00",
        platformSplitFee: "12.50",
        gatewayFee: "0.00",
        netPhotographerAmount: "487.50",
        dueDate: new Date("2026-12-15T12:00:00.000Z"),
        asaasPaymentId: `pay_inst2_${uniq}`,
        pixQrCodeBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        pixCopyPastePayload: `000201010212INST2_${uniq}`,
      },
    });

    return { uniq, photographer, client, proposal, contract, entryTx, inst1, inst2 };
  }

  it("Bloqueador 1: payment-status retorna parcelas, troca PIX -> CREDIT_CARD na parcela gera cobrança no Asaas e quitação total marca COMPLETED", async () => {
    const fx = await seedStudioContractFixture("b1");
    createdScopePrefixes.push(`POST:/api/proposals/${fx.proposal.publicToken}/`);

    // 1. Consulta GET /payment-status agora expõe entrada + todas as parcelas restantes
    const statusRes = await proposalPaymentStatusGET(
      new Request(`http://localhost/api/proposals/${fx.proposal.publicToken}/payment-status`),
      { params: Promise.resolve({ proposalToken: fx.proposal.publicToken }) }
    );
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      contractStatus: string;
      totalAmount: number;
      paidAmount: number;
      paymentIntent: { id: string; status: string } | null;
      installments: Array<{
        id: string;
        installmentNumber: number;
        totalInstallments: number;
        status: string;
        pixCopyPastePayload: string | null;
      }>;
    };
    expect(statusJson.contractStatus).toBe("ACTIVE");
    expect(statusJson.totalAmount).toBe(1500);
    expect(statusJson.paidAmount).toBe(500);
    expect(statusJson.paymentIntent?.id).toBe(fx.entryTx.id);
    expect(statusJson.installments).toHaveLength(2);
    expect(statusJson.installments[0]?.installmentNumber).toBe(1);
    expect(statusJson.installments[1]?.installmentNumber).toBe(2);

    // 2. Trocar Parcela 1 de PIX -> CREDIT_CARD deleta cobrança Pix antiga e cria cobrança CREDIT_CARD no Asaas
    const asaasCalls: Array<{ method: string; url: string; body?: string }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      asaasCalls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes(`/payments/${fx.inst1.asaasPaymentId}`) && method === "DELETE") {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      if (url.endsWith("/payments") && method === "POST") {
        return new Response(
          JSON.stringify({
            id: `pay_cc_${fx.uniq}`,
            status: "PENDING",
            invoiceUrl: `https://sandbox.asaas.com/i/cc_${fx.uniq}`,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const intentRes = await installmentPaymentIntentPOST(
      new Request(
        `http://localhost/api/proposals/${fx.proposal.publicToken}/installments/${fx.inst1.id}/payment-intent`,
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
          proposalToken: fx.proposal.publicToken,
          transactionId: fx.inst1.id,
        }),
      }
    );
    expect(intentRes.status).toBe(200);
    const intentJson = (await intentRes.json()) as {
      installment: {
        id: string;
        method: string;
        asaasPaymentId: string;
        asaasInvoiceUrl: string;
        pixCopyPastePayload: string | null;
      };
    };
    expect(intentJson.installment.method).toBe("CREDIT_CARD");
    expect(intentJson.installment.asaasPaymentId).toBe(`pay_cc_${fx.uniq}`);
    expect(intentJson.installment.asaasInvoiceUrl).toContain("sandbox.asaas.com");
    expect(intentJson.installment.pixCopyPastePayload).toBeNull();
    expect(asaasCalls.some((c) => c.method === "DELETE")).toBe(true);
    expect(asaasCalls.some((c) => c.method === "POST" && c.url.endsWith("/payments"))).toBe(true);

    // 3. Liquidação das 2 parcelas via webhook altera paidAmount para 1500 e Contract.status = COMPLETED
    const updatedInst1 = await db.paymentTransaction.findUniqueOrThrow({
      where: { id: fx.inst1.id },
      select: { grossAmount: true },
    });
    const inst1Gross = Number(updatedInst1.grossAmount);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`pay_cc_${fx.uniq}`)) {
        return new Response(
          JSON.stringify({ id: `pay_cc_${fx.uniq}`, status: "RECEIVED", value: inst1Gross, netValue: 485 }),
          { status: 200 }
        );
      }
      if (url.includes(String(fx.inst2.asaasPaymentId))) {
        return new Response(
          JSON.stringify({ id: fx.inst2.asaasPaymentId, status: "RECEIVED", value: 500, netValue: 485 }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: "mail_ok" }), { status: 200 });
    }) as typeof fetch;

    await processAsaasWebhookEvent(
      {
        event: "PAYMENT_RECEIVED",
        payment: { id: `pay_cc_${fx.uniq}`, value: inst1Gross },
      },
      { awaitNotifications: true }
    );

    const midContract = await db.contract.findUnique({ where: { id: fx.contract.id } });
    expect(midContract?.status).toBe("ACTIVE");
    expect(Number(midContract?.paidAmount)).toBe(1000);

    await processAsaasWebhookEvent(
      {
        event: "PAYMENT_RECEIVED",
        payment: { id: String(fx.inst2.asaasPaymentId), value: 500 },
      },
      { awaitNotifications: true }
    );

    const finalContract = await db.contract.findUnique({ where: { id: fx.contract.id } });
    expect(finalContract?.status).toBe("COMPLETED");
    expect(Number(finalContract?.paidAmount)).toBe(1500);
  });

  it("Bloqueador 2: Esqueci minha senha gera link anti-enumeração, redefine senha e invalida reutilização do mesmo token", async () => {
    const fx = await seedStudioContractFixture("b2");
    const resetEmail = fx.photographer.email;
    const unknownEmail = `nao_existe_${fx.uniq}@test.local`;
    rateLimitKeysToClean.add("rl:auth:forgot:ip:127.0.0.1");
    rateLimitKeysToClean.add(`rl:auth:forgot:email:${resetEmail}`);
    rateLimitKeysToClean.add(`rl:auth:forgot:email:${unknownEmail}`);
    rateLimitKeysToClean.add("rl:auth:reset:ip:127.0.0.1");

    const sentEmails: Array<{ to: string[]; subject: string; text: string }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.resend.com/emails") && typeof init?.body === "string") {
        sentEmails.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: `mail_pwd_${sentEmails.length}` }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    // 1. Anti-enumeração: e-mail inexistente também retorna HTTP 200 sem enviar e-mail
    const unknownRes = await forgotPasswordPOST(
      new Request("http://localhost/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: unknownEmail }),
      })
    );
    expect(unknownRes.status).toBe(200);
    expect(sentEmails).toHaveLength(0);

    // 2. E-mail real recebe link com token válido e MessageLog omite token secreto
    const validRes = await forgotPasswordPOST(
      new Request("http://localhost/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail }),
      })
    );
    expect(validRes.status).toBe(200);
    expect(sentEmails).toHaveLength(1);
    const match = sentEmails[0]?.text.match(/token=([^\s]+)/);
    expect(match?.[1]).toBeTruthy();
    const capturedToken = decodeURIComponent(match![1]!);

    const log = await db.messageLog.findFirst({
      where: { photographerId: fx.photographer.id, triggerEvent: "PASSWORD_RESET_REQUEST" },
    });
    expect(log).toBeTruthy();
    expect(log?.contentSent).not.toContain(capturedToken);

    // 3. Token adulterado é rejeitado; token expirado é rejeitado
    expect(verifyPasswordResetToken(`${capturedToken}x`).valid).toBe(false);
    const expiredToken = createPasswordResetToken({
      photographerId: fx.photographer.id,
      passwordHash: fx.photographer.passwordHash,
      ttlSeconds: -10,
    });
    const expiredCheck = verifyPasswordResetToken(expiredToken);
    expect(expiredCheck.valid).toBe(false);
    if (!expiredCheck.valid) expect(expiredCheck.reason).toBe("EXPIRED");

    // 4. Redefinição atualiza hash bcrypt e invalida reuso do mesmo token
    const resetRes1 = await resetPasswordPOST(
      new Request("http://localhost/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: capturedToken,
          password: "NovaSenhaForte!2027",
          confirmPassword: "NovaSenhaForte!2027",
        }),
      })
    );
    expect(resetRes1.status).toBe(200);

    const updatedPhoto = await db.photographer.findUnique({
      where: { id: fx.photographer.id },
      select: { passwordHash: true },
    });
    expect(await bcrypt.compare("NovaSenhaForte!2027", updatedPhoto!.passwordHash)).toBe(true);
    expect(computePasswordFingerprint(updatedPhoto!.passwordHash)).not.toBe(
      computePasswordFingerprint(fx.photographer.passwordHash)
    );

    // Reutilizar o mesmo token deve retornar 400
    const resetRes2 = await resetPasswordPOST(
      new Request("http://localhost/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: capturedToken,
          password: "OutraSenha!2028",
          confirmPassword: "OutraSenha!2028",
        }),
      })
    );
    expect(resetRes2.status).toBe(400);
  });

  it("Bloqueador 3: Geração de PDF A4 válido, persistência em signedPdfUrl e isolamento multi-tenant no download", async () => {
    const fxA = await seedStudioContractFixture("b3a");
    const fxB = await seedStudioContractFixture("b3b");

    // 1. Geração unitária de PDF multipágina com caracteres WinAnsi e SHA-256
    const longClause = Array.from({ length: 45 }, (_, i) => `Cláusula ${i + 1}: Prestação fotográfica com atenção e precisão jurídica (ação #${i + 1}).`).join("\n\n");
    const rawPdf = generateSignedContractPdfBuffer({
      contractId: fxA.contract.id,
      proposalTitle: fxA.proposal.title,
      studioDisplayName: "Estúdio Luz & Grão",
      photographerEmail: fxA.photographer.email,
      photographerPhone: fxA.photographer.phone,
      clientName: fxA.client.name,
      clientCpf: fxA.client.cpf,
      clientEmail: fxA.client.email,
      totalAmount: 1500,
      paidAmount: 500,
      renderedContent: longClause,
      contentHashSha256: fxA.contract.contentHashSha256,
      signedAtIso: "2026-10-15T18:30:00.000Z",
      signerIp: "200.150.10.20",
      signerUserAgent: "Mozilla/5.0",
    });
    const pdfAscii = rawPdf.toString("ascii");
    expect(pdfAscii.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfAscii.trim().endsWith("%%EOF")).toBe(true);
    expect(pdfAscii).toContain("/Count 2");
    expect(pdfAscii).toContain(fxA.contract.contentHashSha256);

    // 2. Persistência no armazenamento privado + gravação de Contract.signedPdfUrl
    const persisted = await ensureSignedContractPdfBuffer({
      contractId: fxA.contract.id,
    });
    expect(persisted).toBeTruthy();
    expect(persisted?.storageKey).toBe(
      `tenants/${fxA.photographer.id}/contracts/${fxA.contract.id}/contrato-assinado.pdf`
    );

    const dbContract = await db.contract.findUnique({
      where: { id: fxA.contract.id },
      select: { signedPdfUrl: true },
    });
    expect(dbContract?.signedPdfUrl).toBe(persisted?.storageKey);

    // 3. Cliente baixa via endpoint público sem autenticação
    const clientRes = await contractPdfClientGET(
      new Request(`http://localhost/api/proposals/${fxA.proposal.publicToken}/contract-pdf`),
      { params: Promise.resolve({ proposalToken: fxA.proposal.publicToken }) }
    );
    expect(clientRes.status).toBe(200);
    expect(clientRes.headers.get("content-type")).toBe("application/pdf");
    const clientBytes = new Uint8Array(await clientRes.arrayBuffer());
    expect(Buffer.from(clientBytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");

    // 4. Multi-tenant isolation no endpoint do fotógrafo
    mockSessionUser = {
      id: fxB.photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: fxB.photographer.id,
    };
    const crossTenantRes = await contractPdfPhotographerGET(
      new Request(`http://localhost/api/contracts/${fxA.contract.id}/pdf`),
      { params: Promise.resolve({ id: fxA.contract.id }) }
    );
    expect(crossTenantRes.status).toBe(404);

    mockSessionUser = {
      id: fxA.photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: fxA.photographer.id,
    };
    const ownerRes = await contractPdfPhotographerGET(
      new Request(`http://localhost/api/contracts/${fxA.contract.id}/pdf`),
      { params: Promise.resolve({ id: fxA.contract.id }) }
    );
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.headers.get("content-type")).toBe("application/pdf");
  });

  it("Bloqueador 5: Reprocessamento de saque no Admin consulta Asaas para não duplicar e reenvia transferência Pix com nova idempotencyKey", async () => {
    const fx = await seedStudioContractFixture("b5");
    const admin = await db.platformAdmin.create({
      data: {
        name: "Admin Reprocess",
        email: `admin_${fx.uniq}@test.local`,
        passwordHash: "unused",
        isActive: true,
      },
    });
    createdAdminIds.push(admin.id);
    mockSessionUser = {
      id: admin.id,
      role: "SUPER_ADMIN",
      adminId: admin.id,
    };

    // Caso A: Saque já teve transferId que na consulta GET /v3/transfers/{id} já consta DONE -> sincroniza sem reenviar POST /transfers
    const payoutAlreadyDone = await db.payoutRequest.create({
      data: {
        photographerId: fx.photographer.id,
        amount: "300.00",
        status: "FAILED",
        asaasTransferId: `trf_old_done_${fx.uniq}`,
        destinationPixKey: "CPF: 12345678900",
        failureReason: "Webhook atrasado",
      },
    });
    createdScopePrefixes.push(`PATCH:/api/admin/payouts/${payoutAlreadyDone.id}`);

    let postTransfersCount = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes(`/transfers/${payoutAlreadyDone.asaasTransferId}`) && method === "GET") {
        return new Response(
          JSON.stringify({ id: payoutAlreadyDone.asaasTransferId, status: "DONE", value: 300 }),
          { status: 200 }
        );
      }
      if (url.endsWith("/transfers") && method === "POST") {
        postTransfersCount += 1;
        return new Response(
          JSON.stringify({ id: `trf_new_${fx.uniq}`, status: "PENDING", value: 250 }),
          { status: 200 }
        );
      }
      if (url.includes("/finance/balance")) {
        return new Response(JSON.stringify({ balance: 1200 }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const syncRes = await adminPayoutPATCH(
      new Request(`http://localhost/api/admin/payouts/${payoutAlreadyDone.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ action: "retry_processing" }),
      }),
      { params: Promise.resolve({ id: payoutAlreadyDone.id }) }
    );
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      outcome: string;
      payout: { status: string; asaasTransferId: string };
    };
    expect(syncJson.outcome).toBe("SYNCED_DONE");
    expect(syncJson.payout.status).toBe("DONE");
    expect(postTransfersCount).toBe(0);

    // Caso B: Saque com falha real no gateway -> envia novo POST /v3/transfers com novo Idempotency-Key UUID v4
    const initialIdemKey = crypto.randomUUID();
    const payoutFailed = await db.payoutRequest.create({
      data: {
        photographerId: fx.photographer.id,
        amount: "250.00",
        status: "FAILED",
        asaasTransferId: `trf_old_fail_${fx.uniq}`,
        gatewayIdempotencyKey: initialIdemKey,
        destinationPixKey: "CPF: 12345678900",
        failureReason: "Timeout temporário",
      },
    });
    createdScopePrefixes.push(`PATCH:/api/admin/payouts/${payoutFailed.id}`);

    let capturedTransferIdemKey = "";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes(`/transfers/${payoutFailed.asaasTransferId}`) && method === "GET") {
        return new Response(
          JSON.stringify({ id: payoutFailed.asaasTransferId, status: "FAILED", value: 250 }),
          { status: 200 }
        );
      }
      if (url.includes("/finance/balance")) {
        return new Response(JSON.stringify({ balance: 1200 }), { status: 200 });
      }
      if (url.endsWith("/transfers") && method === "POST") {
        postTransfersCount += 1;
        const headers = init?.headers as Record<string, string> | undefined;
        capturedTransferIdemKey = headers?.["Idempotency-Key"] ?? "";
        return new Response(
          JSON.stringify({ id: `trf_retry_ok_${fx.uniq}`, status: "PENDING", value: 250 }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const retryRes = await adminPayoutPATCH(
      new Request(`http://localhost/api/admin/payouts/${payoutFailed.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ action: "retry_processing" }),
      }),
      { params: Promise.resolve({ id: payoutFailed.id }) }
    );
    expect(retryRes.status).toBe(200);
    const retryJson = (await retryRes.json()) as {
      outcome: string;
      payout: { status: string; asaasTransferId: string };
    };
    expect(retryJson.outcome).toBe("RE_DISPATCHED");
    expect(retryJson.payout.status).toBe("PROCESSING");
    expect(retryJson.payout.asaasTransferId).toBe(`trf_retry_ok_${fx.uniq}`);
    expect(postTransfersCount).toBe(1);
    expect(isUuidV4(capturedTransferIdemKey)).toBe(true);
    expect(capturedTransferIdemKey).not.toBe(initialIdemKey);
  });

  it("Bloqueadores 4 e 6: Filtros de mensageria alinhados ao MessageLog e guard 401 presente em todos os fetch autenticado client-side", async () => {
    const infraCode = await fs.readFile(
      path.resolve(process.cwd(), "src/components/admin/admin-infra-manager.tsx"),
      "utf8"
    );
    expect(infraCode).toContain('<option value="EMAIL">');
    expect(infraCode).toContain('<option value="QUEUED">');
    expect(infraCode).toContain('<option value="DELIVERED">');
    expect(infraCode).not.toContain('value="EMAIL_RESEND"');
    expect(infraCode).not.toContain('<option value="SENT">');

    const guardedFiles = [
      "src/components/dashboard/event-expenses-manager.tsx",
      "src/components/finance/finance-dashboard.tsx",
      "src/components/finance/financial-onboarding-form.tsx",
      "src/components/finance/payout-request-dialog.tsx",
      "src/components/galleries/gallery-finals-panel.tsx",
      "src/components/galleries/gallery-workspace.tsx",
      "src/components/galleries/watermark-settings-panel.tsx",
      "src/components/settings/whatsapp-connection-panel.tsx",
      "src/components/admin/admin-finance-manager.tsx",
      "src/components/admin/admin-infra-manager.tsx",
      "src/components/admin/admin-overview-client.tsx",
      "src/components/admin/admin-plans-manager.tsx",
      "src/components/admin/admin-security-audit-client.tsx",
      "src/components/admin/admin-tenant-detail-client.tsx",
      "src/components/admin/admin-tenants-manager.tsx",
    ];

    for (const rel of guardedFiles) {
      const content = await fs.readFile(path.resolve(process.cwd(), rel), "utf8");
      expect(content, `${rel} deve usar fetchWithSessionGuard`).toContain(
        "fetchWithSessionGuard"
      );
    }
  });
});
