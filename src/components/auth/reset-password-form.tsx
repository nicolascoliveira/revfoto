"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from "lucide-react";
import { resetPasswordSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ResetPasswordFormProps {
  token: string;
  initialTokenError?: string | null;
}

export function ResetPasswordForm({
  token,
  initialTokenError = null,
}: ResetPasswordFormProps) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(initialTokenError);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const shouldFocusErrorRef = useRef(false);

  useEffect(() => {
    if (formError && shouldFocusErrorRef.current) {
      shouldFocusErrorRef.current = false;
      errorBannerRef.current?.focus();
    }
  }, [formError]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = resetPasswordSchema.safeParse({
      token,
      password,
      confirmPassword,
    });

    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const next: Record<string, string> = {};
      if (flat.password?.[0]) next.password = flat.password[0];
      if (flat.confirmPassword?.[0]) next.confirmPassword = flat.confirmPassword[0];
      setFieldErrors(next);
      shouldFocusErrorRef.current = true;
      setFormError(
        flat.token?.[0] || "Revise os campos da nova senha antes de salvar."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
      };

      if (!response.ok) {
        if (payload.fieldErrors) {
          const next: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(payload.fieldErrors)) {
            if (msgs?.[0]) next[k] = msgs[0];
          }
          setFieldErrors(next);
        }
        shouldFocusErrorRef.current = true;
        setFormError(
          payload.error || "Não foi possível concluir a redefinição de senha."
        );
        return;
      }

      setSuccess(true);
    } catch {
      shouldFocusErrorRef.current = true;
      setFormError("Erro de conexão ao redefinir a senha. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2.5">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
          Segurança da Conta
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
          Defina uma nova <em className="italic">senha</em>
        </h1>
        <p className="text-base text-muted-foreground leading-relaxed">
          Escolha uma senha forte (mínimo 8 caracteres) para proteger o acesso ao
          seu estúdio.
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

      {success ? (
        <div
          role="status"
          className="space-y-6 rounded-xl border border-fg-success-border bg-fg-success-bg p-6 text-fg-success-text"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-fg-success-text" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="font-semibold text-base">Senha atualizada</p>
              <p className="text-sm leading-relaxed">
                Sua nova senha já está ativa. Entre novamente no painel usando o
                novo acesso.
              </p>
            </div>
          </div>

          <Button asChild variant="accent" size="lg" className="w-full sm:w-auto">
            <Link href="/login">
              Entrar no estúdio
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : initialTokenError ? (
        <div className="space-y-4">
          <Button asChild variant="accent" size="lg" className="w-full">
            <Link href="/esqueci-minha-senha">
              Solicitar novo link de redefinição
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="reset-password">Nova senha</Label>
            <div className="relative">
              <Input
                id="reset-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.password;
                      return next;
                    });
                  }
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "reset-password-error" : undefined}
                disabled={isSubmitting}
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
              <p id="reset-password-error" className="text-sm text-destructive">{fieldErrors.password}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="reset-confirm-password">Confirmar nova senha</Label>
            <div className="relative">
              <Input
                id="reset-confirm-password"
                name="confirmPassword"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Repita a nova senha"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.confirmPassword;
                      return next;
                    });
                  }
                }}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={fieldErrors.confirmPassword ? "reset-confirm-error" : undefined}
                disabled={isSubmitting}
                className="pr-12"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={showConfirm ? "Ocultar confirmação" : "Mostrar confirmação"}
                aria-pressed={showConfirm}
                className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fieldErrors.confirmPassword && (
              <p id="reset-confirm-error" className="text-sm text-destructive">
                {fieldErrors.confirmPassword}
              </p>
            )}
          </div>

          <Button
            type="submit"
            variant="accent"
            size="lg"
            className="btn btn--primary w-full"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Salvando nova senha...
              </>
            ) : (
              <>
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                Redefinir senha
              </>
            )}
          </Button>
        </form>
      )}

      <div className="border-t border-border pt-6 text-center sm:text-left">
        <Link
          href="/login"
          className="inline-flex items-center gap-2 text-sm font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar para entrar no estúdio
        </Link>
      </div>
    </div>
  );
}
