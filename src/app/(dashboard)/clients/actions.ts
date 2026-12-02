"use server";

import { revalidatePath } from "next/cache";
import { requirePhotographerSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  clientSchema,
  normalizeDigits,
  toE164Brazil,
} from "@/lib/validators";

export interface CrudActionResult<T = unknown> {
  success: boolean;
  error?: string;
  fieldErrors?: Record<string, string[]>;
  data?: T;
}

export interface ClientProposalHistoryItem {
  id: string;
  title: string;
  status: string;
  totalAmount: number;
  publicToken: string;
  createdAt: string;
}

export interface ClientContractHistoryItem {
  id: string;
  title: string;
  status: string;
  totalAmount: number;
  paidAmount: number;
  signedAt: string | null;
}

export interface ClientGalleryHistoryItem {
  id: string;
  title: string;
  status: string;
  mode: string;
  extraPhotosTotalAmount: number;
  publicToken: string;
}

export interface SerializedClient {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  cpf: string | null;
  rg: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  notes: string | null;
  createdAt: string;
  proposalsCount: number;
  contractsCount: number;
  galleriesCount: number;
  totalLtvBrl: number;
  extraPhotosRevenueBrl: number;
  proposalsHistory: ClientProposalHistoryItem[];
  contractsHistory: ClientContractHistoryItem[];
  galleriesHistory: ClientGalleryHistoryItem[];
}

function cleanOptional(value?: string): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function createClientAction(
  payload: Record<string, unknown>
): Promise<CrudActionResult<{ id: string }>> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = clientSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos destacados antes de salvar o cliente.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const cpfDigits = parsed.data.cpf ? normalizeDigits(parsed.data.cpf) : "";
  const zipDigits = parsed.data.zipCode
    ? normalizeDigits(parsed.data.zipCode)
    : "";

  const created = await db.client.create({
    data: {
      photographerId,
      name: parsed.data.name.trim(),
      email: cleanOptional(parsed.data.email),
      phone: toE164Brazil(parsed.data.phone),
      cpf: cpfDigits || null,
      rg: cleanOptional(parsed.data.rg),
      address: cleanOptional(parsed.data.address),
      city: cleanOptional(parsed.data.city),
      state: cleanOptional(parsed.data.state)?.toUpperCase() ?? null,
      zipCode: zipDigits || null,
      notes: cleanOptional(parsed.data.notes),
    },
    select: { id: true },
  });

  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return { success: true, data: { id: created.id } };
}

export async function updateClientAction(
  clientId: string,
  payload: Record<string, unknown>
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();
  const parsed = clientSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      error: "Revise os campos destacados antes de atualizar o cliente.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const existing = await db.client.findFirst({
    where: { id: clientId, photographerId },
    select: { id: true },
  });

  if (!existing) {
    return {
      success: false,
      error: "Cliente não encontrado ou sem permissão de acesso.",
    };
  }

  const cpfDigits = parsed.data.cpf ? normalizeDigits(parsed.data.cpf) : "";
  const zipDigits = parsed.data.zipCode
    ? normalizeDigits(parsed.data.zipCode)
    : "";

  await db.client.update({
    where: { id: existing.id },
    data: {
      name: parsed.data.name.trim(),
      email: cleanOptional(parsed.data.email),
      phone: toE164Brazil(parsed.data.phone),
      cpf: cpfDigits || null,
      rg: cleanOptional(parsed.data.rg),
      address: cleanOptional(parsed.data.address),
      city: cleanOptional(parsed.data.city),
      state: cleanOptional(parsed.data.state)?.toUpperCase() ?? null,
      zipCode: zipDigits || null,
      notes: cleanOptional(parsed.data.notes),
    },
  });

  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return { success: true };
}

export async function deleteClientAction(
  clientId: string
): Promise<CrudActionResult> {
  const { photographerId } = await requirePhotographerSession();

  const existing = await db.client.findFirst({
    where: { id: clientId, photographerId },
    select: {
      id: true,
      _count: {
        select: {
          proposals: true,
          contracts: true,
          galleries: true,
        },
      },
    },
  });

  if (!existing) {
    return {
      success: false,
      error: "Cliente não encontrado ou sem permissão de acesso.",
    };
  }

  const totalLinks =
    existing._count.proposals +
    existing._count.contracts +
    existing._count.galleries;

  if (totalLinks > 0) {
    return {
      success: false,
      error:
        "Não é possível excluir este cliente porque ele já possui orçamentos, contratos ou galerias vinculados.",
    };
  }

  await db.client.delete({
    where: { id: existing.id },
  });

  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return { success: true };
}

