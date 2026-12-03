import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isCurrentRequestPinAuthorized } from "@/lib/gallery-access";
import { isGallerySelectionExpired } from "@/lib/gallery-constants";
import { clientPhotoSelectionSchema } from "@/lib/validators";
import { recomputeGallerySelectionTotals } from "@/services/gallery.service";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
) {
  const { galleryToken } = await context.params;

  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    select: {
      id: true,
      publicToken: true,
      accessPin: true,
      status: true,
      selectionDeadline: true,
      includedPhotosLimit: true,
    },
  });

  if (!gallery) {
    return NextResponse.json(
      { error: "Galeria não encontrada." },
      { status: 404 }
    );
  }

  const authorized = await isCurrentRequestPinAuthorized({
    galleryId: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
  });

  if (!authorized) {
    return NextResponse.json(
      { error: "Valide o PIN de acesso para interagir com esta galeria." },
      { status: 403 }
    );
  }

  if (gallery.status !== "AWAITING_SELECTION") {
    return NextResponse.json(
      {
        error:
          "A seleção desta galeria não está mais aberta para alterações no momento.",
      },
      { status: 409 }
    );
  }

  if (isGallerySelectionExpired(gallery.selectionDeadline)) {
    return NextResponse.json(
      {
        error:
          "O prazo limite para seleção desta galeria encerrou. Solicite ao estúdio a prorrogação da data para continuar.",
      },
      { status: 409 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = clientPhotoSelectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Dados inválidos para atualizar seleção.",
      },
      { status: 400 }
    );
  }

  const result = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Gallery" WHERE id = ${gallery.id} FOR UPDATE`;

    const freshGallery = await tx.gallery.findUnique({
      where: { id: gallery.id },
      select: { status: true, selectionDeadline: true },
    });

    if (!freshGallery || freshGallery.status !== "AWAITING_SELECTION") {
      return { kind: "CLOSED" as const };
    }

    if (isGallerySelectionExpired(freshGallery.selectionDeadline)) {
      return { kind: "EXPIRED" as const };
    }

    const existingPhoto = await tx.galleryPhoto.findFirst({
      where: {
        id: parsed.data.photoId,
        galleryId: gallery.id,
      },
      select: {
        id: true,
        selectionState: true,
        selectedAt: true,
        clientComment: true,
      },
    });

    if (!existingPhoto) {
      return { kind: "NOT_FOUND" as const };
    }

    const updateData: {
      selectionState?: "UNSELECTED" | "SELECTED_INCLUDED" | "SELECTED_EXTRA";
      selectedAt?: Date | null;
      isUnlockedForDownload?: boolean;
      clientComment?: string | null;
    } = {};

    if (typeof parsed.data.selected === "boolean") {
      if (parsed.data.selected) {
        updateData.selectionState =
          existingPhoto.selectionState === "UNSELECTED"
            ? "SELECTED_INCLUDED"
            : existingPhoto.selectionState;
        updateData.selectedAt = existingPhoto.selectedAt ?? new Date();
      } else {
        updateData.selectionState = "UNSELECTED";
        updateData.selectedAt = null;
        updateData.isUnlockedForDownload = false;
      }
    }

    if (parsed.data.comment !== undefined) {
      const normalizedComment = parsed.data.comment?.trim() || null;
      updateData.clientComment = normalizedComment;
    }

    if (Object.keys(updateData).length > 0) {
      await tx.galleryPhoto.update({
        where: { id: existingPhoto.id },
        data: updateData,
      });
    }

    const recomputed = await recomputeGallerySelectionTotals(tx, gallery.id);
    const allPhotos = await tx.galleryPhoto.findMany({
      where: { galleryId: gallery.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        selectionState: true,
        clientComment: true,
        selectedAt: true,
        isUnlockedForDownload: true,
      },
    });

    return { kind: "OK" as const, recomputed, allPhotos };
  });

  if (result.kind === "CLOSED") {
    return NextResponse.json(
      {
        error:
          "A seleção desta galeria não está mais aberta para alterações no momento.",
      },
      { status: 409 }
    );
  }

  if (result.kind === "EXPIRED") {
    return NextResponse.json(
      {
        error:
          "O prazo limite para seleção desta galeria encerrou. Solicite ao estúdio a prorrogação da data para continuar.",
      },
      { status: 409 }
    );
  }

  if (result.kind === "NOT_FOUND") {
    return NextResponse.json(
      { error: "Foto não encontrada nesta galeria." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    summary: {
      totalSelectedCount:
        result.recomputed.summary.includedCount +
        result.recomputed.summary.extraCount,
      includedPhotosLimit: gallery.includedPhotosLimit,
      extraCount: result.recomputed.summary.extraCount,
      appliedUnitPrice: result.recomputed.summary.appliedUnitPrice,
      extraTotalAmount: result.recomputed.summary.extraTotalAmount,
      nextTierHint: result.recomputed.summary.nextTierHint,
    },
    photoStates: result.allPhotos.map((p) => ({
      id: p.id,
      selectionState: p.selectionState,
      clientComment: p.clientComment,
      selectedAt: p.selectedAt ? p.selectedAt.toISOString() : null,
      isUnlockedForDownload: p.isUnlockedForDownload,
    })),
  });
}

