import crypto from "node:crypto";
import { assertNonPiiIdempotencyKey } from "@/lib/idempotency";

const PLACEHOLDER_RESEND_KEYS = new Set([
  "",
  "re_sua_chave_resend",
  "changeme",
]);

export class ResendEmailError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ResendEmailError";
    this.status = status;
  }
}

export function isResendConfigured(): boolean {
  const key = process.env.RESEND_API_KEY?.trim() || "";
  if (!key || PLACEHOLDER_RESEND_KEYS.has(key) || key.includes("sua_chave")) {
    return false;
  }
  return key.startsWith("re_");
}

export function getResendFromAddress(): string {
  return (
    process.env.EMAIL_FROM?.trim() || "Enquadra Studio <noreply@enquadra.local>"
  );
}

export interface SendFallbackEmailResult {
  emailId: string;
  simulated: boolean;
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  replyTo?: string | null;
  idempotencyKey?: string;
}): Promise<SendFallbackEmailResult> {
  const recipient = params.to.trim().toLowerCase();
  if (!recipient || !recipient.includes("@")) {
    throw new ResendEmailError("Endereço de e-mail inválido para fallback.", 400);
  }

  if (!isResendConfigured()) {
    return {
      emailId: `sim_resend_${crypto.randomBytes(6).toString("hex")}`,
      simulated: true,
    };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`,
  };
  if (params.idempotencyKey) {
    headers["Idempotency-Key"] = assertNonPiiIdempotencyKey(
      params.idempotencyKey
    );
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: JSON.stringify({
      from: getResendFromAddress(),
      to: [recipient],
      subject: params.subject,
      text: params.text,
      ...(params.replyTo ? { reply_to: params.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(10000),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  if (!response.ok) {
    const message =
      typeof payload.message === "string"
        ? payload.message
        : `Erro Resend HTTP ${response.status}`;
    throw new ResendEmailError(message, response.status);
  }

  return {
    emailId:
      typeof payload.id === "string"
        ? payload.id
        : `resend_${Date.now()}`,
    simulated: false,
  };
}

