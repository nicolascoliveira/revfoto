import { Queue, QueueEvents, Worker, type Job } from "bullmq";
import {
  processStudioNotificationJob,
  type StudioNotificationJobData,
  type StudioNotificationJobResult,
} from "@/lib/notification-processor";
import { createBullMqRedisConnection } from "@/lib/queues";

export const WHATSAPP_NOTIFICATIONS_QUEUE_NAME = "whatsapp-notifications";

declare global {
  var __fotogemWhatsappQueue:
    | Queue<StudioNotificationJobData, StudioNotificationJobResult>
    | undefined;
  var __fotogemWhatsappEmbeddedWorker:
    | Worker<StudioNotificationJobData, StudioNotificationJobResult>
    | undefined;
  var __fotogemWhatsappQueueEvents: QueueEvents | undefined;
}

function getOrCreateWhatsappQueue(): Queue<
  StudioNotificationJobData,
  StudioNotificationJobResult
> {
  if (!global.__fotogemWhatsappQueue) {
    global.__fotogemWhatsappQueue = new Queue(
      WHATSAPP_NOTIFICATIONS_QUEUE_NAME,
      {
        connection: createBullMqRedisConnection(),
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: "exponential", delay: 1000 },
          removeOnComplete: { count: 300 },
          removeOnFail: { count: 150 },
        },
      }
    );
  }
  return global.__fotogemWhatsappQueue;
}

function ensureEmbeddedWhatsappWorkerStarted(): void {
  if (global.__fotogemWhatsappEmbeddedWorker) return;
  global.__fotogemWhatsappEmbeddedWorker = new Worker<
    StudioNotificationJobData,
    StudioNotificationJobResult
  >(
    WHATSAPP_NOTIFICATIONS_QUEUE_NAME,
    async (job: Job<StudioNotificationJobData>) =>
      processStudioNotificationJob(job.data),
    {
      connection: createBullMqRedisConnection(),
      concurrency: 4,
    }
  );
  global.__fotogemWhatsappEmbeddedWorker.on("error", (err) => {
    console.warn("[BullMQ whatsapp embedded worker]", err.message);
  });
}

function getOrCreateWhatsappQueueEvents(): QueueEvents {
  if (!global.__fotogemWhatsappQueueEvents) {
    global.__fotogemWhatsappQueueEvents = new QueueEvents(
      WHATSAPP_NOTIFICATIONS_QUEUE_NAME,
      {
        connection: createBullMqRedisConnection(),
      }
    );
  }
  return global.__fotogemWhatsappQueueEvents;
}

/**
 * Enfileira no BullMQ (`whatsapp-notifications` no Redis) e aguarda conclusão breve.
 * Quando o Redis estiver indisponível no ambiente, executa `processStudioNotificationJob`
 * diretamente para nunca bloquear nem perder notificações do estúdio.
 */
export async function enqueueAndDispatchNotification(
  data: StudioNotificationJobData,
  options?: { awaitCompletion?: boolean }
): Promise<{ result: StudioNotificationJobResult | null; viaQueue: boolean }> {
  const awaitCompletion = options?.awaitCompletion ?? true;

  try {
    const queue = getOrCreateWhatsappQueue();
    if (process.env.WHATSAPP_WORKER_EXTERNAL !== "true") {
      ensureEmbeddedWhatsappWorkerStarted();
    }
    const queueEvents = getOrCreateWhatsappQueueEvents();
    await Promise.race([
      queueEvents.waitUntilReady(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Redis timeout")), 2000)
      ),
    ]);

    const rawSuffix =
      data.dedupKey || data.messageLogId || `${data.photographerId}_${Date.now()}`;
    const safeSuffix = rawSuffix.replace(/[^A-Za-z0-9_-]/g, "_");
    const job = await queue.add(data.triggerEvent, data, {
      jobId: `notif_${safeSuffix}`,
    });

    if (!awaitCompletion) {
      return { result: null, viaQueue: true };
    }

    const result = (await job.waitUntilFinished(
      queueEvents,
      20000
    )) as StudioNotificationJobResult;
    return { result, viaQueue: true };
  } catch (err) {
    console.warn(
      "[enqueueAndDispatchNotification] Fallback direto sem fila Redis:",
      err instanceof Error ? err.message : String(err)
    );
    const result = await processStudioNotificationJob(data);
    return { result, viaQueue: false };
  }
}

export async function closeWhatsappQueueHandles(): Promise<void> {
  const tasks: Array<Promise<unknown>> = [];
  if (global.__fotogemWhatsappEmbeddedWorker) {
    tasks.push(global.__fotogemWhatsappEmbeddedWorker.close());
    global.__fotogemWhatsappEmbeddedWorker = undefined;
  }
  if (global.__fotogemWhatsappQueueEvents) {
    tasks.push(global.__fotogemWhatsappQueueEvents.close());
    global.__fotogemWhatsappQueueEvents = undefined;
  }
  if (global.__fotogemWhatsappQueue) {
    tasks.push(global.__fotogemWhatsappQueue.close());
    global.__fotogemWhatsappQueue = undefined;
  }
  await Promise.allSettled(tasks);
}

