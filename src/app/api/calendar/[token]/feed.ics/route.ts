import {
  buildStudioCalendarIcs,
  parseBlockedDatesJson,
} from "@/lib/calendar-ics";
import { withServiceDb } from "@/lib/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const cleanToken = token?.trim() ?? "";

  if (!cleanToken || cleanToken.length < 16) {
    return new Response("Feed de agenda não encontrado.", { status: 404 });
  }

  const data = await withServiceDb(async (tx) => {
    const photographer = await tx.photographer.findUnique({
      where: { calendarFeedToken: cleanToken },
      select: {
        id: true,
        accountStatus: true,
        name: true,
        studioName: true,
        blockedDatesJson: true,
      },
    });

    if (!photographer || photographer.accountStatus !== "ACTIVE") {
      return null;
    }

    const [proposals, galleries, payments] = await Promise.all([
      tx.proposal.findMany({
        where: {
          photographerId: photographer.id,
          eventDate: { not: null },
          status: { in: ["ACCEPTED", "SENT", "VIEWED"] },
        },
        select: {
          id: true,
          title: true,
          status: true,
          eventDate: true,
          eventLocation: true,
          client: { select: { name: true } },
        },
        take: 250,
      }),
      tx.gallery.findMany({
        where: {
          photographerId: photographer.id,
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
        select: {
          id: true,
          title: true,
          selectionDeadline: true,
          client: { select: { name: true } },
        },
        take: 250,
      }),
      tx.paymentTransaction.findMany({
        where: {
          photographerId: photographer.id,
          status: { in: ["PENDING", "OVERDUE"] },
        },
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
        take: 250,
      }),
    ]);

    return { photographer, proposals, galleries, payments };
  });

  if (!data) {
    return new Response("Feed de agenda não encontrado.", { status: 404 });
  }

  const studioName =
    data.photographer.studioName?.trim() || data.photographer.name.trim();

  const icsContent = buildStudioCalendarIcs({
    studioName,
    shoots: data.proposals
      .filter((p) => Boolean(p.eventDate))
      .map((p) => ({
        id: p.id,
        title: p.title,
        clientName: p.client.name,
        date: p.eventDate!.toISOString().slice(0, 10),
        location: p.eventLocation,
        status: p.status,
      })),
    galleries: data.galleries
      .filter((g) => Boolean(g.selectionDeadline))
      .map((g) => ({
        id: g.id,
        title: g.title,
        clientName: g.client.name,
        deadline: g.selectionDeadline!.toISOString().slice(0, 10),
      })),
    payments: data.payments.map((txRow) => ({
      id: txRow.id,
      clientName:
        txRow.contract?.client.name ??
        txRow.extraPhotoOrder?.gallery.client.name ??
        "Cliente",
      title:
        txRow.contract?.proposal.title ??
        txRow.extraPhotoOrder?.gallery.title ??
        "Cobrança",
      dueDate: txRow.dueDate.toISOString().slice(0, 10),
      amount: Number(txRow.grossAmount),
      status: txRow.status,
    })),
    blockedDates: parseBlockedDatesJson(data.photographer.blockedDatesJson),
  });

  return new Response(icsContent, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="enquadra-agenda.ics"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
