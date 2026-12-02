import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const STALE_IN_PROGRESS_LOCK_MS = 60 * 1000; // 60 segundos
const IN_FLIGHT_WAIT_TIMEOUT_MS = 10 * 1000; // 10 segundos
const IN_FLIGHT_POLL_INTERVAL_MS = 40;

const VALID_IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CPF_OR_CNPJ_FORMATTED_REGEX =
  /(^\d{3}\.\d{3}\.\d{3}-\d{2}$)|(^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$)/;

export class IdempotencyValidationError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "IdempotencyValidationError";
    this.status = status;
  }
}

export function isUuidV4(value: string | null | undefined): boolean {
  if (!value) return false;
  return UUID_V4_REGEX.test(value.trim());
}

export function generateUuidV4(): string {
  return crypto.randomUUID();
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

/**
 * Gera chave de evento determinística e livre de PII quando o gateway não envia `id` de topo.
 */
export function buildNonPiiWebhookEventKey(params: {
  provider: string;
  externalEventId?: string | null;
  eventType: string;
  resourceId?: string | null;
  rawBody: string;
}): { eventKey: string; externalId: string } {
  const provider = params.provider.trim().toLowerCase();
  const explicitId = params.externalEventId?.trim();

  if (explicitId) {
    return {
      externalId: explicitId,
      eventKey: `${provider}:${explicitId}`,
    };
  }

  const digest = sha256Hex(
    `${provider}:${params.eventType}:${params.resourceId ?? ""}:${params.rawBody}`
  );
  const externalId = `hash_${digest}`;
  return {
    externalId,
    eventKey: `${provider}:${externalId}`,
  };
}

/**
 * Garante que chaves de idempotência não contenham PII (e-mail, CPF/CNPJ, telefone).
 */
export function assertNonPiiIdempotencyKey(rawKey: string): string {
  const key = rawKey.trim();

  if (!VALID_IDEMPOTENCY_KEY_REGEX.test(key)) {
    throw new IdempotencyValidationError(
      "Header Idempotency-Key inválido: utilize entre 8 e 128 caracteres alfanuméricos, UUID v4 ou separadores (._:-).",
      400
    );
  }

  if (key.includes("@")) {
    throw new IdempotencyValidationError(
      "Header Idempotency-Key não pode conter endereço de e-mail.",
      400
    );
  }

  if (CPF_OR_CNPJ_FORMATTED_REGEX.test(key)) {
    throw new IdempotencyValidationError(
      "Header Idempotency-Key não pode conter CPF ou CNPJ.",
      400
    );
  }

  // Rejeita sequências numéricas puras de 11 ou 14 dígitos (CPF/CNPJ/telefone)
  if (/^\d{10,14}$/.test(key)) {
    throw new IdempotencyValidationError(
      "Header Idempotency-Key não pode ser um número pessoal (CPF, CNPJ ou telefone); utilize UUID v4.",
      400
    );
  }

  return key;
}

function stableSortJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stableSortJson(item));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const entry = obj[key];
    if (entry !== undefined) {
      sorted[key] = stableSortJson(entry);
    }
  }
  return sorted;
}

export function stableJsonStringify(value: unknown): string {
  return JSON.stringify(stableSortJson(value)) ?? "null";
}

export function computeIdempotencyRequestHash(
  scope: string,
  body: unknown
): string {
  return sha256Hex(`${scope}:${stableJsonStringify(body ?? null)}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildReplayedResponse(params: {
  idempotencyKey: string;
  responseStatus: number;
  responseBody: string;
}): NextResponse {
  try {
    const parsed = JSON.parse(params.responseBody);
    return NextResponse.json(parsed, {
      status: params.responseStatus,
      headers: {
        "Idempotency-Key": params.idempotencyKey,
        "X-Idempotency-Replayed": "true",
      },
    });
  } catch {
    return new NextResponse(params.responseBody, {
      status: params.responseStatus,
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": params.idempotencyKey,
        "X-Idempotency-Replayed": "true",
      },
    });
  }
}

export interface ApiIdempotencyOptions {
  /**
   * Escopo opaco da operação (ex: "POST:/api/finance/payouts:tenant_<id>").
   * NUNCA inclua dados pessoais (e-mail, CPF, telefone) no escopo.
   */
  scope: string;
  /** Payload já parseado (ou string bruta) para detectar divergência de payload. */
  body: unknown;
  /** Exigir o header Idempotency-Key (default: false para manter compatibilidade). */
  required?: boolean;
  /** TTL da resposta armazenada em milissegundos (default: 24h). */
  ttlMs?: number;
}

/**
 * Executa handler garantindo idempotência por header HTTP `Idempotency-Key`:
 * - Devolve a mesma resposta cacheada em repetições sequenciais ou simultâneas;
 * - Rejeita payload divergente com HTTP 422;
 * - Trata concorrência simultânea aguardando o líder finalizar antes de devolver replay.
 */
export async function withApiIdempotency(
  request: Request,
  options: ApiIdempotencyOptions,
  handler: () => Promise<NextResponse>
): Promise<NextResponse> {
  const rawHeader = request.headers.get("idempotency-key");
  if (rawHeader === null) {
    if (options.required) {
      return NextResponse.json(
        { error: "Header Idempotency-Key é obrigatório para esta operação." },
        { status: 400 }
      );
    }
    return handler();
  }

  let idempotencyKey: string;
  try {
    idempotencyKey = assertNonPiiIdempotencyKey(rawHeader);
  } catch (err) {
    if (err instanceof IdempotencyValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const requestHash = computeIdempotencyRequestHash(options.scope, options.body);
  const ttlMs = options.ttlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS;
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const now = new Date();
    const staleThreshold = new Date(now.getTime() - STALE_IN_PROGRESS_LOCK_MS);

    // Limpa registros expirados ou travas órfãs antes de tentar reivindicar
    await db.apiIdempotencyRecord.deleteMany({
      where: {
        scope: options.scope,
        idempotencyKey,
        OR: [
          { expiresAt: { lt: now } },
          { status: "IN_PROGRESS", lockedAt: { lt: staleThreshold } },
        ],
      },
    });

    let claimedId: string | null = null;
    const candidateId = generateUuidV4();

    const created = await db.apiIdempotencyRecord.createMany({
      data: [
        {
          id: candidateId,
          scope: options.scope,
          idempotencyKey,
          requestHash,
          status: "IN_PROGRESS",
          lockedAt: now,
          expiresAt: new Date(now.getTime() + ttlMs),
        },
      ],
      skipDuplicates: true,
    });
    if (created.count === 1) {
      claimedId = candidateId;
    }

    if (claimedId) {
      try {
        const response = await handler();
        const status = response.status;

        // Erros 5xx liberam a chave para que o cliente possa tentar novamente
        if (status >= 500) {
          await db.apiIdempotencyRecord
            .delete({ where: { id: claimedId } })
            .catch(() => {});
          return response;
        }

        const clonedText = await response.clone().text();
        await db.apiIdempotencyRecord.update({
          where: { id: claimedId },
          data: {
            status: "COMPLETED",
            responseStatus: status,
            responseBody: clonedText,
          },
        });

        response.headers.set("Idempotency-Key", idempotencyKey);
        response.headers.set("X-Idempotency-Replayed", "false");
        return response;
      } catch (err) {
        await db.apiIdempotencyRecord
          .delete({ where: { id: claimedId } })
          .catch(() => {});
        throw err;
      }
    }

    // Já existe registro para (scope, idempotencyKey): aguarda se estiver IN_PROGRESS
    const deadline = Date.now() + IN_FLIGHT_WAIT_TIMEOUT_MS;
    let recordLost = false;

    while (Date.now() < deadline) {
      const existing = await db.apiIdempotencyRecord.findUnique({
        where: {
          scope_idempotencyKey: {
            scope: options.scope,
            idempotencyKey,
          },
        },
      });

      if (!existing) {
        recordLost = true;
        break;
      }

      if (existing.requestHash !== requestHash) {
        return NextResponse.json(
          {
            error:
              "Idempotency-Key já utilizada anteriormente com parâmetros diferentes.",
          },
          { status: 422 }
        );
      }

      if (
        existing.status === "COMPLETED" &&
        existing.responseStatus !== null &&
        existing.responseBody !== null
      ) {
        return buildReplayedResponse({
          idempotencyKey,
          responseStatus: existing.responseStatus,
          responseBody: existing.responseBody,
        });
      }

      await sleep(IN_FLIGHT_POLL_INTERVAL_MS);
    }

    if (recordLost) {
      continue;
    }

    return NextResponse.json(
      {
        error:
          "Uma requisição idêntica com esta Idempotency-Key ainda está em processamento. Aguarde instantes.",
      },
      {
        status: 409,
        headers: {
          "Retry-After": "1",
          "Idempotency-Key": idempotencyKey,
        },
      }
    );
  }

  return NextResponse.json(
    { error: "Não foi possível adquirir trava de idempotência. Tente novamente." },
    { status: 409, headers: { "Retry-After": "1" } }
  );
}

/**
 * Mutex distribuído via PostgreSQL (`ApiIdempotencyRecord`) por chave de recurso opaca
 * (ex: `lock:contract_entry:<contractId>`), garantindo serialização entre processos
 * sem manter transações PostgreSQL abertas durante chamadas HTTP externas ao gateway.
 */
export async function withDistributedResourceLock<T>(
  resourceKey: string,
  fn: () => Promise<T>,
  waitTimeoutMs = 15000
): Promise<T> {
  const scope = "__RESOURCE_LOCK__";
  const deadline = Date.now() + waitTimeoutMs;
  const staleThresholdMs = 30000;

  while (Date.now() < deadline) {
    const now = new Date();
    await db.apiIdempotencyRecord.deleteMany({
      where: {
        scope,
        idempotencyKey: resourceKey,
        OR: [
          { expiresAt: { lt: now } },
          { lockedAt: { lt: new Date(now.getTime() - staleThresholdMs) } },
        ],
      },
    });

    let acquiredId: string | null = null;
    const candidateLockId = generateUuidV4();
    const lock = await db.apiIdempotencyRecord.createMany({
      data: [
        {
          id: candidateLockId,
          scope,
          idempotencyKey: resourceKey,
          requestHash: sha256Hex(resourceKey),
          status: "IN_PROGRESS",
          lockedAt: now,
          expiresAt: new Date(now.getTime() + staleThresholdMs),
        },
      ],
      skipDuplicates: true,
    });
    if (lock.count === 1) {
      acquiredId = candidateLockId;
    }

    if (acquiredId) {
      try {
        return await fn();
      } finally {
        await db.apiIdempotencyRecord
          .delete({ where: { id: acquiredId } })
          .catch(() => {});
      }
    }

    await sleep(35);
  }

  throw new IdempotencyValidationError(
    "Operação concorrente para o mesmo recurso em andamento. Tente novamente em instantes.",
    409
  );
}
