"use server";

import type {
  ContractStatus,
  EntryPaymentType,
  ProposalStatus,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requirePhotographerSession } from "@/lib/auth-session";
import { serializeAddonsJson, type ProposalAddonItem } from "@/lib/addons";
import { parseBlockedDatesJson } from "@/lib/calendar-ics";
import { generatePublicBearerToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  proposalSchema,
  servicePackageSchema,
} from "@/lib/validators";
import { calculateProposalEntry } from "@/services/pricing.service";
import { notifyProposalSent } from "@/services/notification.service";
import type { CrudActionResult } from "@/app/(dashboard)/clients/actions";

export interface SerializedServicePackage {
  id: string;
  name: string;
  description: string | null;
  basePrice: number;
  includedPhotosCount: number;
  defaultExtraPhotoPrice: number;
  optionalAddons: ProposalAddonItem[];
  active: boolean;
  createdAt: string;
}

export interface SerializedProposal {
  id: string;
  publicToken: string;
  title: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  eventDate: string | null;
  eventLocation: string | null;
  validUntil: string;
  status: ProposalStatus;
  totalAmount: number;
  includedPhotosCount: number;
  extraPhotoUnitPrice: number;
  entryPaymentType: EntryPaymentType;
  entryValueConfig: number;
  calculatedEntryAmount: number;
  remainingInstallments: number;
  allowCreditCard: boolean;
  maxCardInstallments: number;
  optionalAddons: ProposalAddonItem[];
  selectedAddonIds: string[];
  contractTemplateId: string | null;
  contractId: string | null;
  contractStatus: ContractStatus | null;
  createdAt: string;
}

export interface ProposalClientOption {
  id: string;
  name: string;
  phone: string;
  cpf: string | null;
}

export interface ProposalTemplateOption {
  id: string;
  title: string;
  isDefault: boolean;
}

export async function createServicePackageAction(
  payload: Record<string, unknown>
): Promise<CrudActionResult<{ id: string }>> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = servicePackageSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos destacados antes de salvar o pacote.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const created = await db.servicePackage.create({
    data: {
      photographerId,
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      basePrice: parsed.data.basePrice.toFixed(2),
      includedPhotosCount: parsed.data.includedPhotosCount,
      defaultExtraPhotoPrice: parsed.data.defaultExtraPhotoPrice.toFixed(2),
      optionalAddonsJson: serializeAddonsJson(parsed.data.optionalAddons),
      active: parsed.data.active,
    },
    select: { id: true },
  });

  revalidatePath("/proposals");
  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return { success: true, data: { id: created.id } };
}

export async function updateServicePackageAction(
  packageId: string,
  payload: Record<string, unknown>
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = servicePackageSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos destacados antes de atualizar o pacote.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const existing = await db.servicePackage.findFirst({
    where: { id: packageId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Pacote não encontrado ou sem permissão de acesso.",
    };
  }

  await db.servicePackage.update({
    where: { id: existing.id },
    data: {
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      basePrice: parsed.data.basePrice.toFixed(2),
      includedPhotosCount: parsed.data.includedPhotosCount,
      defaultExtraPhotoPrice: parsed.data.defaultExtraPhotoPrice.toFixed(2),
      optionalAddonsJson: serializeAddonsJson(parsed.data.optionalAddons),
      active: parsed.data.active,
    },
  });

  revalidatePath("/proposals");
  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return { success: true };
}

export async function toggleServicePackageActiveAction(
  packageId: string,
  active: boolean
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.servicePackage.findFirst({
    where: { id: packageId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Pacote não encontrado ou sem permissão de acesso.",
    };
  }

  await db.servicePackage.update({
    where: { id: existing.id },
    data: { active },
  });

  revalidatePath("/proposals");
  return { success: true };
}

export async function deleteServicePackageAction(
  packageId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.servicePackage.findFirst({
    where: { id: packageId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Pacote não encontrado ou sem permissão de acesso.",
    };
  }

  await db.servicePackage.delete({
    where: { id: existing.id },
  });

  revalidatePath("/proposals");
  revalidatePath("/dashboard");

  return { success: true };
}

export async function duplicateServicePackageAction(
  packageId: string
): Promise<CrudActionResult<{ id: string }>> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.servicePackage.findFirst({
    where: { id: packageId, photographerId },
  });

  if (!existing) {
    return {
      success: false,
      error: "Pacote não encontrado ou sem permissão de acesso.",
    };
  }

  const copyTitle = `${existing.name} (Cópia)`.slice(0, 120);
  const created = await db.servicePackage.create({
    data: {
      photographerId,
      name: copyTitle,
      description: existing.description,
      basePrice: existing.basePrice,
      includedPhotosCount: existing.includedPhotosCount,
      defaultExtraPhotoPrice: existing.defaultExtraPhotoPrice,
      optionalAddonsJson: existing.optionalAddonsJson,
      active: true,
    },
    select: { id: true },
  });

  revalidatePath("/proposals");
  revalidatePath("/dashboard");

  return { success: true, data: { id: created.id } };
}

function parseUtcDateStart(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00.000Z`);
}

function parseUtcDateEnd(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59.999Z`);
}

async function checkBlockedEventDate(
  photographerId: string,
  eventDate?: string | null
): Promise<string | null> {
  const cleanDate = eventDate?.trim();
  if (!cleanDate) return null;

  const row = await db.photographer.findUnique({
    where: { id: photographerId },
    select: { blockedDatesJson: true },
  });
  const blocked = parseBlockedDatesJson(row?.blockedDatesJson);
  const hit = blocked.find((item) => item.date === cleanDate);
  if (!hit) return null;
  return hit.reason;
}

export async function createProposalAction(
  payload: Record<string, unknown>
): Promise<CrudActionResult<{ id: string; publicToken: string }>> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = proposalSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos do orçamento antes de emitir a proposta.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const data = parsed.data;

  const client = await db.client.findFirst({
    where: { id: data.clientId, photographerId },
    select: { id: true, name: true, phone: true, email: true },
  });

  if (!client) {
    return {
      success: false,
      error: "Cliente selecionado não pertence ao seu estúdio.",
    };
  }

  const blockedReason = await checkBlockedEventDate(
    photographerId,
    data.eventDate
  );
  if (blockedReason !== null) {
    return {
      success: false,
      error: `Esta data (${data.eventDate}) está bloqueada na agenda do estúdio${blockedReason ? ` (${blockedReason})` : ""}.`,
      fieldErrors: { eventDate: ["Data bloqueada na agenda do estúdio."] },
    };
  }

  let resolvedTemplateId: string | null = null;
  if (data.contractTemplateId) {
    const template = await db.contractTemplate.findFirst({
      where: { id: data.contractTemplateId, photographerId },
      select: { id: true },
    });
    if (!template) {
      return {
        success: false,
        error: "Template de contrato inválido ou sem permissão.",
      };
    }
    resolvedTemplateId = template.id;
  } else {
    const defaultTpl = await db.contractTemplate.findFirst({
      where: { photographerId, isDefault: true },
      select: { id: true },
    });
    resolvedTemplateId = defaultTpl?.id ?? null;
  }

  const normalizedEntryConfig =
    data.entryPaymentType === "FULL_AMOUNT" ? 100 : data.entryValueConfig;
  const normalizedRemainingInstallments =
    data.entryPaymentType === "FULL_AMOUNT" ? 1 : data.remainingInstallments;

  const { entryAmount } = calculateProposalEntry(
    data.totalAmount,
    data.entryPaymentType,
    normalizedEntryConfig
  );

  const created = await db.proposal.create({
    data: {
      photographerId,
      clientId: client.id,
      publicToken: generatePublicBearerToken(),
      title: data.title.trim(),
      eventDate: data.eventDate ? parseUtcDateStart(data.eventDate) : null,
      eventLocation: data.eventLocation?.trim() || null,
      validUntil: parseUtcDateEnd(data.validUntil),
      status: "SENT",
      totalAmount: data.totalAmount.toFixed(2),
      includedPhotosCount: data.includedPhotosCount,
      extraPhotoUnitPrice: data.extraPhotoUnitPrice.toFixed(2),
      entryPaymentType: data.entryPaymentType,
      entryValueConfig: normalizedEntryConfig.toFixed(2),
      calculatedEntryAmount: entryAmount.toFixed(2),
      remainingInstallments: normalizedRemainingInstallments,
      allowCreditCard: data.allowCreditCard,
      maxCardInstallments: data.allowCreditCard ? data.maxCardInstallments : 1,
      optionalAddonsJson: serializeAddonsJson(data.optionalAddons),
      contractTemplateId: resolvedTemplateId,
    },
    select: { id: true, publicToken: true },
  });

  const studio = await db.photographer.findUnique({
    where: { id: photographerId },
    select: { name: true, studioName: true },
  });

  await notifyProposalSent({
    photographerId,
    studioName: studio?.studioName,
    photographerName: studio?.name || "Estúdio",
    clientName: client.name,
    clientPhone: client.phone,
    clientEmail: client.email,
    proposalTitle: data.title.trim(),
    proposalToken: created.publicToken,
    totalAmount: data.totalAmount,
    entryAmount,
  });

  revalidatePath("/proposals");
  revalidatePath("/clients");
  revalidatePath("/dashboard");
  revalidatePath("/settings");

  return {
    success: true,
    data: { id: created.id, publicToken: created.publicToken },
  };
}

export async function updateProposalAction(
  proposalId: string,
  payload: Record<string, unknown>
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = proposalSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos do orçamento antes de atualizar.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const existing = await db.proposal.findFirst({
    where: { id: proposalId, photographerId },
    include: { contract: { select: { id: true } } },
  });

  if (!existing) {
    return {
      success: false,
      error: "Orçamento não encontrado ou sem permissão de acesso.",
    };
  }

  if (existing.status === "ACCEPTED" || existing.contract) {
    return {
      success: false,
      error: "Não é possível editar um orçamento já aprovado/assinado pelo cliente.",
    };
  }

  const data = parsed.data;
  const client = await db.client.findFirst({
    where: { id: data.clientId, photographerId },
    select: { id: true, name: true, phone: true, email: true },
  });

  if (!client) {
    return {
      success: false,
      error: "Cliente selecionado não pertence ao seu estúdio.",
    };
  }

  const blockedReason = await checkBlockedEventDate(
    photographerId,
    data.eventDate
  );
  if (blockedReason !== null) {
    return {
      success: false,
      error: `Esta data (${data.eventDate}) está bloqueada na agenda do estúdio${blockedReason ? ` (${blockedReason})` : ""}.`,
      fieldErrors: { eventDate: ["Data bloqueada na agenda do estúdio."] },
    };
  }

  let resolvedTemplateId: string | null = null;
  if (data.contractTemplateId) {
    const template = await db.contractTemplate.findFirst({
      where: { id: data.contractTemplateId, photographerId },
      select: { id: true },
    });
    if (!template) {
      return {
        success: false,
        error: "Template de contrato inválido ou sem permissão.",
      };
    }
    resolvedTemplateId = template.id;
  }

  const normalizedEntryConfig =
    data.entryPaymentType === "FULL_AMOUNT" ? 100 : data.entryValueConfig;
  const normalizedRemainingInstallments =
    data.entryPaymentType === "FULL_AMOUNT" ? 1 : data.remainingInstallments;

  const { entryAmount } = calculateProposalEntry(
    data.totalAmount,
    data.entryPaymentType,
    normalizedEntryConfig
  );

  const reactivatedFromExpired = existing.status === "EXPIRED";

  await db.proposal.update({
    where: { id: existing.id },
    data: {
      clientId: client.id,
      title: data.title.trim(),
      eventDate: data.eventDate ? parseUtcDateStart(data.eventDate) : null,
      eventLocation: data.eventLocation?.trim() || null,
      validUntil: parseUtcDateEnd(data.validUntil),
      status: reactivatedFromExpired ? "SENT" : existing.status,
      totalAmount: data.totalAmount.toFixed(2),
      includedPhotosCount: data.includedPhotosCount,
      extraPhotoUnitPrice: data.extraPhotoUnitPrice.toFixed(2),
      entryPaymentType: data.entryPaymentType,
      entryValueConfig: normalizedEntryConfig.toFixed(2),
      calculatedEntryAmount: entryAmount.toFixed(2),
      remainingInstallments: normalizedRemainingInstallments,
      allowCreditCard: data.allowCreditCard,
      maxCardInstallments: data.allowCreditCard ? data.maxCardInstallments : 1,
      optionalAddonsJson: serializeAddonsJson(data.optionalAddons),
      contractTemplateId: resolvedTemplateId,
    },
  });

  if (reactivatedFromExpired) {
    const studio = await db.photographer.findUnique({
      where: { id: photographerId },
      select: { name: true, studioName: true },
    });
    const minuteBucket = Math.floor(Date.now() / 60_000);
    await notifyProposalSent({
      photographerId,
      studioName: studio?.studioName,
      photographerName: studio?.name || "Estúdio",
      clientName: client.name,
      clientPhone: client.phone,
      clientEmail: client.email,
      proposalTitle: data.title.trim(),
      proposalToken: existing.publicToken,
      totalAmount: data.totalAmount,
      entryAmount,
      dedupKeyOverride: `proposal_reactivated:${existing.id}:${minuteBucket}:CLIENT`,
    });
  }

  revalidatePath("/proposals");
  revalidatePath(`/p/${existing.publicToken}`);
  revalidatePath("/dashboard");
  revalidatePath("/settings");

  return { success: true };
}

export async function resendProposalNotificationAction(
  proposalId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.proposal.findFirst({
    where: { id: proposalId, photographerId },
    include: {
      client: { select: { name: true, phone: true, email: true } },
      contract: { select: { id: true } },
    },
  });

  if (!existing) {
    return {
      success: false,
      error: "Orçamento não encontrado ou sem permissão de acesso.",
    };
  }

  if (existing.status === "CANCELED") {
    return {
      success: false,
      error: "Não é possível reenviar um orçamento cancelado.",
    };
  }

  if (existing.status === "ACCEPTED" || existing.contract) {
    return {
      success: false,
      error: "Este orçamento já possui contrato assinado pelo cliente.",
    };
  }

  if (
    existing.status === "EXPIRED" ||
    existing.validUntil.getTime() < Date.now()
  ) {
    return {
      success: false,
      error:
        "A validade deste orçamento encerrou. Edite a data de validade para reativar e enviar ao cliente.",
    };
  }

  if (existing.status === "DRAFT") {
    await db.proposal.update({
      where: { id: existing.id },
      data: { status: "SENT" },
    });
  }

  const studio = await db.photographer.findUnique({
    where: { id: photographerId },
    select: { name: true, studioName: true },
  });

  const minuteBucket = Math.floor(Date.now() / 60_000);
  await notifyProposalSent({
    photographerId,
    studioName: studio?.studioName,
    photographerName: studio?.name || "Estúdio",
    clientName: existing.client.name,
    clientPhone: existing.client.phone,
    clientEmail: existing.client.email,
    proposalTitle: existing.title,
    proposalToken: existing.publicToken,
    totalAmount: Number(existing.totalAmount),
    entryAmount: Number(existing.calculatedEntryAmount),
    dedupKeyOverride: `proposal_resend:${existing.id}:${minuteBucket}:CLIENT`,
  });

  revalidatePath("/proposals");
  revalidatePath("/settings");
  return { success: true };
}

export async function cancelProposalAction(
  proposalId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.proposal.findFirst({
    where: { id: proposalId, photographerId },
    include: { contract: { select: { id: true } } },
  });

  if (!existing) {
    return {
      success: false,
      error: "Orçamento não encontrado ou sem permissão.",
    };
  }

  if (existing.contract) {
    return {
      success: false,
      error: "Orçamentos com contrato assinado devem ser gerenciados na aba Contratos.",
    };
  }

  await db.proposal.update({
    where: { id: existing.id },
    data: { status: "CANCELED" },
  });

  revalidatePath("/proposals");
  revalidatePath(`/p/${existing.publicToken}`);
  revalidatePath("/dashboard");

  return { success: true };
}

export async function deleteProposalAction(
  proposalId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.proposal.findFirst({
    where: { id: proposalId, photographerId },
    include: { contract: { select: { id: true } } },
  });

  if (!existing) {
    return {
      success: false,
      error: "Orçamento não encontrado ou sem permissão.",
    };
  }

  if (existing.contract) {
    return {
      success: false,
      error: "Este orçamento possui contrato assinado vinculado e não pode ser excluído.",
    };
  }

  await db.proposal.delete({
    where: { id: existing.id },
  });

  revalidatePath("/proposals");
  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return { success: true };
}

export async function duplicateProposalAction(
  proposalId: string
): Promise<CrudActionResult<{ id: string; publicToken: string }>> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.proposal.findFirst({
    where: { id: proposalId, photographerId },
  });

  if (!existing) {
    return {
      success: false,
      error: "Orçamento não encontrado ou sem permissão.",
    };
  }

  const nextValidIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const created = await db.proposal.create({
    data: {
      photographerId,
      clientId: existing.clientId,
      publicToken: generatePublicBearerToken(),
      title: `${existing.title} (Cópia)`.slice(0, 150),
      eventDate: existing.eventDate,
      eventLocation: existing.eventLocation,
      validUntil: parseUtcDateEnd(nextValidIso),
      status: "SENT",
      totalAmount: existing.totalAmount,
      includedPhotosCount: existing.includedPhotosCount,
      extraPhotoUnitPrice: existing.extraPhotoUnitPrice,
      entryPaymentType: existing.entryPaymentType,
      entryValueConfig: existing.entryValueConfig,
      calculatedEntryAmount: existing.calculatedEntryAmount,
      remainingInstallments: existing.remainingInstallments,
      allowCreditCard: existing.allowCreditCard,
      maxCardInstallments: existing.maxCardInstallments,
      optionalAddonsJson: existing.optionalAddonsJson,
      selectedAddonIdsJson: null,
      contractTemplateId: existing.contractTemplateId,
    },
    select: { id: true, publicToken: true },
  });

  revalidatePath("/proposals");
  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return {
    success: true,
    data: { id: created.id, publicToken: created.publicToken },
  };
}

