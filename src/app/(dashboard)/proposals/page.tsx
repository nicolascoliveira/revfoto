import type { Metadata } from "next";
import { PackagesManager } from "@/components/proposals/packages-manager";
import { parseAddonsJson, parseSelectedAddonIdsJson } from "@/lib/addons";
import { requirePhotographerSession } from "@/lib/auth-session";
import { isValidIsoDay, parseBlockedDatesJson } from "@/lib/calendar-ics";
import { db } from "@/lib/db";
import type {
  ProposalClientOption,
  ProposalTemplateOption,
  SerializedProposal,
  SerializedServicePackage,
} from "@/app/(dashboard)/proposals/actions";

export const metadata: Metadata = {
  title: "Orçamentos & Pacotes",
};

export default async function ProposalsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    tab?: string;
    new?: string;
    clientId?: string;
    date?: string;
  }>;
}) {
  const { photographerId } = await requirePhotographerSession();
  const resolvedParams = searchParams ? await searchParams : undefined;
  const defaultTab =
    resolvedParams?.tab === "packages" ? "packages" : "proposals";
  const initialCreateProposalOpen = resolvedParams?.new === "1";
  const initialNewProposalClientId = resolvedParams?.clientId ?? null;
  const initialNewProposalDate =
    resolvedParams?.date && isValidIsoDay(resolvedParams.date)
      ? resolvedParams.date
      : null;

  const [photographerRow, packages, proposals, clients, templates] =
    await Promise.all([
      db.photographer.findUnique({
        where: { id: photographerId },
        select: { blockedDatesJson: true },
      }),
      db.servicePackage.findMany({
        where: { photographerId },
        orderBy: [{ active: "desc" }, { createdAt: "desc" }],
      }),
      db.proposal.findMany({
        where: { photographerId },
        include: {
          client: { select: { id: true, name: true, phone: true } },
          contract: { select: { id: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.client.findMany({
        where: { photographerId },
        select: { id: true, name: true, phone: true, cpf: true },
        orderBy: { name: "asc" },
      }),
      db.contractTemplate.findMany({
        where: { photographerId },
        select: { id: true, title: true, isDefault: true },
        orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      }),
    ]);

  const blockedDates = parseBlockedDatesJson(photographerRow?.blockedDatesJson);
  const bookedEventDates = Array.from(
    new Set(
      proposals
        .filter((p) => p.status === "ACCEPTED" && Boolean(p.eventDate))
        .map((p) => p.eventDate!.toISOString().slice(0, 10))
    )
  );

  const initialPackages: SerializedServicePackage[] = packages.map((pkg) => ({
    id: pkg.id,
    name: pkg.name,
    description: pkg.description,
    basePrice: Number(pkg.basePrice),
    includedPhotosCount: pkg.includedPhotosCount,
    defaultExtraPhotoPrice: Number(pkg.defaultExtraPhotoPrice),
    optionalAddons: parseAddonsJson(pkg.optionalAddonsJson),
    active: pkg.active,
    createdAt: pkg.createdAt.toISOString(),
  }));

  const initialProposals: SerializedProposal[] = proposals.map((prop) => ({
    id: prop.id,
    publicToken: prop.publicToken,
    title: prop.title,
    clientId: prop.clientId,
    clientName: prop.client.name,
    clientPhone: prop.client.phone,
    eventDate: prop.eventDate ? prop.eventDate.toISOString() : null,
    eventLocation: prop.eventLocation,
    validUntil: prop.validUntil.toISOString(),
    status: prop.status,
    totalAmount: Number(prop.totalAmount),
    includedPhotosCount: prop.includedPhotosCount,
    extraPhotoUnitPrice: Number(prop.extraPhotoUnitPrice),
    entryPaymentType: prop.entryPaymentType,
    entryValueConfig: Number(prop.entryValueConfig),
    calculatedEntryAmount: Number(prop.calculatedEntryAmount),
    remainingInstallments: prop.remainingInstallments,
    allowCreditCard: prop.allowCreditCard,
    maxCardInstallments: prop.maxCardInstallments,
    optionalAddons: parseAddonsJson(prop.optionalAddonsJson),
    selectedAddonIds: parseSelectedAddonIdsJson(prop.selectedAddonIdsJson),
    contractTemplateId: prop.contractTemplateId,
    contractId: prop.contract?.id ?? null,
    contractStatus: prop.contract?.status ?? null,
    createdAt: prop.createdAt.toISOString(),
  }));

  const clientOptions: ProposalClientOption[] = clients;
  const templateOptions: ProposalTemplateOption[] = templates;

  return (
    <PackagesManager
      initialPackages={initialPackages}
      initialProposals={initialProposals}
      clients={clientOptions}
      templates={templateOptions}
      defaultTab={defaultTab}
      initialCreateProposalOpen={initialCreateProposalOpen}
      initialNewProposalClientId={initialNewProposalClientId}
      initialNewProposalDate={initialNewProposalDate}
      blockedDates={blockedDates}
      bookedEventDates={bookedEventDates}
    />
  );
}
