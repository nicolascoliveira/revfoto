import {
  SAMPLE_CONTRACT_TEMPLATE_BODY,
  buildContractVariablesForProposal,
} from "@/lib/contract-variables";
import { db } from "@/lib/db";
import { extractClientIp } from "@/lib/request-meta";

export { buildContractVariablesForProposal };

export async function resolveContractTemplateBody(
  photographerId: string,
  contractTemplateId?: string | null
): Promise<string> {
  if (contractTemplateId) {
    const chosen = await db.contractTemplate.findFirst({
      where: { id: contractTemplateId, photographerId },
      select: { bodyMarkdown: true },
    });
    if (chosen) return chosen.bodyMarkdown;
  }

  const defaultTpl = await db.contractTemplate.findFirst({
    where: { photographerId, isDefault: true },
    select: { bodyMarkdown: true },
  });

  if (defaultTpl) return defaultTpl.bodyMarkdown;

  return SAMPLE_CONTRACT_TEMPLATE_BODY;
}

export function extractClientAuditMetadata(request: Request): {
  signerIp: string;
  signerUserAgent: string;
} {
  const signerIp = extractClientIp(request).slice(0, 100);
  const signerUserAgent =
    (request.headers.get("user-agent")?.trim() ?? "")
      .replace(/[\r\n\0]+/g, " ")
      .slice(0, 500) || "Desconhecido";

  return {
    signerIp,
    signerUserAgent,
  };
}

