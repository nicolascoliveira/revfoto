import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import {
  buildMercadoPagoAuthorizeUrl,
  consumeMercadoPagoQrNonce,
  createMercadoPagoOAuthState,
  getMercadoPagoRedirectUri,
  isMercadoPagoConfigured,
  MercadoPagoApiError,
  peekMercadoPagoOAuthStatePayload,
  registerMercadoPagoQrNonce,
  renderMercadoPagoMobileAuthPage,
} from "@/lib/mercadopago";
import { PaymentServiceError } from "@/lib/payments/errors";
import {
  connectMercadoPagoByAccessToken,
  getPhotographerGatewayOverview,
} from "@/services/gateway-connection.service";

export const MP_OAUTH_NONCE_COOKIE = "fotogem_mp_oauth_nonce";

export function resolveRequestOrigin(request: Request, reqUrl: URL): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  const host = forwardedHost || hostHeader;
  if (!host) return reqUrl.origin;

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const fallbackProto = reqUrl.protocol.replace(/:$/, "") || "http";
  const proto =
    forwardedProto ||
    (forwardedHost && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")
      ? "https"
      : fallbackProto);
  return `${proto}://${host}`;
}

function resolveLanOriginForQr(request: Request, reqUrl: URL): string {
  const origin = resolveRequestOrigin(request, reqUrl);
  try {
    const parsed = new URL(origin);
    if (
      parsed.hostname !== "localhost" &&
      parsed.hostname !== "127.0.0.1"
    ) {
      return origin;
    }

    const interfaces = os.networkInterfaces();
    let fallbackIp: string | null = null;
    for (const entries of Object.values(interfaces)) {
      for (const iface of entries ?? []) {
        if (iface.family === "IPv4" && !iface.internal) {
          if (
            iface.address.startsWith("192.168.") ||
            iface.address.startsWith("10.")
          ) {
            parsed.hostname = iface.address;
            return parsed.origin;
          }
          if (!fallbackIp) {
            fallbackIp = iface.address;
          }
        }
      }
    }

    if (fallbackIp) {
      parsed.hostname = fallbackIp;
      return parsed.origin;
    }
  } catch {
    // Fallback para origin original
  }
  return origin;
}

function isInvalidOAuthCredentialValue(value: string): boolean {
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();
  return (
    trimmed.length < 6 ||
    /[\r\n]/.test(trimmed) ||
    lower === "changeme" ||
    lower.startsWith("seu-") ||
    lower.startsWith("sua-")
  );
}

function upsertEnvVariable(
  content: string,
  key: string,
  value: string
): string {
  const safeVal = value.replace(/[\r\n"]/g, "").trim();
  const line = `${key}="${safeVal}"`;
  const regex = new RegExp(`^${key}=.*$`, "m");
  if (regex.test(content)) {
    return content.replace(regex, line);
  }
  const suffix = content.endsWith("\n") || content.length === 0 ? "" : "\n";
  return `${content}${suffix}${line}\n`;
}

function saveMercadoPagoOAuthEnv(appId: string, clientSecret: string): void {
  const envPath = path.resolve(process.cwd(), ".env");
  const current = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, "utf8")
    : "";
  let updated = current;
  if (!/^#\s*Mercado Pago/im.test(updated)) {
    const sep = updated.endsWith("\n") || updated.length === 0 ? "" : "\n";
    updated = `${updated}${sep}\n# Mercado Pago (OAuth2)\n`;
  }
  updated = upsertEnvVariable(updated, "MERCADOPAGO_APP_ID", appId);
  updated = upsertEnvVariable(
    updated,
    "MERCADOPAGO_CLIENT_SECRET",
    clientSecret
  );
  fs.writeFileSync(envPath, updated, "utf8");

  process.env.MERCADOPAGO_APP_ID = appId.trim();
  process.env.MERCADOPAGO_CLIENT_SECRET = clientSecret.trim();
}

function renderMobilePairHtml(stateToken: string): string {
  const safeStateJson = JSON.stringify(stateToken);
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Conectar Mercado Pago — Enquadra</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #09090B;
      color: #FAFAFA;
    }
    .card {
      max-width: 440px;
      width: 100%;
      background: #141417;
      border: 1px solid #27272D;
      border-radius: 24px;
      padding: 28px 22px;
      box-sizing: border-box;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 22px;
      font-weight: 600;
    }
    p {
      margin: 0 0 16px;
      font-size: 14px;
      line-height: 1.55;
      color: #D4D4D8;
    }
    .link-btn {
      display: block;
      text-align: center;
      padding: 12px 14px;
      border-radius: 999px;
      border: 1px solid rgba(255,255,255,0.28);
      color: #FAFAFA;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 18px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 6px;
    }
    input {
      width: 100%;
      box-sizing: border-box;
      padding: 12px 14px;
      border-radius: 14px;
      border: 1px solid rgba(255,255,255,0.24);
      background: #09090B;
      color: #FAFAFA;
      font-size: 14px;
      margin-bottom: 14px;
    }
    button {
      width: 100%;
      padding: 13px 16px;
      border: 0;
      border-radius: 999px;
      background: #FAFAFA;
      color: #09090B;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
    }
    .msg {
      margin-top: 14px;
      padding: 12px;
      border-radius: 12px;
      font-size: 14px;
      display: none;
    }
    .msg.err {
      display: block;
      background: rgba(239,68,68,0.18);
      border: 1px solid rgba(252,165,165,0.45);
      color: #FECACA;
    }
    .msg.ok {
      display: block;
      background: rgba(16,185,129,0.16);
      border: 1px solid rgba(110,231,183,0.45);
      color: #D1FAE5;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Conectar Mercado Pago</h1>
    <p>Cole abaixo seu <strong>Access Token de Produção</strong> (<code>APP_USR-...</code>) da sua conta Mercado Pago. Validaremos na hora junto à API oficial do Mercado Pago.</p>
    <a class="link-btn" href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noopener noreferrer">
      Abrir Mercado Pago Developers no celular
    </a>
    <form id="mp-form">
      <label for="token">Access Token Real (APP_USR-...)</label>
      <input id="token" type="password" autocomplete="off" placeholder="APP_USR-..." required />
      <button id="submit-btn" type="submit">Validar e Conectar Conta</button>
    </form>
    <div id="msg" class="msg"></div>
  </main>
  <script>
    const state = ${safeStateJson};
    const form = document.getElementById("mp-form");
    const input = document.getElementById("token");
    const btn = document.getElementById("submit-btn");
    const msg = document.getElementById("msg");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.className = "msg";
      msg.textContent = "";
      btn.disabled = true;
      btn.textContent = "Validando no Mercado Pago...";
      try {
        const res = await fetch("/api/payments/mercadopago/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "mobile_token",
            state,
            accessToken: input.value.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          msg.className = "msg err";
          msg.textContent = data.error || "Não foi possível validar o token no Mercado Pago.";
          return;
        }
        msg.className = "msg ok";
        msg.textContent = "Conta Mercado Pago conectada com sucesso! A tela do computador já está atualizando.";
        form.style.display = "none";
      } catch {
        msg.className = "msg err";
        msg.textContent = "Erro de conexão. Verifique se o celular está na mesma rede.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Validar e Conectar Conta";
      }
    });
  </script>
</body>
</html>`;
}

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  if (reqUrl.searchParams.get("mode") === "mobile_pair") {
    const stateToken = reqUrl.searchParams.get("state");
    const peek = peekMercadoPagoOAuthStatePayload(stateToken);
    if (!peek.valid) {
      return new NextResponse(
        renderMercadoPagoMobileAuthPage({
          ok: false,
          title: "QR Code expirado ou inválido",
          message: peek.reason,
        }),
        {
          status: 403,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }

    if (isMercadoPagoConfigured() && stateToken) {
      const origin = resolveRequestOrigin(request, reqUrl);
      const authorizeUrl = buildMercadoPagoAuthorizeUrl({
        state: stateToken,
        redirectUri: getMercadoPagoRedirectUri(origin),
      });
      return NextResponse.redirect(authorizeUrl);
    }

    return new NextResponse(renderMobilePairHtml(stateToken || ""), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;

  const accept = request.headers.get("accept") || "";
  const wantsJson =
    accept.includes("application/json") ||
    reqUrl.searchParams.get("mode") === "json";

  if (!isMercadoPagoConfigured()) {
    if (wantsJson) {
      return NextResponse.json(
        {
          error:
            "Integração Mercado Pago (MERCADOPAGO_APP_ID / MERCADOPAGO_CLIENT_SECRET) ainda não configurada no servidor.",
        },
        { status: 503 }
      );
    }

    const backUrl = new URL(
      "/finance/onboarding",
      resolveRequestOrigin(request, reqUrl)
    );
    backUrl.searchParams.set(
      "mp_error",
      "Ative o OAuth2 oficial informando MERCADOPAGO_APP_ID e MERCADOPAGO_CLIENT_SECRET ou conecte com seu Access Token real (APP_USR-...)."
    );
    return NextResponse.redirect(backUrl);
  }

  try {
    const origin = resolveRequestOrigin(request, reqUrl);
    const redirectUri = getMercadoPagoRedirectUri(origin);
    const { state, nonce } = createMercadoPagoOAuthState(
      guard.photographer.photographerId
    );
    const authorizeUrl = buildMercadoPagoAuthorizeUrl({
      state,
      redirectUri,
    });

    const response =
      reqUrl.searchParams.get("mode") === "json"
        ? NextResponse.json({ ok: true, authorizeUrl })
        : NextResponse.redirect(authorizeUrl);

    response.cookies.set({
      name: MP_OAUTH_NONCE_COOKIE,
      value: nonce,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/payments/mercadopago",
      maxAge: 600,
    });

    return response;
  } catch (error) {
    const message =
      error instanceof MercadoPagoApiError
        ? error.message
        : "Não foi possível iniciar a conexão com o Mercado Pago.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const rawBody = (await request.json().catch(() => ({}))) as {
    mode?: string;
    state?: string;
    accessToken?: string;
    publicKey?: string | null;
    appId?: string;
    clientSecret?: string;
  };

  if (rawBody.mode === "mobile_token") {
    const peek = peekMercadoPagoOAuthStatePayload(rawBody.state);
    if (!peek.valid) {
      return NextResponse.json({ error: peek.reason }, { status: 403 });
    }

    const consumed = consumeMercadoPagoQrNonce(
      peek.payload.nonce,
      peek.payload.photographerId
    );
    if (!consumed.valid) {
      return NextResponse.json(
        {
          error:
            "Este QR Code já foi utilizado ou expirou. Gere um novo QR Code na tela do computador.",
        },
        { status: 403 }
      );
    }

    try {
      const connection = await connectMercadoPagoByAccessToken({
        photographerId: consumed.photographerId,
        accessToken: String(rawBody.accessToken ?? ""),
        publicKey: rawBody.publicKey ?? null,
      });
      return NextResponse.json({ ok: true, connection });
    } catch (error) {
      // Restaura nonce caso o Access Token tenha erro de digitação antes do prazo expirar
      registerMercadoPagoQrNonce(
        peek.payload.nonce,
        peek.payload.photographerId,
        peek.payload.exp
      );
      if (
        error instanceof PaymentServiceError ||
        error instanceof MercadoPagoApiError
      ) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      return NextResponse.json(
        { error: "Não foi possível validar o Access Token no Mercado Pago." },
        { status: 500 }
      );
    }
  }

  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  try {
    if (rawBody.mode === "configure_oauth") {
      if (process.env.NODE_ENV === "production" && isMercadoPagoConfigured()) {
        return NextResponse.json(
          { error: "Credenciais OAuth2 já configuradas no servidor." },
          { status: 403 }
        );
      }

      const appId = String(rawBody.appId ?? "").trim();
      const clientSecret = String(rawBody.clientSecret ?? "").trim();

      if (
        isInvalidOAuthCredentialValue(appId) ||
        isInvalidOAuthCredentialValue(clientSecret)
      ) {
        return NextResponse.json(
          {
            error:
              "Informe um App ID e uma Client Secret válidos da sua aplicação no Mercado Pago Developers.",
          },
          { status: 400 }
        );
      }

      saveMercadoPagoOAuthEnv(appId, clientSecret);
      const overview = await getPhotographerGatewayOverview(photographerId);
      return NextResponse.json({ ok: true, overview });
    }

    if (rawBody.mode === "qr") {
      const reqUrl = new URL(request.url);
      const oauthConfigured = isMercadoPagoConfigured();
      const { state, nonce, exp } = createMercadoPagoOAuthState(photographerId);
      registerMercadoPagoQrNonce(nonce, photographerId, exp);

      const callbackOrigin = resolveRequestOrigin(request, reqUrl);
      const lanOrigin = resolveLanOriginForQr(request, reqUrl);

      const authorizeUrl = oauthConfigured
        ? buildMercadoPagoAuthorizeUrl({
            state,
            redirectUri: getMercadoPagoRedirectUri(callbackOrigin),
          })
        : `${lanOrigin}/api/payments/mercadopago/connect?mode=mobile_pair&state=${encodeURIComponent(state)}`;

      const qrBase64 = await QRCode.toDataURL(authorizeUrl, {
        width: 280,
        margin: 2,
        color: {
          dark: "#111114",
          light: "#FFFFFF",
        },
      });

      return NextResponse.json({
        ok: true,
        qrBase64,
        authorizeUrl,
        expiresAt: new Date(exp).toISOString(),
        oauthConfigured,
      });
    }

    const connection = await connectMercadoPagoByAccessToken({
      photographerId,
      accessToken: String(rawBody.accessToken ?? ""),
      publicKey: rawBody.publicKey ?? null,
    });
    const overview = await getPhotographerGatewayOverview(photographerId);
    return NextResponse.json({ ok: true, connection, overview });
  } catch (error) {
    if (error instanceof PaymentServiceError || error instanceof MercadoPagoApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Não foi possível conectar a conta do Mercado Pago." },
      { status: 500 }
    );
  }
}
