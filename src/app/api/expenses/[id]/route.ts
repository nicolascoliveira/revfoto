import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { eventExpenseSchema } from "@/lib/validators";

function parseUtcDateMidday(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00.000Z`);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const { id } = await context.params;
  const existing = await db.eventExpense.findFirst({
    where: { id, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return NextResponse.json(
      { error: "Despesa não encontrada neste estúdio." },
      { status: 404 }
    );
  }

  const raw = await request.json().catch(() => null);
  const parsed = eventExpenseSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Revise os dados da despesa antes de atualizar.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const contractId = data.contractId?.trim() || null;

  let contractMeta: { title: string; clientName: string } | null = null;
  if (contractId) {
    const contract = await db.contract.findFirst({
      where: { id: contractId, photographerId },
      select: {
        id: true,
        proposal: { select: { title: true } },
        client: { select: { name: true } },
      },
    });
    if (!contract) {
      return NextResponse.json(
        { error: "Contrato selecionado não pertence ao seu estúdio." },
        { status: 404 }
      );
    }
    contractMeta = {
      title: contract.proposal.title,
      clientName: contract.client.name,
    };
  }

  const updated = await db.eventExpense.update({
    where: { id: existing.id },
    data: {
      contractId,
      description: data.description.trim(),
      category: data.category,
      amount: data.amount.toFixed(2),
      incurredAt: parseUtcDateMidday(data.incurredAt),
    },
    select: {
      id: true,
      description: true,
      category: true,
      amount: true,
      incurredAt: true,
      createdAt: true,
      contractId: true,
    },
  });

  revalidatePath("/dashboard");
  revalidatePath("/finance");

  return NextResponse.json({
    expense: {
      id: updated.id,
      description: updated.description,
      category: updated.category,
      amount: Number(updated.amount),
      incurredAt: updated.incurredAt.toISOString().slice(0, 10),
      createdAt: updated.createdAt.toISOString(),
      contractId: updated.contractId,
      contractTitle: contractMeta?.title ?? null,
      clientName: contractMeta?.clientName ?? null,
    },
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const { id } = await context.params;
  const existing = await db.eventExpense.findFirst({
    where: { id, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return NextResponse.json(
      { error: "Despesa não encontrada neste estúdio." },
      { status: 404 }
    );
  }

  await db.eventExpense.delete({
    where: { id: existing.id },
  });

  revalidatePath("/dashboard");
  revalidatePath("/finance");

  return NextResponse.json({ ok: true, id: existing.id });
}

