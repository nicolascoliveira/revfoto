import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import {
  IdempotencyValidationError,
  withDistributedResourceLock,
} from "@/lib/idempotency";
import {
  createPresignedDownloadGetUrl,
  getStorageObjectBuffer,
  headStorageObject,
  isR2Configured,
  sanitizeOriginalFilename,
} from "@/lib/r2";
import { buildRateLimitHeaders, enforceRateLimits } from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import {
  isGalleryContractSettled,
  syncDeliveredGalleryUnlockState,
} from "@/services/gallery.service";
import { notifyGalleryDownloaded } from "@/services/notification.service";
import {
  buildGalleryZipArchiveKey,
  processGalleryZipJob,
} from "@/workers/zip.worker";

export const runtime = "nodejs";

async function resolveGalleryZipContext(galleryToken: string) {
  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    select: {
      id: true,
      photographerId: true,
      title: true,
      publicToken: true,
      accessPin: true,
      mode: true,
      status: true,
      requireContractPaidToDownload: true,
      zipArchiveKey: true,
      zipArchiveGeneratedAt: true,
      client: { select: { name: true } },
      photographer: { select: { name: true, phone: true, email: true } },
      contract: {
        select: {
          status: true,
          totalAmount: true,
          paidAmount: true,
          payments: { select: { status: true } },
        },
      },
    },
  });

  if (!gallery) {
    return {
      ok: false as const,
      errorResponse: NextResponse.json(
        { error: "Galeria não encontrada." },
        { status: 404 }
      ),
    };
  }

  const authorized = await isCurrentRequestPinAuthorized({
    galleryId: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
  });

  if (!authorized) {
    return {
      ok: false as const,
      errorResponse: NextResponse.json(
        { error: "PIN obrigatório para baixar o álbum em lote." },
        { status: 403 }
      ),
    };
  }

  if (gallery.status !== "DELIVERED") {
    return {
      ok: false as const,
      errorResponse: NextResponse.json(
        {
          error:
            gallery.status === "ARCHIVED"
              ? "Esta galeria já foi arquivada e os arquivos em alta resolução foram removidos."
              : "Esta galeria ainda não foi liberada para download em lote.",
        },
        { status: 409 }
      ),
    };
  }

  const settlement = isGalleryContractSettled({
    requireContractPaidToDownload: gallery.requireContractPaidToDownload,
    contract: gallery.contract,
  });

  if (!settlement.settled) {
    return {
      ok: false as const,
      errorResponse: NextResponse.json(
        {
          error:
            settlement.blockingReason ||
            "Download aguardando quitação integral do contrato.",
        },
        { status: 403 }
      ),
    };
  }

  await syncDeliveredGalleryUnlockState(db, {
    galleryId: gallery.id,
    mode: gallery.mode,
    status: gallery.status,
    contractSettled: true,
  });

  const unlockedPhotos = await db.galleryPhoto.findMany({
    where: {
      galleryId: gallery.id,
      isUnlockedForDownload: true,
      selectionState: { not: "UNSELECTED" },
      ...(gallery.mode === "PROOFING_FIRST"
        ? { finalTreatedKey: { not: null } }
        : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      originalStorageKey: true,
      finalTreatedKey: true,
    },
  });

  if (unlockedPhotos.length === 0) {
    return {
      ok: false as const,
      errorResponse: NextResponse.json(
        { error: "Nenhuma foto liberada disponível para gerar o pacote ZIP." },
        { status: 404 }
      ),
    };
  }

  const signature = unlockedPhotos
    .map((p) => `${p.id}:${p.finalTreatedKey || p.originalStorageKey}`)
    .join("|");
  const hash = crypto
    .createHash("sha256")
    .update(signature)
    .digest("hex")
    .slice(0, 12);

  const archiveKey = buildGalleryZipArchiveKey(
    gallery.photographerId,
    gallery.id,
    `cache-${hash}`
  );

  return {
    ok: true as const,
    gallery,
    unlockedPhotos,
    archiveKey,
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
): Promise<Response> {
  const { galleryToken } = await context.params;
  const ip = extractClientIp(request);
  const rl = await enforceRateLimits([
    {
      key: `rl:gallery-zip-prepare:${galleryToken}:${ip}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    },
  ]);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error:
          "Muitas solicitações de preparo do pacote ZIP em sequência. Aguarde alguns minutos.",
      },
      {
        status: 429,
        headers: buildRateLimitHeaders(rl),
      }
    );
  }

  const ctx = await resolveGalleryZipContext(galleryToken);
  if (!ctx.ok) {
    return ctx.errorResponse;
  }

  try {
    if (ctx.gallery.zipArchiveKey === ctx.archiveKey) {
      const head = await headStorageObject("private", ctx.archiveKey);
      if (head.exists && head.contentLength > 0) {
        return NextResponse.json(
          {
            ok: true,
            status: "READY",
            cached: true,
            filesCount: ctx.unlockedPhotos.length,
            sizeBytes: head.contentLength,
            downloadUrl: `/api/g/${galleryToken}/download-zip`,
          },
          { headers: buildRateLimitHeaders(rl) }
        );
      }
    }

    const result = await withDistributedResourceLock(
      `lock:gallery-zip:${ctx.gallery.id}:${ctx.archiveKey}`,
      async () => {
        const fresh = await db.gallery.findUnique({
          where: { id: ctx.gallery.id },
          select: { zipArchiveKey: true },
        });
        if (fresh?.zipArchiveKey === ctx.archiveKey) {
          const head = await headStorageObject("private", ctx.archiveKey);
          if (head.exists && head.contentLength > 0) {
            return {
              cached: true,
              filesCount: ctx.unlockedPhotos.length,
              sizeBytes: head.contentLength,
            };
          }
        }
        const generated = await processGalleryZipJob({
          galleryId: ctx.gallery.id,
          photographerId: ctx.gallery.photographerId,
          archiveKey: ctx.archiveKey,
        });
        return {
          cached: false,
          filesCount: generated.filesCount,
          sizeBytes: generated.sizeBytes,
        };
      },
      30000
    );

    return NextResponse.json(
      {
        ok: true,
        status: "READY",
        cached: result.cached,
        filesCount: result.filesCount,
        sizeBytes: result.sizeBytes,
        downloadUrl: `/api/g/${galleryToken}/download-zip`,
      },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch (err) {
    if (err instanceof IdempotencyValidationError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status, headers: buildRateLimitHeaders(rl) }
      );
    }
    console.error("[download-zip POST]", err);
    return NextResponse.json(
      {
        error:
          "Alguns arquivos originais ainda não estão disponíveis no armazenamento.",
      },
      { status: 500 }
    );
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
): Promise<Response> {
  const { galleryToken } = await context.params;
  const ip = extractClientIp(request);
  const rl = await enforceRateLimits([
    {
      key: `rl:gallery-zip-download:${galleryToken}:${ip}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    },
  ]);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error:
          "Muitas tentativas de download do pacote ZIP em sequência. Aguarde alguns minutos.",
      },
      {
        status: 429,
        headers: buildRateLimitHeaders(rl),
      }
    );
  }

  const ctx = await resolveGalleryZipContext(galleryToken);
  if (!ctx.ok) {
    return ctx.errorResponse;
  }

  try {
    const safeTitle = sanitizeOriginalFilename(ctx.gallery.title)
      .replace(/\.[^.]+$/, "")
      .replace(/\s+/g, "-");
    const zipFilename = `${safeTitle || "galeria-enquadra"}.zip`;

    if (isR2Configured()) {
      let cacheHit = false;
      if (ctx.gallery.zipArchiveKey === ctx.archiveKey) {
        const head = await headStorageObject("private", ctx.archiveKey);
        if (head.exists && head.contentLength > 0) {
          cacheHit = true;
        }
      }

      if (!cacheHit) {
        await withDistributedResourceLock(
          `lock:gallery-zip:${ctx.gallery.id}:${ctx.archiveKey}`,
          async () => {
            const fresh = await db.gallery.findUnique({
              where: { id: ctx.gallery.id },
              select: { zipArchiveKey: true },
            });
            if (fresh?.zipArchiveKey === ctx.archiveKey) {
              const head = await headStorageObject("private", ctx.archiveKey);
              if (head.exists && head.contentLength > 0) {
                cacheHit = true;
                return;
              }
            }
            await processGalleryZipJob({
              galleryId: ctx.gallery.id,
              photographerId: ctx.gallery.photographerId,
              archiveKey: ctx.archiveKey,
            });
          },
          30000
        );
      }

      const presignedUrl = await createPresignedDownloadGetUrl({
        key: ctx.archiveKey,
        filename: zipFilename,
        expiresInSeconds: 300,
      });

      await notifyGalleryDownloaded({
        photographerId: ctx.gallery.photographerId,
        photographerName: ctx.gallery.photographer.name,
        photographerPhone: ctx.gallery.photographer.phone,
        photographerEmail: ctx.gallery.photographer.email,
        galleryId: ctx.gallery.id,
        galleryTitle: ctx.gallery.title,
        clientName: ctx.gallery.client.name,
        downloadKind: "ZIP",
      }).catch(() => undefined);

      return new Response(null, {
        status: 302,
        headers: {
          Location: presignedUrl,
          "Cache-Control": "private, no-store",
          "X-Zip-Cache": cacheHit ? "HIT" : "MISS",
          ...buildRateLimitHeaders(rl),
        },
      });
    }

    let cacheHit = false;
    let zipBuffer: Buffer | null = null;

    if (ctx.gallery.zipArchiveKey === ctx.archiveKey) {
      try {
        zipBuffer = await getStorageObjectBuffer("private", ctx.archiveKey);
        cacheHit = true;
      } catch {
        zipBuffer = null;
      }
    }

    if (!zipBuffer) {
      await withDistributedResourceLock(
        `lock:gallery-zip:${ctx.gallery.id}:${ctx.archiveKey}`,
        async () => {
          await processGalleryZipJob({
            galleryId: ctx.gallery.id,
            photographerId: ctx.gallery.photographerId,
            archiveKey: ctx.archiveKey,
          });
        },
        30000
      );
      zipBuffer = await getStorageObjectBuffer("private", ctx.archiveKey);
      cacheHit = false;
    }

    await notifyGalleryDownloaded({
      photographerId: ctx.gallery.photographerId,
      photographerName: ctx.gallery.photographer.name,
      photographerPhone: ctx.gallery.photographer.phone,
      photographerEmail: ctx.gallery.photographer.email,
      galleryId: ctx.gallery.id,
      galleryTitle: ctx.gallery.title,
      clientName: ctx.gallery.client.name,
      downloadKind: "ZIP",
    }).catch(() => undefined);

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${zipFilename}"`,
        "Content-Length": String(zipBuffer.length),
        "Cache-Control": "private, no-store",
        "X-Zip-Cache": cacheHit ? "HIT" : "MISS",
        ...buildRateLimitHeaders(rl),
      },
    });
  } catch (err) {
    if (err instanceof IdempotencyValidationError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status, headers: buildRateLimitHeaders(rl) }
      );
    }
    console.error("[download-zip GET]", err);
    return NextResponse.json(
      {
        error:
          "Alguns arquivos originais ainda não estão disponíveis no armazenamento.",
      },
      { status: 500 }
    );
  }
}
