import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  verifyAdminLoginCredentials,
  verifyPhotographerLoginCredentials,
} from "@/lib/auth-credentials";
import { POST as adminPrecheckPOST } from "@/app/api/admin/auth/precheck/route";
import { POST as authRegisterPOST } from "@/app/api/auth/register/route";
import { POST as verifyPinPOST } from "@/app/api/g/[galleryToken]/verify-pin/route";
import { extractClientAuditMetadata } from "@/lib/proposal-contract";
import { closeRateLimitRedis, resetRateLimitKeys } from "@/lib/rate-limit";
import { extractClientIp, extractRequestClientMeta } from "@/lib/request-meta";

describe("Segurança — Correção 5: Rate Limiting Redis, IP confiável e Seed sem senha literal", () => {
  const createdPhotographerIds: string[] = [];
  const createdAdminIds: string[] = [];
  const rateLimitKeysToClean = new Set<string>();
  const origTrustProxy = process.env.TRUST_PROXY;
  const origTrustedProxyIps = process.env.TRUSTED_PROXY_IPS;
  const origTrustCf = process.env.TRUST_CLOUDFLARE_HEADERS;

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

  beforeEach(() => {
    delete process.env.TRUST_PROXY;
    delete process.env.TRUSTED_PROXY_IPS;
    delete process.env.TRUST_CLOUDFLARE_HEADERS;
  });

  afterEach(async () => {
    if (origTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = origTrustProxy;

    if (origTrustedProxyIps === undefined) delete process.env.TRUSTED_PROXY_IPS;
    else process.env.TRUSTED_PROXY_IPS = origTrustedProxyIps;

    if (origTrustCf === undefined) delete process.env.TRUST_CLOUDFLARE_HEADERS;
    else process.env.TRUST_CLOUDFLARE_HEADERS = origTrustCf;

    if (rateLimitKeysToClean.size > 0) {
      await resetRateLimitKeys(Array.from(rateLimitKeysToClean));
      rateLimitKeysToClean.clear();
    }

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
      await db.photographer.deleteMany({
        where: { id: { in: createdPhotographerIds } },
      });
      createdPhotographerIds.length = 0;
    }
  });

  afterAll(async () => {
    await closeRateLimitRedis();
  });

  async function seedGalleryWithPin(pin: string) {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: "Fotógrafo Sec5",
        studioName: "Studio Sec5",
        email: `sec5_p_${uniq}@test.local`,
        passwordHash: await bcrypt.hash("SenhaForte!2026", 10),
        cpfCnpj: generateValidCpf(),
        phone: "5511999990055",
      },
    });
    createdPhotographerIds.push(photographer.id);

    const client = await db.client.create({
      data: {
        photographerId: photographer.id,
        name: "Cliente Sec5",
        email: `sec5_c_${uniq}@test.local`,
        phone: "5511999990066",
      },
    });

    const gallery = await db.gallery.create({
      data: {
        photographerId: photographer.id,
        clientId: client.id,
        title: `Galeria PIN ${uniq}`,
        accessPin: pin,
        includedPhotosLimit: 10,
        baseExtraPhotoPrice: "25.00",
      },
    });

    return { photographer, gallery };
  }

  it("verify-pin: bloqueia força bruta no PIN com HTTP 429 (por galeria+IP e global na galeria mesmo trocando IP)", async () => {
    const { gallery } = await seedGalleryWithPin("4829");
    const ipFixed = "198.51.100.55";
    rateLimitKeysToClean.add(`rl:verify-pin:gallery:${gallery.publicToken}:ip:${ipFixed}`);
    rateLimitKeysToClean.add(`rl:verify-pin:gallery:${gallery.publicToken}`);
    rateLimitKeysToClean.add(`rl:verify-pin:ip:${ipFixed}`);

    // 5 tentativas erradas do mesmo IP recebem 403
    for (let i = 0; i < 5; i++) {
      const res = await verifyPinPOST(
        new Request(`http://localhost:3000/api/g/${gallery.publicToken}/verify-pin`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-real-ip": ipFixed,
          },
          body: JSON.stringify({ pin: `000${i}` }),
        }),
        { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
      );
      expect(res.status).toBe(403);
    }

    // 6ª tentativa do mesmo IP é bloqueada com 429 + Retry-After
    const blockedRes = await verifyPinPOST(
      new Request(`http://localhost:3000/api/g/${gallery.publicToken}/verify-pin`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": ipFixed,
        },
        body: JSON.stringify({ pin: "4829" }),
      }),
      { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get("Retry-After"))).toBeGreaterThan(0);

    // Ataque distribuído trocando de IP a cada requisição também bate o teto global da galeria (20)
    for (let i = 1; i <= 25; i++) {
      const rotatingIp = `203.0.113.${i}`;
      rateLimitKeysToClean.add(
        `rl:verify-pin:gallery:${gallery.publicToken}:ip:${rotatingIp}`
      );
      rateLimitKeysToClean.add(`rl:verify-pin:ip:${rotatingIp}`);
    }

    let seenGlobal429 = false;
    for (let i = 1; i <= 20; i++) {
      const res = await verifyPinPOST(
        new Request(`http://localhost:3000/api/g/${gallery.publicToken}/verify-pin`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-real-ip": `203.0.113.${i}`,
          },
          body: JSON.stringify({ pin: "9999" }),
        }),
        { params: Promise.resolve({ galleryToken: gallery.publicToken }) }
      );
      if (res.status === 429) {
        seenGlobal429 = true;
        break;
      }
    }
    expect(seenGlobal429).toBe(true);
  });

  it("admin auth precheck & login NextAuth: aplicam rate limit via Redis por e-mail e por IP", async () => {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const adminEmail = `sec5_admin_${uniq}@test.local`;
    const adminPassword = `Adm!${crypto.randomBytes(8).toString("hex")}`;
    const admin = await db.platformAdmin.create({
      data: {
        name: "Admin Sec5",
        email: adminEmail,
        passwordHash: await bcrypt.hash(adminPassword, 10),
        isActive: true,
        twoFactorEnabled: false,
      },
    });
    createdAdminIds.push(admin.id);

    const ip = "198.51.100.77";
    rateLimitKeysToClean.add(`rl:admin-precheck:ip:${ip}`);
    rateLimitKeysToClean.add(`rl:admin-precheck:email:${adminEmail}`);
    rateLimitKeysToClean.add(`rl:auth:admin:ip:${ip}`);
    rateLimitKeysToClean.add(`rl:auth:admin:email:${adminEmail}`);
    rateLimitKeysToClean.add(`rl:auth:register:ip:${ip}`);

    // 1. Precheck bloqueia após exceder limite por e-mail (8) mesmo variando IPs
    let precheckBlocked = false;
    for (let i = 1; i <= 10; i++) {
      const rotIp = `198.51.100.${100 + i}`;
      rateLimitKeysToClean.add(`rl:admin-precheck:ip:${rotIp}`);
      const res = await adminPrecheckPOST(
        new Request("http://localhost:3000/api/admin/auth/precheck", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-real-ip": rotIp,
          },
          body: JSON.stringify({
            email: adminEmail,
            password: "SenhaErradaQualquer!",
          }),
        })
      );
      if (i <= 8) {
        expect(res.status).toBe(401);
      } else if (res.status === 429) {
        precheckBlocked = true;
        expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
      }
    }
    expect(precheckBlocked).toBe(true);

    // 2. Autenticação admin e fotógrafo (usadas pelo NextAuth) também impõem rate limit (too_many_attempts)
    const adminReq = new Request("http://localhost:3000/api/auth/callback/admin-credentials", {
      method: "POST",
      headers: { "x-real-ip": ip },
    });
    for (let i = 1; i <= 7; i++) {
      const authRes = await verifyAdminLoginCredentials(
        {
          email: adminEmail,
          password: "SenhaErradaQualquer!",
        },
        adminReq
      );
      expect(authRes.ok).toBe(false);
      if (!authRes.ok) {
        if (i <= 6) {
          expect(authRes.errorCode).toBe("invalid_credentials");
        } else {
          expect(authRes.errorCode).toBe("too_many_attempts");
        }
      }
    }

    const { photographer } = await seedGalleryWithPin("1234");
    rateLimitKeysToClean.add(`rl:auth:photographer:ip:${ip}`);
    rateLimitKeysToClean.add(`rl:auth:photographer:email:${photographer.email}`);
    const photogReq = new Request("http://localhost:3000/api/auth/callback/credentials", {
      method: "POST",
      headers: { "x-real-ip": ip },
    });
    for (let i = 1; i <= 9; i++) {
      const photogRes = await verifyPhotographerLoginCredentials(
        {
          email: photographer.email,
          password: "SenhaErradaQualquer!",
        },
        photogReq
      );
      expect(photogRes.ok).toBe(false);
      if (!photogRes.ok) {
        if (i <= 8) {
          expect(photogRes.errorCode).toBe("invalid_credentials");
        } else {
          expect(photogRes.errorCode).toBe("too_many_attempts");
        }
      }
    }

    // 3. Cadastro público /api/auth/register impõe rate limit por IP (5/hora -> 6º recebe 429)
    for (let i = 0; i < 6; i++) {
      const regRes = await authRegisterPOST(
        new Request("http://localhost:3000/api/auth/register", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-real-ip": ip,
          },
          body: JSON.stringify({}),
        })
      );
      if (i < 5) {
        expect(regRes.status).toBe(400);
      } else {
        expect(regRes.status).toBe(429);
      }
    }
  });

  it("request-meta & proposal-contract: evita spoofing à esquerda de X-Forwarded-For, valida IP e sanitiza User-Agent", () => {
    // Atacante tenta injetar IP falso no início do X-Forwarded-For; proxy real anexa o peer real no fim
    const reqSpoof = new Request("http://localhost:3000/api/test", {
      headers: {
        "x-forwarded-for": "9.9.9.9, 198.51.100.42",
        "user-agent": "Mozilla/5.0 " + "A".repeat(400),
      },
    });
    expect(extractClientIp(reqSpoof)).toBe("198.51.100.42");
    const meta = extractRequestClientMeta(reqSpoof);
    expect(meta.ipAddress).toBe("198.51.100.42");
    expect(meta.userAgent.length).toBeLessThanOrEqual(280);

    // Sanitização de caracteres de controle (\r\n) via objeto headers (Node/proxy record)
    const rawNodeHeaders = {
      headers: {
        "x-forwarded-for": "9.9.9.9, 198.51.100.42",
        "user-agent": "Mozilla/5.0\r\nX-Injected: evil",
      },
    };
    const metaSanitized = extractRequestClientMeta(rawNodeHeaders);
    expect(metaSanitized.ipAddress).toBe("198.51.100.42");
    expect(metaSanitized.userAgent).not.toContain("\r");
    expect(metaSanitized.userAgent).not.toContain("\n");

    const contractMeta = extractClientAuditMetadata(reqSpoof);
    expect(contractMeta.signerIp).toBe("198.51.100.42");
    expect(contractMeta.signerUserAgent.length).toBeLessThanOrEqual(500);

    // Ignora proxies internos confiáveis listados em TRUSTED_PROXY_IPS da direita para a esquerda
    process.env.TRUSTED_PROXY_IPS = "10.0.0.1, 172.17.0.2";
    const reqTrustedProxy = new Request("http://localhost:3000/api/test", {
      headers: {
        "x-forwarded-for": "8.8.8.8, 203.0.113.19, 10.0.0.1",
      },
    });
    expect(extractClientIp(reqTrustedProxy)).toBe("203.0.113.19");

    // Payload inválido em X-Forwarded-For é descartado e cai para fallback seguro
    const reqGarbage = new Request("http://localhost:3000/api/test", {
      headers: {
        "x-forwarded-for": "not-an-ip, <script>alert(1)</script>",
      },
    });
    expect(extractClientIp(reqGarbage)).toBe("127.0.0.1");

    // TRUST_PROXY=false ignora headers de encaminhamento completamente
    process.env.TRUST_PROXY = "false";
    expect(extractClientIp(reqSpoof)).toBe("127.0.0.1");
  });

  it("prisma/seed.ts: não contém senhas literais hardcoded e lê credenciais do ambiente", async () => {
    const seedContent = await fs.readFile(
      path.resolve(process.cwd(), "prisma/seed.ts"),
      "utf8"
    );
    expect(seedContent).not.toContain("Fotogem@2026");
    expect(seedContent).not.toContain("AdminFotogem@2026");
    expect(seedContent).toContain("SEED_DEMO_PHOTOGRAPHER_PASSWORD");
    expect(seedContent).toContain("SEED_SUPER_ADMIN_PASSWORD");
  });
});

