"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { registerPhotographerAction } from "@/app/(auth)/actions";
import {
  formatCpfCnpj,
  formatPhoneBr,
  isValidCpfCnpj,
  normalizeDigits,
  registerSchema,
} from "@/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function RegisterForm({
  platformName = "Enquadra",
  startPlanLabel = "Plano Start 30 GB · 0% comissão",
  initialEmail = "",
  initialName = "",
  fromGoogleUnregistered = false,
  signupsDisabled = false,
  signupsDisabledMessage = null,
}: {
  platformName?: string;
  startPlanLabel?: string;
  initialEmail?: string;
  initialName?: string;
  fromGoogleUnregistered?: boolean;
  signupsDisabled?: boolean;
  signupsDisabledMessage?: string | null;
} = {}) {
  const [name, setName] = useState(initialName);
  const [studioName, setStudioName] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [cpfCnpj, setCpfCnpj] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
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

  function validateSingleField(
    field:
      | "name"
      | "email"
      | "cpfCnpj"
      | "phone"
      | "password"
      | "confirmPassword",
    value: string
  ) {
    let errorMsg: string | null = null;

    if (field === "name") {
      if (value.trim().length < 3) {
        errorMsg = "Informe seu nome completo (mínimo 3 caracteres).";
      }
    } else if (field === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
        errorMsg = "Digite um e-mail profissional válido.";
      }
    } else if (field === "cpfCnpj") {
      if (!isValidCpfCnpj(value)) {
        errorMsg = "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.";
      }
    } else if (field === "phone") {
      const digits = normalizeDigits(value);
      if (digits.length !== 10 && digits.length !== 11) {
        errorMsg = "Informe um WhatsApp válido com DDD.";
      }
    } else if (field === "password") {
      if (value.length < 8) {
        errorMsg = "A senha deve ter no mínimo 8 caracteres.";
      }
    } else if (field === "confirmPassword") {
      if (value !== password) {
        errorMsg = "As senhas não coincidem.";
      }
    }

    setFieldErrors((prev) => {
      const next = { ...prev };
      if (errorMsg) {
        next[field] = errorMsg;
      } else {
        delete next[field];
      }
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsed = registerSchema.safeParse({
      name,
      studioName,
      email,
      cpfCnpj,
      phone,
      password,
      confirmPassword,
    });

    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const nextErrors: Record<string, string> = {};
      for (const [key, messages] of Object.entries(flat)) {
        if (messages?.[0]) nextErrors[key] = messages[0];
      }
      setFieldErrors(nextErrors);
      shouldFocusErrorRef.current = true;
      setFormError("Revise os campos destacados para criar sua conta.");
      return;
    }

    startTransition(async () => {
      const result = await registerPhotographerAction(parsed.data);
      if (result?.error) {
        shouldFocusErrorRef.current = true;
        setFormError(result.error);
      }
      if (result?.fieldErrors) {
        const mapped: Record<string, string> = {};
        for (const [key, messages] of Object.entries(result.fieldErrors)) {
          if (messages?.[0]) mapped[key] = messages[0];
        }
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
          Novo Estúdio · {startPlanLabel}
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
          Crie sua conta no <em className="italic">{platformName}</em>
        </h1>
        <p className="text-base text-muted-foreground leading-relaxed">
          Configure seu painel multi-tenant para enviar propostas, assinar
          contratos e entregar galerias.
        </p>
      </div>

      {fromGoogleUnregistered && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-border bg-secondary/50 px-4 py-3 text-sm text-foreground"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-accent-text mt-0.5" />
          <p>
            Ainda não encontramos um estúdio cadastrado para o e-mail Google
            informado. Complete seu CPF/CNPJ, WhatsApp e defina uma senha para
            ativar sua conta e continuar acessando com Google.
          </p>
        </div>
      )}

      {signupsDisabled && signupsDisabledMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-fg-warning-border bg-fg-warning-bg px-4 py-3 text-sm text-fg-warning-text"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{signupsDisabledMessage}</p>
        </div>
      )}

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

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="reg-name">Nome completo</Label>
          <Input
            id="reg-name"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="Ex.: Clara Moreira"
            value={name}
            onChange={(e) => {
              const val = e.target.value;
              setName(val);
              if (fieldErrors.name) validateSingleField("name", val);
            }}
            onBlur={(e) => validateSingleField("name", e.target.value)}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "reg-name-error" : undefined}
            disabled={isPending}
          />
          {fieldErrors.name && (
            <p id="reg-name-error" className="text-sm text-destructive">{fieldErrors.name}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reg-studio">
            Nome do estúdio{" "}
            <span className="text-muted-foreground font-normal">(opcional)</span>
          </Label>
          <Input
            id="reg-studio"
            name="studioName"
            type="text"
            autoComplete="organization"
            placeholder="Ex.: Atelier Clara Moreira"
            value={studioName}
            onChange={(e) => setStudioName(e.target.value)}
            disabled={isPending}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reg-email">E-mail profissional</Label>
          <Input
            id="reg-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="contato@seuestudio.com.br"
            value={email}
            onChange={(e) => {
              const val = e.target.value;
              setEmail(val);
              if (fieldErrors.email) validateSingleField("email", val);
            }}
            onBlur={(e) => validateSingleField("email", e.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "reg-email-error" : undefined}
            disabled={isPending}
          />
          {fieldErrors.email && (
            <p id="reg-email-error" className="text-sm text-destructive">{fieldErrors.email}</p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="reg-cpf">CPF ou CNPJ</Label>
            <Input
              id="reg-cpf"
              name="cpfCnpj"
              type="text"
              inputMode="numeric"
              placeholder="000.000.000-00"
              value={cpfCnpj}
              onChange={(e) => {
                const formatted = formatCpfCnpj(e.target.value);
                setCpfCnpj(formatted);
                if (fieldErrors.cpfCnpj) {
                  validateSingleField("cpfCnpj", formatted);
                }
              }}
              onBlur={(e) => validateSingleField("cpfCnpj", e.target.value)}
              aria-invalid={Boolean(fieldErrors.cpfCnpj)}
              aria-describedby={fieldErrors.cpfCnpj ? "reg-cpf-error" : undefined}
              disabled={isPending}
            />
            {fieldErrors.cpfCnpj && (
              <p id="reg-cpf-error" className="text-sm text-destructive">{fieldErrors.cpfCnpj}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-phone">WhatsApp com DDD</Label>
            <Input
              id="reg-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="(11) 99999-9999"
              value={phone}
              onChange={(e) => {
                const formatted = formatPhoneBr(e.target.value);
                setPhone(formatted);
                if (fieldErrors.phone) validateSingleField("phone", formatted);
              }}
              onBlur={(e) => validateSingleField("phone", e.target.value)}
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={fieldErrors.phone ? "reg-phone-error" : undefined}
              disabled={isPending}
            />
            {fieldErrors.phone && (
              <p id="reg-phone-error" className="text-sm text-destructive">{fieldErrors.phone}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="reg-password">Senha (mín. 8 caracteres)</Label>
            <div className="relative">
              <Input
                id="reg-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Crie uma senha forte"
                value={password}
                onChange={(e) => {
                  const val = e.target.value;
                  setPassword(val);
                  if (fieldErrors.password) validateSingleField("password", val);
                  if (confirmPassword && fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      if (val === confirmPassword) delete next.confirmPassword;
                      return next;
                    });
                  }
                }}
                onBlur={(e) => validateSingleField("password", e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "reg-password-error" : undefined}
                disabled={isPending}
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
              <p id="reg-password-error" className="text-sm text-destructive">{fieldErrors.password}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-confirm">Confirmar senha</Label>
            <div className="relative">
              <Input
                id="reg-confirm"
                name="confirmPassword"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Repita a senha"
                value={confirmPassword}
                onChange={(e) => {
                  const val = e.target.value;
                  setConfirmPassword(val);
                  if (fieldErrors.confirmPassword) {
                    validateSingleField("confirmPassword", val);
                  }
                }}
                onBlur={(e) =>
                  validateSingleField("confirmPassword", e.target.value)
                }
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={fieldErrors.confirmPassword ? "reg-confirm-error" : undefined}
                disabled={isPending}
                className="pr-12"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={
                  showConfirm
                    ? "Ocultar confirmação de senha"
                    : "Mostrar confirmação de senha"
                }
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
              <p id="reg-confirm-error" className="text-sm text-destructive">
                {fieldErrors.confirmPassword}
              </p>
            )}
          </div>
        </div>

        <Button
          type="submit"
          size="lg"
          className="btn btn--primary w-full mt-2"
          disabled={isPending}
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Criando seu estúdio...
            </>
          ) : (
            <>
              Criar conta e entrar no painel
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      <div className="border-t border-border pt-5 text-center sm:text-left">
        <p className="text-sm text-muted-foreground">
          Já possui uma conta ativa?{" "}
          <Link
            href="/login"
            className="font-semibold text-accent-text underline-offset-4 hover:underline"
          >
            Entrar no estúdio
          </Link>
        </p>
      </div>
    </div>
  );
}

