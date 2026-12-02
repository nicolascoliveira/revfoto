import crypto from "node:crypto";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { requirePhotographerSession } from "@/lib/auth-session";
import {
  type AgendaTimelineItem,
  detectAgendaConflicts,
  parseBlockedDatesJson,
} from "@/lib/calendar-ics";
import { db } from "@/lib/db";
import { formatCurrencyBrl } from "@/lib/utils";
import { StudioAgendaManager } from "@/components/agenda/studio-agenda-manager";

export const metadata: Metadata = {
  title: "Agenda do Estúdio",
};

export const dynamic = "force-dynamic";

export default async function AgendaPage() {
  const { photographerId } = await requirePhotographerSession();
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") || "http";
  const baseUrl = host
    ? `${proto}://${host}`
    : (process.env.NEXTAUTH_URL || "http://localhost:3000");

  const [photographerRow, proposals, galleries, payments] = await Promise.all([
    db.photographer.findUnique({
      where: { id: photographerId },
      select: {
        calendarFeedToken: true,
        blockedDatesJson: true,
      },
    }),
    db.proposal.findMany({
      where: {
        photographerId,
        eventDate: { not: null },
        status: { in: ["ACCEPTED", "SENT", "VIEWED"] },
      },
      orderBy: { eventDate: "asc" },
      take: 250,
      select: {
        id: true,
        title: true,
        status: true,
        eventDate: true,
        eventLocation: true,
        client: { select: { name: true } },
      },
    }),
    db.gallery.findMany({
      where: {
        photographerId,
        selectionDeadline: { not: null },
        status: {
          in: [
            "DRAFT",
            "AWAITING_SELECTION",
            "PENDING_EXTRA_PAY",
            "IN_POST_PRODUCTION",
          ],
        },
      },
      orderBy: { selectionDeadline: "asc" },
      take: 250,
      select: {
        id: true,
        title: true,
        selectionDeadline: true,
        client: { select: { name: true } },
      },
    }),
    db.paymentTransaction.findMany({
      where: {
        photographerId,
        status: { in: ["PENDING", "OVERDUE"] },
      },
      orderBy: { dueDate: "asc" },
      take: 250,
      select: {
        id: true,
        status: true,
        dueDate: true,
        grossAmount: true,
        contract: {
          select: {
            proposal: { select: { title: true } },
            client: { select: { name: true } },
          },
        },
        extraPhotoOrder: {
          select: {
            gallery: {
              select: { title: true, client: { select: { name: true } } },
            },
          },
        },
      },
    }),
  ]);

  let feedToken = photographerRow?.calendarFeedToken ?? "";
  if (!feedToken) {
    feedToken = crypto.randomBytes(24).toString("hex");
    await db.photographer.update({
      where: { id: photographerId },
      data: { calendarFeedToken: feedToken },
    });
  }

  const blockedDates = parseBlockedDatesJson(photographerRow?.blockedDatesJson);

  const events: AgendaTimelineItem[] = [
    ...proposals
      .filter((p) => Boolean(p.eventDate))
      .map((p) => ({
        id: p.id,
        date: p.eventDate!.toISOString().slice(0, 10),
        kind:
          p.status === "ACCEPTED"
            ? ("SHOOT" as const)
            : ("PROPOSAL_HOLD" as const),
        title: `${p.title} — ${p.client.name}`,
        subtitle: p.eventLocation
          ? `Local: ${p.eventLocation}`
          : p.status === "ACCEPTED"
            ? "Contrato / reserva confirmada"
            : "Aguardando assinatura do orçamento",
        href: p.status === "ACCEPTED" ? "/contracts?tab=contracts" : "/proposals",
      })),
    ...galleries
      .filter((g) => Boolean(g.selectionDeadline))
      .map((g) => ({
        id: g.id,
        date: g.selectionDeadline!.toISOString().slice(0, 10),
        kind: "GALLERY_DEADLINE" as const,
        title: `Prazo de seleção: ${g.title}`,
        subtitle: `Cliente: ${g.client.name}`,
        href: `/galleries/${g.id}`,
      })),
    ...payments.map((txRow) => ({
      id: txRow.id,
      date: txRow.dueDate.toISOString().slice(0, 10),
      kind: "PAYMENT_DUE" as const,
      title: `Vencimento ${formatCurrencyBrl(Number(txRow.grossAmount))} — ${
        txRow.contract?.client.name ??
        txRow.extraPhotoOrder?.gallery.client.name ??
        "Cliente"
      }`,
      subtitle:
        txRow.contract?.proposal.title ??
        txRow.extraPhotoOrder?.gallery.title ??
        "Cobrança",
      href: "/finance",
    })),
    ...blockedDates.map((b) => ({
      id: `block-${b.date}`,
      date: b.date,
      kind: "BLOCKED" as const,
      title: b.reason,
      subtitle: "Bloqueio de agenda cadastrado pelo estúdio",
    })),
  ];

  const conflictsByDate = detectAgendaConflicts(events);

  return (
    <StudioAgendaManager
      initialEvents={events}
      initialBlockedDates={blockedDates}
      initialFeedToken={feedToken}
      conflictsByDate={conflictsByDate}
      baseUrl={baseUrl}
    />
  );
}
