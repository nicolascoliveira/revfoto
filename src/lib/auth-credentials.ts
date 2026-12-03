import type { PlanTier } from "@prisma/client";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { enforceRateLimits } from "@/lib/rate-limit";
import { extractClientIp, type HeadersLike } from "@/lib/request-meta";
import { verifyAndConsumeTotpCode } from "@/lib/totp";
import { adminLoginSchema, loginSchema } from "@/lib/validators";

const AUTH_LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export type PhotographerAuthResult =
  | {
      ok: true;
      user: {
        id: string;
        role: "PHOTOGRAPHER";
        photographerId: string;
        name: string;
        email: string;
        studioName: string | null;
        planTier: PlanTier;
        twoFactorEnabled: boolean;
        sessionVersion: number;
      };
    }
  | {
      ok: false;
      errorCode:
        | "invalid_input"
        | "too_many_attempts"
        | "invalid_credentials"
        | "account_suspended"
        | "two_factor_required"
        | "invalid_two_factor";
    };

export type AdminAuthResult =
  | {
      ok: true;
      user: {
        id: string;
        role: "SUPER_ADMIN";
        adminId: string;
        name: string;
        email: string;
        twoFactorEnabled: boolean;
        sessionVersion: number;
      };
    }
  | {
      ok: false;
      errorCode:
        | "invalid_input"
        | "too_many_attempts"
        | "invalid_credentials"
        | "admin_inactive"
        | "two_factor_required"
        | "invalid_two_factor";
    };

export async function resolveAuthRequestIp(request?: {
  headers?: HeadersLike;
}): Promise<string> {
  if (request?.headers) {
    return extractClientIp(request);
  }
  try {
    const { headers } = await import("next/headers");
    const hdrs = await headers();
    return extractClientIp({ headers: hdrs });
  } catch {
    return "127.0.0.1";
  }
}

export async function verifyPhotographerLoginCredentials(
  rawCredentials: unknown,
  request?: { headers?: HeadersLike }
): Promise<PhotographerAuthResult> {
  const parsed = loginSchema.safeParse(rawCredentials);
  if (!parsed.success) {
    return { ok: false, errorCode: "invalid_input" };
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const clientIp = await resolveAuthRequestIp(request);
  const rateLimit = await enforceRateLimits([
    {
      key: `rl:auth:photographer:ip:${clientIp}`,
      limit: 15,
      windowMs: AUTH_LOGIN_WINDOW_MS,
    },
    {
      key: `rl:auth:photographer:email:${emailNormalized}`,
      limit: 8,
      windowMs: AUTH_LOGIN_WINDOW_MS,
    },
  ]);

  if (!rateLimit.allowed) {
    return { ok: false, errorCode: "too_many_attempts" };
  }

  const photographer = await db.photographer.findUnique({
    where: { email: emailNormalized },
    select: {
      id: true,
      name: true,
      studioName: true,
      email: true,
      passwordHash: true,
      planTier: true,
      accountStatus: true,
      twoFactorEnabled: true,
      twoFactorSecretEncrypted: true,
      sessionVersion: true,
    },
  });

  if (!photographer) {
    return { ok: false, errorCode: "invalid_credentials" };
  }

  const passwordMatches = await bcrypt.compare(
    parsed.data.password,
    photographer.passwordHash
  );
  if (!passwordMatches) {
    return { ok: false, errorCode: "invalid_credentials" };
  }

  if (photographer.accountStatus === "SUSPENDED") {
    return { ok: false, errorCode: "account_suspended" };
  }

  if (photographer.twoFactorEnabled) {
    const code = (parsed.data.totpCode ?? "").replace(/\D/g, "");
    if (!code) {
      return { ok: false, errorCode: "two_factor_required" };
    }
    if (!photographer.twoFactorSecretEncrypted) {
      return { ok: false, errorCode: "invalid_two_factor" };
    }
    let secret: string;
    try {
      secret = decryptSecret(photographer.twoFactorSecretEncrypted);
    } catch {
      return { ok: false, errorCode: "invalid_two_factor" };
    }
    const consumed = await verifyAndConsumeTotpCode({
      scope: `photographer:${photographer.id}`,
      secret,
      code,
    });
    if (!consumed) {
      return { ok: false, errorCode: "invalid_two_factor" };
    }
  }

  return {
    ok: true,
    user: {
      id: photographer.id,
      role: "PHOTOGRAPHER",
      photographerId: photographer.id,
      name: photographer.name,
      email: photographer.email,
      studioName: photographer.studioName,
      planTier: photographer.planTier,
      twoFactorEnabled: photographer.twoFactorEnabled,
      sessionVersion: photographer.sessionVersion,
    },
  };
}

export async function verifyAdminLoginCredentials(
  rawCredentials: unknown,
  request?: { headers?: HeadersLike }
): Promise<AdminAuthResult> {
  const parsed = adminLoginSchema.safeParse(rawCredentials);
  if (!parsed.success) {
    return { ok: false, errorCode: "invalid_input" };
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const clientIp = await resolveAuthRequestIp(request);
  const rateLimit = await enforceRateLimits([
    {
      key: `rl:auth:admin:ip:${clientIp}`,
      limit: 10,
      windowMs: AUTH_LOGIN_WINDOW_MS,
    },
    {
      key: `rl:auth:admin:email:${emailNormalized}`,
      limit: 6,
      windowMs: AUTH_LOGIN_WINDOW_MS,
    },
  ]);

  if (!rateLimit.allowed) {
    return { ok: false, errorCode: "too_many_attempts" };
  }

  const admin = await db.platformAdmin.findUnique({
    where: { email: emailNormalized },
    select: {
      id: true,
      name: true,
      email: true,
      passwordHash: true,
      isActive: true,
      twoFactorEnabled: true,
      twoFactorSecretEncrypted: true,
      sessionVersion: true,
    },
  });

  if (!admin) {
    return { ok: false, errorCode: "invalid_credentials" };
  }

  const passwordMatches = await bcrypt.compare(
    parsed.data.password,
    admin.passwordHash
  );
  if (!passwordMatches) {
    return { ok: false, errorCode: "invalid_credentials" };
  }

  if (!admin.isActive) {
    return { ok: false, errorCode: "admin_inactive" };
  }

  if (admin.twoFactorEnabled) {
    const code = (parsed.data.totpCode ?? "").replace(/\D/g, "");
    if (!code) {
      return { ok: false, errorCode: "two_factor_required" };
    }
    if (!admin.twoFactorSecretEncrypted) {
      return { ok: false, errorCode: "invalid_two_factor" };
    }
    let secret: string;
    try {
      secret = decryptSecret(admin.twoFactorSecretEncrypted);
    } catch {
      return { ok: false, errorCode: "invalid_two_factor" };
    }
    const consumed = await verifyAndConsumeTotpCode({
      scope: `admin:${admin.id}`,
      secret,
      code,
    });
    if (!consumed) {
      return { ok: false, errorCode: "invalid_two_factor" };
    }
  }

  await db.$transaction([
    db.platformAdmin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    }),
    db.adminAuditLog.create({
      data: {
        adminId: admin.id,
        adminEmail: admin.email,
        action: "ADMIN_LOGIN",
        targetType: "PLATFORM_ADMIN",
        targetId: admin.id,
        summary: `Acesso Super Admin autenticado (${admin.twoFactorEnabled ? "com 2FA TOTP" : "sem 2FA ativo"}).`,
        ipAddress: clientIp,
      },
    }),
  ]);

  return {
    ok: true,
    user: {
      id: admin.id,
      role: "SUPER_ADMIN",
      adminId: admin.id,
      name: admin.name,
      email: admin.email,
      twoFactorEnabled: admin.twoFactorEnabled,
      sessionVersion: admin.sessionVersion,
    },
  };
}
