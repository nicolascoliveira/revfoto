import type { Metadata } from "next";
import { TemplatesManager } from "@/components/contracts/templates-manager";
import { requirePhotographerSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import type {
  SerializedContractRecord,
  SerializedContractTemplate,
} from "@/app/(dashboard)/contracts/actions";

export const metadata: Metadata = {
  title: "Contratos & Templates",
};

export default async function ContractsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const { photographerId } = await requirePhotographerSession();
  const resolvedParams = searchParams ? await searchParams : undefined;
  const defaultTab =
    resolvedParams?.tab === "templates" ? "templates" : "contracts";

  const [templates, contracts, packages] = await Promise.all([
    db.contractTemplate.findMany({
      where: { photographerId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    }),
    db.contract.findMany({
      where: { photographerId },
      include: {
        client: { select: { name: true, cpf: true, email: true } },
        proposal: { select: { publicToken: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.servicePackage.findMany({
      where: { photographerId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        basePrice: true,
        includedPhotosCount: true,
        defaultExtraPhotoPrice: true,
        active: true,
      },
    }),
  ]);

  const initialTemplates: SerializedContractTemplate[] = templates.map((t) => ({
    id: t.id,
    title: t.title,
    bodyMarkdown: t.bodyMarkdown,
    isDefault: t.isDefault,
    updatedAt: t.updatedAt.toISOString(),
  }));

  const initialContracts: SerializedContractRecord[] = contracts.map((c) => ({
    id: c.id,
    proposalId: c.proposalId,
    proposalToken: c.proposal.publicToken,
    proposalTitle: c.proposal.title,
    clientName: c.client.name,
    clientCpf: c.client.cpf,
    clientEmail: c.client.email,
    status: c.status,
    totalAmount: Number(c.totalAmount),
    paidAmount: Number(c.paidAmount),
    renderedContent: c.renderedContent,
    contentHashSha256: c.contentHashSha256,
    signedPdfUrl: c.signedPdfUrl,
    signedAt: c.signedAt ? c.signedAt.toISOString() : null,
    signerIp: c.signerIp,
    signerUserAgent: c.signerUserAgent,
    createdAt: c.createdAt.toISOString(),
  }));

  const previewPackages = packages.map((pkg) => ({
    id: pkg.id,
    name: pkg.name,
    basePrice: Number(pkg.basePrice),
    includedPhotosCount: pkg.includedPhotosCount,
    defaultExtraPhotoPrice: Number(pkg.defaultExtraPhotoPrice),
    active: pkg.active,
  }));

  return (
    <TemplatesManager
      initialTemplates={initialTemplates}
      initialContracts={initialContracts}
      previewPackages={previewPackages}
      defaultTab={defaultTab}
    />
  );
}
