"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Landmark,
  Loader2,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import {
  changePasswordSchema,
  formatCpfCnpj,
  formatPhoneBr,
  normalizeDigits,
  photographerProfileSchema,
} from "@/lib/validators";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function formatLocalPhoneForInput(e164: string): string {
  const digits = normalizeDigits(e164);
  const local =
    digits.startsWith("55") && digits.length > 11 ? digits.slice(2) : digits;
  return formatPhoneBr(local);
}

export function StudioProfileCard({
  initialProfile,
  supportEmail,
  supportWhatsapp,
}: {
  initialProfile: {
    name: string;
    studioName: string | null;
    email: string;
    cpfCnpj: string;
    phone: string;
    planTier: string;
    logoUrl?: string | null;
    bankCode?: string | null;
    bankAgency?: string | null;
    bankAccount?: string | null;
    bankAccountDigit?: string | null;
  };
  supportEmail?: string | null;
  supportWhatsapp?: string | null;
}) {
  const router = useRouter();
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<"view" | "edit" | "password">("view");

  // Logo do estúdio
  const [logoUrl, setLogoUrl] = useState<string | null>(
    initialProfile.logoUrl ?? null
  );
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);

  // Dados cadastrais
  const [name, setName] = useState(initialProfile.name);
  const [studioName, setStudioName] = useState(initialProfile.studioName ?? "");
  const [email, setEmail] = useState(initialProfile.email);
  const [phone, setPhone] = useState(() =>
    formatLocalPhoneForInput(initialProfile.phone)
  );
  const [bankCode, setBankCode] = useState(initialProfile.bankCode ?? "");
  const [bankAgency, setBankAgency] = useState(initialProfile.bankAgency ?? "");
  const [bankAccount, setBankAccount] = useState(
    initialProfile.bankAccount ?? ""
  );
  const [bankAccountDigit, setBankAccountDigit] = useState(
    initialProfile.bankAccountDigit ?? ""
  );
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [emailChangeTotp, setEmailChangeTotp] = useState("");
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  // Senha
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>(
    {}
  );
  const [savingPassword, setSavingPassword] = useState(false);

  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  function openEditMode() {
    setName(initialProfile.name);
    setStudioName(initialProfile.studioName ?? "");
    setEmail(initialProfile.email);
    setPhone(formatLocalPhoneForInput(initialProfile.phone));
    setBankCode(initialProfile.bankCode ?? "");
    setBankAgency(initialProfile.bankAgency ?? "");
    setBankAccount(initialProfile.bankAccount ?? "");
    setBankAccountDigit(initialProfile.bankAccountDigit ?? "");
    setEmailChangePassword("");
    setEmailChangeTotp("");
    setProfileErrors({});
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setMode("edit");
  }

  async function handleUploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setFeedbackError(null);
    setFeedbackSuccess(null);
    setUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/photographer/logo", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(
          data?.error || "Não foi possível enviar a logo do estúdio."
        );
        return;
      }
      setLogoUrl(typeof data.logoUrl === "string" ? data.logoUrl : null);
      setFeedbackSuccess("Logo do estúdio atualizada com sucesso.");
      router.refresh();
    } catch {
      setFeedbackError("Falha de rede ao enviar a logo do estúdio.");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleRemoveLogo() {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setRemovingLogo(true);
    try {
      const res = await fetch("/api/photographer/logo", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(
          data?.error || "Não foi possível remover a logo do estúdio."
        );
        return;
      }
      setLogoUrl(null);
      setFeedbackSuccess("Logo removida do perfil do estúdio.");
      router.refresh();
    } catch {
      setFeedbackError("Falha de rede ao remover a logo.");
    } finally {
      setRemovingLogo(false);
    }
  }

  function openPasswordMode() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setPasswordErrors({});
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setMode("password");
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const parsed = photographerProfileSchema.safeParse({
      name,
      studioName,
      email,
      phone,
      bankCode,
      bankAgency,
      bankAccount,
      bankAccountDigit,
    });
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const mapped: Record<string, string> = {};
      if (flat.name?.[0]) mapped.name = flat.name[0];
      if (flat.studioName?.[0]) mapped.studioName = flat.studioName[0];
      if (flat.email?.[0]) mapped.email = flat.email[0];
      if (flat.phone?.[0]) mapped.phone = flat.phone[0];
      if (flat.bankCode?.[0]) mapped.bankCode = flat.bankCode[0];
      if (flat.bankAgency?.[0]) mapped.bankAgency = flat.bankAgency[0];
      if (flat.bankAccount?.[0]) mapped.bankAccount = flat.bankAccount[0];
      if (flat.bankAccountDigit?.[0]) {
        mapped.bankAccountDigit = flat.bankAccountDigit[0];
      }
      setProfileErrors(mapped);
      setFeedbackError("Revise os campos destacados antes de salvar.");
      return;
    }

    const isEmailChanging =
      parsed.data.email !== initialProfile.email.toLowerCase();
    if (isEmailChanging && !emailChangePassword.trim()) {
      setProfileErrors({
        currentPassword: "Informe sua senha atual para alterar o e-mail.",
      });
      setFeedbackError("Informe sua senha atual para confirmar a troca de e-mail.");
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch("/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: parsed.data.name,
          studioName: parsed.data.studioName ?? "",
          email: parsed.data.email,
          phone: parsed.data.phone,
          bankCode: parsed.data.bankCode ?? "",
          bankAgency: parsed.data.bankAgency ?? "",
          bankAccount: parsed.data.bankAccount ?? "",
          bankAccountDigit: parsed.data.bankAccountDigit ?? "",
          ...(isEmailChanging
            ? {
                currentPassword: emailChangePassword,
                totpCode: emailChangeTotp.trim(),
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.fieldErrors && typeof data.fieldErrors === "object") {
          const mapped: Record<string, string> = {};
          for (const [key, value] of Object.entries(data.fieldErrors)) {
            if (Array.isArray(value) && typeof value[0] === "string") {
              mapped[key] = value[0];
            }
          }
          setProfileErrors(mapped);
        }
        setFeedbackError(data?.error || "Não foi possível salvar o perfil.");
        return;
      }

      setMode("view");
      setFeedbackSuccess("Dados cadastrais atualizados com sucesso.");
      router.refresh();
    } catch {
      setFeedbackError("Falha de rede ao salvar os dados do estúdio.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const parsed = changePasswordSchema.safeParse({
      currentPassword,
      newPassword,
      confirmNewPassword,
    });
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const mapped: Record<string, string> = {};
      if (flat.currentPassword?.[0]) {
        mapped.currentPassword = flat.currentPassword[0];
      }
      if (flat.newPassword?.[0]) mapped.newPassword = flat.newPassword[0];
      if (flat.confirmNewPassword?.[0]) {
        mapped.confirmNewPassword = flat.confirmNewPassword[0];
      }
      setPasswordErrors(mapped);
      setFeedbackError(
        parsed.error.issues[0]?.message ?? "Revise os campos de senha."
      );
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch("/api/photographer/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          currentPassword: parsed.data.currentPassword,
          newPassword: parsed.data.newPassword,
          confirmNewPassword: parsed.data.confirmNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.fieldErrors && typeof data.fieldErrors === "object") {
          const mapped: Record<string, string> = {};
          for (const [key, value] of Object.entries(data.fieldErrors)) {
            if (Array.isArray(value) && typeof value[0] === "string") {
              mapped[key] = value[0];
            }
          }
          setPasswordErrors(mapped);
        }
        setFeedbackError(data?.error || "Não foi possível atualizar a senha.");
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setMode("view");
      setFeedbackSuccess("Senha alterada com sucesso.");
      router.refresh();
    } catch {
      setFeedbackError("Falha de rede ao alterar sua senha.");
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="inline-flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-accent-text" />
            Dados do Fotógrafo / Estúdio
          </CardTitle>
          <Badge variant="outline" className="shrink-0 whitespace-nowrap">
            Plano {initialProfile.planTier}
          </Badge>
        </div>
        <CardDescription>
          Gerencie nome do responsável, estúdio, contato e credenciais de acesso.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {feedbackError && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{feedbackError}</AlertDescription>
          </Alert>
        )}

        {feedbackSuccess && (
          <Alert variant="success" role="status">
            <CheckCircle2 aria-hidden="true" />
            <AlertDescription>{feedbackSuccess}</AlertDescription>
          </Alert>
        )}

        {mode === "view" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-background p-3.5">
              <div className="flex items-center gap-3.5 min-w-0">
                {logoUrl ? (
                  <Image
                    src={logoUrl}
                    alt={`Logo ${initialProfile.studioName || initialProfile.name}`}
                    width={56}
                    height={56}
                    unoptimized
                    className="h-14 w-14 rounded-lg object-cover border border-border shrink-0 bg-muted"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-secondary/40 text-muted-foreground">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    Logo do Estúdio
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Exibida nas propostas públicas, cabeçalho do painel e contratos.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleUploadLogo}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={uploadingLogo || removingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  className="min-h-11"
                >
                  {uploadingLogo ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Enviando...
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-4 w-4" />
                      {logoUrl ? "Trocar logo" : "Enviar logo"}
                    </>
                  )}
                </Button>
                {logoUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={uploadingLogo || removingLogo}
                    onClick={handleRemoveLogo}
                    className="min-h-11 text-destructive hover:text-destructive"
                  >
                    {removingLogo ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                    Remover
                  </Button>
                )}
              </div>
            </div>

            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-background p-3.5">
                <dt className="text-sm text-muted-foreground">Responsável</dt>
                <dd className="mt-1 text-base font-medium text-foreground">
                  {initialProfile.name}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background p-3.5">
                <dt className="text-sm text-muted-foreground">Estúdio</dt>
                <dd className="mt-1 text-base font-medium text-foreground">
                  {initialProfile.studioName || "Não informado"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background p-3.5 sm:col-span-2">
                <dt className="text-sm text-muted-foreground">E-mail</dt>
                <dd className="mt-1 text-base font-medium text-foreground truncate">
                  {initialProfile.email}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background p-3.5">
                <dt className="text-sm text-muted-foreground">CPF / CNPJ</dt>
                <dd className="mt-1 text-base font-medium text-foreground tabular-nums">
                  {formatCpfCnpj(initialProfile.cpfCnpj)}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background p-3.5">
                <dt className="text-sm text-muted-foreground">
                  WhatsApp Principal
                </dt>
                <dd className="mt-1 text-base font-medium text-foreground tabular-nums">
                  {formatLocalPhoneForInput(initialProfile.phone)}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background p-3.5 sm:col-span-2">
                <dt className="text-sm text-muted-foreground flex items-center gap-1.5">
                  <Landmark className="h-4 w-4 text-accent-text" aria-hidden="true" />
                  Dados Bancários de Referência (Opcional)
                </dt>
                <dd className="mt-1 text-base font-medium text-foreground tabular-nums">
                  {initialProfile.bankCode ||
                  initialProfile.bankAgency ||
                  initialProfile.bankAccount
                    ? [
                        initialProfile.bankCode
                          ? `Banco ${initialProfile.bankCode}`
                          : null,
                        initialProfile.bankAgency
                          ? `Ag ${initialProfile.bankAgency}`
                          : null,
                        initialProfile.bankAccount
                          ? `Conta ${initialProfile.bankAccount}${
                              initialProfile.bankAccountDigit
                                ? `-${initialProfile.bankAccountDigit}`
                                : ""
                            }`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "Não informado"}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={openEditMode}
                className="min-h-11"
              >
                <Pencil className="h-4 w-4" />
                Editar dados cadastrais
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={openPasswordMode}
                className="min-h-11"
              >
                <KeyRound className="h-4 w-4" />
                Alterar senha
              </Button>
            </div>
          </>
        )}

        {mode === "edit" && (
          <form onSubmit={handleSaveProfile} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="prof-name">Nome completo *</Label>
                <Input
                  id="prof-name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (profileErrors.name) {
                      setProfileErrors((prev) => {
                        const next = { ...prev };
                        delete next.name;
                        return next;
                      });
                    }
                  }}
                  disabled={savingProfile}
                />
                {profileErrors.name && (
                  <p className="text-sm text-destructive">{profileErrors.name}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-studio">Nome do estúdio</Label>
                <Input
                  id="prof-studio"
                  value={studioName}
                  onChange={(e) => setStudioName(e.target.value)}
                  placeholder="Ex.: Clara Moreira Fotografia"
                  disabled={savingProfile}
                />
                {profileErrors.studioName && (
                  <p className="text-sm text-destructive">
                    {profileErrors.studioName}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-email">E-mail de acesso *</Label>
                <Input
                  id="prof-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (profileErrors.email) {
                      setProfileErrors((prev) => {
                        const next = { ...prev };
                        delete next.email;
                        return next;
                      });
                    }
                  }}
                  disabled={savingProfile}
                />
                {profileErrors.email && (
                  <p className="text-sm text-destructive">{profileErrors.email}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-phone">WhatsApp Principal *</Label>
                <Input
                  id="prof-phone"
                  value={phone}
                  onChange={(e) => {
                    setPhone(formatPhoneBr(e.target.value));
                    if (profileErrors.phone) {
                      setProfileErrors((prev) => {
                        const next = { ...prev };
                        delete next.phone;
                        return next;
                      });
                    }
                  }}
                  disabled={savingProfile}
                />
                {profileErrors.phone && (
                  <p className="text-sm text-destructive">{profileErrors.phone}</p>
                )}
              </div>
            </div>

            {email.trim().toLowerCase() !== initialProfile.email.toLowerCase() && (
              <div className="rounded-lg border border-border bg-background/70 p-4 space-y-3">
                <p className="text-sm font-semibold text-foreground">
                  Confirmação para alteração de e-mail
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="prof-email-current-pass">Senha atual *</Label>
                    <Input
                      id="prof-email-current-pass"
                      type="password"
                      value={emailChangePassword}
                      onChange={(e) => {
                        setEmailChangePassword(e.target.value);
                        if (profileErrors.currentPassword) {
                          setProfileErrors((prev) => {
                            const next = { ...prev };
                            delete next.currentPassword;
                            return next;
                          });
                        }
                      }}
                      disabled={savingProfile}
                    />
                    {profileErrors.currentPassword && (
                      <p className="text-sm text-destructive">
                        {profileErrors.currentPassword}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prof-email-totp">Código 2FA (se ativo)</Label>
                    <Input
                      id="prof-email-totp"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="000000"
                      value={emailChangeTotp}
                      onChange={(e) =>
                        setEmailChangeTotp(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      disabled={savingProfile}
                    />
                    {profileErrors.totpCode && (
                      <p className="text-sm text-destructive">
                        {profileErrors.totpCode}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-lg border border-border bg-background/70 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Landmark className="h-4 w-4 text-accent-text" aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">
                  Dados bancários para repasse (opcional)
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-bank-code">Código banco</Label>
                  <Input
                    id="prof-bank-code"
                    value={bankCode}
                    onChange={(e) => {
                      setBankCode(e.target.value);
                      if (profileErrors.bankCode) {
                        setProfileErrors((prev) => {
                          const next = { ...prev };
                          delete next.bankCode;
                          return next;
                        });
                      }
                    }}
                    placeholder="Ex.: 260"
                    maxLength={10}
                    disabled={savingProfile}
                  />
                  {profileErrors.bankCode && (
                    <p className="text-sm text-destructive">
                      {profileErrors.bankCode}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prof-bank-agency">Agência</Label>
                  <Input
                    id="prof-bank-agency"
                    value={bankAgency}
                    onChange={(e) => {
                      setBankAgency(e.target.value);
                      if (profileErrors.bankAgency) {
                        setProfileErrors((prev) => {
                          const next = { ...prev };
                          delete next.bankAgency;
                          return next;
                        });
                      }
                    }}
                    placeholder="Ex.: 0001"
                    maxLength={12}
                    disabled={savingProfile}
                  />
                  {profileErrors.bankAgency && (
                    <p className="text-sm text-destructive">
                      {profileErrors.bankAgency}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prof-bank-account">Conta</Label>
                  <Input
                    id="prof-bank-account"
                    value={bankAccount}
                    onChange={(e) => {
                      setBankAccount(e.target.value);
                      if (profileErrors.bankAccount) {
                        setProfileErrors((prev) => {
                          const next = { ...prev };
                          delete next.bankAccount;
                          return next;
                        });
                      }
                    }}
                    placeholder="Ex.: 123456"
                    maxLength={20}
                    disabled={savingProfile}
                  />
                  {profileErrors.bankAccount && (
                    <p className="text-sm text-destructive">
                      {profileErrors.bankAccount}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prof-bank-digit">Dígito</Label>
                  <Input
                    id="prof-bank-digit"
                    value={bankAccountDigit}
                    onChange={(e) => {
                      setBankAccountDigit(e.target.value);
                      if (profileErrors.bankAccountDigit) {
                        setProfileErrors((prev) => {
                          const next = { ...prev };
                          delete next.bankAccountDigit;
                          return next;
                        });
                      }
                    }}
                    placeholder="Ex.: 7"
                    maxLength={4}
                    disabled={savingProfile}
                  />
                  {profileErrors.bankAccountDigit && (
                    <p className="text-sm text-destructive">
                      {profileErrors.bankAccountDigit}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 text-sm text-muted-foreground">
              CPF/CNPJ titular (
              <span className="font-mono text-foreground">
                {formatCpfCnpj(initialProfile.cpfCnpj)}
              </span>
              ) é protegido por auditoria fiscal.{" "}
              {supportEmail || supportWhatsapp
                ? `Para alteração cadastral de documento, contate o suporte (${[
                    supportEmail,
                    supportWhatsapp,
                  ]
                    .filter(Boolean)
                    .join(" · ")}).`
                : "Para alteração de documento, contate a administração."}
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Button
                type="submit"
                variant="accent"
                disabled={savingProfile}
                className="min-h-11"
              >
                {savingProfile ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  "Salvar dados"
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={savingProfile}
                onClick={() => {
                  setMode("view");
                  setFeedbackError(null);
                }}
                className="min-h-11"
              >
                <X className="h-4 w-4" />
                Cancelar
              </Button>
            </div>
          </form>
        )}

        {mode === "password" && (
          <form onSubmit={handleSavePassword} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="prof-curr-pass">Senha atual *</Label>
              <div className="relative">
                <Input
                  id="prof-curr-pass"
                  type={showCurrent ? "text" : "password"}
                  autoComplete="current-password"
                  value={currentPassword}
                  aria-invalid={Boolean(passwordErrors.currentPassword)}
                  aria-describedby={
                    passwordErrors.currentPassword
                      ? "prof-curr-pass-error"
                      : undefined
                  }
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (passwordErrors.currentPassword) {
                      setPasswordErrors((prev) => {
                        const next = { ...prev };
                        delete next.currentPassword;
                        return next;
                      });
                    }
                  }}
                  disabled={savingPassword}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  aria-label="Mostrar ou ocultar senha atual"
                  aria-pressed={showCurrent}
                  className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  {showCurrent ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {passwordErrors.currentPassword && (
                <p id="prof-curr-pass-error" className="text-sm text-destructive">
                  {passwordErrors.currentPassword}
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="prof-new-pass">Nova senha (mín. 8 caracteres) *</Label>
                <div className="relative">
                  <Input
                    id="prof-new-pass"
                    type={showNew ? "text" : "password"}
                    autoComplete="new-password"
                    value={newPassword}
                    aria-invalid={Boolean(passwordErrors.newPassword)}
                    aria-describedby={
                      passwordErrors.newPassword
                        ? "prof-new-pass-error"
                        : undefined
                    }
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (passwordErrors.newPassword) {
                        setPasswordErrors((prev) => {
                          const next = { ...prev };
                          delete next.newPassword;
                          return next;
                        });
                      }
                    }}
                    disabled={savingPassword}
                    className="pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label="Mostrar ou ocultar nova senha"
                    aria-pressed={showNew}
                    className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    {showNew ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {passwordErrors.newPassword && (
                  <p id="prof-new-pass-error" className="text-sm text-destructive">
                    {passwordErrors.newPassword}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-conf-pass">Confirmar nova senha *</Label>
                <Input
                  id="prof-conf-pass"
                  type={showNew ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  aria-invalid={Boolean(passwordErrors.confirmNewPassword)}
                  aria-describedby={
                    passwordErrors.confirmNewPassword
                      ? "prof-conf-pass-error"
                      : undefined
                  }
                  onChange={(e) => {
                    setConfirmNewPassword(e.target.value);
                    if (passwordErrors.confirmNewPassword) {
                      setPasswordErrors((prev) => {
                        const next = { ...prev };
                        delete next.confirmNewPassword;
                        return next;
                      });
                    }
                  }}
                  disabled={savingPassword}
                />
                {passwordErrors.confirmNewPassword && (
                  <p id="prof-conf-pass-error" className="text-sm text-destructive">
                    {passwordErrors.confirmNewPassword}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Button
                type="submit"
                variant="accent"
                disabled={savingPassword}
                className="min-h-11"
              >
                {savingPassword ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Atualizando...
                  </>
                ) : (
                  "Atualizar senha"
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={savingPassword}
                onClick={() => {
                  setMode("view");
                  setFeedbackError(null);
                }}
                className="min-h-11"
              >
                <X className="h-4 w-4" />
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
