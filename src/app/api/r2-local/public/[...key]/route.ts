import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  isLocalR2FallbackAllowed,
  isPublicDerivativeKey,
  isR2Configured,
  resolveLocalFilePath,
} from "@/lib/r2";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ key: string[] }> }
) {
  if (!isLocalR2FallbackAllowed() || isR2Configured()) {
    return NextResponse.json(
      { error: "Endpoint local R2 desativado." },
      { status: 404 }
    );
  }

  const { key: segments } = await context.params;
  const joinedKey = (segments ?? []).join("/");

  let isAllowed = false;
  try {
    isAllowed = isPublicDerivativeKey(joinedKey);
  } catch {
    isAllowed = false;
  }

  if (!isAllowed) {
    return NextResponse.json(
      { error: "Acesso negado ao caminho solicitado." },
      { status: 403 }
    );
  }

  try {
    const filePath = resolveLocalFilePath("public", joinedKey);
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType =
      ext === ".png"
        ? "image/png"
        : ext === ".webp"
          ? "image/webp"
          : "image/jpeg";

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Imagem derivada não encontrada." },
      { status: 404 }
    );
  }
}

