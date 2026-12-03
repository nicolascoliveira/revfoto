import IORedis from "ioredis";

export interface RateLimitRule {
  key: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  current: number;
  retryAfterSeconds: number;
  backend: "redis" | "memory";
}

interface MemoryBucket {
  count: number;
  expiresAtMs: number;
}

const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

const memoryFallbackBuckets = new Map<string, MemoryBucket>();

const globalForRateLimit = globalThis as unknown as {
  __fotogemRateLimitRedis?: IORedis;
};

const MAX_MEMORY_FALLBACK_ENTRIES = 10_000;

function getRateLimitRedisClient(): IORedis | null {
  const existing = globalForRateLimit.__fotogemRateLimitRedis;
  if (existing) {
    if (existing.status !== "end" && existing.status !== "close") {
      return existing;
    }
    globalForRateLimit.__fotogemRateLimitRedis = undefined;
  }

  const redisUrl = (process.env.REDIS_URL || "redis://localhost:6379").trim();
  if (!redisUrl) return null;

  const client = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    lazyConnect: true,
    connectTimeout: 2000,
    retryStrategy(times) {
      if (times > 3) return null;
      return Math.min(times * 250, 1000);
    },
  });

  client.on("error", () => {
    // Fallback em memória assume automaticamente caso Redis esteja indisponível
  });

  globalForRateLimit.__fotogemRateLimitRedis = client;
  return client;
}

function consumeInMemoryRateLimit(rule: RateLimitRule): RateLimitResult {
  const now = Date.now();
  const existing = memoryFallbackBuckets.get(rule.key);

  if (!existing || now >= existing.expiresAtMs) {
    if (!existing && memoryFallbackBuckets.size >= MAX_MEMORY_FALLBACK_ENTRIES) {
      for (const [k, v] of memoryFallbackBuckets.entries()) {
        if (now >= v.expiresAtMs) {
          memoryFallbackBuckets.delete(k);
        }
      }
      if (memoryFallbackBuckets.size >= MAX_MEMORY_FALLBACK_ENTRIES) {
        const oldestKey = memoryFallbackBuckets.keys().next().value;
        if (oldestKey !== undefined) {
          memoryFallbackBuckets.delete(oldestKey);
        }
      }
    }
    const next: MemoryBucket = {
      count: 1,
      expiresAtMs: now + rule.windowMs,
    };
    memoryFallbackBuckets.set(rule.key, next);
    const allowed = 1 <= rule.limit;
    return {
      allowed,
      limit: rule.limit,
      remaining: Math.max(0, rule.limit - 1),
      current: 1,
      retryAfterSeconds: allowed ? 0 : Math.ceil(rule.windowMs / 1000),
      backend: "memory",
    };
  }

  existing.count += 1;
  const remainingMs = Math.max(1000, existing.expiresAtMs - now);
  const allowed = existing.count <= rule.limit;
  return {
    allowed,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - existing.count),
    current: existing.count,
    retryAfterSeconds: allowed ? 0 : Math.ceil(remainingMs / 1000),
    backend: "memory",
  };
}

export async function consumeRateLimit(
  rule: RateLimitRule
): Promise<RateLimitResult> {
  const client = getRateLimitRedisClient();

  if (client) {
    try {
      if (client.status === "wait") {
        await client.connect();
      }
      const raw = (await client.eval(
        RATE_LIMIT_LUA,
        1,
        rule.key,
        String(rule.windowMs)
      )) as [number | string, number | string];

      const current = Number(raw[0] ?? 1);
      const ttlMs = Math.max(1000, Number(raw[1] ?? rule.windowMs));
      const allowed = current <= rule.limit;

      return {
        allowed,
        limit: rule.limit,
        remaining: Math.max(0, rule.limit - current),
        current,
        retryAfterSeconds: allowed ? 0 : Math.ceil(ttlMs / 1000),
        backend: "redis",
      };
    } catch {
      // Fall through para backup em memória se Redis estiver inacessível
    }
  }

  return consumeInMemoryRateLimit(rule);
}

export async function enforceRateLimits(
  rules: RateLimitRule[]
): Promise<RateLimitResult & { blockedKey?: string }> {
  let lastResult: RateLimitResult = {
    allowed: true,
    limit: 0,
    remaining: 0,
    current: 0,
    retryAfterSeconds: 0,
    backend: "memory",
  };

  for (const rule of rules) {
    const result = await consumeRateLimit(rule);
    lastResult = result;
    if (!result.allowed) {
      return {
        ...result,
        blockedKey: rule.key,
      };
    }
  }

  return lastResult;
}

export function buildRateLimitHeaders(
  result: Pick<RateLimitResult, "limit" | "remaining" | "retryAfterSeconds">
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
  };
  if (result.retryAfterSeconds > 0) {
    headers["Retry-After"] = String(result.retryAfterSeconds);
  }
  return headers;
}

export async function resetRateLimitKeys(keys: string[]): Promise<void> {
  for (const key of keys) {
    memoryFallbackBuckets.delete(key);
  }
  const client = getRateLimitRedisClient();
  if (client && keys.length > 0) {
    try {
      if (client.status === "wait") {
        await client.connect();
      }
      await client.del(...keys);
    } catch {
      // Ignora erro caso Redis não esteja ativo
    }
  }
}

export async function closeRateLimitRedis(): Promise<void> {
  const client = globalForRateLimit.__fotogemRateLimitRedis;
  globalForRateLimit.__fotogemRateLimitRedis = undefined;
  if (client) {
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
}

