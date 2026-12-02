import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { withPhotographerDb } from "@/lib/db";
import {
  parsePhotographerNotificationPreferences,
  serializePhotographerNotificationPreferences,
} from "@/lib/studio-notifications";

const updatePrefsSchema = z.object({
  preferences: z.record(z.string(), z.boolean()),
});

function safeRevalidateSettings(): void {
  try {
    revalidatePath("/settings");
  } catch {
    // Em testes sem contexto Next.js
  }
}

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const row = await withPhotographerDb(photographerId, (tx) =>
    tx.photographer.findUnique({
      where: { id: photographerId },
      select: { notificationPreferencesJson: true },
    })
  );

  return NextResponse.json({
    preferences: parsePhotographerNotificationPreferences(
      row?.notificationPreferencesJson
    ),
  });
}

export async function PATCH(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = updatePrefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Formato inválido para preferências de notificação." },
      { status: 400 }
    );
  }

  const serialized = serializePhotographerNotificationPreferences(
    parsed.data.preferences
  );

  await withPhotographerDb(photographerId, (tx) =>
    tx.photographer.update({
      where: { id: photographerId },
      data: { notificationPreferencesJson: serialized },
    })
  );

  safeRevalidateSettings();

  return NextResponse.json({
    ok: true,
    preferences: parsePhotographerNotificationPreferences(serialized),
  });
}
