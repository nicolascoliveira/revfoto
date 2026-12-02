"use client";

import { useMemo, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  KeyRound,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
} from "lucide-react";
import type { getAdminAuditAndSecurityData } from "@/services/admin.service";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { useAdminToast } from "@/components/admin/admin-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type AuditSecurityData = Awaited<
  ReturnType<typeof getAdminAuditAndSecurityData>
>;

interface AdminSecurityAuditClientProps {
  initialData: AuditSecurityData;
}

export function AdminSecurityAuditClient({
  initialData,
}: AdminSecurityAuditClientProps) {
  const router = useRouter();
  const { notify } = useAdminToast();
  const [data, setData] = useState<AuditSecurityData>(initialData);
  const [logSearch, setLogSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");

  // 2FA TOTP Setup / Disable Dialog
  const [setup2faOpen, setSetup2faOpen] = useState(false);
  const [disable2faOpen, setDisable2faOpen] = useState(false);
  const [totpSetupToken, setTotpSetupToken] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  const [is2faPending, start2faTransition] = useTransition();

  // Novo Super Admin Dialog
  const [newAdminOpen, setNewAdminOpen] = useState(false);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);
  const [isAdminPending, startAdminTransition] = useTransition();

  const distinctActions = useMemo(() => {
    return Array.from(new Set(data.auditLogs.map((l) => l.action))).sort();
  }, [data.auditLogs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return data.auditLogs.filter((l) => {
      if (actionFilter !== "ALL" && l.action !== actionFilter) return false;
      if (!q) return true;
      return (
        l.summary.toLowerCase().includes(q) ||
        l.adminEmail.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        (l.targetId ?? "").toLowerCase().includes(q)
      );
    });
  }, [data.auditLogs, logSearch, actionFilter]);

  async function refreshSecurityData() {
    const res = await fetchWithSessionGuard(
      "/api/admin/security/admins",
      { cache: "no-store" },
      "admin"
    );
    if (res.ok) {
      const next = (await res.json()) as AuditSecurityData;
      setData(next);
      router.refresh();
    } else if (res.status !== 401) {
      notify({
        title: "Falha ao atualizar auditoria",
        description: "Não foi possível recarregar os logs de segurança.",
        tone: "error",
      });
    }
  }

  function handleInitiate2fa() {
    setTwoFactorError(null);
    setTotpCode("");
    start2faTransition(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/security/2fa",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "setup" }),
        },
        "admin"
      );
      const payload = (await res.json().catch(() => ({}))) as {
        setupToken?: string;
        secret?: string;
        qrDataUrl?: string;
        error?: string;
      };
      if (!res.ok || !payload.setupToken || !payload.secret || !payload.qrDataUrl) {
        notify({
          title: "Erro ao gerar QR Code 2FA",
          description: payload.error ?? "Tente novamente.",
          tone: "error",
        });
        return;
      }
      setTotpSetupToken(payload.setupToken);
      setTotpSecret(payload.secret);
      setQrDataUrl(payload.qrDataUrl);
      setSetup2faOpen(true);
    });
  }

  function handleConfirm2fa(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTwoFactorError(null);

    start2faTransition(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/security/2fa",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "confirm",
            setupToken: totpSetupToken,
            code: totpCode.trim(),
          }),
        },
        "admin"
      );
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setTwoFactorError(
          payload.error ?? "Código TOTP inválido para ativação."
        );
        return;
      }
      setSetup2faOpen(false);
      setTotpSetupToken("");
      setTotpSecret("");
      setQrDataUrl("");
      setTotpCode("");
      await refreshSecurityData();
      notify({
        title: "2FA TOTP ativado",
        description: "Seu próximo login exigirá o código de 6 dígitos.",
        tone: "success",
      });
    });
  }

  function handleDisable2fa(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTwoFactorError(null);

    start2faTransition(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/security/2fa",
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: totpCode.trim() }),
        },
        "admin"
      );
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setTwoFactorError(payload.error ?? "Não foi possível desativar 2FA.");
        return;
      }
      setDisable2faOpen(false);
      setTotpCode("");
      await refreshSecurityData();
      notify({
        title: "2FA desativado",
        description: "Autenticação em duas etapas removida desta conta.",
        tone: "info",
      });
    });
  }

  function handleCreateOperator(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAdminError(null);

    startAdminTransition(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/security/admins",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: newAdminName,
            email: newAdminEmail,
            password: newAdminPassword,
          }),
        },
        "admin"
      );
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setAdminError(payload.error ?? "Erro ao adicionar operador.");
        return;
      }
      setNewAdminOpen(false);
      setNewAdminName("");
      setNewAdminEmail("");
      setNewAdminPassword("");
      await refreshSecurityData();
      notify({
        title: "Operador criado",
        description: "Novo Super Admin habilitado na equipe.",
        tone: "success",
      });
    });
  }

  function handleToggleAdminActive(adminId: string, nextActive: boolean) {
    startAdminTransition(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/security/admins",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ adminId, isActive: nextActive }),
        },
        "admin"
      );
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        notify({
          title: "Operação bloqueada",
          description: payload.error ?? "Não foi possível alterar o operador.",
          tone: "error",
        });
        return;
      }
      await refreshSecurityData();
      notify({
        title: nextActive ? "Operador reativado" : "Operador desativado",
        description: "Permissão atualizada e registrada na auditoria.",
        tone: "success",
      });
    });
  }

  const twoFactorActive = Boolean(data.currentAdmin?.twoFactorEnabled);
  const [activeTab, setActiveTab] = useState<"audit" | "operators" | "2fa">("audit");

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Segurança e auditoria
          </h1>
          <p className="text-base text-muted-foreground">
            Consulte ações de operadores e gerencie acessos administrativos.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setAdminError(null);
            setNewAdminOpen(true);
          }}
          className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Novo operador
        </Button>
      </section>

      {/* Abas Auditoria, Operadores e 2FA (frame 13:372) */}
      <div role="tablist" aria-label="Seções de segurança e auditoria" className="admin-tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "audit"}
          onClick={() => setActiveTab("audit")}
          className="admin-tab"
        >
          Auditoria ({filteredLogs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "operators"}
          onClick={() => setActiveTab("operators")}
          className="admin-tab"
        >
          Operadores ({data.admins.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "2fa"}
          onClick={() => setActiveTab("2fa")}
          className="admin-tab"
        >
          2FA ({twoFactorActive ? "Ativo" : "Desligado"})
        </button>
      </div>

      {/* Aba 2FA */}
      {activeTab === "2fa" && (
        <Card className="border-border bg-card max-w-2xl">
          <CardHeader>
            <CardTitle className="font-serif text-2xl font-medium flex items-center gap-2">
              {twoFactorActive ? (
                <ShieldCheck className="h-5 w-5 text-fg-success-text" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-fg-warning-text" aria-hidden="true" />
              )}
              Sua Segurança (2FA TOTP)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl border border-border bg-background p-4 space-y-2">
              <p className="text-sm font-semibold text-foreground">
                Operador: {data.currentAdmin?.name} ({data.currentAdmin?.email})
              </p>
              <p className="text-sm text-muted-foreground">
                Status atual:{" "}
                <strong
                  className={
                    twoFactorActive
                      ? "text-fg-success-text"
                      : "text-fg-warning-text"
                  }
                >
                  {twoFactorActive
                    ? "Ativado (RFC 6238)"
                    : "Desativado (recomendado ativar)"}
                </strong>
              </p>
            </div>

            {twoFactorActive ? (
              <Button
                type="button"
                variant="outline"
                disabled={is2faPending}
                onClick={() => {
                  setTwoFactorError(null);
                  setTotpCode("");
                  setDisable2faOpen(true);
                }}
                className="min-h-11 w-full text-destructive border-destructive/40 hover:bg-destructive/10 cursor-pointer"
              >
                <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
                Desativar 2FA nesta conta
              </Button>
            ) : (
              <Button
                type="button"
                disabled={is2faPending}
                onClick={handleInitiate2fa}
                className="min-h-11 w-full bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
              >
                {is2faPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Gerando QR Code...
                  </>
                ) : (
                  <>
                    <KeyRound className="mr-2 h-4 w-4" />
                    Configurar 2FA com QR Code
                  </>
                )}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Aba Operadores */}
      {activeTab === "operators" && (
        <Card className="border-border bg-card overflow-hidden">
          <CardHeader>
            <CardTitle className="font-serif text-2xl font-medium">
              Operadores Super Admin ({data.admins.length})
            </CardTitle>
          </CardHeader>
          <div
            className="table-wrapper"
            tabIndex={0}
            role="region"
            aria-label="Operadores Super Admin da plataforma"
          >
            <table
              className="fotogem-table"
              style={
                {
                  "--label-2": "'Status'",
                  "--label-3": "'2FA'",
                  "--label-4": "'Ações Auditadas'",
                  "--label-5": "'Controle'",
                } as React.CSSProperties
              }
            >
              <thead>
                <tr>
                  <th>Operador</th>
                  <th>Status</th>
                  <th>2FA</th>
                  <th>Ações Auditadas</th>
                  <th>Controle</th>
                </tr>
              </thead>
              <tbody>
                {data.admins.map((op) => {
                  const isSelf = op.id === data.currentAdmin?.id;
                  return (
                    <tr key={op.id}>
                      <td className="min-w-[210px]">
                        <div>
                          <p className="font-semibold text-foreground">
                            {op.name} {isSelf ? "(Você)" : ""}
                          </p>
                          <p className="text-sm text-muted-foreground whitespace-nowrap">
                            {op.email}
                          </p>
                        </div>
                      </td>
                      <td>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium",
                            op.isActive
                              ? "bg-fg-success-bg text-fg-success-text"
                              : "bg-fg-danger-bg text-fg-danger-text"
                          )}
                        >
                          {op.isActive ? "Ativo" : "Inativo"}
                        </span>
                      </td>
                      <td>{op.twoFactorEnabled ? "Ativo" : "Desligado"}</td>
                      <td className="tabular-nums">{op.auditActionsCount}</td>
                      <td>
                        {!isSelf && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isAdminPending}
                            onClick={() =>
                              handleToggleAdminActive(op.id, !op.isActive)
                            }
                            className="min-h-11 sm:min-h-9 cursor-pointer"
                          >
                            {op.isActive ? (
                              <>
                                <UserX className="mr-1.5 h-4 w-4" />
                                Desativar
                              </>
                            ) : (
                              <>
                                <UserCheck className="mr-1.5 h-4 w-4" />
                                Reativar
                              </>
                            )}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Aba Auditoria (aberta por padrão, frame 13:372) */}
      {activeTab === "audit" && (
      <section className="space-y-5">
        <Card className="border-border bg-card">
          <CardContent className="p-4 grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-8">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Buscar na trilha de auditoria"
                placeholder="Filtrar por resumo, operador, ação ou ID do alvo..."
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                className="min-h-11 pl-9"
              />
            </div>
            <div className="md:col-span-4">
              <select
                aria-label="Filtrar por tipo de ação"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="ALL">Todas ações registradas</option>
                {distinctActions.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card overflow-hidden">
          <div
            className="table-wrapper"
            tabIndex={0}
            role="region"
            aria-label="Trilha de auditoria administrativa"
          >
            <table
              className="fotogem-table"
              style={
                {
                  "--label-2": "'Operador'",
                  "--label-3": "'Resumo'",
                  "--label-4": "'Alvo'",
                  "--label-5": "'IP'",
                  "--label-6": "'Data / Hora'",
                } as React.CSSProperties
              }
            >
              <thead>
                <tr>
                  <th>Ação</th>
                  <th>Operador</th>
                  <th>Resumo</th>
                  <th>Alvo</th>
                  <th>IP</th>
                  <th>Data / Hora</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      Nenhum registro de auditoria encontrado.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td
                        className="max-w-[180px] truncate font-mono text-sm font-semibold"
                        title={log.action}
                      >
                        {log.action}
                      </td>
                      <td
                        className="max-w-[190px] truncate"
                        title={log.adminEmail}
                      >
                        {log.adminEmail}
                      </td>
                      <td className="min-w-[220px] max-w-[300px]">
                        {log.summary}
                      </td>
                      <td
                        className="max-w-[165px] truncate font-mono text-sm"
                        title={`${log.targetType}${log.targetId ? `:${log.targetId}` : ""}`}
                      >
                        {log.targetType}
                        {log.targetId ? `:${log.targetId.slice(0, 8)}` : ""}
                      </td>
                      <td
                        className="max-w-[125px] truncate font-mono text-sm"
                        title={log.ipAddress ?? undefined}
                      >
                        {log.ipAddress ?? "—"}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {new Date(log.createdAt).toLocaleString("pt-BR")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Resumo compacto de acessos administrativos abaixo da tabela (frame 13:372) */}
        <Card className="border-border bg-card">
          <CardContent className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                Acessos administrativos e verificação 2FA
              </p>
              <p className="text-sm text-muted-foreground">
                {data.admins.length} operador(es) cadastrados · Seu 2FA TOTP está{" "}
                <strong className="text-foreground">
                  {twoFactorActive ? "ativado" : "desativado"}
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("operators")}
              >
                Gerenciar operadores
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("2fa")}
              >
                Configurar 2FA
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
      )}

      {/* Dialog Setup 2FA */}
      <Dialog open={setup2faOpen} onOpenChange={setSetup2faOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Ativar 2FA com QR Code
            </DialogTitle>
            <DialogDescription>
              Escaneie o código no Google Authenticator, 1Password ou Authy e
              confirme os 6 dígitos gerados.
            </DialogDescription>
          </DialogHeader>

          {twoFactorError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {twoFactorError}
            </div>
          )}

          <form onSubmit={handleConfirm2fa} className="space-y-4">
            {qrDataUrl && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-secondary/25 p-4">
                <Image
                  src={qrDataUrl}
                  alt="QR Code para configuração do autenticador 2FA"
                  width={200}
                  height={200}
                  unoptimized
                  className="rounded-lg border border-border bg-white p-2"
                />
                <p className="text-sm text-center text-muted-foreground break-all font-mono">
                  Chave manual: {totpSecret}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="setup-totp-code">Código de verificação</Label>
              <Input
                id="setup-totp-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={totpCode}
                onChange={(e) =>
                  setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                className="min-h-11 font-mono text-lg tracking-[0.28em]"
                required
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSetup2faOpen(false)}
                className="min-h-11 cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={is2faPending}
                className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
              >
                {is2faPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Confirmando...
                  </>
                ) : (
                  "Ativar 2FA"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Disable 2FA */}
      <Dialog open={disable2faOpen} onOpenChange={setDisable2faOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Desativar Verificação 2FA
            </DialogTitle>
            <DialogDescription>
              Confirme o código atual de 6 dígitos do seu aplicativo autenticador
              para remover a proteção 2FA.
            </DialogDescription>
          </DialogHeader>

          {twoFactorError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {twoFactorError}
            </div>
          )}

          <form onSubmit={handleDisable2fa} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="disable-totp-code">Código TOTP atual</Label>
              <Input
                id="disable-totp-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={totpCode}
                onChange={(e) =>
                  setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                className="min-h-11 font-mono text-lg tracking-[0.28em]"
                required
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDisable2faOpen(false)}
                className="min-h-11 cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={is2faPending}
                variant="destructive"
                className="min-h-11 cursor-pointer"
              >
                {is2faPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Removendo...
                  </>
                ) : (
                  "Confirmar Desativação"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Novo Operador Admin */}
      <Dialog open={newAdminOpen} onOpenChange={setNewAdminOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Adicionar Operador Super Admin
            </DialogTitle>
            <DialogDescription>
              Concede acesso total ao centro de comando administrativo.
            </DialogDescription>
          </DialogHeader>

          {adminError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {adminError}
            </div>
          )}

          <form onSubmit={handleCreateOperator} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="op-name">Nome completo</Label>
              <Input
                id="op-name"
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Lucas Operações"
                className="min-h-11"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-email">E-mail corporativo</Label>
              <Input
                id="op-email"
                type="email"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="operador@enquadra.com.br"
                className="min-h-11"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-password">Senha forte inicial</Label>
              <Input
                id="op-password"
                type="password"
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="min-h-11"
                required
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewAdminOpen(false)}
                className="min-h-11 cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isAdminPending}
                className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
              >
                {isAdminPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  "Criar Operador"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

