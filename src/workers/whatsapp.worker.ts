import { Worker, type Job } from "bullmq";
import { createBullMqRedisConnection } from "../lib/queues";
import {
  processStudioNotificationJob,
  type StudioNotificationJobData,
  type StudioNotificationJobResult,
} from "../lib/notification-processor";
import { WHATSAPP_NOTIFICATIONS_QUEUE_NAME } from "../lib/whatsapp-queue";

function startStandaloneWhatsappWorker() {
  const connection = createBullMqRedisConnection();
  const worker = new Worker<
    StudioNotificationJobData,
    StudioNotificationJobResult
  >(
    WHATSAPP_NOTIFICATIONS_QUEUE_NAME,
    async (job: Job<StudioNotificationJobData>) => {
      console.log(
        `[whatsapp.worker] Disparando ${job.data.triggerEvent} para ${job.data.recipientName}`
      );
      return processStudioNotificationJob(job.data);
    },
    {
      connection,
      concurrency: 4,
    }
  );

  worker.on("completed", (job, result) => {
    console.log(
      `[whatsapp.worker] Concluído ${job.id}: ${result.channel} -> ${result.status}`
    );
  });

  worker.on("failed", (job, err) => {
    console.error(`[whatsapp.worker] Falha no job ${job?.id}:`, err.message);
  });

  console.log(
    `[whatsapp.worker] Escutando fila "${WHATSAPP_NOTIFICATIONS_QUEUE_NAME}" com concorrência 4...`
  );
  return worker;
}

startStandaloneWhatsappWorker();

