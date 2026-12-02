"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mail,
} from "lucide-react";
import { forgotPasswordSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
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
    setEmailError(null);

    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setEmailError(
        parsed.error.flatten().fieldErrors.email?.[0] ||
          "Informe um e-mail válido."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        shouldFocusErrorRef.current = true;
        setFormError(
          payload.error ||
            "Não foi possível enviar o link de recuperação agora."
        );
        return;
      }

      setSuccessMessage(
        payload.message ||
          "Se existir uma conta ativa para este e-mail, enviaremos o link de redefinição."
      );
    } catch {
      shouldFocusErrorRef.current = true;
      setFormError(
        "Falha de conexão ao solicitar recuperação de senha. Tente novamente."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2.5">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
          Recuperação de Acesso
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
          Recupere sua <em className="italic">senha</em>
        </h1>
        <p className="text-base text-muted-foreground leading-relaxed">
          Informe o e-mail cadastrado do seu estúdio. Enviaremos um link único
          válido por 30 minutos para definir uma nova senha.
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

      {successMessage ? (
        <div
          role="status"
          className="space-y-6 rounded-xl border border-fg-success-border bg-fg-success-bg p-6 text-fg-success-text"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-fg-success-text" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="font-semibold text-base">Solicitação registrada</p>
              <p className="text-sm leading-relaxed">{successMessage}</p>
              <p className="text-sm opacity-85">
                Confira sua caixa de entrada e a pasta de spam para{" "}
                <strong className="font-medium">{email.trim().toLowerCase()}</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button asChild variant="accent" size="lg" className="w-full sm:w-auto">
              <Link href="/login">
                <ArrowLeft className="h-4 w-4" />
                Voltar para o login
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => {
                setSuccessMessage(null);
                setFormError(null);
              }}
            >
              Enviar para outro e-mail
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="forgot-email">E-mail profissional</Label>
            <Input
              id="forgot-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="voce@seuestudio.com.br"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError(null);
              }}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "forgot-email-error" : undefined}
              disabled={isSubmitting}
            />
            {emailError && (
              <p id="forgot-email-error" className="text-sm text-destructive">{emailError}</p>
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
                Enviando instruções...
              </>
            ) : (
              <>
                <Mail className="h-4 w-4" aria-hidden="true" />
                Enviar link de recuperação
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
