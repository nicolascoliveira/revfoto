import { Queue, QueueEvents, Worker, type Job } from "bullmq";
import { createBullMqRedisConnection } from "@/lib/queues";
import { processRecordedWebhookEvent } from "@/services/webhook.service";

export const WEBHOOK_PROCESSING_QUEUE_NAME = "webhook-processing";

export interface WebhookProcessingJobData {
  webhookEventId: string;
  provider: string;
  eventKey: string;
  eventType: string;
}

export type WebhookProcessingJobResult = Record<string, unknown>;

declare global {
  var __fotogemWebhookQueue:
    | Queue<WebhookProcessingJobData, WebhookProcessingJobResult>
    | undefined;
  var __fotogemWebhookEmbeddedWorker:
    | Worker<WebhookProcessingJobData, WebhookProcessingJobResult>
    | undefined;
  var __fotogemWebhookQueueEvents: QueueEvents | undefined;
}

function getOrCreateWebhookQueue(): Queue<
  WebhookProcessingJobData,
  WebhookProcessingJobResult
> {
  if (!global.__fotogemWebhookQueue) {
    global.__fotogemWebhookQueue = new Queue(WEBHOOK_PROCESSING_QUEUE_NAME, {
      connection: createBullMqRedisConnection(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 250 },
      },
    });
  }
  return global.__fotogemWebhookQueue;
}

function ensureEmbeddedWebhookWorkerStarted(): void {
  if (global.__fotogemWebhookEmbeddedWorker) return;
  global.__fotogemWebhookEmbeddedWorker = new Worker<
    WebhookProcessingJobData,
    WebhookProcessingJobResult
  >(
    WEBHOOK_PROCESSING_QUEUE_NAME,
    async (job: Job<WebhookProcessingJobData>) =>
      processRecordedWebhookEvent(job.data.webhookEventId),
    {
      connection: createBullMqRedisConnection(),
      concurrency: 4,
    }
  );
  global.__fotogemWebhookEmbeddedWorker.on("error", (err) => {
    console.warn("[BullMQ webhook embedded worker]", err.message);
  });
}

function getOrCreateWebhookQueueEvents(): QueueEvents {
  if (!global.__fotogemWebhookQueueEvents) {
    global.__fotogemWebhookQueueEvents = new QueueEvents(
      WEBHOOK_PROCESSING_QUEUE_NAME,
      {
        connection: createBullMqRedisConnection(),
      }
    );
  }
  return global.__fotogemWebhookQueueEvents;
}

/**
 * Enfileira o processamento pesado do webhook na fila BullMQ (`webhook-processing`)
 * e retorna imediatamente para que o endpoint HTTP responda 2xx rápido ao gateway.
 * Se o Redis não responder brevemente, agenda em background com `setImmediate`.
 */
export async function enqueueWebhookProcessing(
  data: WebhookProcessingJobData
): Promise<{ viaQueue: boolean; jobId: string | null }> {
  const safeJobId = `wh_${data.eventKey.replace(/[^A-Za-z0-9_-]/g, "_")}`;

  try {
    const queue = getOrCreateWebhookQueue();
    if (process.env.WEBHOOK_WORKER_EXTERNAL !== "true") {
      ensureEmbeddedWebhookWorkerStarted();
    }

    await Promise.race([
      queue.waitUntilReady(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Redis timeout")), 1200)
      ),
    ]);

    const job = await queue.add(`${data.provider}:${data.eventType}`, data, {
      jobId: safeJobId,
    });

    return {
      viaQueue: true,
      jobId: job.id ?? safeJobId,
    };
  } catch (err) {
    console.warn(
      "[enqueueWebhookProcessing] Fallback assíncrono em background:",
      err instanceof Error ? err.message : String(err)
    );
    setImmediate(() => {
      void processRecordedWebhookEvent(data.webhookEventId).catch((bgErr) => {
        console.error(
          "[enqueueWebhookProcessing] Falha no fallback assíncrono:",
          bgErr instanceof Error ? bgErr.message : String(bgErr)
        );
      });
    });

    return {
      viaQueue: false,
      jobId: null,
    };
  }
}

/**
 * Helper utilizado em testes automatizados para aguardar a conclusão de um job já enfileirado.
 */
export async function waitWebhookJobForTests(
  jobId: string,
  timeoutMs = 15000
): Promise<WebhookProcessingJobResult | null> {
  const queue = getOrCreateWebhookQueue();
  ensureEmbeddedWebhookWorkerStarted();
  const queueEvents = getOrCreateWebhookQueueEvents();
  await queueEvents.waitUntilReady();

  const job = await queue.getJob(jobId);
  if (!job) return null;

  return (await job.waitUntilFinished(
    queueEvents,
    timeoutMs
  )) as WebhookProcessingJobResult;
}

export async function closeWebhookQueueHandles(): Promise<void> {
  const tasks: Array<Promise<unknown>> = [];
  if (global.__fotogemWebhookEmbeddedWorker) {
    tasks.push(global.__fotogemWebhookEmbeddedWorker.close());
    global.__fotogemWebhookEmbeddedWorker = undefined;
  }
  if (global.__fotogemWebhookQueueEvents) {
    tasks.push(global.__fotogemWebhookQueueEvents.close());
    global.__fotogemWebhookQueueEvents = undefined;
  }
  if (global.__fotogemWebhookQueue) {
    tasks.push(global.__fotogemWebhookQueue.close());
    global.__fotogemWebhookQueue = undefined;
  }
  await Promise.allSettled(tasks);
}

