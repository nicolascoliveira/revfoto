import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  db,
  withAdminDb,
  withPhotographerDb,
  withPublicClientDb,
  withServiceDb,
} from "@/lib/db";

describe("Segurança — Correção 6: PostgreSQL RLS, fotogem_app, Triggers de Colunas e Isolamento Transacional", () => {
  const createdPhotographerIds: string[] = [];
  const createdAdminIds: string[] = [];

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

  afterEach(async () => {
    if (createdPhotographerIds.length > 0) {
      await db.paymentTransaction.deleteMany({
        where: { photographerId: { in: createdPhotographerIds } },
      });
      await db.payoutRequest.deleteMany({
        where: { photographerId: { in: createdPhotographerIds } },
      });
      await db.contract.deleteMany({
        where: { photographerId: { in: createdPhotographerIds } },
      });
      await db.gallery.deleteMany({
        where: { photographerId: { in: createdPhotographerIds } },
      });
      await db.proposal.deleteMany({
        where: { photographerId: { in: createdPhotographerIds } },
      });
      await db.client.deleteMany({
        where: { photographerId: { in: createdPhotographerIds } },
      });
      await db.photographer.deleteMany({
        where: { id: { in: createdPhotographerIds } },
      });
      createdPhotographerIds.length = 0;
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
  });

  async function seedTwoTenantsAndAdmin() {
    const uniq = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    const photogA = await db.photographer.create({
      data: {
        name: "Fotógrafa A",
        studioName: "Studio A",
        email: `rls_a_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990001",
      },
    });
    createdPhotographerIds.push(photogA.id);

    const photogB = await db.photographer.create({
      data: {
        name: "Fotógrafa B",
        studioName: "Studio B",
        email: `rls_b_${uniq}@test.local`,
        passwordHash: "hash_unused",
        cpfCnpj: generateValidCpf(),
        phone: "5511999990002",
      },
    });
    createdPhotographerIds.push(photogB.id);

    const clientA = await db.client.create({
      data: {
        photographerId: photogA.id,
        name: "Cliente A",
        phone: "5511988880001",
      },
    });

    const clientB = await db.client.create({
      data: {
        photographerId: photogB.id,
        name: "Cliente B",
        phone: "5511988880002",
      },
    });

    const proposalA = await db.proposal.create({
      data: {
        photographerId: photogA.id,
        clientId: clientA.id,
        title: "Proposta A",
        validUntil: new Date(Date.now() + 86400000),
        totalAmount: "1500.00",
        includedPhotosCount: 20,
        extraPhotoUnitPrice: "25.00",
        calculatedEntryAmount: "500.00",
      },
    });

    const contractA = await db.contract.create({
      data: {
        proposalId: proposalA.id,
        photographerId: photogA.id,
        clientId: clientA.id,
        renderedContent: "Contrato A",
        contentHashSha256: crypto.createHash("sha256").update(`A_${uniq}`).digest("hex"),
        totalAmount: "1500.00",
      },
    });

    const galleryA = await db.gallery.create({
      data: {
        photographerId: photogA.id,
        clientId: clientA.id,
        contractId: contractA.id,
        title: "Galeria A",
        includedPhotosLimit: 20,
        baseExtraPhotoPrice: "25.00",
      },
    });

    const galleryB = await db.gallery.create({
      data: {
        photographerId: photogB.id,
        clientId: clientB.id,
        title: "Galeria B",
        includedPhotosLimit: 15,
        baseExtraPhotoPrice: "30.00",
      },
    });

    const orderA = await db.extraPhotoOrder.create({
      data: {
        galleryId: galleryA.id,
        extraPhotosCount: 2,
        unitPriceApplied: "25.00",
        totalAmount: "50.00",
        photoIdsJson: "[]",
      },
    });

    const paymentA = await db.paymentTransaction.create({
      data: {
        photographerId: photogA.id,
        contractId: contractA.id,
        origin: "CONTRACT_ENTRY",
        method: "PIX",
        grossAmount: "500.00",
        netPhotographerAmount: "487.50",
        dueDate: new Date(),
      },
    });

    const payoutA = await db.payoutRequest.create({
      data: {
        photographerId: photogA.id,
        amount: "100.00",
        destinationPixKey: "pix@a.test",
      },
    });

    const admin = await db.platformAdmin.create({
      data: {
        name: "Admin RLS",
        email: `rls_admin_${uniq}@test.local`,
        passwordHash: "hash_unused",
        isActive: true,
      },
    });
    createdAdminIds.push(admin.id);

    return {
      photogA,
      photogB,
      clientA,
      clientB,
      proposalA,
      contractA,
      galleryA,
      galleryB,
      orderA,
      paymentA,
      payoutA,
      admin,
    };
  }

  it("PostgreSQL: confirma role fotogem_app (NOSUPERUSER NOBYPASSRLS), FORCE RLS nas 20 tabelas e zero policies com true", async () => {
    const roles = await db.$queryRaw<
      Array<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean }>
    >`SELECT rolname, rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = 'fotogem_app'`;
    expect(roles).toHaveLength(1);
    expect(roles[0]).toEqual({
      rolname: "fotogem_app",
      rolsuper: false,
      rolbypassrls: false,
      rolcanlogin: true,
    });

    const tables = await db.$queryRaw<
      Array<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>
    >`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname`;
    expect(tables).toHaveLength(22);
    for (const tbl of tables) {
      expect(tbl.relrowsecurity, `${tbl.relname} ENABLE RLS`).toBe(true);
      expect(tbl.relforcerowsecurity, `${tbl.relname} FORCE RLS`).toBe(true);
    }

    const permissivePolicies = await db.$queryRaw<Array<{ policyname: string }>>`
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND (qual = 'true' OR with_check = 'true')`;
    expect(permissivePolicies).toHaveLength(0);
  });

  it("fotogem_app sem contexto falha fechado (0 linhas na leitura e erro 42501 na escrita)", async () => {
    await seedTwoTenantsAndAdmin();

    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE fotogem_app`;

      const [photogs, clients, galleries, admins] = await Promise.all([
        tx.photographer.findMany(),
        tx.client.findMany(),
        tx.gallery.findMany(),
        tx.platformAdmin.findMany(),
      ]);

      expect(photogs).toHaveLength(0);
      expect(clients).toHaveLength(0);
      expect(galleries).toHaveLength(0);
      expect(admins).toHaveLength(0);

      await expect(
        tx.client.create({
          data: {
            photographerId: "fake",
            name: "Invasor",
            phone: "5511900000000",
          },
        })
      ).rejects.toThrow(/row-level security policy/);
    });
  });

  it("withPhotographerDb: isola tenants, bloqueia alteração de colunas sensíveis/financeiras e não vaza contexto no pool", async () => {
    const seed = await seedTwoTenantsAndAdmin();

    // Leituras e atualização não-sensível permitida
    await withPhotographerDb(seed.photogA.id, async (tx) => {
      const visibleClients = await tx.client.findMany();
      expect(visibleClients.map((c) => c.id)).toEqual([seed.clientA.id]);

      const crossClient = await tx.client.findUnique({
        where: { id: seed.clientB.id },
      });
      expect(crossClient).toBeNull();

      const crossGallery = await tx.gallery.findUnique({
        where: { id: seed.galleryB.id },
      });
      expect(crossGallery).toBeNull();

      expect(await tx.platformAdmin.findMany()).toHaveLength(0);
      expect(await tx.adminAuditLog.findMany()).toHaveLength(0);

      const updatedOwn = await tx.photographer.update({
        where: { id: seed.photogA.id },
        data: { studioName: "Studio A Renomeado" },
        select: { studioName: true },
      });
      expect(updatedOwn.studioName).toBe("Studio A Renomeado");
    });

    // Cada bloqueio de coluna/RLS roda em sua própria transação para evitar 25P02
    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.photographer.update({
          where: { id: seed.photogA.id },
          data: { planTier: "STUDIO", storageLimitBytes: BigInt(999999999999) },
        })
      )
    ).rejects.toThrow(/RLS_COLUMN_GUARD:Photographer/);

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.photographer.update({
          where: { id: seed.photogA.id },
          data: { platformFeePercent: "0.00" },
        })
      )
    ).rejects.toThrow(/RLS_COLUMN_GUARD:Photographer/);

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.contract.update({
          where: { id: seed.contractA.id },
          data: { status: "ACTIVE", paidAmount: "1500.00" },
        })
      )
    ).rejects.toThrow(/RLS_COLUMN_GUARD:Contract/);

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.gallery.update({
          where: { id: seed.galleryA.id },
          data: { extraPhotosTotalAmount: "1.00" },
        })
      )
    ).rejects.toThrow(/RLS_COLUMN_GUARD:Gallery/);

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.paymentTransaction.update({
          where: { id: seed.paymentA.id },
          data: { status: "CONFIRMED" },
        })
      )
    ).rejects.toThrow();

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.payoutRequest.update({
          where: { id: seed.payoutA.id },
          data: { status: "DONE" },
        })
      )
    ).rejects.toThrow();

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.extraPhotoOrder.update({
          where: { id: seed.orderA.id },
          data: { status: "CONFIRMED" },
        })
      )
    ).rejects.toThrow();

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.client.create({
          data: {
            photographerId: seed.photogB.id,
            name: "Tentativa Cross Tenant",
            phone: "5511999999999",
          },
        })
      )
    ).rejects.toThrow(/row-level security policy/);

    // Transação subsequente para fotogB não herda contexto do fotogA
    await withPhotographerDb(seed.photogB.id, async (tx) => {
      const visibleClients = await tx.client.findMany();
      expect(visibleClients.map((c) => c.id)).toEqual([seed.clientB.id]);
      expect(
        await tx.gallery.findUnique({ where: { id: seed.galleryA.id } })
      ).toBeNull();
    });
  });

  it("withPublicClientDb, withAdminDb e withServiceDb aplicam exatamente os privilégios mínimos", async () => {
    const seed = await seedTwoTenantsAndAdmin();

    // Garante em serviço conexões sensíveis para ambos os tenants a fim de testar isolamento de GatewayConnection
    await withServiceDb(async (tx) => {
      await tx.gatewayConnection.createMany({
        data: [
          {
            photographerId: seed.photogA.id,
            provider: "MERCADOPAGO",
            isActive: true,
            status: "APPROVED",
            externalAccountId: "mp_seller_a",
            accessTokenEncrypted: "enc:v1:secret_a",
          },
          {
            photographerId: seed.photogB.id,
            provider: "MERCADOPAGO",
            isActive: true,
            status: "APPROVED",
            externalAccountId: "mp_seller_b",
            accessTokenEncrypted: "enc:v1:secret_b",
          },
        ],
      });
    });

    // Fotógrafo A vê somente sua própria GatewayConnection e não pode alterar nem criar credenciais fora de SERVICE
    await withPhotographerDb(seed.photogA.id, async (tx) => {
      const myConns = await tx.gatewayConnection.findMany();
      expect(myConns.map((c) => c.externalAccountId)).toEqual(["mp_seller_a"]);
    });

    await expect(
      withPhotographerDb(seed.photogA.id, (tx) =>
        tx.gatewayConnection.update({
          where: {
            photographerId_provider: {
              photographerId: seed.photogA.id,
              provider: "MERCADOPAGO",
            },
          },
          data: { accessTokenEncrypted: "tampered" },
        })
      )
    ).rejects.toThrow();

    // PUBLIC_CLIENT enxerga apenas a galeria correspondente ao publicToken (e zero linhas de GatewayConnection)
    await withPublicClientDb({ galleryToken: seed.galleryA.publicToken }, async (tx) => {
      const galleries = await tx.gallery.findMany();
      expect(galleries.map((g) => g.id)).toEqual([seed.galleryA.id]);
      expect(await tx.payoutRequest.findMany()).toHaveLength(0);
      expect(await tx.platformAdmin.findMany()).toHaveLength(0);
      expect(await tx.gatewayConnection.findMany()).toHaveLength(0);
    });

    await expect(
      withPublicClientDb({ galleryToken: seed.galleryA.publicToken }, (tx) =>
        tx.gallery.update({
          where: { id: seed.galleryA.id },
          data: { title: "Hackeada" },
        })
      )
    ).rejects.toThrow();

    // SUPER_ADMIN cria log imutável; UPDATE/DELETE em AdminAuditLog são bloqueados pela RLS
    const createdLog = await withAdminDb(seed.admin.id, (tx) =>
      tx.adminAuditLog.create({
        data: {
          adminId: seed.admin.id,
          adminEmail: seed.admin.email,
          action: "RLS_TEST_EVENT",
          targetType: "SYSTEM",
          summary: "Teste de imutabilidade",
        },
        select: { id: true },
      })
    );

    await expect(
      withAdminDb(seed.admin.id, (tx) =>
        tx.adminAuditLog.update({
          where: { id: createdLog.id },
          data: { summary: "Adulterado" },
        })
      )
    ).rejects.toThrow();

    await expect(
      withAdminDb(seed.admin.id, (tx) =>
        tx.adminAuditLog.delete({
          where: { id: createdLog.id },
        })
      )
    ).rejects.toThrow();

    // Contexto SERVICE pode atualizar status financeiro e plano legitimamente
    await withServiceDb(async (tx) => {
      const updatedPayment = await tx.paymentTransaction.update({
        where: { id: seed.paymentA.id },
        data: { status: "CONFIRMED", paidAt: new Date() },
        select: { status: true },
      });
      expect(updatedPayment.status).toBe("CONFIRMED");

      const updatedContract = await tx.contract.update({
        where: { id: seed.contractA.id },
        data: { status: "ACTIVE", paidAmount: "500.00" },
        select: { status: true, paidAmount: true },
      });
      expect(updatedContract.status).toBe("ACTIVE");
      expect(String(updatedContract.paidAmount)).toBe("500");

      const updatedPhotog = await tx.photographer.update({
        where: { id: seed.photogA.id },
        data: { planTier: "PRO", storageUsedBytes: BigInt(1024) },
        select: { planTier: true, storageUsedBytes: true },
      });
      expect(updatedPhotog.planTier).toBe("PRO");
      expect(updatedPhotog.storageUsedBytes).toBe(BigInt(1024));
    });
  });
});
