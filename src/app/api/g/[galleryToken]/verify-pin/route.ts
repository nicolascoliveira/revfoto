import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getGalleryPinCookieName,
  signGalleryPinToken,
  verifyPlainGalleryPin,
} from "@/lib/gallery-access";
import {
  buildRateLimitHeaders,
  enforceRateLimits,
} from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-meta";
import { galleryPinVerifySchema } from "@/lib/validators";

const PIN_WINDOW_MS = 15 * 60 * 1000;
const PIN_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function POST(
  request: Request,
  context: { params: Promise<{ galleryToken: string }> }
) {
  const { galleryToken } = await context.params;
  const clientIp = extractClientIp(request);

  const rateLimit = await enforceRateLimits([
    {
      key: `rl:verify-pin:gallery:${galleryToken}:ip:${clientIp}`,
      limit: 5,
      windowMs: PIN_WINDOW_MS,
    },
    {
      key: `rl:verify-pin:gallery:${galleryToken}`,
      limit: 20,
      windowMs: PIN_WINDOW_MS,
    },
    {
      key: `rl:verify-pin:gallery-day:${galleryToken}`,
      limit: 30,
      windowMs: PIN_DAY_WINDOW_MS,
    },
    {
      key: `rl:verify-pin:ip:${clientIp}`,
      limit: 30,
      windowMs: PIN_WINDOW_MS,
    },
  ]);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error:
          "Muitas tentativas de PIN em sequência. Aguarde alguns minutos antes de tentar novamente.",
      },
      {
        status: 429,
        headers: buildRateLimitHeaders(rateLimit),
      }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = galleryPinVerifySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Informe um PIN válido de 4 a 6 dígitos.",
      },
      { status: 400 }
    );
  }

  const gallery = await db.gallery.findUnique({
    where: { publicToken: galleryToken },
    select: { id: true, publicToken: true, accessPin: true },
  });

  if (!gallery) {
    return NextResponse.json(
      { error: "Galeria não encontrada." },
      { status: 404 }
    );
  }

  if (!gallery.accessPin) {
    return NextResponse.json({ ok: true });
  }

  if (!verifyPlainGalleryPin(parsed.data.pin, gallery.accessPin)) {
    return NextResponse.json(
      { error: "PIN incorreto. Confira a senha enviada pelo fotógrafo." },
      { status: 403 }
    );
  }

  const token = signGalleryPinToken({
    galleryId: gallery.id,
    publicToken: gallery.publicToken,
    accessPin: gallery.accessPin,
  });

  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" ||
    request.url.startsWith("https://");

  const response = NextResponse.json({ ok: true });
  response.cookies.set(getGalleryPinCookieName(gallery.id), token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    secure: isHttps,
  });

  return response;
}

