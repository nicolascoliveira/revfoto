"use server";

import type { ContractStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requirePhotographerSession } from "@/lib/auth-session";
import {
  SAMPLE_CONTRACT_DATA,
  renderAndHashContract,
} from "@/lib/contract-parser";
import { db, withServiceDb } from "@/lib/db";
import { getGatewayProvider } from "@/lib/payments/factory";
import { resolveGatewayContextForTransaction } from "@/services/gateway-connection.service";
import { contractTemplateSchema } from "@/lib/validators";
import type { CrudActionResult } from "@/app/(dashboard)/clients/actions";

export interface SerializedContractTemplate {
  id: string;
  title: string;
  bodyMarkdown: string;
  isDefault: boolean;
  updatedAt: string;
}

export interface SerializedContractRecord {
  id: string;
  proposalId: string;
  proposalToken: string;
  proposalTitle: string;
  clientName: string;
  clientCpf: string | null;
  clientEmail: string | null;
  status: ContractStatus;
  totalAmount: number;
  paidAmount: number;
  renderedContent: string;
  contentHashSha256: string;
  signedPdfUrl: string | null;
  signedAt: string | null;
  signerIp: string | null;
  signerUserAgent: string | null;
  createdAt: string;
}

export async function createContractTemplateAction(
  payload: Record<string, unknown>
): Promise<CrudActionResult<{ id: string }>> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = contractTemplateSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise o título e o texto do template antes de salvar.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const created = await db.$transaction(async (tx) => {
    const existingCount = await tx.contractTemplate.count({
      where: { photographerId },
    });
    const shouldBeDefault = parsed.data.isDefault || existingCount === 0;

    if (shouldBeDefault) {
      await tx.contractTemplate.updateMany({
        where: { photographerId, isDefault: true },
        data: { isDefault: false },
      });
    }

    return tx.contractTemplate.create({
      data: {
        photographerId,
        title: parsed.data.title.trim(),
        bodyMarkdown: parsed.data.bodyMarkdown.trim(),
        isDefault: shouldBeDefault,
      },
      select: { id: true },
    });
  });

  revalidatePath("/contracts");
  revalidatePath("/dashboard");

  return { success: true, data: { id: created.id } };
}

export async function updateContractTemplateAction(
  templateId: string,
  payload: Record<string, unknown>
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = contractTemplateSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos do template antes de atualizar.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const existing = await db.contractTemplate.findFirst({
    where: { id: templateId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Template não encontrado ou sem permissão de acesso.",
    };
  }

  await db.$transaction(async (tx) => {
    if (parsed.data.isDefault) {
      await tx.contractTemplate.updateMany({
        where: { photographerId, isDefault: true, NOT: { id: existing.id } },
        data: { isDefault: false },
      });
    }

    await tx.contractTemplate.update({
      where: { id: existing.id },
      data: {
        title: parsed.data.title.trim(),
        bodyMarkdown: parsed.data.bodyMarkdown.trim(),
        isDefault: parsed.data.isDefault,
      },
    });
  });

  revalidatePath("/contracts");
  revalidatePath("/dashboard");

  return { success: true };
}

export async function setDefaultContractTemplateAction(
  templateId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.contractTemplate.findFirst({
    where: { id: templateId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Template não encontrado ou sem permissão de acesso.",
    };
  }

  await db.$transaction(async (tx) => {
    await tx.contractTemplate.updateMany({
      where: { photographerId, isDefault: true },
      data: { isDefault: false },
    });
    await tx.contractTemplate.update({
      where: { id: existing.id },
      data: { isDefault: true },
    });
  });

  revalidatePath("/contracts");
  return { success: true };
}

export async function deleteContractTemplateAction(
  templateId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.contractTemplate.findFirst({
    where: { id: templateId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Template não encontrado ou sem permissão de acesso.",
    };
  }

  await db.contractTemplate.delete({
    where: { id: existing.id },
  });

  revalidatePath("/contracts");
  revalidatePath("/dashboard");

  return { success: true };
}

export async function duplicateContractTemplateAction(
  templateId: string
): Promise<CrudActionResult<{ id: string }>> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.contractTemplate.findFirst({
    where: { id: templateId, photographerId },
  });

  if (!existing) {
    return {
      success: false,
      error: "Template não encontrado ou sem permissão de acesso.",
    };
  }

  const created = await db.contractTemplate.create({
    data: {
      photographerId,
      title: `${existing.title} (Cópia)`.slice(0, 120),
      bodyMarkdown: existing.bodyMarkdown,
      isDefault: false,
    },
    select: { id: true },
  });

  revalidatePath("/contracts");
  revalidatePath("/dashboard");

  return { success: true, data: { id: created.id } };
}

export async function previewContractHashAction(
  bodyMarkdown: string
): Promise<{ renderedContent: string; contentHashSha256: string }> {
  await requirePhotographerSession();
  return renderAndHashContract(bodyMarkdown, SAMPLE_CONTRACT_DATA);
}

export async function updateContractStatusAction(
  contractId: string,
  nextStatus: "CANCELED" | "COMPLETED"
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.contract.findFirst({
    where: { id: contractId, photographerId },
    include: {
      proposal: { select: { id: true, publicToken: true } },
      payments: {
        where: { status: { in: ["PENDING", "OVERDUE"] } },
        select: {
          id: true,
          status: true,
          grossAmount: true,
          gatewayProvider: true,
          gatewayConnectionId: true,
          externalPaymentId: true,
          asaasPaymentId: true,
        },
      },
    },
  });

  if (!existing) {
    return {
      success: false,
      error: "Contrato não encontrado ou sem permissão de acesso.",
    };
  }

  if (existing.status === "CANCELED") {
    return {
      success: false,
      error: "Este contrato já foi cancelado.",
    };
  }

  if (nextStatus === "COMPLETED") {
    if (existing.status === "COMPLETED") {
      return { success: false, error: "Este contrato já está concluído." };
    }
    const totalAmount = Number(existing.totalAmount);
    const paidAmount = Number(existing.paidAmount);
    if (paidAmount + 0.01 < totalAmount) {
      return {
        success: false,
        error:
          "Ainda existe saldo financeiro pendente neste contrato. A conclusão manual requer quitação integral.",
      };
    }

    await withServiceDb(async (tx) =>
      tx.contract.update({
        where: { id: existing.id },
        data: { status: "COMPLETED" },
      })
    );
  } else {
    // Cancelamento de contrato e cobranças em aberto (best-effort no gateway externo)
    for (const payment of existing.payments) {
      const extId = payment.externalPaymentId || payment.asaasPaymentId;
      if (!extId) continue;
      try {
        const provider = payment.gatewayProvider ?? "ASAAS";
        const ctx = await resolveGatewayContextForTransaction({
          photographerId,
          gatewayProvider: provider,
          gatewayConnectionId: payment.gatewayConnectionId,
        });
        await getGatewayProvider(provider).cancelOrDeleteCharge(ctx, {
          externalPaymentId: extId,
          statusHint: payment.status,
          amount: Number(payment.grossAmount),
        });
      } catch {
        // Segue o cancelamento local mesmo se cobrança já tiver expirado no gateway
      }
    }

    await withServiceDb(async (tx) => {
      await tx.paymentTransaction.updateMany({
        where: {
          contractId: existing.id,
          status: { in: ["PENDING", "OVERDUE"] },
        },
        data: { status: "CANCELED" },
      });

      await tx.contract.update({
        where: { id: existing.id },
        data: { status: "CANCELED" },
      });

      await tx.proposal.update({
        where: { id: existing.proposal.id },
        data: { status: "CANCELED" },
      });
    });
  }

  try {
    revalidatePath("/contracts");
    revalidatePath("/proposals");
    revalidatePath("/finance");
    revalidatePath("/galleries");
    revalidatePath("/dashboard");
    revalidatePath(`/p/${existing.proposal.publicToken}`);
  } catch {
    // Contexto fora do Next.js (testes)
  }

  return { success: true };
}

