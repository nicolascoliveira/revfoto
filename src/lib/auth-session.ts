import { cache } from "react";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import {
  isCurrentRequestOnAdminSubdomain,
} from "@/lib/admin-routing-server";
import { toAdminHref } from "@/lib/admin-routing";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import type {
  GatewayConnectionStatus,
  PaymentProvider,
  PlanTier,
} from "@prisma/client";

export interface PhotographerSessionProfile {
  photographerId: string;
  name: string;
  studioName: string | null;
  email: string;
  cpfCnpj: string;
  phone: string;
  logoUrl: string | null;
  watermarkImageUrl: string | null;
  watermarkOpacity: number;
  watermarkPatternMode: string;
  watermarkScale: number;
  planTier: PlanTier;
  storageLimitBytes: bigint;
  storageUsedBytes: bigint;
  activePaymentProvider: PaymentProvider | null;
  activeGatewayStatus: GatewayConnectionStatus | null;
  asaasOnboardingStatus: string;
  evolutionConnected: boolean;
  unreadNotificationsCount: number;
}

export interface SuperAdminSessionProfile {
  adminId: string;
  name: string;
  email: string;
  twoFactorEnabled: boolean;
  lastLoginAt: Date | null;
}

async function loadPhotographerProfile(photographerId: string): Promise<
  | { found: false }
  | {
      found: true;
      active: boolean;
      sessionVersion: number;
      profile: PhotographerSessionProfile;
    }
> {
  const photographer = await db.photographer.findUnique({
    where: { id: photographerId },
    select: {
      id: true,
      name: true,
      studioName: true,
      email: true,
      cpfCnpj: true,
      phone: true,
      logoUrl: true,
      watermarkImageUrl: true,
      watermarkOpacity: true,
      watermarkPatternMode: true,
      watermarkScale: true,
      planTier: true,
      storageLimitBytes: true,
      storageUsedBytes: true,
      activePaymentProvider: true,
      asaasOnboardingStatus: true,
      evolutionConnected: true,
      accountStatus: true,
      sessionVersion: true,
      gatewayConnections: {
        where: { isActive: true },
        select: { provider: true, status: true },
        take: 1,
      },
      _count: {
        select: {
          notifications: {
            where: { readAt: null },
          },
        },
      },
    },
  });

  if (!photographer) {
    return { found: false };
  }

  const activeConn = photographer.gatewayConnections[0] ?? null;

  return {
    found: true,
    active: photographer.accountStatus === "ACTIVE",
    sessionVersion: photographer.sessionVersion,
    profile: {
      photographerId: photographer.id,
      name: photographer.name,
      studioName: photographer.studioName,
      email: photographer.email,
      cpfCnpj: photographer.cpfCnpj,
      phone: photographer.phone,
      logoUrl: photographer.logoUrl,
      watermarkImageUrl: photographer.watermarkImageUrl,
      watermarkOpacity: photographer.watermarkOpacity,
      watermarkPatternMode: photographer.watermarkPatternMode,
      watermarkScale: photographer.watermarkScale,
      planTier: photographer.planTier,
      storageLimitBytes: photographer.storageLimitBytes,
      storageUsedBytes: photographer.storageUsedBytes,
      activePaymentProvider:
        activeConn?.provider ?? photographer.activePaymentProvider ?? null,
      activeGatewayStatus: activeConn?.status ?? null,
      asaasOnboardingStatus: photographer.asaasOnboardingStatus,
      evolutionConnected: photographer.evolutionConnected,
      unreadNotificationsCount: photographer._count.notifications,
    },
  };
}

type CachedPhotographerSessionResult =
  | { status: "unauthenticated" }
  | { status: "missing" }
  | { status: "expired" }
  | { status: "suspended" }
  | { status: "ok"; profile: PhotographerSessionProfile };

const getCachedPhotographerSessionCheck = cache(
  async (): Promise<CachedPhotographerSessionResult> => {
    const session = await auth();
    const role = session?.user?.role;
    const photographerId = session?.user?.photographerId;

    if (role !== "PHOTOGRAPHER" || !photographerId) {
      return { status: "unauthenticated" };
    }

    const loaded = await loadPhotographerProfile(photographerId);
    if (!loaded.found) {
      return { status: "missing" };
    }

    if (
      typeof session.user.sessionVersion === "number" &&
      session.user.sessionVersion !== loaded.sessionVersion
    ) {
      return { status: "expired" };
    }

    if (!loaded.active) {
      return { status: "suspended" };
    }

    return { status: "ok", profile: loaded.profile };
  }
);

/**
 * Garante sessão autenticada do fotógrafo e retorna o perfil isolado por tenant.
 * Deduplicado por requisição RSC via React.cache (compartilhado entre layout.tsx e page.tsx).
 * Todas as queries do painel devem utilizar `photographerId` retornado aqui.
 */
export async function requirePhotographerSession(): Promise<PhotographerSessionProfile> {
  const checked = await getCachedPhotographerSessionCheck();

  if (checked.status === "unauthenticated" || checked.status === "missing") {
    redirect("/login");
  }

  if (checked.status === "expired") {
    redirect("/login?expired=1");
  }

  if (checked.status === "suspended") {
    redirect("/login?suspended=1");
  }

  return checked.profile;
}

/**
 * Guard estrito para Route Handlers autenticados do fotógrafo (`/api/*`).
 * Valida `role === "PHOTOGRAPHER"` e confirma no banco que `accountStatus === "ACTIVE"`.
 */
export async function requirePhotographerApiSession(): Promise<
  | { ok: true; photographer: PhotographerSessionProfile }
  | { ok: false; response: NextResponse }
> {
  const session = await auth();
  if (!session?.user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Não autenticado." },
        { status: 401 }
      ),
    };
  }

  if (session.user.role !== "PHOTOGRAPHER" || !session.user.photographerId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Acesso restrito a contas de fotógrafo." },
        { status: 403 }
      ),
    };
  }

  const loaded = await loadPhotographerProfile(session.user.photographerId);
  if (!loaded.found) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sessão inválida: conta de estúdio não encontrada." },
        { status: 401 }
      ),
    };
  }

  if (
    typeof session.user.sessionVersion === "number" &&
    session.user.sessionVersion !== loaded.sessionVersion
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sessão revogada após alteração de segurança. Faça login novamente." },
        { status: 401 }
      ),
    };
  }

  if (!loaded.active) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Conta do estúdio suspensa ou inativa. Entre em contato com o suporte.",
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    photographer: loaded.profile,
  };
}

type CachedSuperAdminSessionResult =
  | { status: "unauthenticated" }
  | { status: "ok"; admin: SuperAdminSessionProfile };

const getCachedSuperAdminSessionCheck = cache(
  async (): Promise<CachedSuperAdminSessionResult> => {
    const session = await auth();
    const role = session?.user?.role;
    const adminId = session?.user?.adminId;

    if (role !== "SUPER_ADMIN" || !adminId) {
      return { status: "unauthenticated" };
    }

    const admin = await db.platformAdmin.findUnique({
      where: { id: adminId },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        twoFactorEnabled: true,
        sessionVersion: true,
        lastLoginAt: true,
      },
    });

    if (!admin || !admin.isActive) {
      return { status: "unauthenticated" };
    }

    if (
      typeof session.user.sessionVersion === "number" &&
      session.user.sessionVersion !== admin.sessionVersion
    ) {
      return { status: "unauthenticated" };
    }

    return {
      status: "ok",
      admin: {
        adminId: admin.id,
        name: admin.name,
        email: admin.email,
        twoFactorEnabled: admin.twoFactorEnabled,
        lastLoginAt: admin.lastLoginAt,
      },
    };
  }
);

/**
 * Garante sessão autenticada de Super Admin para páginas e Server Actions em `/admin`.
 * Deduplicado por requisição RSC via React.cache.
 */
export async function requireSuperAdminSession(): Promise<SuperAdminSessionProfile> {
  const checked = await getCachedSuperAdminSessionCheck();
  if (checked.status !== "ok") {
    const useSubdomain = await isCurrentRequestOnAdminSubdomain();
    redirect(toAdminHref("/login", useSubdomain));
  }
  return checked.admin;
}

/**
 * Guard estrito para Route Handlers `/api/admin/*`.
 * Retorna 401 quando anônimo ou 403 se outro perfil tentar acessar rotas administrativas.
 */
export async function requireAdminApiSession(): Promise<
  | { ok: true; admin: SuperAdminSessionProfile }
  | { ok: false; response: NextResponse }
> {
  const session = await auth();
  if (!session?.user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Autenticação administrativa necessária." },
        { status: 401 }
      ),
    };
  }

  if (session.user.role !== "SUPER_ADMIN" || !session.user.adminId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Acesso restrito ao Super Admin da plataforma." },
        { status: 403 }
      ),
    };
  }

  const admin = await db.platformAdmin.findUnique({
    where: { id: session.user.adminId },
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
      twoFactorEnabled: true,
      sessionVersion: true,
      lastLoginAt: true,
    },
  });

  if (!admin || !admin.isActive) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Conta administrativa inativa ou inexistente." },
        { status: 403 }
      ),
    };
  }

  if (
    typeof session.user.sessionVersion === "number" &&
    session.user.sessionVersion !== admin.sessionVersion
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sessão administrativa revogada. Faça login novamente." },
        { status: 401 }
      ),
    };
  }

  return {
    ok: true,
    admin: {
      adminId: admin.id,
      name: admin.name,
      email: admin.email,
      twoFactorEnabled: admin.twoFactorEnabled,
      lastLoginAt: admin.lastLoginAt,
    },
  };
}
