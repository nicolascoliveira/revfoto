import { NextResponse } from "next/server";
import { ensureSignedContractPdfBuffer } from "@/services/contract-pdf.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ proposalToken: string }> }
) {
  const { proposalToken } = await context.params;

  const pdfResult = await ensureSignedContractPdfBuffer({
    proposalToken,
  });

  if (!pdfResult) {
    return NextResponse.json(
      { error: "Contrato assinado não encontrado para esta proposta." },
      { status: 404 }
    );
  }

  if (pdfResult.proposalStatus === "CANCELED") {
    return NextResponse.json(
      { error: "Esta proposta foi encerrada pelo estúdio." },
      { status: 410 }
    );
  }

  if (pdfResult.isClientAnonymized) {
    return NextResponse.json(
      {
        error:
          "Os dados públicos deste contrato foram removidos por solicitação LGPD.",
      },
      { status: 410 }
    );
  }

  return new NextResponse(new Uint8Array(pdfResult.buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdfResult.filename}"`,
      "Content-Length": String(pdfResult.buffer.length),
      "Cache-Control": "no-store",
    },
  });
}
