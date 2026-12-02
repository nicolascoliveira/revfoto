import { PrismaClient, type Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ["error", "warn"]
        : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}

export const APP_RLS_ROLE = "fotogem_app";

export type DbRlsContext =
  | { role: "PHOTOGRAPHER"; photographerId: string }
  | { role: "SUPER_ADMIN"; adminId: string }
  | { role: "PUBLIC_CLIENT"; galleryToken?: string; proposalToken?: string }
  | { role: "SERVICE" };

export interface RlsTransactionOptions {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

function resolveRlsSettings(ctx: DbRlsContext): {
  actorRole: DbRlsContext["role"];
  photographerId: string;
  adminId: string;
  galleryToken: string;
  proposalToken: string;
} {
  if (ctx.role === "PHOTOGRAPHER") {
    const photographerId = ctx.photographerId.trim();
    if (!photographerId) {
      throw new Error("Contexto RLS PHOTOGRAPHER exige photographerId válido.");
    }
    return {
      actorRole: "PHOTOGRAPHER",
      photographerId,
      adminId: "",
      galleryToken: "",
      proposalToken: "",
    };
  }

  if (ctx.role === "SUPER_ADMIN") {
    const adminId = ctx.adminId.trim();
    if (!adminId) {
      throw new Error("Contexto RLS SUPER_ADMIN exige adminId válido.");
    }
    return {
      actorRole: "SUPER_ADMIN",
      photographerId: "",
      adminId,
      galleryToken: "",
      proposalToken: "",
    };
  }

  if (ctx.role === "PUBLIC_CLIENT") {
    const galleryToken = ctx.galleryToken?.trim() ?? "";
    const proposalToken = ctx.proposalToken?.trim() ?? "";
    if (!galleryToken && !proposalToken) {
      throw new Error(
        "Contexto RLS PUBLIC_CLIENT exige galleryToken ou proposalToken válido."
      );
    }
    return {
      actorRole: "PUBLIC_CLIENT",
      photographerId: "",
      adminId: "",
      galleryToken,
      proposalToken,
    };
  }

  return {
    actorRole: "SERVICE",
    photographerId: "",
    adminId: "",
    galleryToken: "",
    proposalToken: "",
  };
}

/**
 * Executa uma transação aplicando `SET LOCAL ROLE fotogem_app` e as variáveis GUCs
 * locais da transação (`is_local = true`), garantindo isolamento multi-tenant via
 * PostgreSQL RLS sem vazamento de contexto no pool de conexões.
 */
export async function runWithRlsContext<T>(
  ctx: DbRlsContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: RlsTransactionOptions
): Promise<T> {
  const settings = resolveRlsSettings(ctx);

  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE fotogem_app`;
    await tx.$executeRaw`SELECT
      set_config('app.actor_role', ${settings.actorRole}, true),
      set_config('app.current_photographer_id', ${settings.photographerId}, true),
      set_config('app.current_admin_id', ${settings.adminId}, true),
      set_config('app.public_gallery_token', ${settings.galleryToken}, true),
      set_config('app.public_proposal_token', ${settings.proposalToken}, true)`;
    return fn(tx);
  }, options);
}

export function withPhotographerDb<T>(
  photographerId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: RlsTransactionOptions
): Promise<T> {
  return runWithRlsContext({ role: "PHOTOGRAPHER", photographerId }, fn, options);
}

export function withAdminDb<T>(
  adminId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: RlsTransactionOptions
): Promise<T> {
  return runWithRlsContext({ role: "SUPER_ADMIN", adminId }, fn, options);
}

export function withPublicClientDb<T>(
  tokens: { galleryToken?: string; proposalToken?: string },
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: RlsTransactionOptions
): Promise<T> {
  return runWithRlsContext(
    { role: "PUBLIC_CLIENT", ...tokens },
    fn,
    options
  );
}

export function withServiceDb<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: RlsTransactionOptions
): Promise<T> {
  return runWithRlsContext({ role: "SERVICE" }, fn, options);
}
