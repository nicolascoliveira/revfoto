import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import {
  getStorageObjectBuffer,
  headStorageObject,
  sanitizeOriginalFilename,
} from "@/lib/r2";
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
  _request: Request,
  context: { params: Promise<{ galleryToken: string }> }
): Promise<Response> {
  const { galleryToken } = await context.params;
  const ctx = await resolveGalleryZipContext(galleryToken);
  if (!ctx.ok) {
    return ctx.errorResponse;
  }

  try {
    if (ctx.gallery.zipArchiveKey === ctx.archiveKey) {
      const head = await headStorageObject("private", ctx.archiveKey);
      if (head.exists && head.contentLength > 0) {
        return NextResponse.json({
          ok: true,
          status: "READY",
          cached: true,
          archiveKey: ctx.archiveKey,
          filesCount: ctx.unlockedPhotos.length,
          sizeBytes: head.contentLength,
          downloadUrl: `/api/g/${galleryToken}/download-zip`,
        });
      }
    }

    const result = await processGalleryZipJob({
      galleryId: ctx.gallery.id,
      photographerId: ctx.gallery.photographerId,
      archiveKey: ctx.archiveKey,
    });

    return NextResponse.json({
      ok: true,
      status: "READY",
      cached: false,
      archiveKey: result.archiveKey,
      filesCount: result.filesCount,
      sizeBytes: result.sizeBytes,
      downloadUrl: `/api/g/${galleryToken}/download-zip`,
    });
  } catch (err) {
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
  _request: Request,
  context: { params: Promise<{ galleryToken: string }> }
): Promise<Response> {
  const { galleryToken } = await context.params;
  const ctx = await resolveGalleryZipContext(galleryToken);
  if (!ctx.ok) {
    return ctx.errorResponse;
  }

  try {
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
      await processGalleryZipJob({
        galleryId: ctx.gallery.id,
        photographerId: ctx.gallery.photographerId,
        archiveKey: ctx.archiveKey,
      });
      zipBuffer = await getStorageObjectBuffer("private", ctx.archiveKey);
      cacheHit = false;
    }

    const safeTitle = sanitizeOriginalFilename(ctx.gallery.title)
      .replace(/\.[^.]+$/, "")
      .replace(/\s+/g, "-");
    const zipFilename = `${safeTitle || "galeria-enquadra"}.zip`;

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
      },
    });
  } catch (err) {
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
