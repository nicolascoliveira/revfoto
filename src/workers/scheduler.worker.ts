import fs from "node:fs";
import path from "node:path";
import { Queue, Worker, type Job } from "bullmq";
import { createBullMqRedisConnection } from "../lib/queues";
import { runScheduledNotificationSweep } from "../services/scheduler.service";

export const CRON_NOTIFICATIONS_QUEUE_NAME = "cron-notifications-queue";
export const CRON_NOTIFICATIONS_SCHEDULER_ID =
  "fotogem-notifications-reconciliation-sweep";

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

export interface CronSweepJobData {
  triggeredBy: "scheduler" | "cli";
  triggeredAt: string;
}

export async function triggerHttpCronEndpoint(targetBaseUrl?: string) {
  const baseUrl = (
    targetBaseUrl ||
    process.env.CRON_TARGET_URL ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/$/, "");
  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  if (!cronSecret) {
    throw new Error(
      "CRON_SECRET não está configurado para chamar /api/cron/notifications."
    );
  }

  const endpoint = `${baseUrl}/api/cron/notifications`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cronSecret}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(30_000),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} em ${endpoint}: ${JSON.stringify(payload)}`
    );
  }

  return {
    endpoint,
    status: response.status,
    payload,
  };
}

function resolveIntervalMinutes(): number {
  const raw = Number(process.env.SCHEDULER_INTERVAL_MINUTES ?? 15);
  if (!Number.isFinite(raw) || raw < 1 || raw > 1440) {
    return 15;
  }
  return Math.floor(raw);
}

async function runCliOrStartWorker() {
  loadDotEnvIfNeeded();
  const args = process.argv.slice(2);
  const onceMode = args.includes("--once");
  const httpMode = args.includes("--http");

  if (onceMode) {
    if (httpMode) {
      const targetArg = args.find((a) => a.startsWith("--url="))?.slice(6);
      const res = await triggerHttpCronEndpoint(targetArg);
      console.log("[scheduler.worker] Cron HTTP concluído:", JSON.stringify(res));
      return;
    }

    const report = await runScheduledNotificationSweep({
      awaitCompletion: true,
    });
    console.log(
      "[scheduler.worker] Varredura cron concluída:",
      JSON.stringify(report)
    );
    process.exit(0);
  }

  const intervalMinutes = resolveIntervalMinutes();
  const everyMs = intervalMinutes * 60 * 1000;
  const queueConnection = createBullMqRedisConnection();
  const workerConnection = createBullMqRedisConnection();

  const queue = new Queue<CronSweepJobData>(CRON_NOTIFICATIONS_QUEUE_NAME, {
    connection: queueConnection,
  });

  await queue.upsertJobScheduler(
    CRON_NOTIFICATIONS_SCHEDULER_ID,
    { every: everyMs },
    {
      name: "notifications-and-reconciliation",
      data: {
        triggeredBy: "scheduler",
        triggeredAt: new Date().toISOString(),
      },
      opts: {
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    }
  );

  const worker = new Worker<CronSweepJobData>(
    CRON_NOTIFICATIONS_QUEUE_NAME,
    async (job: Job<CronSweepJobData>) => {
      console.log(
        `[scheduler.worker] Executando ciclo ${job.id} (${job.data.triggeredBy})...`
      );
      if (httpMode) {
        return triggerHttpCronEndpoint();
      }
      return runScheduledNotificationSweep({ awaitCompletion: true });
    },
    {
      connection: workerConnection,
      concurrency: 1,
    }
  );

  worker.on("completed", (job, result) => {
    console.log(
      `[scheduler.worker] Ciclo ${job.id} finalizado:`,
      JSON.stringify(result)
    );
  });

  worker.on("failed", (job, err) => {
    console.error(`[scheduler.worker] Falha no ciclo ${job?.id}:`, err.message);
  });

  console.log(
    `[scheduler.worker] Agendador ativo a cada ${intervalMinutes} min (${
      httpMode ? "HTTP /api/cron/notifications" : "Direct Service Sweep"
    }).`
  );

  const shutdown = async () => {
    await worker.close().catch(() => {});
    await queue.close().catch(() => {});
    await workerConnection.quit().catch(() => {});
    await queueConnection.quit().catch(() => {});
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("scheduler.worker.ts")
) {
  runCliOrStartWorker().catch((err) => {
    console.error("[scheduler.worker] Erro fatal:", err);
    process.exit(1);
  });
}
