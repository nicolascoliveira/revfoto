import type { EntryPaymentType } from "@prisma/client";
import { calculateProposalEntry } from "@/services/pricing.service";

export interface ProposalAddonItem {
  id: string;
  title: string;
  description?: string;
  price: number;
}

export function parseAddonsJson(
  raw: string | null | undefined
): ProposalAddonItem[] {
  if (!raw || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: ProposalAddonItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === "string" ? obj.id.trim() : "";
      const title = typeof obj.title === "string" ? obj.title.trim() : "";
      const priceNum = Number(obj.price);
      const description =
        typeof obj.description === "string" && obj.description.trim()
          ? obj.description.trim().slice(0, 240)
          : undefined;
      if (id && title && Number.isFinite(priceNum) && priceNum >= 0) {
        items.push({
          id: id.slice(0, 64),
          title: title.slice(0, 120),
          ...(description ? { description } : {}),
          price: Number(priceNum.toFixed(2)),
        });
      }
    }
    return items.slice(0, 20);
  } catch {
    return [];
  }
}

export function parseSelectedAddonIdsJson(
  raw: string | null | undefined
): string[] {
  if (!raw || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim())
      .slice(0, 20);
  } catch {
    return [];
  }
}

export function serializeAddonsJson(
  items: ProposalAddonItem[] | undefined | null
): string | null {
  if (!items || items.length === 0) return null;
  const clean = items
    .map((item) => ({
      id: item.id.trim().slice(0, 64),
      title: item.title.trim().slice(0, 120),
      ...(item.description?.trim()
        ? { description: item.description.trim().slice(0, 240) }
        : {}),
      price: Number(Math.max(0, Number(item.price) || 0).toFixed(2)),
    }))
    .filter((item) => item.id && item.title)
    .slice(0, 20);
  return clean.length > 0 ? JSON.stringify(clean) : null;
}

export function computeProposalTotalsWithAddons(params: {
  baseTotalAmount: number;
  optionalAddons: ProposalAddonItem[];
  selectedAddonIds: string[];
  entryPaymentType: EntryPaymentType;
  entryValueConfig: number;
}): {
  selectedAddons: ProposalAddonItem[];
  addonsTotal: number;
  effectiveTotalAmount: number;
  entryAmount: number;
  remainingAmount: number;
} {
  const selectedSet = new Set(params.selectedAddonIds);
  const selectedAddons = params.optionalAddons.filter((item) =>
    selectedSet.has(item.id)
  );
  const addonsTotal = Number(
    selectedAddons.reduce((sum, item) => sum + item.price, 0).toFixed(2)
  );
  const effectiveTotalAmount = Number(
    Math.max(0.01, params.baseTotalAmount + addonsTotal).toFixed(2)
  );
  const { entryAmount, remainingAmount } = calculateProposalEntry(
    effectiveTotalAmount,
    params.entryPaymentType,
    params.entryValueConfig
  );

  return {
    selectedAddons,
    addonsTotal,
    effectiveTotalAmount,
    entryAmount,
    remainingAmount,
  };
}
