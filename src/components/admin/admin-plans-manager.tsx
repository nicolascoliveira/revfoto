"use client";

import { useState, useTransition } from "react";
import { Check, Layers, Loader2, Save, SlidersHorizontal } from "lucide-react";
import type {
  SerializedPlatformConfig,
  SerializedSaasPlan,
} from "@/services/admin.service";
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
  const [confirmSyncDraft, setConfirmSyncDraft] =
    useState<EditablePlanDraft | null>(null);
  const [isSavingPlan, startSavePlan] = useTransition();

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
    <div className="space-y-8">
      <section className="border-b border-border pb-6 space-y-1">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent-text">
          Catálogo Comercial & Parâmetros SaaS
        </p>
        <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground">
          Planos Dinâmicos & Governança Global
        </h2>
        <p className="text-base text-muted-foreground max-w-2xl">
          Ajuste mensalidades, cotas de armazenamento R2, comissões de split
          Asaas e controle a abertura de novos cadastros na plataforma.
        </p>
      </section>

      {/* Cards Editáveis de Planos */}
      <section aria-label="Configuração de planos SaaS">
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          {Object.values(drafts).map((draft) => (
            <Card key={draft.tier} className="border-border bg-card flex flex-col">
              <CardHeader className="border-b border-border/70 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="font-serif text-2xl font-medium flex items-center gap-2">
                    <Layers className="h-5 w-5 text-accent-text" />
                    Plano {draft.tier}
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor={`plan-active-${draft.tier}`}
                      className="text-sm cursor-pointer"
                    >
                      Ativo
                    </Label>
                    <Switch
                      id={`plan-active-${draft.tier}`}
                      checked={draft.active}
                      onCheckedChange={(checked) =>
                        updateDraft(draft.tier, { active: checked })
                      }
                    />
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  {formatCurrencyBrl(Number(draft.monthlyPrice) || 0)}/mês ·{" "}
                  {draft.defaultStorageGb} GB R2
                </p>
              </CardHeader>

              <CardContent className="p-5 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor={`name-${draft.tier}`}>Nome comercial</Label>
                    <Input
                      id={`name-${draft.tier}`}
                      value={draft.displayName}
                      onChange={(e) =>
                        updateDraft(draft.tier, { displayName: e.target.value })
                      }
                      className="min-h-11"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={`tagline-${draft.tier}`}>
                      Subtítulo / Posicionamento
                    </Label>
                    <Input
                      id={`tagline-${draft.tier}`}
                      value={draft.tagline}
                      onChange={(e) =>
                        updateDraft(draft.tier, { tagline: e.target.value })
                      }
                      className="min-h-11"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor={`price-${draft.tier}`}>
                        Mensalidade (R$)
                      </Label>
                      <Input
                        id={`price-${draft.tier}`}
                        type="number"
                        step="0.01"
                        min={0}
                        value={draft.monthlyPrice}
                        onChange={(e) =>
                          updateDraft(draft.tier, {
                            monthlyPrice: e.target.value,
                          })
                        }
                        className="min-h-11"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`fee-${draft.tier}`}>Split (%)</Label>
                      <Input
                        id={`fee-${draft.tier}`}
                        type="number"
                        step="0.1"
                        min={0}
                        max={50}
                        value={draft.defaultPlatformFeePercent}
                        onChange={(e) =>
                          updateDraft(draft.tier, {
                            defaultPlatformFeePercent: e.target.value,
                          })
                        }
                        className="min-h-11"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor={`gb-${draft.tier}`}>Cota R2 (GB)</Label>
                      <Input
                        id={`gb-${draft.tier}`}
                        type="number"
                        min={1}
                        value={draft.defaultStorageGb}
                        onChange={(e) =>
                          updateDraft(draft.tier, {
                            defaultStorageGb: e.target.value,
                          })
                        }
                        className="min-h-11"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`gal-${draft.tier}`}>
                        Galerias / mês
                      </Label>
                      <Input
                        id={`gal-${draft.tier}`}
                        type="number"
                        min={1}
                        placeholder="Ilimitadas"
                        value={draft.maxMonthlyGalleries}
                        onChange={(e) =>
                          updateDraft(draft.tier, {
                            maxMonthlyGalleries: e.target.value,
                          })
                        }
                        className="min-h-11"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={`feat-${draft.tier}`}>
                      Benefícios (1 por linha)
                    </Label>
                    <Textarea
                      id={`feat-${draft.tier}`}
                      rows={4}
                      value={draft.featuresText}
                      onChange={(e) =>
                        updateDraft(draft.tier, {
                          featuresText: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5">
                    <Label
                      htmlFor={`featured-${draft.tier}`}
                      className="text-sm font-medium cursor-pointer"
                    >
                      Destacar como recomendado
                    </Label>
                    <Switch
                      id={`featured-${draft.tier}`}
                      checked={draft.isFeatured}
                      onCheckedChange={(checked) =>
                        updateDraft(draft.tier, { isFeatured: checked })
                      }
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    disabled={isSavingPlan}
                    onClick={() => submitPlanUpdate(draft, false)}
                    className="min-h-11 w-full bg-accent text-accent-foreground hover:bg-accent-hover cursor-pointer"
                  >
                    <Save className="mr-2 h-4 w-4" />
                    Salvar Catálogo
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSavingPlan}
                    onClick={() => setConfirmSyncDraft(draft)}
                    className="min-h-11 w-full cursor-pointer"
                  >
                    <Check className="mr-2 h-4 w-4" />
                    Salvar & Sincronizar Base Atual
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Governança Global da Plataforma */}
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="font-serif text-2xl font-medium flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-accent-text" />
            Chaves Globais de Operação (PlatformConfig)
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
