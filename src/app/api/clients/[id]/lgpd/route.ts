import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db, withServiceDb } from "@/lib/db";
import { deleteStorageObjects } from "@/lib/r2";
import { buildSignedContractPdfStorageKey } from "@/services/contract-pdf.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;
  const { id } = await context.params;

  const client = await db.client.findFirst({
    where: { id, photographerId },
    include: {
      proposals: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          status: true,
          totalAmount: true,
          eventDate: true,
          eventLocation: true,
          createdAt: true,
        },
      },
      contracts: {
        orderBy: { createdAt: "desc" },
        include: {
          payments: {
            orderBy: { dueDate: "asc" },
            select: {
              id: true,
              origin: true,
              method: true,
              status: true,
              grossAmount: true,
              dueDate: true,
              paidAt: true,
            },
          },
        },
      },
      galleries: {
        orderBy: { createdAt: "desc" },
        include: {
          extraPhotoOrders: {
            select: {
              id: true,
              extraPhotosCount: true,
              totalAmount: true,
              status: true,
              createdAt: true,
              paidAt: true,
            },
          },
        },
      },
    },
  });

  if (!client) {
    return NextResponse.json(
      { error: "Cliente não encontrado neste estúdio." },
      { status: 404 }
    );
  }

  const messageLogs = await db.messageLog.findMany({
    where: {
      photographerId,
      OR: [
        { recipientPhone: client.phone },
        ...(client.email ? [{ recipientEmail: client.email }] : []),
      ],
    },
    orderBy: { sentAt: "desc" },
    take: 100,
    select: {
      id: true,
      channel: true,
      triggerEvent: true,
      status: true,
      sentAt: true,
    },
  });

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    lawReference: "LGPD Art. 18 (Portabilidade e Acesso aos Dados Pessoais)",
    client: {
      id: client.id,
      name: client.name,
      email: client.email,
      phone: client.phone,
      cpf: client.cpf,
      rg: client.rg,
      address: client.address,
      city: client.city,
      state: client.state,
      zipCode: client.zipCode,
      notes: client.notes,
      createdAt: client.createdAt.toISOString(),
      updatedAt: client.updatedAt.toISOString(),
    },
    proposals: client.proposals.map((p) => ({
      ...p,
      totalAmount: Number(p.totalAmount),
      eventDate: p.eventDate ? p.eventDate.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
    })),
    contracts: client.contracts.map((c) => ({
      id: c.id,
      status: c.status,
      totalAmount: Number(c.totalAmount),
      paidAmount: Number(c.paidAmount),
      signedAt: c.signedAt ? c.signedAt.toISOString() : null,
      signerIp: c.signerIp,
      createdAt: c.createdAt.toISOString(),
    })),
    payments: client.contracts.flatMap((c) =>
      c.payments.map((pay) => ({
        ...pay,
        contractId: c.id,
        grossAmount: Number(pay.grossAmount),
        dueDate: pay.dueDate.toISOString(),
        paidAt: pay.paidAt ? pay.paidAt.toISOString() : null,
      }))
    ),
    galleries: client.galleries.map((g) => ({
      id: g.id,
      title: g.title,
      mode: g.mode,
      status: g.status,
      totalSelectedCount: g.totalSelectedCount,
      extraSelectedCount: g.extraSelectedCount,
      extraPhotosTotalAmount: Number(g.extraPhotosTotalAmount),
      createdAt: g.createdAt.toISOString(),
      extraOrders: g.extraPhotoOrders.map((o) => ({
        ...o,
        totalAmount: Number(o.totalAmount),
        createdAt: o.createdAt.toISOString(),
        paidAt: o.paidAt ? o.paidAt.toISOString() : null,
      })),
    })),
    messageLogs: messageLogs.map((m) => ({
      ...m,
      sentAt: m.sentAt.toISOString(),
    })),
  };

  return new Response(JSON.stringify(exportPayload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="lgpd-cliente-${client.id}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;
  const { id } = await context.params;

  const client = await db.client.findFirst({
    where: { id, photographerId },
    select: {
      id: true,
      email: true,
      phone: true,
      proposals: { select: { id: true } },
      contracts: { select: { id: true } },
    },
  });

  if (!client) {
    return NextResponse.json(
      { error: "Cliente não encontrado neste estúdio." },
      { status: 404 }
    );
  }

  const anonymized = await withServiceDb(async (tx) => {
    const updatedClient = await tx.client.update({
      where: { id: client.id },
      data: {
        name: "Titular Anonimizado (LGPD)",
        email: null,
        phone: "00000000000",
        cpf: null,
        rg: null,
        address: null,
        city: null,
        state: null,
        zipCode: null,
        notes: "Dados pessoais anonimizados via solicitação LGPD",
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        cpf: true,
        rg: true,
        address: true,
        city: true,
        state: true,
        zipCode: true,
        notes: true,
      },
    });

    for (const prop of client.proposals) {
      await tx.proposal.update({
        where: { id: prop.id },
        data: {
          publicToken: `anon_${crypto.randomBytes(16).toString("hex")}`,
        },
      });
    }

    const messageOr: Array<{ recipientEmail?: string; recipientPhone?: string }> =
      [];
    if (client.email) {
      messageOr.push({ recipientEmail: client.email });
    }
    if (client.phone && client.phone !== "00000000000") {
      messageOr.push({ recipientPhone: client.phone });
    }
    if (messageOr.length > 0) {
      await tx.messageLog.updateMany({
        where: {
          photographerId,
          OR: messageOr,
        },
        data: {
          recipientPhone: null,
          recipientEmail: null,
          contentSent: "[Conteúdo anonimizado via LGPD]",
        },
      });
    }

    return updatedClient;
  });

  if (client.contracts.length > 0) {
    await deleteStorageObjects(
      client.contracts.map((c) => ({
        bucket: "private" as const,
        key: buildSignedContractPdfStorageKey(photographerId, c.id),
      }))
    ).catch(() => undefined);
  }

  try {
    revalidatePath("/clients");
  } catch {
    // Em testes fora do runtime Next
  }

  return NextResponse.json({
    ok: true,
    anonymized: true,
    client: anonymized,
  });
}
