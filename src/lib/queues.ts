import {
  Queue,
  QueueEvents,
  UnrecoverableError,
  Worker,
  type Job,
} from "bullmq";
import IORedis from "ioredis";
import { db } from "@/lib/db";
import {
  buildPreviewKey,
  buildThumbKey,
  deleteStorageObjects,
  getPublicAssetUrl,
  getStorageObjectBuffer,
  putStorageObjectBuffer,
  readPublicAssetBuffer,
} from "@/lib/r2";
import { generateGalleryDerivatives } from "@/services/image-processing.service";

export const IMAGE_PROCESSING_QUEUE_NAME = "image-processing-queue";
export const STORAGE_QUOTA_EXCEEDED_CODE = "STORAGE_QUOTA_EXCEEDED";

export class StorageQuotaExceededError extends Error {
  constructor(message = "Espaço insuficiente na cota de armazenamento R2.") {
    super(`${STORAGE_QUOTA_EXCEEDED_CODE}: ${message}`);
    this.name = "StorageQuotaExceededError";
  }
}

export function isStorageQuotaExceededError(err: unknown): boolean {
  if (err instanceof StorageQuotaExceededError) return true;
  if (err instanceof Error) {
    return (
      err.name === "StorageQuotaExceededError" ||
      err.message.includes(STORAGE_QUOTA_EXCEEDED_CODE)
    );
  }
  return false;
}

export interface ImageProcessingJobData {
  galleryId: string;
  photographerId: string;
  photoId: string;
  originalKey: string;
  originalFilename: string;
  fileSizeBytes: number;
  cacheBustVersion?: string;
}

export interface ImageProcessingJobResult {
  photoId: string;
  width: number;
  height: number;
  thumbUrl: string;
  previewWatermarkUrl: string;
  totalStoredBytes: number;
}

export function createBullMqRedisConnection(): IORedis {
  const redisUrl = (process.env.REDIS_URL || "redis://localhost:6379").trim();
  return new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
    connectTimeout: 2500,
    retryStrategy(times) {
      if (times > 3) return null;
      return Math.min(times * 250, 1000);
    },
  });
}

/**
 * Núcleo executável de processamento de imagem:
 * Baixa o original do bucket privado, gera thumbnail WebP 500px + prova WebP 1600px
 * com marca d'água composta via Sharp, grava no bucket público e persiste `GalleryPhoto`.
 */
export async function processPhotoJob(
  data: ImageProcessingJobData
): Promise<ImageProcessingJobResult> {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(data.photoId)) {
    throw new Error("Identificador de foto inválido no job de processamento.");
  }

  const [gallery, photographer] = await Promise.all([
    db.gallery.findFirst({
      where: {
        id: data.galleryId,
        photographerId: data.photographerId,
      },
      select: {
        id: true,
        mode: true,
        applyWatermark: true,
      },
    }),
    db.photographer.findUnique({
      where: { id: data.photographerId },
      select: {
        studioName: true,
        name: true,
        watermarkImageUrl: true,
        watermarkOpacity: true,
        watermarkPatternMode: true,
        watermarkScale: true,
      },
    }),
  ]);

  if (!gallery || !photographer) {
    throw new Error("Galeria ou fotógrafo não encontrados para processamento.");
  }

  const isProofingMode = gallery.mode === "PROOFING_FIRST";
  const originalBuffer = await getStorageObjectBuffer("private", data.originalKey);
  const actualOriginalBytes = originalBuffer.length;

  const watermarkBuffer =
    gallery.applyWatermark && photographer.watermarkImageUrl
      ? await readPublicAssetBuffer(photographer.watermarkImageUrl)
      : null;

  const derivatives = await generateGalleryDerivatives({
    originalBuffer,
    applyWatermark: gallery.applyWatermark,
    watermarkBuffer,
    watermarkOpacity: photographer.watermarkOpacity,
    watermarkPatternMode: photographer.watermarkPatternMode,
    watermarkScale: photographer.watermarkScale,
    watermarkLabel: photographer.studioName || photographer.name,
    includeCleanProof: isProofingMode,
  });

  const thumbKey = buildThumbKey(
    data.photographerId,
    data.galleryId,
    data.photoId
  );
  const previewKey = buildPreviewKey(
    data.photographerId,
    data.galleryId,
    data.photoId
  );

  const shouldCompactProofOriginal =
    isProofingMode &&
    Boolean(derivatives.cleanProofBuffer) &&
    derivatives.cleanProofBuffer!.length < actualOriginalBytes;

  await Promise.all([
    putStorageObjectBuffer({
      bucket: "public",
      key: thumbKey,
      buffer: derivatives.thumbBuffer,
      contentType: "image/webp",
    }),
    putStorageObjectBuffer({
      bucket: "public",
      key: previewKey,
      buffer: derivatives.previewBuffer,
      contentType: "image/webp",
    }),
    ...(shouldCompactProofOriginal && derivatives.cleanProofBuffer
      ? [
          putStorageObjectBuffer({
            bucket: "private",
            key: data.originalKey,
            buffer: derivatives.cleanProofBuffer,
            contentType: "image/webp",
          }),
        ]
      : []),
  ]);

  const versionSuffix = data.cacheBustVersion
    ? `?v=${encodeURIComponent(data.cacheBustVersion)}`
    : "";
  const thumbUrl = `${getPublicAssetUrl(thumbKey)}${versionSuffix}`;
  const previewWatermarkUrl = `${getPublicAssetUrl(previewKey)}${versionSuffix}`;
  // Modo A (PROOFING_FIRST): provas WebP ficam fora da cota ativa do estúdio;
  // Modo B (READY_TO_DOWNLOAD): apenas o arquivo original em alta resolução consome cota.
  const totalStoredBytes = isProofingMode ? 0 : actualOriginalBytes;

  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${data.photographerId} FOR UPDATE`;

      const quota = await tx.photographer.findUnique({
        where: { id: data.photographerId },
        select: { storageUsedBytes: true, storageLimitBytes: true },
      });
      if (!quota) {
        throw new Error("Estúdio não encontrado durante confirmação de cota.");
      }

      const existing = await tx.galleryPhoto.findUnique({
        where: { id: data.photoId },
        select: { id: true, galleryId: true, fileSizeBytes: true },
      });

      if (existing) {
        if (existing.galleryId !== data.galleryId) {
          throw new Error(
            "Foto informada no job não pertence à galeria de destino."
          );
        }
        if (isProofingMode) {
          await tx.galleryPhoto.update({
            where: { id: data.photoId },
            data: {
              originalFilename: data.originalFilename,
              width: derivatives.width,
              height: derivatives.height,
              thumbUrl,
              previewWatermarkUrl,
              originalStorageKey: data.originalKey,
            },
          });
          return;
        }

        const extraOriginalBytes =
          totalStoredBytes > Number(existing.fileSizeBytes)
            ? totalStoredBytes - Number(existing.fileSizeBytes)
            : 0;

        if (
          extraOriginalBytes > 0 &&
          quota.storageUsedBytes + BigInt(extraOriginalBytes) >
            quota.storageLimitBytes
        ) {
          throw new StorageQuotaExceededError(
            "Espaço insuficiente na sua cota de armazenamento R2 para atualizar esta foto."
          );
        }

        await tx.galleryPhoto.update({
          where: { id: data.photoId },
          data: {
            originalFilename: data.originalFilename,
            fileSizeBytes: BigInt(totalStoredBytes),
            width: derivatives.width,
            height: derivatives.height,
            thumbUrl,
            previewWatermarkUrl,
            originalStorageKey: data.originalKey,
          },
        });

        if (extraOriginalBytes > 0) {
          await tx.photographer.update({
            where: { id: data.photographerId },
            data: {
              storageUsedBytes: { increment: BigInt(extraOriginalBytes) },
            },
          });
        }
        return;
      }

      if (
        totalStoredBytes > 0 &&
        quota.storageUsedBytes + BigInt(totalStoredBytes) >
          quota.storageLimitBytes
      ) {
        throw new StorageQuotaExceededError(
          "Espaço insuficiente na sua cota de armazenamento R2 para armazenar o arquivo em alta resolução."
        );
      }

      await tx.galleryPhoto.create({
        data: {
          id: data.photoId,
          galleryId: data.galleryId,
          originalFilename: data.originalFilename,
          fileSizeBytes: BigInt(totalStoredBytes),
          width: derivatives.width,
          height: derivatives.height,
          thumbUrl,
          previewWatermarkUrl,
          originalStorageKey: data.originalKey,
        },
      });

      if (totalStoredBytes > 0) {
        await tx.photographer.update({
          where: { id: data.photographerId },
          data: {
            storageUsedBytes: { increment: BigInt(totalStoredBytes) },
          },
        });
      }
    });
  } catch (err) {
    if (isStorageQuotaExceededError(err)) {
      const stillExists = await db.galleryPhoto.findUnique({
        where: { id: data.photoId },
        select: { id: true },
      });
      if (!stillExists) {
        await deleteStorageObjects([
          { bucket: "private", key: data.originalKey },
          { bucket: "public", key: thumbKey },
          { bucket: "public", key: previewKey },
        ]).catch(() => undefined);
      }
    }
    throw err;
  }

  return {
    photoId: data.photoId,
    width: derivatives.width,
    height: derivatives.height,
    thumbUrl,
    previewWatermarkUrl,
    totalStoredBytes,
  };
}

declare global {
  var __fotogemImageQueue: Queue<ImageProcessingJobData, ImageProcessingJobResult> | undefined;
  var __fotogemImageQueueEvents: QueueEvents | undefined;
  var __fotogemEmbeddedWorker: Worker<ImageProcessingJobData, ImageProcessingJobResult> | undefined;
}

function getOrCreateImageQueue(): Queue<
  ImageProcessingJobData,
  ImageProcessingJobResult
> {
  if (!global.__fotogemImageQueue) {
    global.__fotogemImageQueue = new Queue(IMAGE_PROCESSING_QUEUE_NAME, {
      connection: createBullMqRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 100 },
      },
    });
  }
  return global.__fotogemImageQueue;
}

function ensureEmbeddedImageWorkerStarted(): void {
  if (global.__fotogemEmbeddedWorker) return;
  global.__fotogemEmbeddedWorker = new Worker<
    ImageProcessingJobData,
    ImageProcessingJobResult
  >(
    IMAGE_PROCESSING_QUEUE_NAME,
    async (job: Job<ImageProcessingJobData>) => {
      try {
        return await processPhotoJob(job.data);
      } catch (err) {
        if (isStorageQuotaExceededError(err)) {
          throw new UnrecoverableError(
            err instanceof Error ? err.message : STORAGE_QUOTA_EXCEEDED_CODE
          );
        }
        throw err;
      }
    },
    {
      connection: createBullMqRedisConnection(),
      concurrency: 5,
    }
  );
  global.__fotogemEmbeddedWorker.on("error", (err) => {
    console.warn("[BullMQ embedded worker]", err.message);
  });
}

function getOrCreateQueueEvents(): QueueEvents {
  if (!global.__fotogemImageQueueEvents) {
    global.__fotogemImageQueueEvents = new QueueEvents(
      IMAGE_PROCESSING_QUEUE_NAME,
      {
        connection: createBullMqRedisConnection(),
      }
    );
  }
  return global.__fotogemImageQueueEvents;
}

/**
 * Enfileira no BullMQ (`image-processing-queue` em Redis) e aguarda o processamento.
 * Se o Redis estiver indisponível no ambiente, executa o pipeline Sharp diretamente
 * para garantir que o upload do fotógrafo não falhe.
 */
export async function enqueueAndProcessPhoto(
  data: ImageProcessingJobData
): Promise<{ result: ImageProcessingJobResult; viaQueue: boolean }> {
  try {
    const queue = getOrCreateImageQueue();
    if (process.env.IMAGE_WORKER_EXTERNAL !== "true") {
      ensureEmbeddedImageWorkerStarted();
    }
    const queueEvents = getOrCreateQueueEvents();
    await Promise.race([
      queueEvents.waitUntilReady(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Redis timeout")), 2500)
      ),
    ]);

    const job = await queue.add("generate-webp-derivatives", data, {
      jobId: `photo_${data.photoId}`,
    });
    const result = (await job.waitUntilFinished(
      queueEvents,
      45000
    )) as ImageProcessingJobResult;
    return { result, viaQueue: true };
  } catch (err) {
    if (isStorageQuotaExceededError(err)) {
      throw err;
    }
    console.warn(
      "[enqueueAndProcessPhoto] Fallback direto sem fila Redis:",
      err instanceof Error ? err.message : String(err)
    );
    const result = await processPhotoJob(data);
    return { result, viaQueue: false };
  }
}

export async function closeImageQueueHandles(): Promise<void> {
  if (global.__fotogemImageQueueEvents) {
    await global.__fotogemImageQueueEvents.close().catch(() => undefined);
    global.__fotogemImageQueueEvents = undefined;
  }
  if (global.__fotogemEmbeddedWorker) {
    await global.__fotogemEmbeddedWorker.close().catch(() => undefined);
    global.__fotogemEmbeddedWorker = undefined;
  }
  if (global.__fotogemImageQueue) {
    await global.__fotogemImageQueue.close().catch(() => undefined);
    global.__fotogemImageQueue = undefined;
  }
}

