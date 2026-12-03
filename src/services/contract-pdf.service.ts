import { db } from "@/lib/db";
import { generateSignedContractPdfBuffer } from "@/lib/contract-pdf";
import {
  assertSafeStorageKey,
  getStorageObjectBuffer,
  putStorageObjectBuffer,
} from "@/lib/r2";

export function buildSignedContractPdfStorageKey(
  photographerId: string,
  contractId: string
): string {
  return assertSafeStorageKey(
    `tenants/${photographerId}/contracts/${contractId}/contrato-assinado.pdf`
  );
}

export function buildSignedContractPdfFilename(
  proposalTitle: string,
  contractId: string
): string {
  const slug = proposalTitle
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return `contrato-${slug || "assinado"}-${contractId.slice(-6)}.pdf`;
}

export async function ensureSignedContractPdfBuffer(params: {
  contractId?: string;
  proposalToken?: string;
  photographerId?: string;
}): Promise<{
  buffer: Buffer;
  filename: string;
  storageKey: string;
  proposalStatus: string;
  contractId: string;
  isClientAnonymized: boolean;
} | null> {
  const contract = await db.contract.findFirst({
    where: {
      ...(params.contractId ? { id: params.contractId } : {}),
      ...(params.photographerId ? { photographerId: params.photographerId } : {}),
      ...(params.proposalToken
        ? { proposal: { publicToken: params.proposalToken } }
        : {}),
    },
    include: {
      proposal: {
        select: {
          title: true,
          status: true,
        },
      },
      photographer: {
        select: {
          name: true,
          studioName: true,
          email: true,
          phone: true,
        },
      },
      client: {
        select: {
          name: true,
          cpf: true,
          email: true,
        },
      },
    },
  });

  if (!contract) {
    return null;
  }

  const expectedKey = buildSignedContractPdfStorageKey(
    contract.photographerId,
    contract.id
  );
  const storageKey =
    contract.signedPdfUrl && contract.signedPdfUrl.startsWith("tenants/")
      ? contract.signedPdfUrl
      : expectedKey;
  const filename = buildSignedContractPdfFilename(
    contract.proposal.title,
    contract.id
  );

  const isClientAnonymized =
    contract.client.name === "Titular Anonimizado (LGPD)";

  // Reutiliza o PDF imutável já armazenado no bucket privado quando existir
  if (contract.signedPdfUrl) {
    try {
      const existing = await getStorageObjectBuffer("private", storageKey);
      if (
        existing.length > 0 &&
        existing.subarray(0, 5).toString("ascii") === "%PDF-"
      ) {
        return {
          buffer: existing,
          filename,
          storageKey,
          proposalStatus: contract.proposal.status,
          contractId: contract.id,
          isClientAnonymized,
        };
      }
    } catch {
      // Se o arquivo ainda não existir no armazenamento atual (ex.: contratos legados), regera abaixo
    }
  }

  const studioDisplayName =
    contract.photographer.studioName?.trim() || contract.photographer.name;
  const buffer = generateSignedContractPdfBuffer({
    contractId: contract.id,
    proposalTitle: contract.proposal.title,
    studioDisplayName,
    photographerEmail: contract.photographer.email,
    photographerPhone: contract.photographer.phone,
    clientName: contract.client.name,
    clientCpf: contract.client.cpf,
    clientEmail: contract.client.email,
    totalAmount: Number(contract.totalAmount),
    paidAmount: Number(contract.paidAmount),
    renderedContent: contract.renderedContent,
    contentHashSha256: contract.contentHashSha256,
    signedAtIso: (contract.signedAt ?? contract.createdAt).toISOString(),
    signerIp: contract.signerIp,
    signerUserAgent: contract.signerUserAgent,
  });

  try {
    await putStorageObjectBuffer({
      bucket: "private",
      key: storageKey,
      buffer,
      contentType: "application/pdf",
      cacheControl: "private, max-age=31536000, immutable",
    });

    if (contract.signedPdfUrl !== storageKey) {
      await db.contract.update({
        where: { id: contract.id },
        data: { signedPdfUrl: storageKey },
      });
    }
  } catch (err) {
    console.warn(
      "[ensureSignedContractPdfBuffer] Aviso ao persistir PDF no bucket privado:",
      err instanceof Error ? err.message : String(err)
    );
  }

  return {
    buffer,
    filename,
    storageKey,
    proposalStatus: contract.proposal.status,
    contractId: contract.id,
    isClientAnonymized,
  };
}
