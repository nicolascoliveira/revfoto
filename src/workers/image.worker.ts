import { Worker, type Job } from "bullmq";
import {
  IMAGE_PROCESSING_QUEUE_NAME,
  createBullMqRedisConnection,
  processPhotoJob,
  type ImageProcessingJobData,
  type ImageProcessingJobResult,
} from "../lib/queues";

function startStandaloneImageWorker() {
  const connection = createBullMqRedisConnection();
  const worker = new Worker<ImageProcessingJobData, ImageProcessingJobResult>(
    IMAGE_PROCESSING_QUEUE_NAME,
    async (job: Job<ImageProcessingJobData>) => {
      console.log(
        `[image.worker] Processando foto ${job.data.photoId} (${job.data.originalFilename})`
      );
      return processPhotoJob(job.data);
    },
    {
      connection,
      concurrency: 5,
    }
  );

  worker.on("completed", (job, result) => {
    console.log(
      `[image.worker] Concluído ${job.id}: ${result.width}x${result.height} WebP`
    );
  });

  worker.on("failed", (job, err) => {
    console.error(`[image.worker] Falha no job ${job?.id}:`, err.message);
  });

  console.log(
    `[image.worker] Escutando fila "${IMAGE_PROCESSING_QUEUE_NAME}" com concorrência 5...`
  );
  return worker;
}

startStandaloneImageWorker();

