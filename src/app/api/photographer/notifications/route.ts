import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { withPhotographerDb } from "@/lib/db";

const patchNotificationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_read"),
    id: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("mark_all_read"),
  }),
]);

export async function GET(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category")?.trim().toUpperCase() || "";
  const unreadOnly = searchParams.get("unreadOnly") === "1";

  const data = await withPhotographerDb(photographerId, async (tx) => {
    const [unreadCount, rows] = await Promise.all([
      tx.studioNotification.count({
        where: {
          photographerId,
          readAt: null,
        },
      }),
      tx.studioNotification.findMany({
        where: {
          photographerId,
          ...(category && category !== "ALL" ? { category } : {}),
          ...(unreadOnly ? { readAt: null } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: {
          id: true,
          category: true,
          triggerEvent: true,
          title: true,
          body: true,
          href: true,
          entityType: true,
          entityId: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      unreadCount,
      notifications: rows.map((row) => ({
        ...row,
        readAt: row.readAt ? row.readAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  });

  return NextResponse.json(data);
}

export async function PATCH(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = patchNotificationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Ação de notificação inválida." },
      { status: 400 }
    );
  }

  const now = new Date();
  const result = await withPhotographerDb(photographerId, async (tx) => {
    if (parsed.data.action === "mark_all_read") {
      await tx.studioNotification.updateMany({
        where: {
          photographerId,
          readAt: null,
        },
        data: { readAt: now },
      });
    } else {
      await tx.studioNotification.updateMany({
        where: {
          id: parsed.data.id,
          photographerId,
          readAt: null,
        },
        data: { readAt: now },
      });
    }

    const unreadCount = await tx.studioNotification.count({
      where: { photographerId, readAt: null },
    });

    return { ok: true, unreadCount };
  });

  return NextResponse.json(result);
}
