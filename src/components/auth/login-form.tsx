"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import {
  loginGoogleAction,
  loginPhotographerAction,
} from "@/app/(auth)/actions";
import { loginSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LoginFormProps {
  callbackUrl?: string;
  initialSuspended?: boolean;
  initialExpired?: boolean;
  oauthError?: string | null;
  googleOAuthEnabled?: boolean;
  supportEmail?: string | null;
  supportWhatsapp?: string | null;
}

function resolveInitialOAuthError(oauthError?: string | null): string | null {
  if (!oauthError) return null;
  if (oauthError === "OAuthEmailNotVerified") {
    return "Sua conta Google precisa estar com e-mail verificado para acessar o painel.";
  }
  if (oauthError === "OAuthTwoFactorRequired") {
    return "Esta conta possui autenticação em duas etapas (2FA) ativa. Entre utilizando seu e-mail, senha e código 2FA.";
  }
  return "Não foi possível concluir o acesso via Google. Tente novamente ou entre com e-mail e senha.";
}

export function LoginForm({
  callbackUrl,
  initialSuspended,
  initialExpired,
  oauthError,
  googleOAuthEnabled = false,
  supportEmail,
  supportWhatsapp,
}: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(
    initialSuspended
      ? "Este estúdio foi temporariamente suspenso pela administração da plataforma."
      : initialExpired
        ? "Sua sessão expirou por segurança. Faça login novamente para continuar."
        : resolveInitialOAuthError(oauthError)
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const [isGooglePending, startGoogleTransition] = useTransition();
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const shouldFocusErrorRef = useRef(false);

  useEffect(() => {
    if (formError && shouldFocusErrorRef.current) {
      shouldFocusErrorRef.current = false;
      errorBannerRef.current?.focus();
    }
  }, [formError]);

  function validateField(field: "email" | "password", value: string) {
    const partial =
      field === "email"
        ? loginSchema.shape.email.safeParse(value)
        : loginSchema.shape.password.safeParse(value);

    setFieldErrors((prev) => {
      const next = { ...prev };
      if (!partial.success) {
        next[field] = partial.error.errors[0]?.message ?? "Campo inválido";
      } else {
        delete next[field];
      }
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsed = loginSchema.safeParse({
      email,
      password,
      totpCode: requiresTwoFactor ? totpCode : undefined,
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      const flat = parsed.error.flatten().fieldErrors;
      if (flat.email?.[0]) nextErrors.email = flat.email[0];
      if (flat.password?.[0]) nextErrors.password = flat.password[0];
      if (flat.totpCode?.[0]) nextErrors.totpCode = flat.totpCode[0];
      setFieldErrors(nextErrors);
      shouldFocusErrorRef.current = true;
      setFormError("Revise os dados informados antes de entrar.");
      return;
    }

    startTransition(async () => {
      const result = await loginPhotographerAction({
        email: parsed.data.email,
        password: parsed.data.password,
        totpCode: requiresTwoFactor ? totpCode : undefined,
        callbackUrl,
      });

      if (result?.requiresTwoFactor) {
        setRequiresTwoFactor(true);
      }
      if (result?.error) {
        shouldFocusErrorRef.current = true;
        setFormError(result.error);
      }
      if (result?.fieldErrors) {
        const mapped: Record<string, string> = {};
        for (const [key, messages] of Object.entries(result.fieldErrors)) {
          if (messages?.[0]) mapped[key] = messages[0];
        }
        setFieldErrors(mapped);
      }
    });
  }

  function handleGoogleSignIn() {
    setFormError(null);
    startGoogleTransition(async () => {
      const result = await loginGoogleAction(callbackUrl);
      if (result?.error) {
        shouldFocusErrorRef.current = true;
        setFormError(result.error);
      }
    });
  }

  const busy = isPending || isGooglePending;

  return (
    <div className="space-y-8">
      <div className="space-y-2.5">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
          Área do Fotógrafo
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
          Acesse seu <em className="italic">estúdio</em>
        </h1>
        <p className="text-base text-muted-foreground leading-relaxed">
          Gerencie clientes, contratos assinados, galerias e recebimentos em
          um único lugar.
        </p>
      </div>

      {formError && (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-fg-danger-text mt-0.5" aria-hidden="true" />
          <p>{formError}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="login-email">E-mail profissional</Label>
          <Input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="voce@seuestudio.com.br"
            value={email}
            onChange={(e) => {
              const val = e.target.value;
              setEmail(val);
              if (fieldErrors.email) validateField("email", val);
            }}
            onBlur={(e) => validateField("email", e.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
            disabled={busy}
          />
          {fieldErrors.email && (
            <p id="login-email-error" className="text-sm text-destructive">{fieldErrors.email}</p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="login-password">Senha</Label>
            <Link
              href="/esqueci-minha-senha"
              className="text-sm font-medium text-accent-text underline-offset-4 hover:underline"
            >
              Esqueci minha senha
            </Link>
          </div>
          <div className="relative">
            <Input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Digite sua senha"
              value={password}
              onChange={(e) => {
                const val = e.target.value;
                setPassword(val);
                if (fieldErrors.password) validateField("password", val);
              }}
              onBlur={(e) => validateField("password", e.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
              disabled={busy}
              className="pr-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              aria-pressed={showPassword}
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {fieldErrors.password && (
            <p id="login-password-error" className="text-sm text-destructive">{fieldErrors.password}</p>
          )}
        </div>

        {requiresTwoFactor && (
          <div className="space-y-2">
            <Label htmlFor="login-totp">Código 2FA (6 dígitos)</Label>
            <Input
              id="login-totp"
              name="totpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-invalid={Boolean(fieldErrors.totpCode)}
              aria-describedby={fieldErrors.totpCode ? "login-totp-error" : undefined}
              disabled={busy}
            />
            {fieldErrors.totpCode && (
              <p id="login-totp-error" className="text-sm text-destructive">
                {fieldErrors.totpCode}
              </p>
            )}
          </div>
        )}

        <Button
          type="submit"
          size="lg"
          className="btn btn--primary w-full"
          disabled={busy}
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Entrando no estúdio...
            </>
          ) : (
            <>
              Entrar no painel
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      {googleOAuthEnabled && (
        <div className="space-y-4">
          <div className="relative flex items-center justify-center">
            <span className="h-px w-full bg-border" aria-hidden="true" />
            <span className="bg-background px-3 text-sm text-muted-foreground whitespace-nowrap">
              ou acesse com
            </span>
            <span className="h-px w-full bg-border" aria-hidden="true" />
          </div>

          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full min-h-11 gap-2.5"
            disabled={busy}
            onClick={handleGoogleSignIn}
          >
            {isGooglePending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Conectando ao Google...
              </>
            ) : (
              <>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Continuar com Google
              </>
            )}
          </Button>
        </div>
      )}

      <div className="border-t border-border pt-6 space-y-2.5 text-center sm:text-left">
        <p className="text-sm text-muted-foreground">
          Ainda não possui conta no Fotogem?{" "}
          <Link
            href="/cadastro"
            className="font-semibold text-accent-text underline-offset-4 hover:underline"
          >
            Cadastre seu estúdio gratuitamente
          </Link>
        </p>
        {(supportEmail || supportWhatsapp) && (
          <p className="text-sm text-muted-foreground">
            Suporte da plataforma:{" "}
            {supportEmail && (
              <a
                href={`mailto:${supportEmail}`}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {supportEmail}
              </a>
            )}
            {supportEmail && supportWhatsapp ? " · " : ""}
            {supportWhatsapp && (
              <a
                href={`https://wa.me/${supportWhatsapp.replace(/\D/g, "")}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                WhatsApp {supportWhatsapp}
              </a>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

