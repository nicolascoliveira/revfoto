import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  detectAgendaConflicts,
  isValidIsoDay,
  parseBlockedDatesJson,
  serializeBlockedDatesJson,
} from "@/lib/calendar-ics";
import { withPhotographerDb } from "@/lib/db";

const agendaActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add_blocked_date"),
    date: z.string().trim().refine(isValidIsoDay, "Informe uma data válida (AAAA-MM-DD)."),
    reason: z.string().trim().max(160).optional().or(z.literal("")),
  }),
  z.object({
    action: z.literal("remove_blocked_date"),
    date: z.string().trim().refine(isValidIsoDay, "Data inválida."),
  }),
  z.object({
    action: z.literal("rotate_feed_token"),
  }),
]);

function safeRevalidateAgendaPaths(): void {
  try {
    revalidatePath("/agenda");
    revalidatePath("/proposals");
  } catch {
    // Em testes fora do contexto Next.js
  }
}

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const result = await withPhotographerDb(photographerId, async (tx) => {
    const row = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: {
        calendarFeedToken: true,
        blockedDatesJson: true,
      },
    });
    if (!row) return null;

    let token = row.calendarFeedToken;
    if (!token) {
      token = crypto.randomBytes(24).toString("hex");
      await tx.photographer.update({
        where: { id: photographerId },
        data: { calendarFeedToken: token },
      });
    }

    const acceptedShoots = await tx.proposal.findMany({
      where: {
        photographerId,
        status: "ACCEPTED",
        eventDate: { not: null },
      },
      select: { id: true, title: true, eventDate: true },
    });

    const blockedDates = parseBlockedDatesJson(row.blockedDatesJson);
    const conflictInputs = [
      ...acceptedShoots
        .filter((s): s is typeof s & { eventDate: Date } => s.eventDate !== null)
        .map((s) => ({
          id: s.id,
          date: s.eventDate.toISOString().slice(0, 10),
          title: s.title,
          kind: "SHOOT",
        })),
      ...blockedDates.map((b) => ({
        id: `blocked-${b.date}`,
        date: b.date,
        title: b.reason,
        kind: "BLOCKED",
      })),
    ];

    return {
      calendarFeedToken: token,
      blockedDates,
      conflicts: detectAgendaConflicts(conflictInputs),
    };
  });

  if (!result) {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const body = await request.json().catch(() => null);
  const parsed = agendaActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Parâmetros inválidos na agenda.",
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const updated = await withPhotographerDb(photographerId, async (tx) => {
    const current = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: { calendarFeedToken: true, blockedDatesJson: true },
    });
    if (!current) return null;

    let token =
      current.calendarFeedToken || crypto.randomBytes(24).toString("hex");
    let blocked = parseBlockedDatesJson(current.blockedDatesJson);

    if (data.action === "add_blocked_date") {
      const reason = data.reason?.trim() || "Data bloqueada pelo estúdio";
      blocked = [
        ...blocked.filter((item) => item.date !== data.date),
        { date: data.date, reason },
      ].sort((a, b) => a.date.localeCompare(b.date));
    } else if (data.action === "remove_blocked_date") {
      blocked = blocked.filter((item) => item.date !== data.date);
    } else if (data.action === "rotate_feed_token") {
      token = crypto.randomBytes(24).toString("hex");
    }

    await tx.photographer.update({
      where: { id: photographerId },
      data: {
        calendarFeedToken: token,
        blockedDatesJson: serializeBlockedDatesJson(blocked),
      },
    });

    return {
      calendarFeedToken: token,
      blockedDates: blocked,
    };
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  safeRevalidateAgendaPaths();
  return NextResponse.json({
    ok: true,
    ...updated,
  });
}
