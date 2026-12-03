import { Queue, Worker, type Job } from "bullmq";
import { withServiceDb } from "../lib/db";
import { createBullMqRedisConnection } from "../lib/queues";
import {
  assertSafeStorageKey,
  deleteStorageObjects,
  getStorageObjectBuffer,
  putStorageObjectBuffer,
  sanitizeOriginalFilename,
} from "../lib/r2";
import { createZipArchiveBuffer } from "../lib/zip";

export const GALLERY_ZIP_QUEUE_NAME = "gallery-zip-queue";

export interface GalleryZipJobData {
  galleryId: string;
  photographerId: string;
  archiveKey: string;
}

export interface GalleryZipJobResult {
  archiveKey: string;
  filesCount: number;
  sizeBytes: number;
}

export function buildGalleryZipArchiveKey(
  photographerId: string,
  galleryId: string,
  jobId: string
): string {
  return assertSafeStorageKey(
    `tenants/${photographerId}/galleries/${galleryId}/archives/${jobId}.zip`
  );
}

export async function processGalleryZipJob(
  data: GalleryZipJobData
): Promise<GalleryZipJobResult> {
  const gallery = await withServiceDb((tx) =>
    tx.gallery.findUnique({
      where: { id: data.galleryId },
      select: { mode: true, zipArchiveKey: true },
    })
  );

  const photos = await withServiceDb((tx) =>
    tx.galleryPhoto.findMany({
      where: {
        galleryId: data.galleryId,
        isUnlockedForDownload: true,
        selectionState: { not: "UNSELECTED" },
        ...(gallery?.mode === "PROOFING_FIRST"
          ? { finalTreatedKey: { not: null } }
          : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        originalFilename: true,
        originalStorageKey: true,
        finalTreatedKey: true,
        createdAt: true,
      },
    })
  );

  if (photos.length === 0) {
    throw new Error("Nenhuma foto liberada para compactação ZIP.");
  }

  const entries = await Promise.all(
    photos.map(async (photo) => {
      const key = photo.finalTreatedKey || photo.originalStorageKey;
      const buffer = await getStorageObjectBuffer("private", key);
      return {
        filename: sanitizeOriginalFilename(photo.originalFilename),
        data: buffer,
        modifiedAt: photo.createdAt,
      };
    })
  );

  const zipBuffer = createZipArchiveBuffer(entries);
  await putStorageObjectBuffer({
    bucket: "private",
    key: data.archiveKey,
    buffer: zipBuffer,
    contentType: "application/zip",
    cacheControl: "private, no-store",
  });

  await withServiceDb((tx) =>
    tx.gallery.update({
      where: { id: data.galleryId },
      data: {
        zipArchiveKey: data.archiveKey,
        zipArchiveGeneratedAt: new Date(),
      },
    })
  );

  if (gallery?.zipArchiveKey && gallery.zipArchiveKey !== data.archiveKey) {
    await deleteStorageObjects([
      { bucket: "private", key: gallery.zipArchiveKey },
    ]).catch(() => undefined);
  }

  return {
    archiveKey: data.archiveKey,
    filesCount: entries.length,
    sizeBytes: zipBuffer.length,
  };
}

export function createGalleryZipQueue(): Queue<
  GalleryZipJobData,
  GalleryZipJobResult
> {
  return new Queue<GalleryZipJobData, GalleryZipJobResult>(
    GALLERY_ZIP_QUEUE_NAME,
    {
      connection: createBullMqRedisConnection(),
    }
  );
}

function startStandaloneZipWorker() {
  const connection = createBullMqRedisConnection();
  const worker = new Worker<GalleryZipJobData, GalleryZipJobResult>(
    GALLERY_ZIP_QUEUE_NAME,
    async (job: Job<GalleryZipJobData>) => {
      console.log(
        `[zip.worker] Compactando galeria ${job.data.galleryId} em ${job.data.archiveKey}`
      );
      return processGalleryZipJob(job.data);
    },
    {
      connection,
      concurrency: 2,
    }
  );

  worker.on("completed", (job, result) => {
    console.log(
      `[zip.worker] Concluído ${job.id}: ${result.filesCount} fotos (${result.sizeBytes} bytes)`
    );
  });

  worker.on("failed", (job, err) => {
    console.error(`[zip.worker] Falha no job ${job?.id}:`, err.message);
  });

  console.log(
    `[zip.worker] Escutando fila "${GALLERY_ZIP_QUEUE_NAME}" com concorrência 2...`
  );
  return worker;
}

if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("zip.worker.ts")
) {
  startStandaloneZipWorker();
}
