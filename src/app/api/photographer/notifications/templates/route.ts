import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { withPhotographerDb } from "@/lib/db";
import {
  EDITABLE_NOTIFICATION_EVENT_SET,
  parseNotificationTemplatesJson,
} from "@/lib/message-templates";

const updateMessageTemplatesSchema = z.object({
  templates: z.record(z.string(), z.string().max(1000)),
});

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  const row = await withPhotographerDb(guard.photographer.photographerId, (tx) =>
    tx.photographer.findUnique({
      where: { id: guard.photographer.photographerId },
      select: { notificationTemplatesJson: true },
    })
  );

  return NextResponse.json({
    templates: parseNotificationTemplatesJson(row?.notificationTemplatesJson),
  });
}

export async function PATCH(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = updateMessageTemplatesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Formato inválido para os modelos de mensagem." },
      { status: 400 }
    );
  }

  const sanitized: Record<string, string> = {};
  for (const [key, rawText] of Object.entries(parsed.data.templates)) {
    if (!EDITABLE_NOTIFICATION_EVENT_SET.has(key)) continue;
    const trimmed = rawText.trim();
    if (trimmed.length > 0) {
      sanitized[key] = trimmed.slice(0, 1000);
    }
  }

  const nextJson =
    Object.keys(sanitized).length > 0 ? JSON.stringify(sanitized) : null;

  await withPhotographerDb(photographerId, (tx) =>
    tx.photographer.update({
      where: { id: photographerId },
      data: { notificationTemplatesJson: nextJson },
    })
  );

  try {
    revalidatePath("/settings");
  } catch {
    // Testes fora do contexto HTTP Next.js
  }

  return NextResponse.json({
    ok: true,
    templates: sanitized,
  });
}
