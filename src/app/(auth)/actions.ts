"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { signIn, signOut } from "@/auth";
import {
  sanitizeAdminCallbackUrl,
  toAdminHref,
} from "@/lib/admin-routing";
import { isCurrentRequestOnAdminSubdomain } from "@/lib/admin-routing-server";
import { isGoogleOAuthConfigured } from "@/lib/auth-credentials";
import { db } from "@/lib/db";
import { enforceRateLimits } from "@/lib/rate-limit";
import { extractClientIpFromHeaders } from "@/lib/request-meta";
import {
  adminLoginSchema,
  loginSchema,
  normalizeDigits,
  registerSchema,
  toE164Brazil,
} from "@/lib/validators";

const REGISTER_WINDOW_MS = 60 * 60 * 1000;

const BYTES_PER_GB = BigInt(1024) * BigInt(1024) * BigInt(1024);

export interface AuthActionState {
  error?: string;
  requiresTwoFactor?: boolean;
  fieldErrors?: Record<string, string[]>;
}

function extractAuthErrorCode(error: AuthError): string | undefined {
  if ("code" in error && typeof error.code === "string") {
    return error.code;
  }
  return undefined;
}

export async function loginGoogleAction(
  callbackUrl?: string
): Promise<AuthActionState> {
  if (!isGoogleOAuthConfigured()) {
    return {
      error: "Login com Google não está configurado neste ambiente.",
    };
  }

  const targetRedirect =
    callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
      ? callbackUrl
      : "/dashboard";

  await signIn("google", { redirectTo: targetRedirect });
  return {};
}

export async function loginPhotographerAction(
  payload: {
    email: string;
    password: string;
    totpCode?: string;
    callbackUrl?: string;
  }
): Promise<AuthActionState> {
  const parsed = loginSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      error: "Revise os campos informados.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const targetRedirect =
    payload.callbackUrl &&
    payload.callbackUrl.startsWith("/") &&
    !payload.callbackUrl.startsWith("//") &&
    !payload.callbackUrl.includes("\\")
      ? payload.callbackUrl
      : "/dashboard";

  try {
    await signIn("credentials", {
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
      totpCode: parsed.data.totpCode ?? "",
      redirectTo: targetRedirect,
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      const code = extractAuthErrorCode(error);
      if (code === "two_factor_required") {
        return {
          requiresTwoFactor: true,
          error:
            "Esta conta possui 2FA ativo. Informe o código de 6 dígitos do seu autenticador.",
        };
      }
      if (code === "invalid_two_factor") {
        return {
          requiresTwoFactor: true,
          error:
            "Código 2FA inválido, expirado ou já utilizado. Informe um novo código.",
        };
      }
      if (code === "account_suspended") {
        return {
          error:
            "Este estúdio está temporariamente suspenso pela administração da plataforma.",
        };
      }
      if (code === "too_many_attempts") {
        return {
          error:
            "Muitas tentativas de login detectadas. Aguarde alguns minutos antes de tentar novamente.",
        };
      }
      if (error.type === "CredentialsSignin") {
        return {
          error: "E-mail ou senha incorretos. Confira seus dados e tente novamente.",
        };
      }
      return {
        error: "Falha ao autenticar sua conta. Tente novamente em instantes.",
      };
    }
    throw error;
  }
}

export async function registerPhotographerAction(payload: {
  name: string;
  studioName?: string;
  email: string;
  cpfCnpj: string;
  phone: string;
  password: string;
  confirmPassword: string;
}): Promise<AuthActionState> {
  let clientIp = "127.0.0.1";
  try {
    const reqHeaders = await headers();
    clientIp = extractClientIpFromHeaders(reqHeaders);
  } catch {
    // Em testes unitários fora do contexto HTTP do Next.js
  }

  const rateLimit = await enforceRateLimits([
    {
      key: `rl:auth:register:ip:${clientIp}`,
      limit: 5,
      windowMs: REGISTER_WINDOW_MS,
    },
  ]);

  if (!rateLimit.allowed) {
    return {
      error:
        "Muitas tentativas de cadastro a partir deste endereço. Tente novamente mais tarde.",
    };
  }

  const parsed = registerSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      error: "Confira os campos obrigatórios antes de criar sua conta.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const cpfCnpjDigits = normalizeDigits(parsed.data.cpfCnpj);
  const phoneE164 = toE164Brazil(parsed.data.phone);
  const studioNameClean = parsed.data.studioName?.trim() || null;

  try {
    const [platformConfig, startPlan] = await Promise.all([
      db.platformConfig.findUnique({ where: { id: "global" } }),
      db.saasPlanConfig.findUnique({ where: { tier: "START" } }),
    ]);

    if (platformConfig?.maintenanceMode) {
      return {
        error:
          platformConfig.maintenanceMessage?.trim() ||
          "A plataforma está em janela programada de manutenção. Novos cadastros retornam em breve.",
      };
    }

    if (platformConfig && !platformConfig.allowPublicSignups) {
      return {
        error:
          "Novos cadastros públicos estão temporariamente pausados pela administração.",
      };
    }

    const existing = await db.photographer.findFirst({
      where: {
        OR: [{ email: emailNormalized }, { cpfCnpj: cpfCnpjDigits }],
      },
      select: { email: true, cpfCnpj: true },
    });

    if (existing) {
      const fieldErrors: Record<string, string[]> = {};
      if (existing.email === emailNormalized) {
        fieldErrors.email = ["Este e-mail já está em uso."];
      }
      if (existing.cpfCnpj === cpfCnpjDigits) {
        fieldErrors.cpfCnpj = ["Este CPF ou CNPJ já possui uma conta."];
      }
      return {
        error: "Já existe um estúdio cadastrado com estes dados.",
        fieldErrors,
      };
    }

    const defaultStorageGb =
      startPlan?.defaultStorageGb ?? platformConfig?.defaultStartStorageGb ?? 30;
    const defaultFee =
      startPlan?.defaultPlatformFeePercent ??
      platformConfig?.defaultPlatformFeePercent ??
      "0.00";
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);

    await db.photographer.create({
      data: {
        name: parsed.data.name.trim(),
        studioName: studioNameClean,
        email: emailNormalized,
        passwordHash,
        cpfCnpj: cpfCnpjDigits,
        phone: phoneE164,
        storageLimitBytes: BigInt(defaultStorageGb) * BYTES_PER_GB,
        platformFeePercent: defaultFee,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        error: "E-mail ou CPF/CNPJ já cadastrado no sistema.",
      };
    }
    console.error("Erro no cadastro do fotógrafo:", error);
    return {
      error:
        "Não foi possível conectar ao banco de dados para concluir o cadastro.",
    };
  }

  try {
    await signIn("credentials", {
      email: emailNormalized,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        error:
          "Conta criada! Faça login com seu e-mail e senha para entrar no painel.",
      };
    }
    throw error;
  }
}

export async function logoutPhotographerAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}

export async function loginSuperAdminAction(payload: {
  email: string;
  password: string;
  totpCode?: string;
  callbackUrl?: string;
}): Promise<AuthActionState> {
  const parsed = adminLoginSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      error: "Revise os campos administrativos informados.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const useSubdomain = await isCurrentRequestOnAdminSubdomain();
  const targetRedirect = sanitizeAdminCallbackUrl(
    payload.callbackUrl,
    useSubdomain
  );

  try {
    await signIn("admin-credentials", {
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
      totpCode: parsed.data.totpCode ?? "",
      redirect: false,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      const code = extractAuthErrorCode(error);
      if (code === "two_factor_required") {
        return {
          requiresTwoFactor: true,
          error: "Esta conta exige autenticação em duas etapas. Informe o código de 6 dígitos.",
        };
      }
      if (code === "invalid_two_factor") {
        return {
          requiresTwoFactor: true,
          error: "Código 2FA inválido ou expirado. Confira seu aplicativo autenticador.",
        };
      }
      if (code === "admin_inactive") {
        return {
          error: "Esta conta de Super Admin foi desativada.",
        };
      }
      if (code === "too_many_attempts") {
        return {
          error:
            "Muitas tentativas de login administrativo detectadas. Aguarde alguns minutos e tente novamente.",
        };
      }
      if (error.type === "CredentialsSignin") {
        return {
          error: "Credenciais de Super Admin inválidas.",
        };
      }
      return {
        error: "Falha ao autenticar no centro de comando administrativo.",
      };
    }
    throw error;
  }

  redirect(targetRedirect);
}

export async function logoutAdminAction(): Promise<void> {
  const useSubdomain = await isCurrentRequestOnAdminSubdomain();
  await signOut({ redirect: false });
  redirect(toAdminHref("/login", useSubdomain));
}

