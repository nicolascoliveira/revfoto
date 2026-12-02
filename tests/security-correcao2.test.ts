import crypto from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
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

import { requirePhotographerApiSession } from "@/lib/auth-session";
import { GET as expensesGET, POST as expensesPOST } from "@/app/api/expenses/route";
import {
  DELETE as expenseIdDELETE,
  PATCH as expenseIdPATCH,
} from "@/app/api/expenses/[id]/route";
import { GET as payoutsGET, POST as payoutsPOST } from "@/app/api/finance/payouts/route";
import { GET as financeSummaryGET } from "@/app/api/finance/summary/route";
import { POST as finalsConfirmPOST } from "@/app/api/galleries/[id]/finals/confirm/route";
import { POST as finalsUploadUrlsPOST } from "@/app/api/galleries/[id]/finals/upload-urls/route";
import { POST as photosConfirmPOST } from "@/app/api/galleries/[id]/photos/confirm/route";
import { GET as photoDownloadGET } from "@/app/api/galleries/[id]/photos/[photoId]/download/route";
import { POST as uploadUrlsPOST } from "@/app/api/galleries/[id]/upload-urls/route";
import {
  PATCH as onboardingPATCH,
  POST as onboardingPOST,
} from "@/app/api/onboarding/asaas/route";
import {
  DELETE as watermarkDELETE,
  PATCH as watermarkPATCH,
  POST as watermarkPOST,
} from "@/app/api/photographer/watermark/route";
import {
  DELETE as whatsappDELETE,
  GET as whatsappGET,
  POST as whatsappPOST,
} from "@/app/api/settings/whatsapp/route";

describe("Segurança — Correção 2: Guard requirePhotographerApiSession em todas as 12 APIs do fotógrafo", () => {
  const createdPhotographerIds: string[] = [];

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

  async function seedPhotographer(accountStatus: "ACTIVE" | "SUSPENDED") {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const photographer = await db.photographer.create({
      data: {
        name: `Fotógrafo ${accountStatus}`,
        studioName: `Studio ${accountStatus}`,
        email: `sec2_${accountStatus.toLowerCase()}_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990099",
        accountStatus,
        suspendedReason:
          accountStatus === "SUSPENDED" ? "Suspenso na auditoria de segurança" : null,
        suspendedAt: accountStatus === "SUSPENDED" ? new Date() : null,
      },
    });
    createdPhotographerIds.push(photographer.id);
    return photographer;
  }

  const endpointInvocations: Array<{
    name: string;
    call: () => Promise<Response>;
  }> = [
    {
      name: "GET /api/expenses",
      call: () => expensesGET(),
    },
    {
      name: "POST /api/expenses",
      call: () =>
        expensesPOST(
          new Request("http://localhost:3000/api/expenses", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          })
        ),
    },
    {
      name: "PATCH /api/expenses/[id]",
      call: () =>
        expenseIdPATCH(
          new Request("http://localhost:3000/api/expenses/exp_1", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "exp_1" }) }
        ),
    },
    {
      name: "DELETE /api/expenses/[id]",
      call: () =>
        expenseIdDELETE(
          new Request("http://localhost:3000/api/expenses/exp_1", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "exp_1" }) }
        ),
    },
    {
      name: "GET /api/finance/payouts",
      call: () => payoutsGET(),
    },
    {
      name: "POST /api/finance/payouts",
      call: () =>
        payoutsPOST(
          new Request("http://localhost:3000/api/finance/payouts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          })
        ),
    },
    {
      name: "GET /api/finance/summary",
      call: () => financeSummaryGET(),
    },
    {
      name: "POST /api/galleries/[id]/finals/confirm",
      call: () =>
        finalsConfirmPOST(
          new Request("http://localhost:3000/api/galleries/gal_1/finals/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "gal_1" }) }
        ),
    },
    {
      name: "POST /api/galleries/[id]/finals/upload-urls",
      call: () =>
        finalsUploadUrlsPOST(
          new Request("http://localhost:3000/api/galleries/gal_1/finals/upload-urls", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "gal_1" }) }
        ),
    },
    {
      name: "POST /api/galleries/[id]/photos/confirm",
      call: () =>
        photosConfirmPOST(
          new Request("http://localhost:3000/api/galleries/gal_1/photos/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "gal_1" }) }
        ),
    },
    {
      name: "GET /api/galleries/[id]/photos/[photoId]/download",
      call: () =>
        photoDownloadGET(
          new Request("http://localhost:3000/api/galleries/gal_1/photos/ph_1/download"),
          { params: Promise.resolve({ id: "gal_1", photoId: "ph_1" }) }
        ),
    },
    {
      name: "POST /api/galleries/[id]/upload-urls",
      call: () =>
        uploadUrlsPOST(
          new Request("http://localhost:3000/api/galleries/gal_1/upload-urls", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "gal_1" }) }
        ),
    },
    {
      name: "POST /api/onboarding/asaas",
      call: () =>
        onboardingPOST(
          new Request("http://localhost:3000/api/onboarding/asaas", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          })
        ),
    },
    {
      name: "PATCH /api/onboarding/asaas",
      call: () =>
        onboardingPATCH(
          new Request("http://localhost:3000/api/onboarding/asaas", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          })
        ),
    },
    {
      name: "POST /api/photographer/watermark",
      call: () =>
        watermarkPOST(
          new Request("http://localhost:3000/api/photographer/watermark", {
            method: "POST",
          })
        ),
    },
    {
      name: "PATCH /api/photographer/watermark",
      call: () =>
        watermarkPATCH(
          new Request("http://localhost:3000/api/photographer/watermark", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          })
        ),
    },
    {
      name: "DELETE /api/photographer/watermark",
      call: () => watermarkDELETE(),
    },
    {
      name: "GET /api/settings/whatsapp",
      call: () => whatsappGET(),
    },
    {
      name: "POST /api/settings/whatsapp",
      call: () =>
        whatsappPOST(
          new Request("http://localhost:3000/api/settings/whatsapp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "connect" }),
          })
        ),
    },
    {
      name: "DELETE /api/settings/whatsapp",
      call: () => whatsappDELETE(),
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
    mockSessionUser = null;
  });

  afterEach(async () => {
    mockSessionUser = null;
    if (createdPhotographerIds.length > 0) {
      const ids = [...createdPhotographerIds];
      createdPhotographerIds.length = 0;
      await db.photographer.deleteMany({ where: { id: { in: ids } } });
    }
  });

  afterAll(async () => {
    await closeWebhookQueueHandles();
    await closeWhatsappQueueHandles();
  });

  it("requirePhotographerApiSession valida anônimo (401), role diferente/ausente (403), inexistente (401), SUSPENDED (403) e ACTIVE (ok=true)", async () => {
    const active = await seedPhotographer("ACTIVE");
    const suspended = await seedPhotographer("SUSPENDED");

    // 1. Anônimo
    mockSessionUser = null;
    const anonGuard = await requirePhotographerApiSession();
    expect(anonGuard.ok).toBe(false);
    if (!anonGuard.ok) expect(anonGuard.response.status).toBe(401);

    // 2. Role SUPER_ADMIN tentando acessar API de fotógrafo
    mockSessionUser = {
      id: "adm_1",
      role: "SUPER_ADMIN",
      adminId: "adm_1",
      photographerId: active.id,
    };
    const wrongRoleGuard = await requirePhotographerApiSession();
    expect(wrongRoleGuard.ok).toBe(false);
    if (!wrongRoleGuard.ok) expect(wrongRoleGuard.response.status).toBe(403);

    // 3. Role ausente no token
    mockSessionUser = {
      id: active.id,
      photographerId: active.id,
    };
    const missingRoleGuard = await requirePhotographerApiSession();
    expect(missingRoleGuard.ok).toBe(false);
    if (!missingRoleGuard.ok) expect(missingRoleGuard.response.status).toBe(403);

    // 4. Fotógrafo removido do banco
    mockSessionUser = {
      id: "ph_inexistente",
      role: "PHOTOGRAPHER",
      photographerId: "ph_inexistente",
    };
    const missingDbGuard = await requirePhotographerApiSession();
    expect(missingDbGuard.ok).toBe(false);
    if (!missingDbGuard.ok) expect(missingDbGuard.response.status).toBe(401);

    // 5. Fotógrafo SUSPENDED mesmo com JWT válido emitido antes da suspensão
    mockSessionUser = {
      id: suspended.id,
      role: "PHOTOGRAPHER",
      photographerId: suspended.id,
    };
    const suspendedGuard = await requirePhotographerApiSession();
    expect(suspendedGuard.ok).toBe(false);
    if (!suspendedGuard.ok) expect(suspendedGuard.response.status).toBe(403);

    // 6. Fotógrafo ACTIVE passa com sucesso
    mockSessionUser = {
      id: active.id,
      role: "PHOTOGRAPHER",
      photographerId: active.id,
    };
    const activeGuard = await requirePhotographerApiSession();
    expect(activeGuard.ok).toBe(true);
    if (activeGuard.ok) {
      expect(activeGuard.photographer.photographerId).toBe(active.id);
    }
  });

  it("Todas as 12 rotas (/api/*) retornam 401 para anônimo e 403 para role !== PHOTOGRAPHER ou conta SUSPENDED", async () => {
    const active = await seedPhotographer("ACTIVE");
    const suspended = await seedPhotographer("SUSPENDED");

    // 1. Anônimo -> 401 em todos os 20 handlers
    mockSessionUser = null;
    for (const endpoint of endpointInvocations) {
      const res = await endpoint.call();
      expect(res.status, `${endpoint.name} (anon)`).toBe(401);
    }

    // 2. Role SUPER_ADMIN (mesmo carregando photographerId) -> 403 em todos os 20 handlers
    mockSessionUser = {
      id: "adm_1",
      role: "SUPER_ADMIN",
      adminId: "adm_1",
      photographerId: active.id,
    };
    for (const endpoint of endpointInvocations) {
      const res = await endpoint.call();
      expect(res.status, `${endpoint.name} (role SUPER_ADMIN)`).toBe(403);
    }

    // 3. Conta SUSPENDED no banco -> 403 em todos os 20 handlers
    mockSessionUser = {
      id: suspended.id,
      role: "PHOTOGRAPHER",
      photographerId: suspended.id,
    };
    for (const endpoint of endpointInvocations) {
      const res = await endpoint.call();
      expect(res.status, `${endpoint.name} (SUSPENDED)`).toBe(403);
    }
  });

  it("Fotógrafo ACTIVE com role PHOTOGRAPHER acessa normalmente os endpoints de leitura do painel", async () => {
    const active = await seedPhotographer("ACTIVE");
    mockSessionUser = {
      id: active.id,
      role: "PHOTOGRAPHER",
      photographerId: active.id,
    };

    const [expRes, sumRes, payRes, waRes] = await Promise.all([
      expensesGET(),
      financeSummaryGET(),
      payoutsGET(),
      whatsappGET(),
    ]);

    expect(expRes.status).toBe(200);
    expect(sumRes.status).toBe(200);
    expect(payRes.status).toBe(200);
    expect(waRes.status).toBe(200);
  });
});

