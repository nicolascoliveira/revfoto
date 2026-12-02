import fs from "node:fs";
import path from "node:path";
import IORedis from "ioredis";
import { db } from "../src/lib/db";

type CheckStatus = "OK" | "WARN" | "MISSING";

interface EnvCheckItem {
  key: string;
  group: string;
  status: CheckStatus;
  detail: string;
  requiredForProd: boolean;
}

const PLACEHOLDER_PATTERNS = [
  /^seu-/i,
  /^sua-/i,
  /^chave-/i,
  /^token-secreto/i,
  /^token-webhook/i,
  /^segredo-/i,
  /^id-carteira/i,
  /^re_sua/i,
  /seudominio\.com\.br/i,
  /changeme/i,
];

function loadDotEnvIfNeeded(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function isPlaceholder(value: string): boolean {
  const clean = value.trim();
  if (!clean) return true;
  return PLACEHOLDER_PATTERNS.some((rx) => rx.test(clean));
}

function checkEnvVar(params: {
  key: string;
  group: string;
  requiredForProd: boolean;
  minLength?: number;
  mustBeHttpsInStrict?: boolean;
  strictProd: boolean;
  disallowValue?: RegExp;
  disallowHint?: string;
}): EnvCheckItem {
  const raw = process.env[params.key]?.trim() ?? "";
  if (!raw) {
    return {
      key: params.key,
      group: params.group,
      status: "MISSING",
      detail: "Não definida",
      requiredForProd: params.requiredForProd,
    };
  }

  if (isPlaceholder(raw)) {
    return {
      key: params.key,
      group: params.group,
      status: "WARN",
      detail: "Ainda com valor placeholder de exemplo",
      requiredForProd: params.requiredForProd,
    };
  }

  if (params.minLength && raw.length < params.minLength) {
    return {
      key: params.key,
      group: params.group,
      status: "WARN",
      detail: `Tamanho insuficiente (${raw.length} chars; recomendado >= ${params.minLength})`,
      requiredForProd: params.requiredForProd,
    };
  }

  if (params.disallowValue && params.disallowValue.test(raw)) {
    return {
      key: params.key,
      group: params.group,
      status: params.strictProd ? "WARN" : "OK",
      detail: params.disallowHint ?? "Valor em modo sandbox/local",
      requiredForProd: params.requiredForProd,
    };
  }

  if (params.mustBeHttpsInStrict && !raw.startsWith("https://")) {
    return {
      key: params.key,
      group: params.group,
      status: params.strictProd ? "WARN" : "OK",
      detail: `Atual: ${raw} (em produção usar https://)`,
      requiredForProd: params.requiredForProd,
    };
  }

  return {
    key: params.key,
    group: params.group,
    status: "OK",
    detail:
      params.key.includes("URL") ||
      params.key.includes("BUCKET") ||
      params.key === "EMAIL_FROM" ||
      params.key === "MERCADOPAGO_SANDBOX"
        ? params.key.includes("DATABASE")
          ? raw.replace(/:\/\/[^@]+@/, "://***:***@")
          : raw
        : `Configurada (${raw.length} chars)`,
    requiredForProd: params.requiredForProd,
  };
}

async function main() {
  loadDotEnvIfNeeded();
  const strictProd = process.argv.includes("--strict");

  const checks: EnvCheckItem[] = [
    checkEnvVar({ key: "DATABASE_URL", group: "Infra", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "REDIS_URL", group: "Infra", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "NEXTAUTH_SECRET", group: "Segurança", requiredForProd: true, minLength: 32, strictProd }),
    checkEnvVar({ key: "ENCRYPTION_KEY", group: "Segurança", requiredForProd: true, minLength: 32, strictProd }),
    checkEnvVar({ key: "CRON_SECRET", group: "Segurança", requiredForProd: true, minLength: 24, strictProd }),
    checkEnvVar({ key: "NEXTAUTH_URL", group: "App", requiredForProd: true, mustBeHttpsInStrict: true, strictProd }),

    checkEnvVar({ key: "R2_ACCOUNT_ID", group: "Cloudflare R2", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "R2_ACCESS_KEY_ID", group: "Cloudflare R2", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "R2_SECRET_ACCESS_KEY", group: "Cloudflare R2", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "R2_PRIVATE_BUCKET_NAME", group: "Cloudflare R2", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "R2_PUBLIC_BUCKET_NAME", group: "Cloudflare R2", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "R2_PUBLIC_CDN_URL", group: "Cloudflare R2", requiredForProd: true, mustBeHttpsInStrict: true, strictProd }),

    checkEnvVar({
      key: "ASAAS_API_URL",
      group: "Asaas",
      requiredForProd: true,
      disallowValue: /sandbox\.asaas\.com/i,
      disallowHint: "Apontando para Sandbox (https://sandbox.asaas.com/api/v3)",
      strictProd,
    }),
    checkEnvVar({ key: "ASAAS_MASTER_API_KEY", group: "Asaas", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "ASAAS_MASTER_WALLET_ID", group: "Asaas", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "ASAAS_WEBHOOK_SECRET", group: "Asaas", requiredForProd: true, minLength: 16, strictProd }),

    checkEnvVar({ key: "MERCADOPAGO_APP_ID", group: "Mercado Pago", requiredForProd: false, strictProd }),
    checkEnvVar({ key: "MERCADOPAGO_CLIENT_SECRET", group: "Mercado Pago", requiredForProd: false, strictProd }),
    checkEnvVar({ key: "MERCADOPAGO_REDIRECT_URI", group: "Mercado Pago", requiredForProd: false, mustBeHttpsInStrict: true, strictProd }),
    checkEnvVar({ key: "MERCADOPAGO_WEBHOOK_SECRET", group: "Mercado Pago", requiredForProd: false, strictProd }),
    checkEnvVar({ key: "MERCADOPAGO_OAUTH_STATE_SECRET", group: "Mercado Pago", requiredForProd: false, minLength: 24, strictProd }),

    checkEnvVar({ key: "EVOLUTION_API_URL", group: "Mensageria", requiredForProd: true, mustBeHttpsInStrict: true, strictProd }),
    checkEnvVar({ key: "EVOLUTION_GLOBAL_API_KEY", group: "Mensageria", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "EVOLUTION_WEBHOOK_SECRET", group: "Mensageria", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "RESEND_API_KEY", group: "Mensageria", requiredForProd: true, strictProd }),
    checkEnvVar({ key: "EMAIL_FROM", group: "Mensageria", requiredForProd: true, strictProd }),
  ];

  console.log("\n=== Fotogem SaaS — Auditoria de Variáveis & Infraestrutura ===");
  for (const item of checks) {
    const tag =
      item.status === "OK" ? "[OK]     " : item.status === "WARN" ? "[ALERTA] " : "[AUSENTE]";
    console.log(
      `${tag} ${item.group.padEnd(14)} | ${item.key.padEnd(31)} | ${item.detail}`
    );
  }

  // Connectivity checks: PostgreSQL + RLS + Redis
  let dbOk = false;
  let rlsTables = 0;
  let hasAppRole = false;
  try {
    await db.$queryRaw`SELECT 1`;
    const roleRows = await db.$queryRaw<Array<{ rolname: string }>>`
      SELECT rolname FROM pg_roles WHERE rolname = 'fotogem_app'
    `;
    hasAppRole = roleRows.length > 0;
    const rlsRows = await db.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true
    `;
    rlsTables = Number(rlsRows[0]?.cnt ?? 0);
    dbOk = true;
  } catch (err) {
    console.error("[ERRO] Falha ao conectar no PostgreSQL:", err);
  } finally {
    await db.$disconnect().catch(() => {});
  }

  let redisOk = false;
  const redis = new IORedis(
    (process.env.REDIS_URL || "redis://localhost:6379").trim(),
    { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 2500 }
  );
  try {
    const pong = await redis.ping();
    redisOk = pong === "PONG";
  } catch (err) {
    console.error("[ERRO] Falha ao conectar no Redis:", err);
  } finally {
    await redis.quit().catch(() => {});
  }

  console.log("\n--- Serviços ---");
  console.log(
    `PostgreSQL: ${dbOk ? "ONLINE" : "OFFLINE"} | Role RLS fotogem_app: ${
      hasAppRole ? "OK" : "AUSENTE"
    } | Tabelas com RLS: ${rlsTables}`
  );
  console.log(`Redis:      ${redisOk ? "ONLINE (PONG)" : "OFFLINE"}`);

  const blockingProd = checks.filter(
    (c) => c.requiredForProd && c.status !== "OK"
  );
  console.log(
    `\nResumo: ${checks.filter((c) => c.status === "OK").length}/${checks.length} variáveis prontas, ${blockingProd.length} pendência(s) obrigatória(s) para produção.\n`
  );

  if (!dbOk || !redisOk || !hasAppRole) {
    process.exit(1);
  }
  if (strictProd && blockingProd.length > 0) {
    process.exit(1);
  }
}

void main();
