import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { ensureSignedContractPdfBuffer } from "@/services/contract-pdf.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;

  const pdfResult = await ensureSignedContractPdfBuffer({
    contractId: id,
    photographerId: guard.photographer.photographerId,
  });

  if (!pdfResult) {
    return NextResponse.json(
      { error: "Contrato não encontrado neste estúdio." },
      { status: 404 }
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
