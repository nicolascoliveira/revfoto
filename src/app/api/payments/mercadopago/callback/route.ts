import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  consumeMercadoPagoQrNonce,
  getMercadoPagoRedirectUri,
  MercadoPagoApiError,
  peekMercadoPagoOAuthStatePayload,
  renderMercadoPagoMobileAuthPage,
  verifyMercadoPagoOAuthState,
} from "@/lib/mercadopago";
import { connectMercadoPagoAccountFromOAuth } from "@/services/gateway-connection.service";
import {
  MP_OAUTH_NONCE_COOKIE,
  resolveRequestOrigin,
} from "../connect/route";

function clearMpOAuthNonceCookie(res: NextResponse): void {
  res.cookies.set({
    name: MP_OAUTH_NONCE_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/payments/mercadopago",
    maxAge: 0,
  });
}

export async function GET(request: Request) {
  const guard = await requirePhotographerApiSession();

  const reqUrl = new URL(request.url);
  const origin = resolveRequestOrigin(request, reqUrl);
  const stateToken = reqUrl.searchParams.get("state");
  const code = reqUrl.searchParams.get("code")?.trim() || "";
  const oauthError = reqUrl.searchParams.get("error")?.trim() || "";

  if (!guard.ok) {
    const peek = peekMercadoPagoOAuthStatePayload(stateToken);
    if (!peek.valid) {
      return NextResponse.json({ error: peek.reason }, { status: 403 });
    }

    const qrCheck = consumeMercadoPagoQrNonce(
      peek.payload.nonce,
      peek.payload.photographerId
    );
    if (!qrCheck.valid) {
      return guard.response;
    }

    if (oauthError) {
      return new NextResponse(
        renderMercadoPagoMobileAuthPage({
          ok: false,
          title: "Autorização cancelada",
          message:
            oauthError === "access_denied"
              ? "A autorização no Mercado Pago foi cancelada."
              : `Falha na autorização Mercado Pago (${oauthError}).`,
        }),
        {
          status: 400,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }

    if (!code) {
      return new NextResponse(
        renderMercadoPagoMobileAuthPage({
          ok: false,
          title: "Código ausente",
          message: "Código de autorização não informado pelo Mercado Pago.",
        }),
        {
          status: 400,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }

    try {
      const redirectUri = getMercadoPagoRedirectUri(origin);
      await connectMercadoPagoAccountFromOAuth({
        photographerId: peek.payload.photographerId,
        code,
        redirectUri,
      });

      return new NextResponse(
        renderMercadoPagoMobileAuthPage({
          ok: true,
          title: "Mercado Pago conectado!",
          message:
            "Sua conta foi vinculada com sucesso. A tela do computador será atualizada automaticamente em instantes.",
        }),
        {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    } catch (error) {
      const message =
        error instanceof MercadoPagoApiError
          ? error.message
          : "Não foi possível finalizar a autenticação com o Mercado Pago.";
      return new NextResponse(
        renderMercadoPagoMobileAuthPage({
          ok: false,
          title: "Falha ao conectar Mercado Pago",
          message,
        }),
        {
          status: 502,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }
  }

  const cookieStore = await cookies();
  const cookieNonce = cookieStore.get(MP_OAUTH_NONCE_COOKIE)?.value ?? null;

  const stateCheck = verifyMercadoPagoOAuthState({
    stateToken,
    expectedPhotographerId: guard.photographer.photographerId,
    cookieNonce,
    requireCookieNonce: Boolean(cookieNonce),
  });

  if (!stateCheck.valid) {
    const res = NextResponse.json(
      { error: stateCheck.reason },
      { status: 403 }
    );
    clearMpOAuthNonceCookie(res);
    return res;
  }

  // Caso o cookie CSRF não esteja presente em chamadas navegador padrão, valida nonce de QR Code ou bloqueia
  let isQrFlow = false;
  if (!cookieNonce) {
    const qrCheck = consumeMercadoPagoQrNonce(
      stateCheck.payload.nonce,
      guard.photographer.photographerId
    );
    if (!qrCheck.valid) {
      return NextResponse.json(
        { error: "Cookie de proteção CSRF OAuth2 ausente ou expirado." },
        { status: 403 }
      );
    }
    isQrFlow = true;
  }

  if (oauthError) {
    const failUrl = new URL("/finance/onboarding", origin);
    failUrl.searchParams.set(
      "mp_error",
      oauthError === "access_denied"
        ? "Autorização no Mercado Pago cancelada pelo usuário."
        : `Falha na autorização Mercado Pago (${oauthError}).`
    );
    const res = NextResponse.redirect(failUrl);
    clearMpOAuthNonceCookie(res);
    return res;
  }

  if (!code) {
    const res = NextResponse.json(
      { error: "Código de autorização (code) ausente no callback OAuth2." },
      { status: 400 }
    );
    clearMpOAuthNonceCookie(res);
    return res;
  }

  try {
    const redirectUri = getMercadoPagoRedirectUri(origin);
    const connection = await connectMercadoPagoAccountFromOAuth({
      photographerId: guard.photographer.photographerId,
      code,
      redirectUri,
    });

    const accept = request.headers.get("accept") || "";
    if (
      reqUrl.searchParams.get("format") === "json" ||
      accept === "application/json"
    ) {
      const jsonRes = NextResponse.json({
        ok: true,
        connected: true,
        connection,
      });
      clearMpOAuthNonceCookie(jsonRes);
      return jsonRes;
    }

    if (isQrFlow) {
      return new NextResponse(
        renderMercadoPagoMobileAuthPage({
          ok: true,
          title: "Mercado Pago conectado!",
          message:
            "Sua conta foi vinculada com sucesso. Você já pode fechar esta janela.",
        }),
        {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }

    const okUrl = new URL("/finance/onboarding", origin);
    okUrl.searchParams.set("mp", "connected");
    const redirectRes = NextResponse.redirect(okUrl);
    clearMpOAuthNonceCookie(redirectRes);
    return redirectRes;
  } catch (error) {
    const message =
      error instanceof MercadoPagoApiError
        ? error.message
        : "Não foi possível finalizar a autenticação com o Mercado Pago.";
    const res = NextResponse.json({ error: message }, { status: 502 });
    clearMpOAuthNonceCookie(res);
    return res;
  }
}
