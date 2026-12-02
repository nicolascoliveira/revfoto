import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { withApiIdempotency } from "@/lib/idempotency";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import {
  normalizeDigits,
  registerSchema,
  toE164Brazil,
} from "@/lib/validators";

const REGISTER_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    const rateLimit = await enforceRateLimits([
      {
        key: `rl:auth:register:ip:${clientIp}`,
        limit: 5,
        windowMs: REGISTER_WINDOW_MS,
      },
    ]);

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error:
            "Muitas tentativas de cadastro a partir deste endereço. Tente novamente mais tarde.",
        },
        {
          status: 429,
          headers: buildRateLimitHeaders(rateLimit),
        }
      );
    }

    const body = await request.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      return NextResponse.json(
        {
          error: "Verifique os campos destacados antes de continuar.",
          fieldErrors,
        },
        { status: 400 }
      );
    }

    return withApiIdempotency(
      request,
      {
        scope: "POST:/api/auth/register",
        body: parsed.data,
      },
      async () => {
        const emailNormalized = parsed.data.email.toLowerCase();
        const cpfCnpjDigits = normalizeDigits(parsed.data.cpfCnpj);
        const phoneE164 = toE164Brazil(parsed.data.phone);
        const studioNameClean = parsed.data.studioName?.trim() || null;

        const [platformConfig, startPlan] = await Promise.all([
          db.platformConfig.findUnique({ where: { id: "global" } }),
          db.saasPlanConfig.findUnique({ where: { tier: "START" } }),
        ]);

        if (platformConfig?.maintenanceMode) {
          return NextResponse.json(
            {
              error:
                platformConfig.maintenanceMessage?.trim() ||
                "A plataforma está em manutenção programada. Novos cadastros retornam em breve.",
            },
            { status: 503 }
          );
        }

        if (platformConfig && !platformConfig.allowPublicSignups) {
          return NextResponse.json(
            { error: "Novos cadastros públicos estão temporariamente pausados." },
            { status: 403 }
          );
        }

        const existing = await db.photographer.findFirst({
          where: {
            OR: [{ email: emailNormalized }, { cpfCnpj: cpfCnpjDigits }],
          },
          select: {
            email: true,
            cpfCnpj: true,
          },
        });

        if (existing) {
          const fieldErrors: Record<string, string[]> = {};
          if (existing.email === emailNormalized) {
            fieldErrors.email = ["Este e-mail já está cadastrado."];
          }
          if (existing.cpfCnpj === cpfCnpjDigits) {
            fieldErrors.cpfCnpj = ["Este CPF ou CNPJ já possui uma conta."];
          }

          return NextResponse.json(
            {
              error: "Já existe uma conta cadastrada com estes dados.",
              fieldErrors,
            },
            { status: 409 }
          );
        }

        const defaultStorageGb =
          startPlan?.defaultStorageGb ??
          platformConfig?.defaultStartStorageGb ??
          30;
        const defaultFee =
          startPlan?.defaultPlatformFeePercent ??
          platformConfig?.defaultPlatformFeePercent ??
          "0.00";
        const passwordHash = await bcrypt.hash(parsed.data.password, 12);

        const photographer = await db.photographer.create({
          data: {
            name: parsed.data.name.trim(),
            studioName: studioNameClean,
            email: emailNormalized,
            passwordHash,
            cpfCnpj: cpfCnpjDigits,
            phone: phoneE164,
            storageLimitBytes:
              BigInt(defaultStorageGb) *
              BigInt(1024) *
              BigInt(1024) *
              BigInt(1024),
            platformFeePercent: defaultFee,
          },
          select: {
            id: true,
            name: true,
            studioName: true,
            email: true,
            planTier: true,
            createdAt: true,
          },
        });

        return NextResponse.json(
          {
            message: "Conta criada com sucesso.",
            photographer,
          },
          { status: 201 }
        );
      }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "E-mail ou CPF/CNPJ já cadastrado no sistema." },
        { status: 409 }
      );
    }

    console.error("Erro ao cadastrar fotógrafo:", error);
    return NextResponse.json(
      {
        error:
          "Não foi possível concluir o cadastro agora. Verifique sua conexão com o banco de dados.",
      },
      { status: 500 }
    );
  }
}
