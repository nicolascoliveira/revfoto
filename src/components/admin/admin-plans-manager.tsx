"use client";

import { useState, useTransition } from "react";
import { Check, Layers, Loader2, Save, SlidersHorizontal } from "lucide-react";
import type {
  SerializedPlatformConfig,
  SerializedSaasPlan,
} from "@/modules/admin/api";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrencyBrl } from "@/lib/utils";
import { fetchWithSessionGuard } from "@/lib/client-fetch";

interface AdminPlansManagerProps {
  initialPlans: SerializedSaasPlan[];
  initialConfig: SerializedPlatformConfig;
}

interface EditablePlanDraft {
  tier: SerializedSaasPlan["tier"];
  displayName: string;
  tagline: string;
  monthlyPrice: string;
  defaultStorageGb: string;
  defaultPlatformFeePercent: string;
  maxMonthlyGalleries: string;
  featuresText: string;
  isFeatured: boolean;
  active: boolean;
}

function toPlanDraft(plan: SerializedSaasPlan): EditablePlanDraft {
  return {
    tier: plan.tier,
    displayName: plan.displayName,
    tagline: plan.tagline ?? "",
    monthlyPrice: String(plan.monthlyPrice),
    defaultStorageGb: String(plan.defaultStorageGb),
    defaultPlatformFeePercent: String(plan.defaultPlatformFeePercent),
    maxMonthlyGalleries:
      plan.maxMonthlyGalleries !== null ? String(plan.maxMonthlyGalleries) : "",
    featuresText: plan.features.join("\n"),
    isFeatured: plan.isFeatured,
    active: plan.active,
  };
}

export function AdminPlansManager({
  initialPlans,
  initialConfig,
}: AdminPlansManagerProps) {
  const { notify } = useAdminToast();
  const [drafts, setDrafts] = useState<Record<string, EditablePlanDraft>>(() => {
    const map: Record<string, EditablePlanDraft> = {};
    for (const p of initialPlans) {
      map[p.tier] = toPlanDraft(p);
    }
    return map;
  });
  const [selectedTier, setSelectedTier] = useState<string>(
    initialPlans[0]?.tier ?? "START"
  );
  const [activeTab, setActiveTab] = useState<"plans" | "policies">("plans");
  const [confirmSyncDraft, setConfirmSyncDraft] =
    useState<EditablePlanDraft | null>(null);
  const [isSavingPlan, startSavePlan] = useTransition();
  const planList = Object.values(drafts);
  const activeDraft = drafts[selectedTier] ?? planList[0];

  // Configuração Global da Plataforma
  const [platformName, setPlatformName] = useState(initialConfig.platformName);
  const [allowPublicSignups, setAllowPublicSignups] = useState(
    initialConfig.allowPublicSignups
  );
  const [maintenanceMode, setMaintenanceMode] = useState(
    initialConfig.maintenanceMode
  );
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    initialConfig.maintenanceMessage ?? ""
  );
  const [defaultPlatformFeePercent, setDefaultPlatformFeePercent] = useState(
    String(initialConfig.defaultPlatformFeePercent)
  );
  const [defaultStartStorageGb, setDefaultStartStorageGb] = useState(
    String(initialConfig.defaultStartStorageGb)
  );
  const [supportEmail, setSupportEmail] = useState(
    initialConfig.supportEmail ?? ""
  );
  const [supportWhatsapp, setSupportWhatsapp] = useState(
    initialConfig.supportWhatsapp ?? ""
  );
  const [isSavingConfig, startSaveConfig] = useTransition();

  function updateDraft(
    tier: string,
    patch: Partial<EditablePlanDraft>
  ) {
    setDrafts((prev) => {
      const current = prev[tier];
      if (!current) return prev;
      return {
        ...prev,
        [tier]: { ...current, ...patch },
      };
    });
  }

  function submitPlanUpdate(
    draft: EditablePlanDraft,
    syncExistingTenants: boolean
  ) {
    startSavePlan(async () => {
      const features = draft.featuresText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const res = await fetchWithSessionGuard(
        "/api/admin/plans",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tier: draft.tier,
            displayName: draft.displayName,
            tagline: draft.tagline.trim(),
            monthlyPrice: Number(draft.monthlyPrice),
            defaultStorageGb: Number(draft.defaultStorageGb),
            defaultPlatformFeePercent: Number(draft.defaultPlatformFeePercent),
            maxMonthlyGalleries:
              draft.maxMonthlyGalleries.trim() === ""
                ? null
                : Number(draft.maxMonthlyGalleries),
            features,
            isFeatured: draft.isFeatured,
            active: draft.active,
            syncExistingTenants,
          }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        plan?: SerializedSaasPlan;
      };

      if (!res.ok) {
        notify({
          title: `Falha ao atualizar plano ${draft.tier}`,
          description: payload.error ?? "Verifique os valores numéricos.",
          tone: "error",
        });
        return;
      }

      if (payload.plan) {
        updateDraft(draft.tier, toPlanDraft(payload.plan));
      }
      setConfirmSyncDraft(null);
      notify({
        title: `Plano ${draft.displayName} salvo`,
        description: syncExistingTenants
          ? "Preços, cotas R2 e splits sincronizados com todos os estúdios do plano."
          : "Regras do catálogo atualizadas para novos cadastros.",
        tone: "success",
      });
    });
  }

  function handleSaveConfig(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startSaveConfig(async () => {
      const res = await fetchWithSessionGuard(
        "/api/admin/config",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            platformName,
            allowPublicSignups,
            maintenanceMode,
            maintenanceMessage: maintenanceMessage.trim(),
            defaultPlatformFeePercent: Number(defaultPlatformFeePercent),
            defaultStartStorageGb: Number(defaultStartStorageGb),
            supportEmail: supportEmail.trim(),
            supportWhatsapp: supportWhatsapp.trim(),
          }),
        },
        "admin"
      );

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        notify({
          title: "Erro ao salvar parâmetros globais",
          description: payload.error ?? "Confira os dados preenchidos.",
          tone: "error",
        });
        return;
      }

      notify({
        title: "Governança global salva",
        description: "Chaves de cadastro público e manutenção atualizadas.",
        tone: "success",
      });
    });
  }

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-5 space-y-1.5">
        <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
          Planos e governança
        </h1>
        <p className="text-base text-muted-foreground max-w-2xl">
          Edite os limites dos planos e as configurações da plataforma.
        </p>
      </section>

      {/* Abas Planos e Políticas da plataforma (frame 13:224) */}
      <div role="tablist" aria-label="Planos e governança" className="admin-tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "plans"}
          onClick={() => setActiveTab("plans")}
          className="admin-tab"
        >
          Planos ({planList.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "policies"}
          onClick={() => setActiveTab("policies")}
          className="admin-tab"
        >
          Políticas da plataforma
        </button>
      </div>

      {activeTab === "plans" && (
        <>
          {/* 1. Resumo compacto dos 3 planos em cartões selecionáveis (~y190) */}
          <section aria-label="Resumo dos planos SaaS">
            <div className="desktop-studio-kpis grid grid-cols-1 gap-4 md:grid-cols-3">
              {planList.map((draft) => {
                const isSelected = activeDraft?.tier === draft.tier;
                return (
                  <Card
                    key={draft.tier}
                    tone={isSelected ? "lime" : undefined}
                    className={
                      isSelected
                        ? "cursor-pointer transition-colors"
                        : "border-border bg-card cursor-pointer hover:border-foreground/30 transition-colors"
                    }
                    onClick={() => setSelectedTier(draft.tier)}
                  >
                    <CardContent className="p-5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-muted-foreground">
                          {draft.displayName} ({draft.tier})
                        </span>
                        <Layers className="h-4 w-4 text-accent-text" />
                      </div>
                      <p className="font-serif text-3xl font-medium tabular-nums">
                        {formatCurrencyBrl(Number(draft.monthlyPrice) || 0)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {draft.defaultStorageGb} GB de armazenamento · Split{" "}
                        {draft.defaultPlatformFeePercent}% ·{" "}
                        {draft.active ? "Ativo" : "Inativo"}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>

          {/* 2. Limites do plano selecionado (~y340) */}
          {activeDraft && (
            <Card className="border-border bg-card">
              <CardHeader className="border-b border-border/70 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="font-serif text-2xl font-medium">
                      Limites do plano · {activeDraft.displayName} ({activeDraft.tier})
                    </CardTitle>
                    <p className="text-sm text-muted-foreground mt-1">
                      Clique em outro cartão acima para alternar entre START, PRO e STUDIO.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                      <Label
                        htmlFor={`plan-active-${activeDraft.tier}`}
                        className="text-sm cursor-pointer"
                      >
                        Plano ativo
                      </Label>
                      <Switch
                        id={`plan-active-${activeDraft.tier}`}
                        checked={activeDraft.active}
                        onCheckedChange={(checked) =>
                          updateDraft(activeDraft.tier, { active: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Label
                        htmlFor={`featured-${activeDraft.tier}`}
                        className="text-sm cursor-pointer"
                      >
                        Destacar
                      </Label>
                      <Switch
                        id={`featured-${activeDraft.tier}`}
                        checked={activeDraft.isFeatured}
                        onCheckedChange={(checked) =>
                          updateDraft(activeDraft.tier, { isFeatured: checked })
                        }
                      />
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`name-${activeDraft.tier}`}>Nome comercial</Label>
                    <Input
                      id={`name-${activeDraft.tier}`}
                      value={activeDraft.displayName}
                      onChange={(e) =>
                        updateDraft(activeDraft.tier, { displayName: e.target.value })
                      }
                      className="min-h-11"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={`tagline-${activeDraft.tier}`}>
                      Subtítulo / Posicionamento
                    </Label>
                    <Input
                      id={`tagline-${activeDraft.tier}`}
                      value={activeDraft.tagline}
                      onChange={(e) =>
                        updateDraft(activeDraft.tier, { tagline: e.target.value })
                      }
                      className="min-h-11"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor={`price-${activeDraft.tier}`}>Mensalidade (R$)</Label>
                    <Input
                      id={`price-${activeDraft.tier}`}
                      type="number"
                      step="0.01"
                      min={0}
                      value={activeDraft.monthlyPrice}
                      onChange={(e) =>
                        updateDraft(activeDraft.tier, { monthlyPrice: e.target.value })
                      }
                      className="min-h-11"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`fee-${activeDraft.tier}`}>Split (%)</Label>
                    <Input
                      id={`fee-${activeDraft.tier}`}
                      type="number"
                      step="0.1"
                      min={0}
                      max={50}
                      value={activeDraft.defaultPlatformFeePercent}
                      onChange={(e) =>
                        updateDraft(activeDraft.tier, {
                          defaultPlatformFeePercent: e.target.value,
                        })
                      }
                      className="min-h-11"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`gb-${activeDraft.tier}`}>Cota R2 (GB)</Label>
                    <Input
                      id={`gb-${activeDraft.tier}`}
                      type="number"
                      min={1}
                      value={activeDraft.defaultStorageGb}
                      onChange={(e) =>
                        updateDraft(activeDraft.tier, {
                          defaultStorageGb: e.target.value,
                        })
                      }
                      className="min-h-11"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`gal-${activeDraft.tier}`}>Galerias / mês</Label>
                    <Input
                      id={`gal-${activeDraft.tier}`}
                      type="number"
                      min={1}
                      placeholder="Ilimitadas"
                      value={activeDraft.maxMonthlyGalleries}
                      onChange={(e) =>
                        updateDraft(activeDraft.tier, {
                          maxMonthlyGalleries: e.target.value,
                        })
                      }
                      className="min-h-11"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`feat-${activeDraft.tier}`}>Benefícios (1 por linha)</Label>
                  <Textarea
                    id={`feat-${activeDraft.tier}`}
                    rows={3}
                    value={activeDraft.featuresText}
                    onChange={(e) =>
                      updateDraft(activeDraft.tier, { featuresText: e.target.value })
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
                  <Button
                    type="button"
                    disabled={isSavingPlan}
                    onClick={() => submitPlanUpdate(activeDraft, false)}
                    className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
                  >
                    <Save className="mr-2 h-4 w-4" />
                    Salvar catálogo
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSavingPlan}
                    onClick={() => setConfirmSyncDraft(activeDraft)}
                    className="min-h-11 cursor-pointer"
                  >
                    <Check className="mr-2 h-4 w-4" />
                    Salvar e sincronizar base atual
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* 3. Governança Global da Plataforma (~y681 na aba Planos e em destaque em Políticas) */}
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="font-serif text-2xl font-medium flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-accent-text" />
            Governança da plataforma
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveConfig} className="space-y-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background p-4">
                <div className="space-y-1">
                  <Label
                    htmlFor="cfg-public-signups"
                    className="text-base font-semibold cursor-pointer"
                  >
                    Permitir novos cadastros públicos (/register)
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Quando desativado, apenas o Super Admin pode provisionar
                    novos estúdios manualmente.
                  </p>
                </div>
                <Switch
                  id="cfg-public-signups"
                  checked={allowPublicSignups}
                  onCheckedChange={setAllowPublicSignups}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background p-4">
                <div className="space-y-1">
                  <Label
                    htmlFor="cfg-maintenance-mode"
                    className="text-base font-semibold cursor-pointer"
                  >
                    Modo de Manutenção da Plataforma
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Sinaliza manutenção programada e bloqueia criação de novas
                    contas de teste/produção.
                  </p>
                </div>
                <Switch
                  id="cfg-maintenance-mode"
                  checked={maintenanceMode}
                  onCheckedChange={setMaintenanceMode}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="cfg-platform-name">Nome da plataforma</Label>
                <Input
                  id="cfg-platform-name"
                  value={platformName}
                  onChange={(e) => setPlatformName(e.target.value)}
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cfg-default-fee">Split padrão (%)</Label>
                <Input
                  id="cfg-default-fee"
                  type="number"
                  step="0.1"
                  min={0}
                  max={50}
                  value={defaultPlatformFeePercent}
                  onChange={(e) => setDefaultPlatformFeePercent(e.target.value)}
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cfg-default-gb">Cota inicial Start (GB)</Label>
                <Input
                  id="cfg-default-gb"
                  type="number"
                  min={1}
                  value={defaultStartStorageGb}
                  onChange={(e) => setDefaultStartStorageGb(e.target.value)}
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cfg-support-email">E-mail de suporte</Label>
                <Input
                  id="cfg-support-email"
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  className="min-h-11"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cfg-whatsapp">WhatsApp oficial de suporte</Label>
                <Input
                  id="cfg-whatsapp"
                  value={supportWhatsapp}
                  onChange={(e) => setSupportWhatsapp(e.target.value)}
                  placeholder="+5511999990000"
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cfg-maint-msg">
                  Mensagem exibida em manutenção
                </Label>
                <Input
                  id="cfg-maint-msg"
                  value={maintenanceMessage}
                  onChange={(e) => setMaintenanceMessage(e.target.value)}
                  placeholder="Estamos realizando melhorias programadas..."
                  className="min-h-11"
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={isSavingConfig}
              className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
            >
              {isSavingConfig ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Salvando parâmetros...
                </>
              ) : (
                "Salvar Configurações Globais"
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Dialog de Confirmação antes de propagar alteração em massa para tenants existentes */}
      <Dialog
        open={Boolean(confirmSyncDraft)}
        onOpenChange={(open) => {
          if (!open) setConfirmSyncDraft(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-medium">
              Confirmar Sincronização em Massa
            </DialogTitle>
            <DialogDescription>
              Você está prestes a aplicar {confirmSyncDraft?.defaultStorageGb} GB
              e {confirmSyncDraft?.defaultPlatformFeePercent}% de split em todos
              os estúdios atualmente assinantes do plano{" "}
              <strong>{confirmSyncDraft?.displayName}</strong>.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Negociações customizadas de cota ou taxa aplicadas anteriormente a
            esses estúdios serão substituídas pelo novo padrão do plano.
          </p>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmSyncDraft(null)}
              className="min-h-11 cursor-pointer"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={isSavingPlan || !confirmSyncDraft}
              onClick={() =>
                confirmSyncDraft && submitPlanUpdate(confirmSyncDraft, true)
              }
              className="min-h-11 bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
            >
              {isSavingPlan ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sincronizando...
                </>
              ) : (
                "Confirmar e Sincronizar Todos"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
