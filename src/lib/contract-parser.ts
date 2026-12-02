import { createHash } from "node:crypto";
import {
  CONTRACT_VARIABLES,
  SAMPLE_CONTRACT_DATA,
  SAMPLE_CONTRACT_TEMPLATE_BODY,
  parseContractTemplate,
  type ContractParserVariables,
  type ContractVariableMeta,
} from "@/lib/contract-variables";

export {
  CONTRACT_VARIABLES,
  SAMPLE_CONTRACT_DATA,
  SAMPLE_CONTRACT_TEMPLATE_BODY,
  parseContractTemplate,
  type ContractParserVariables,
  type ContractVariableMeta,
};

/**
 * Gera o hash SHA-256 hexadecimal do conteúdo exato renderizado para trilha de auditoria jurídica.
 */
export function generateContractHash(renderedContent: string): string {
  return createHash("sha256").update(renderedContent, "utf8").digest("hex");
}

/**
 * Substitui as variáveis dinâmicas do template e retorna o texto final com seu hash SHA-256.
 */
export function renderAndHashContract(
  bodyMarkdown: string,
  variables: ContractParserVariables
): { renderedContent: string; contentHashSha256: string } {
  const renderedContent = parseContractTemplate(bodyMarkdown, variables);
  const contentHashSha256 = generateContractHash(renderedContent);

  return {
    renderedContent,
    contentHashSha256,
  };
}

