import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import {
  computeProposalTotalsWithAddons,
  parseAddonsJson,
} from "@/lib/addons";
import { renderAndHashContract } from "@/lib/contract-parser";
import { db } from "@/lib/db";
import {
  IdempotencyValidationError,
  withApiIdempotency,
} from "@/lib/idempotency";
import {
  buildContractVariablesForProposal,
  extractClientAuditMetadata,
  resolveContractTemplateBody,
} from "@/lib/proposal-contract";
import {
  normalizeDigits,
  publicProposalAcceptSchema,
  toE164Brazil,
} from "@/lib/validators";
import { notifyContractSigned } from "@/services/notification.service";
import { ensureSignedContractPdfBuffer } from "@/services/contract-pdf.service";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em testes ou fora de requisição Next.js
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ proposalToken: string }> }
) {
  const { proposalToken } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Formato de requisição inválido." },
      { status: 400 }
    );
  }

  const parsed = publicProposalAcceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Verifique os campos destacados antes de assinar o contrato.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;

  return withApiIdempotency(
    request,
    {
      scope: `POST:/api/proposals/${proposalToken}/sign`,
      body: data,
    },
    async () => {
      try {
        const { signerIp, signerUserAgent } = extractClientAuditMetadata(request);
        const signedAt = new Date();
        const cpfDigits = normalizeDigits(data.cpf);
        const zipDigits = data.zipCode ? normalizeDigits(data.zipCode) : "";
        const rgClean = data.rg?.trim() || null;
        const e164Phone = toE164Brazil(data.phone);
        const stateUf = data.state.trim().toUpperCase();

        const txResult = await db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT id FROM "Proposal" WHERE "publicToken" = ${proposalToken} FOR UPDATE`;

          const proposal = await tx.proposal.findUnique({
            where: { publicToken: proposalToken },
            include: {
              contract: { select: { id: true } },
              photographer: {
                select: {
                  name: true,
                  studioName: true,
                  phone: true,
                  email: true,
                },
              },
            },
          });

          if (!proposal) {
            return {
              kind: "error" as const,
              status: 404,
              error: "Proposta não encontrada.",
            };
          }

          if (proposal.status === "CANCELED") {
            return {
              kind: "error" as const,
              status: 409,
              error: "Esta proposta foi cancelada pelo estúdio.",
            };
          }

          if (proposal.contract || proposal.status === "ACCEPTED") {
            return {
              kind: "error" as const,
              status: 409,
              error: "Este contrato já foi assinado anteriormente.",
            };
          }

          if (proposal.status !== "SENT" && proposal.status !== "VIEWED") {
            return {
              kind: "error" as const,
              status: 409,
              error:
                "Esta proposta ainda não foi enviada ao cliente ou não está mais disponível para assinatura.",
            };
          }

          if (signedAt > proposal.validUntil) {
            return {
              kind: "error" as const,
              status: 410,
              error:
                "O prazo de validade desta proposta expirou. Solicite uma atualização ao estúdio.",
            };
          }

          const templateBody = await resolveContractTemplateBody(
            proposal.photographerId,
            proposal.contractTemplateId
          );

          const optionalAddons = parseAddonsJson(proposal.optionalAddonsJson);
          const computedTotals = computeProposalTotalsWithAddons({
            baseTotalAmount: Number(proposal.totalAmount),
            optionalAddons,
            selectedAddonIds: data.selectedAddonIds,
            entryPaymentType: proposal.entryPaymentType,
            entryValueConfig: Number(proposal.entryValueConfig),
          });
          const selectedAddonIdsClean = computedTotals.selectedAddons.map(
            (a) => a.id
          );
          const titleWithAddons =
            computedTotals.selectedAddons.length > 0
              ? `${proposal.title} (+ ${computedTotals.selectedAddons
                  .map((a) => a.title)
                  .join(", ")})`
              : proposal.title;

          const variables = buildContractVariablesForProposal({
            clientName: data.name.trim(),
            clientCpf: cpfDigits,
            address: data.address.trim(),
            city: data.city.trim(),
            state: stateUf,
            zipCode: zipDigits || null,
            proposalTitle: titleWithAddons,
            includedPhotosCount: proposal.includedPhotosCount,
            extraPhotoUnitPrice: Number(proposal.extraPhotoUnitPrice),
            totalAmount: computedTotals.effectiveTotalAmount,
            entryPaymentType: proposal.entryPaymentType,
            entryValueConfig: Number(proposal.entryValueConfig),
            remainingInstallments: proposal.remainingInstallments,
            allowCreditCard: proposal.allowCreditCard,
            maxCardInstallments: proposal.maxCardInstallments,
            eventDate: proposal.eventDate,
          });

          const { renderedContent, contentHashSha256 } = renderAndHashContract(
            templateBody,
            variables
          );

          await tx.client.update({
            where: { id: proposal.clientId },
            data: {
              name: data.name.trim(),
              email: data.email.trim().toLowerCase(),
              phone: e164Phone,
              cpf: cpfDigits,
              rg: rgClean,
              address: data.address.trim(),
              city: data.city.trim(),
              state: stateUf,
              zipCode: zipDigits || null,
            },
          });

          const contract = await tx.contract.create({
            data: {
              proposalId: proposal.id,
              photographerId: proposal.photographerId,
              clientId: proposal.clientId,
              renderedContent,
              contentHashSha256,
              status: "AWAITING_ENTRY_PAYMENT",
              signedAt,
              signerIp,
              signerUserAgent,
              totalAmount: computedTotals.effectiveTotalAmount.toFixed(2),
              paidAmount: "0.00",
            },
          });

          await tx.proposal.update({
            where: { id: proposal.id },
            data: {
              status: "ACCEPTED",
              totalAmount: computedTotals.effectiveTotalAmount.toFixed(2),
              calculatedEntryAmount: computedTotals.entryAmount.toFixed(2),
              selectedAddonIdsJson:
                selectedAddonIdsClean.length > 0
                  ? JSON.stringify(selectedAddonIdsClean)
                  : null,
            },
          });

          return {
            kind: "ok" as const,
            contract,
            proposal,
            entryAmount: computedTotals.entryAmount,
          };
        });

        if (txResult.kind === "error") {
          return NextResponse.json(
            { error: txResult.error },
            { status: txResult.status }
          );
        }

        const createdContract = txResult.contract;
        const proposal = txResult.proposal;

        const pdfResult = await ensureSignedContractPdfBuffer({
          contractId: createdContract.id,
        }).catch(() => null);

        await notifyContractSigned({
          photographerId: proposal.photographerId,
          studioName: proposal.photographer.studioName,
          photographerName: proposal.photographer.name,
          photographerPhone: proposal.photographer.phone,
          photographerEmail: proposal.photographer.email,
          clientName: data.name.trim(),
          clientPhone: e164Phone,
          clientEmail: data.email.trim().toLowerCase(),
          proposalTitle: proposal.title,
          proposalToken: proposal.publicToken,
          entryAmount: txResult.entryAmount,
          contractId: createdContract.id,
        });

        safeRevalidatePath("/proposals");
        safeRevalidatePath("/contracts");
        safeRevalidatePath("/clients");
        safeRevalidatePath("/dashboard");
        safeRevalidatePath("/settings");
        safeRevalidatePath(`/p/${proposalToken}`);

        return NextResponse.json(
          {
            contract: {
              id: createdContract.id,
              status: createdContract.status,
              totalAmount: Number(createdContract.totalAmount),
              paidAmount: Number(createdContract.paidAmount),
              signedAt:
                createdContract.signedAt?.toISOString() ?? signedAt.toISOString(),
              signerIp: createdContract.signerIp ?? signerIp,
              signerUserAgent: createdContract.signerUserAgent ?? signerUserAgent,
              contentHashSha256: createdContract.contentHashSha256,
              renderedContent: createdContract.renderedContent,
              hasSignedPdf: Boolean(pdfResult?.storageKey),
            },
          },
          { status: 201 }
        );
      } catch (error) {
        if (error instanceof IdempotencyValidationError) {
          return NextResponse.json(
            { error: error.message },
            { status: error.status }
          );
        }
        return NextResponse.json(
          { error: "Não foi possível registrar a assinatura do contrato." },
          { status: 500 }
        );
      }
    }
  );
}
