import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { withApiIdempotency } from "@/lib/idempotency";
import { eventExpenseSchema } from "@/lib/validators";

function parseUtcDateMidday(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00.000Z`);
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes sem contexto Next.js
  }
}

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const expenses = await db.eventExpense.findMany({
    where: { photographerId },
    orderBy: [{ incurredAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      description: true,
      category: true,
      amount: true,
      incurredAt: true,
      createdAt: true,
      contractId: true,
      contract: {
        select: {
          proposal: { select: { title: true } },
          client: { select: { name: true } },
        },
      },
    },
  });

  return NextResponse.json({
    expenses: expenses.map((item) => ({
      id: item.id,
      description: item.description,
      category: item.category,
      amount: Number(item.amount),
      incurredAt: item.incurredAt.toISOString().slice(0, 10),
      createdAt: item.createdAt.toISOString(),
      contractId: item.contractId,
      contractTitle: item.contract?.proposal.title ?? null,
      clientName: item.contract?.client.name ?? null,
    })),
  });
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const raw = await request.json().catch(() => null);
  const parsed = eventExpenseSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Revise os campos da despesa antes de salvar.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/expenses:tenant_${photographerId}`,
      body: data,
    },
    async () => {
      const contractId = data.contractId?.trim() || null;

      let contractMeta: {
        title: string;
        clientName: string;
      } | null = null;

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
            { error: "Contrato selecionado não encontrado para este estúdio." },
            { status: 404 }
          );
        }
        contractMeta = {
          title: contract.proposal.title,
          clientName: contract.client.name,
        };
      }

      const created = await db.eventExpense.create({
        data: {
          photographerId,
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

      safeRevalidatePath("/dashboard");
      safeRevalidatePath("/finance");

      return NextResponse.json(
        {
          expense: {
            id: created.id,
            description: created.description,
            category: created.category,
            amount: Number(created.amount),
            incurredAt: created.incurredAt.toISOString().slice(0, 10),
            createdAt: created.createdAt.toISOString(),
            contractId: created.contractId,
            contractTitle: contractMeta?.title ?? null,
            clientName: contractMeta?.clientName ?? null,
          },
        },
        { status: 201 }
      );
    }
  );
}
