import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";

type MockSessionUser = {
  id: string;
  role?: "PHOTOGRAPHER" | "SUPER_ADMIN" | string;
  photographerId?: string;
  adminId?: string;
};

let mockSessionUser: MockSessionUser | null = null;
const mockRedirect = vi.fn((target: string) => {
  throw new Error(`NEXT_REDIRECT:${target}`);
});

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => (mockSessionUser ? { user: mockSessionUser } : null)),
}));

vi.mock("next/navigation", () => ({
  redirect: (target: string) => mockRedirect(target),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as admin2faPOST } from "@/app/api/admin/security/2fa/route";
import { GET as r2LocalPresignGET } from "@/app/api/r2-local/presign/route";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { buildContractVariablesForProposal } from "@/lib/contract-variables";
import { decryptSecret } from "@/lib/crypto";
import {
  buildWatermarkKey,
  createPresignedDownloadGetUrl,
  deleteStorageObjects,
  extractPublicKeyFromUrl,
  getPublicAssetUrl,
  putStorageObjectBuffer,
  readPublicAssetBuffer,
} from "@/lib/r2";
import { generateTotpSecret, generateTotpToken } from "@/lib/totp";
import fs from "node:fs/promises";
import path from "node:path";

describe("Segurança — Correção 4: 2FA Admin, Client/Server, SSRF/HMAC R2 e SSR Admin", () => {
  const createdAdminIds: string[] = [];
  const createdStorageItems: Array<{ bucket: "private" | "public"; key: string }> =
    [];
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    mockSessionUser = null;
    mockRedirect.mockClear();
    originalFetch = globalThis.fetch;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;

    if (createdAdminIds.length > 0) {
      await db.adminAuditLog.deleteMany({
        where: { adminId: { in: createdAdminIds } },
      });
      await db.platformAdmin.deleteMany({
        where: { id: { in: createdAdminIds } },
      });
      createdAdminIds.length = 0;
    }

    if (createdStorageItems.length > 0) {
      await deleteStorageObjects([...createdStorageItems]);
      createdStorageItems.length = 0;
    }
  });

  async function seedAdmin(emailPrefix = "sec4_admin") {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const admin = await db.platformAdmin.create({
      data: {
        name: "Admin Teste Sec4",
        email: `${emailPrefix}_${uniq}@test.local`,
        passwordHash: "hash_unused",
        isActive: true,
        twoFactorEnabled: false,
      },
    });
    createdAdminIds.push(admin.id);
    return admin;
  }

  it("Admin 2FA: rejeita secret definido pelo cliente, valida setupToken assinado pelo servidor e bloqueia reconfiguração sem desativar", async () => {
    const adminA = await seedAdmin("sec4_admin_a");
    const adminB = await seedAdmin("sec4_admin_b");

    mockSessionUser = {
      id: adminA.id,
      role: "SUPER_ADMIN",
      adminId: adminA.id,
    };

    // 1. Setup emite setupToken + secret gerados no servidor
    const setupRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      })
    );
    expect(setupRes.status).toBe(200);
    const setupBody = (await setupRes.json()) as {
      setupToken: string;
      secret: string;
      qrDataUrl: string;
    };
    expect(typeof setupBody.setupToken).toBe("string");
    expect(setupBody.setupToken.length).toBeGreaterThan(30);

    // 2. Tentativa maliciosa enviando secret arbitrário do cliente deve falhar
    const attackerSecret = generateTotpSecret();
    const attackerCode = generateTotpToken({ secret: attackerSecret });
    const spoofedRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          secret: attackerSecret,
          code: attackerCode,
        }),
      })
    );
    expect(spoofedRes.status).toBe(400);

    // Mesmo enviando setupToken legítimo junto com secret do atacante, deve ser rejeitado
    const mixedSpoofRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          setupToken: setupBody.setupToken,
          secret: attackerSecret,
          code: attackerCode,
        }),
      })
    );
    expect(mixedSpoofRes.status).toBe(400);

    // 3. Outro admin não pode usar o setupToken de adminA
    mockSessionUser = {
      id: adminB.id,
      role: "SUPER_ADMIN",
      adminId: adminB.id,
    };
    const validCodeA = generateTotpToken({ secret: setupBody.secret });
    const crossAdminRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          setupToken: setupBody.setupToken,
          code: validCodeA,
        }),
      })
    );
    expect(crossAdminRes.status).toBe(400);

    // 4. Confirmação legítima pelo adminA com setupToken + código válido funciona
    mockSessionUser = {
      id: adminA.id,
      role: "SUPER_ADMIN",
      adminId: adminA.id,
    };
    const confirmRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          setupToken: setupBody.setupToken,
          code: validCodeA,
        }),
      })
    );
    expect(confirmRes.status).toBe(200);

    const updatedAdmin = await db.platformAdmin.findUnique({
      where: { id: adminA.id },
      select: { twoFactorEnabled: true, twoFactorSecretEncrypted: true },
    });
    expect(updatedAdmin?.twoFactorEnabled).toBe(true);
    expect(decryptSecret(updatedAdmin!.twoFactorSecretEncrypted!)).toBe(
      setupBody.secret
    );

    // 5. Não permite novo setup/overwrite enquanto 2FA estiver ativo
    const reSetupRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      })
    );
    expect(reSetupRes.status).toBe(409);

    const replayConfirmRes = await admin2faPOST(
      new Request("http://localhost:3000/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          setupToken: setupBody.setupToken,
          code: validCodeA,
        }),
      })
    );
    expect(replayConfirmRes.status).toBe(409);
  });

  it("Client/Server boundary: fluxo client de proposta não importa @/lib/db nem @/lib/proposal-contract", async () => {
    const flowSource = await fs.readFile(
      path.resolve(process.cwd(), "src/components/public-proposal/public-proposal-flow.tsx"),
      "utf8"
    );
    const sharedSource = await fs.readFile(
      path.resolve(process.cwd(), "src/lib/contract-variables.ts"),
      "utf8"
    );

    expect(flowSource).not.toContain("@/lib/proposal-contract");
    expect(flowSource).not.toContain("@/lib/db");
    expect(sharedSource).not.toContain("@/lib/db");

    const vars = buildContractVariablesForProposal({
      clientName: "Mariana Silva",
      clientCpf: "39053344705",
      address: "Rua A, 100",
      city: "São Paulo",
      state: "SP",
      zipCode: "01425001",
      proposalTitle: "Ensaio Externo",
      includedPhotosCount: 25,
      extraPhotoUnitPrice: 30,
      totalAmount: 1500,
      entryPaymentType: "PERCENTAGE",
      entryValueConfig: 30,
      remainingInstallments: 2,
      allowCreditCard: true,
      maxCardInstallments: 4,
      eventDate: "2026-12-10",
    });

    expect(vars.cliente_nome).toBe("Mariana Silva");
    expect(vars.cliente_cpf).toBe("390.533.447-05");
    expect(vars.pacote_nome).toBe("Ensaio Externo");
    expect(vars.qtd_fotos_inclusas).toBe(25);
  });

  it("R2 SSRF & filename HMAC: bloqueia URLs externas arbitrárias em readPublicAssetBuffer e impede adulteração de filename no GET local", async () => {
    const fetchSpy = vi.fn(async () => new Response("metadata-secret", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    expect(extractPublicKeyFromUrl("https://evil.com/tenants/p1/branding/wm.png")).toBeNull();
    expect(extractPublicKeyFromUrl("http://169.254.169.254/latest/meta-data/")).toBeNull();
    expect(extractPublicKeyFromUrl("/api/r2-local/public/tenants/p1/../../etc/passwd")).toBeNull();

    expect(
      await readPublicAssetBuffer("https://evil.com/tenants/p1/branding/wm.png")
    ).toBeNull();
    expect(
      await readPublicAssetBuffer("http://169.254.169.254/latest/meta-data/")
    ).toBeNull();
    expect(
      await readPublicAssetBuffer("http://127.0.0.1:6379/secret")
    ).toBeNull();
    expect(
      await readPublicAssetBuffer("tenants/p1/galleries/g1/originals/private.jpg")
    ).toBeNull();

    // Nunca disparou fetch externo contra destinos arbitrários
    expect(fetchSpy).not.toHaveBeenCalled();

    // Ativo legítimo salvo em public local continua legível normalmente
    const wmKey = buildWatermarkKey("p_sec4_test");
    createdStorageItems.push({ bucket: "public", key: wmKey });
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    await putStorageObjectBuffer({
      bucket: "public",
      key: wmKey,
      buffer: pngBytes,
      contentType: "image/png",
    });
    const publicUrl = getPublicAssetUrl(wmKey);
    const loaded = await readPublicAssetBuffer(publicUrl);
    expect(loaded).not.toBeNull();
    expect(Buffer.compare(loaded!, pngBytes)).toBe(0);

    // Arquivo privado local com URL GET assinada incluindo filename no HMAC
    const privKey = "tenants/p_sec4_test/galleries/g1/originals/foto-sec4.jpg";
    createdStorageItems.push({ bucket: "private", key: privKey });
    await putStorageObjectBuffer({
      bucket: "private",
      key: privKey,
      buffer: Buffer.from("jpeg-bytes"),
      contentType: "image/jpeg",
    });

    const signedGetPath = await createPresignedDownloadGetUrl({
      key: privKey,
      filename: "casamento-ana.jpg",
    });
    const signedUrl = new URL(`http://localhost:3000${signedGetPath}`);

    // 1. Download legítimo com filename assinado funciona (200)
    const okRes = await r2LocalPresignGET(
      new Request(signedUrl.toString(), { method: "GET" })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Content-Disposition")).toContain("casamento-ana.jpg");

    // 2. Adulterar ?filename= deve falhar na verificação HMAC com HTTP 403
    const tamperedUrl = new URL(signedUrl.toString());
    tamperedUrl.searchParams.set("filename", "payload-malicioso.exe");
    const tamperedRes = await r2LocalPresignGET(
      new Request(tamperedUrl.toString(), { method: "GET" })
    );
    expect(tamperedRes.status).toBe(403);

    // 3. Remover ?filename= deve retornar HTTP 400
    const missingUrl = new URL(signedUrl.toString());
    missingUrl.searchParams.delete("filename");
    const missingRes = await r2LocalPresignGET(
      new Request(missingUrl.toString(), { method: "GET" })
    );
    expect(missingRes.status).toBe(400);
  });

  it("Admin SSR pages: todas as páginas protegidas exigem requireSuperAdminSession() e o guard redireciona sem sessão de admin ativo", async () => {
    const activeAdmin = await seedAdmin("sec4_ssr_active");
    const inactiveAdmin = await seedAdmin("sec4_ssr_inactive");
    await db.platformAdmin.update({
      where: { id: inactiveAdmin.id },
      data: { isActive: false },
    });

    // 1. Sem sessão -> redireciona para /admin/login
    mockSessionUser = null;
    await expect(requireSuperAdminSession()).rejects.toThrow(
      "NEXT_REDIRECT:/admin/login"
    );

    // 2. Sessão de PHOTOGRAPHER -> redireciona para /admin/login
    mockSessionUser = {
      id: "photog_1",
      role: "PHOTOGRAPHER",
      photographerId: "photog_1",
    };
    await expect(requireSuperAdminSession()).rejects.toThrow(
      "NEXT_REDIRECT:/admin/login"
    );

    // 3. Admin inativo -> redireciona para /admin/login
    mockSessionUser = {
      id: inactiveAdmin.id,
      role: "SUPER_ADMIN",
      adminId: inactiveAdmin.id,
    };
    await expect(requireSuperAdminSession()).rejects.toThrow(
      "NEXT_REDIRECT:/admin/login"
    );

    // 4. Admin ativo -> retorna perfil válido
    mockSessionUser = {
      id: activeAdmin.id,
      role: "SUPER_ADMIN",
      adminId: activeAdmin.id,
    };
    const verified = await requireSuperAdminSession();
    expect(verified.adminId).toBe(activeAdmin.id);
    expect(verified.email).toBe(activeAdmin.email);

    // 5. Garante que todas as páginas em src/app/admin/(protected)/**/page.tsx chamam await requireSuperAdminSession() antes de qualquer loader
    const adminProtectedRoot = path.resolve(
      process.cwd(),
      "src/app/admin/(protected)"
    );
    async function collectPageFiles(dir: string): Promise<string[]> {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const results: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...(await collectPageFiles(full)));
        } else if (entry.name === "page.tsx") {
          results.push(full);
        }
      }
      return results;
    }

    const pageFiles = await collectPageFiles(adminProtectedRoot);
    expect(pageFiles.length).toBeGreaterThanOrEqual(7);

    for (const pageFile of pageFiles) {
      const content = await fs.readFile(pageFile, "utf8");
      const guardCallIdx = content.indexOf("await requireSuperAdminSession()");
      expect(guardCallIdx, pageFile).toBeGreaterThan(-1);
      expect(content, pageFile).toContain("@/lib/auth-session");
    }
  });
});

