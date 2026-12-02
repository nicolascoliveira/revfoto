import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  isR2Configured,
  resolveLocalFilePath,
  sanitizeOriginalFilename,
  verifyLocalPresignParams,
  type StorageBucketKind,
} from "@/lib/r2";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_PHOTO_FILE_BYTES,
} from "@/lib/validators";

export const runtime = "nodejs";

function parseBucket(raw: string | null): StorageBucketKind | null {
  return raw === "private" || raw === "public" ? raw : null;
}

export async function PUT(request: Request) {
  if (process.env.NODE_ENV === "production" || isR2Configured()) {
    return NextResponse.json(
      {
        error:
          process.env.NODE_ENV === "production"
            ? "Endpoint local R2 desativado em produção."
            : "Endpoint local desativado quando Cloudflare R2 está ativo.",
      },
      { status: 404 }
    );
  }

  const url = new URL(request.url);
  const bucket = parseBucket(url.searchParams.get("bucket"));
  const key = url.searchParams.get("key") ?? "";
  const contentType = url.searchParams.get("contentType") ?? "";
  const rawContentLength = url.searchParams.get("contentLength");
  const expectedContentLength =
    rawContentLength !== null && rawContentLength !== ""
      ? Number(rawContentLength)
      : undefined;
  const expires = Number(url.searchParams.get("expires") ?? "0");
  const sig = url.searchParams.get("sig") ?? "";

  if (!bucket || !key || !sig) {
    return NextResponse.json(
      { error: "Parâmetros de assinatura ausentes." },
      { status: 400 }
    );
  }

  if (
    expectedContentLength !== undefined &&
    (!Number.isInteger(expectedContentLength) ||
      expectedContentLength <= 0 ||
      expectedContentLength > MAX_PHOTO_FILE_BYTES)
  ) {
    return NextResponse.json(
      { error: "Content-Length assinado inválido." },
      { status: 400 }
    );
  }

  if (
    !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
      contentType.toLowerCase()
    )
  ) {
    return NextResponse.json(
      { error: "Content-Type não permitido para upload." },
      { status: 400 }
    );
  }

  const valid = verifyLocalPresignParams({
    method: "PUT",
    bucket,
    key,
    contentType,
    contentLength: expectedContentLength,
    expires,
    signature: sig,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "Presigned PUT URL expirada ou com assinatura inválida." },
      { status: 403 }
    );
  }

  const rawBuffer = Buffer.from(await request.arrayBuffer());
  if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > MAX_PHOTO_FILE_BYTES) {
    return NextResponse.json(
      { error: "Tamanho do arquivo fora dos limites permitidos (1 B a 50 MB)." },
      { status: 400 }
    );
  }

  if (
    expectedContentLength !== undefined &&
    rawBuffer.byteLength !== expectedContentLength
  ) {
    return NextResponse.json(
      { error: "Tamanho do arquivo enviado difere do tamanho autorizado." },
      { status: 413 }
    );
  }

  const filePath = resolveLocalFilePath(bucket, key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, rawBuffer);

  return new NextResponse(null, { status: 200 });
}

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production" || isR2Configured()) {
    return NextResponse.json(
      {
        error:
          process.env.NODE_ENV === "production"
            ? "Endpoint local R2 desativado em produção."
            : "Endpoint local desativado quando Cloudflare R2 está ativo.",
      },
      { status: 404 }
    );
  }

  const url = new URL(request.url);
  const bucket = parseBucket(url.searchParams.get("bucket"));
  const key = url.searchParams.get("key") ?? "";
  const rawFilename = url.searchParams.get("filename");
  const expires = Number(url.searchParams.get("expires") ?? "0");
  const sig = url.searchParams.get("sig") ?? "";

  if (!bucket || !key || !sig || !rawFilename) {
    return NextResponse.json(
      { error: "Parâmetros de download inválidos." },
      { status: 400 }
    );
  }

  const valid = verifyLocalPresignParams({
    method: "GET",
    bucket,
    key,
    filename: rawFilename,
    expires,
    signature: sig,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "Presigned GET URL expirada ou não autorizada." },
      { status: 403 }
    );
  }

  const filename = sanitizeOriginalFilename(rawFilename);

  try {
    const filePath = resolveLocalFilePath(bucket, key);
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === ".png"
        ? "image/png"
        : ext === ".webp"
          ? "image/webp"
          : "image/jpeg";

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Arquivo não encontrado no bucket privado." },
      { status: 404 }
    );
  }
}

