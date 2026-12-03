"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { loginSuperAdminAction } from "@/app/(auth)/actions";
import { adminLoginSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AdminLoginFormProps {
  callbackUrl?: string;
  initialExpired?: boolean;
  photographerLoginHref?: string;
}

export function AdminLoginForm({
  callbackUrl,
  initialExpired,
  photographerLoginHref = "/login",
}: AdminLoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(
    initialExpired
      ? "Sua sessão administrativa expirou. Autentique-se novamente para continuar."
      : null
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const shouldFocusErrorRef = useRef(false);

  useEffect(() => {
    if (formError && shouldFocusErrorRef.current) {
      shouldFocusErrorRef.current = false;
      errorBannerRef.current?.focus();
    }
  }, [formError]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = adminLoginSchema.safeParse({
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
      setFormError("Revise os campos administrativos informados.");
      return;
    }

    if (requiresTwoFactor && !/^\d{6}$/.test(totpCode.trim())) {
      setFieldErrors({ totpCode: "Informe os 6 dígitos do aplicativo autenticador." });
      shouldFocusErrorRef.current = true;
      setFormError("Código 2FA obrigatório para concluir a autenticação.");
      return;
    }

    startTransition(async () => {
      if (!requiresTwoFactor) {
        const precheckRes = await fetch("/api/admin/auth/precheck", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: parsed.data.email,
            password: parsed.data.password,
          }),
        });

        const precheckData = (await precheckRes.json().catch(() => ({}))) as {
          ok?: boolean;
          requiresTwoFactor?: boolean;
          error?: string;
        };

        if (!precheckRes.ok || !precheckData.ok) {
          shouldFocusErrorRef.current = true;
          setFormError(
            precheckData.error ?? "Credenciais de Super Admin inválidas."
          );
          return;
        }

        if (precheckData.requiresTwoFactor) {
          setRequiresTwoFactor(true);
          return;
        }
      }

      const result = await loginSuperAdminAction({
        email: parsed.data.email,
        password: parsed.data.password,
        totpCode: requiresTwoFactor ? totpCode.trim() : undefined,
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

  return (
    <div className="space-y-7">
      <div className="space-y-2.5">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-semibold text-accent-text">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Governança SaaS • Acesso Restrito
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
          Centro de Comando <em className="italic">Super Admin</em>
        </h1>
        <p className="text-base text-muted-foreground leading-relaxed">
          Controle de estúdios, planos, split financeiro Asaas, cotas Cloudflare R2 e
          trilha de auditoria da plataforma.
        </p>
      </div>

      {formError && (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-fg-danger-text" aria-hidden="true" />
          <p>{formError}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="admin-email">E-mail administrativo</Label>
          <Input
            id="admin-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="admin@enquadra.com.br"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (requiresTwoFactor) {
                setRequiresTwoFactor(false);
                setTotpCode("");
              }
            }}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "admin-email-error" : undefined}
            className="min-h-11"
            required
          />
          {fieldErrors.email && (
            <p id="admin-email-error" className="text-sm text-destructive">{fieldErrors.email}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="admin-password">Senha mestra</Label>
          <div className="relative">
            <Input
              id="admin-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Digite sua senha de operador"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "admin-password-error" : undefined}
              className="min-h-11 pr-12"
              required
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
            <p id="admin-password-error" className="text-sm text-destructive">{fieldErrors.password}</p>
          )}
        </div>

        {requiresTwoFactor && (
          <div className="space-y-2 rounded-2xl border border-fg-success-border bg-fg-surface-highlight/60 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <KeyRound className="h-4 w-4 text-accent-text" aria-hidden="true" />
              <span>Verificação em Duas Etapas (2FA TOTP)</span>
            </div>
            <Label htmlFor="admin-totp">Código de 6 dígitos do autenticador</Label>
            <Input
              id="admin-totp"
              name="totpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-invalid={Boolean(fieldErrors.totpCode)}
              aria-describedby={fieldErrors.totpCode ? "admin-totp-error" : undefined}
              className="min-h-11 font-mono text-lg tracking-[0.28em]"
              autoFocus
            />
            {fieldErrors.totpCode && (
              <p id="admin-totp-error" className="text-sm text-destructive">{fieldErrors.totpCode}</p>
            )}
          </div>
        )}

        <Button
          type="submit"
          disabled={isPending}
          className="btn btn--primary min-h-12 w-full bg-accent text-accent-foreground hover:bg-accent-hover text-base font-medium cursor-pointer"
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Validando acesso...
            </>
          ) : requiresTwoFactor ? (
            <>
              Confirmar código e acessar
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </>
          ) : (
            <>
              Entrar no Centro de Comando
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      <div className="border-t border-border pt-5 flex flex-wrap items-center justify-between gap-3">
        {photographerLoginHref.startsWith("http") ? (
          <a
            href={photographerLoginHref}
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para o login de fotógrafos
          </a>
        ) : (
          <Link
            href={photographerLoginHref}
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para o login de fotógrafos
          </Link>
        )}
        <span className="text-sm text-muted-foreground">Sessão isolada por RBAC</span>
      </div>
    </div>
  );
}

