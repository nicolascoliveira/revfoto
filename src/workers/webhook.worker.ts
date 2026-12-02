import { Worker, type Job } from "bullmq";
import { createBullMqRedisConnection } from "../lib/queues";
import {
  WEBHOOK_PROCESSING_QUEUE_NAME,
  type WebhookProcessingJobData,
  type WebhookProcessingJobResult,
} from "../lib/webhook-queue";
import { processRecordedWebhookEvent } from "../services/webhook.service";

function startStandaloneWebhookWorker() {
  const connection = createBullMqRedisConnection();
  const worker = new Worker<
    WebhookProcessingJobData,
    WebhookProcessingJobResult
  >(
    WEBHOOK_PROCESSING_QUEUE_NAME,
    async (job: Job<WebhookProcessingJobData>) => {
      console.log(
        `[webhook.worker] Processando ${job.data.provider}:${job.data.eventType} (${job.data.webhookEventId})`
      );
      return processRecordedWebhookEvent(job.data.webhookEventId);
    },
    {
      connection,
      concurrency: 4,
    }
  );

  worker.on("completed", (job, result) => {
    console.log(
      `[webhook.worker] Concluído ${job.id}: status=${String(
        result?.status ?? "OK"
      )}`
    );
  });

  worker.on("failed", (job, err) => {
    console.error(`[webhook.worker] Falha no job ${job?.id}:`, err.message);
  });

  console.log(
    `[webhook.worker] Escutando fila "${WEBHOOK_PROCESSING_QUEUE_NAME}" com concorrência 4...`
  );
  return worker;
}

startStandaloneWebhookWorker();

