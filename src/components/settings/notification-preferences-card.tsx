"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Loader2,
  Save,
} from "lucide-react";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import {
  PHOTOGRAPHER_ALERT_PREF_DEFS,
  STUDIO_NOTIFICATION_CATEGORY_META,
  type PhotographerNotificationPreferences,
} from "@/lib/studio-notifications";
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
import { Switch } from "@/components/ui/switch";

export function NotificationPreferencesCard({
  initialPreferences,
}: {
  initialPreferences: PhotographerNotificationPreferences;
}) {
  const router = useRouter();
  const [prefs, setPrefs] =
    useState<PhotographerNotificationPreferences>(initialPreferences);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/notifications/preferences",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferences: prefs }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          data?.error || "Não foi possível salvar suas preferências de alerta."
        );
        return;
      }
      if (data?.preferences) {
        setPrefs(data.preferences);
      }
      setSuccessMsg(
        "Preferências de alertas salvas! A Central In-App (sininho) continua ativa para todos os eventos."
      );
      router.refresh();
    } catch {
      setErrorMsg("Erro de rede ao salvar preferências de alerta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card id="studio-notifications" className="lg:col-span-2">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-2xl">
            <CardTitle className="inline-flex items-center gap-2.5">
              <BellRing className="h-5 w-5 text-accent-text" />
              Alertas do Fotógrafo (Painel + WhatsApp / E-mail)
            </CardTitle>
            <CardDescription>
              Todos os eventos aparecem sempre na Central de Notificações
              (sininho no topo). Abaixo, escolha quais ações do cliente também
              disparam aviso imediato no seu WhatsApp (com fallback automático
              para e-mail).
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="accent"
            disabled={saving}
            onClick={() => void handleSave()}
            className="min-h-11 shrink-0"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Salvando...
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                Salvar alertas
              </>
            )}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        {successMsg && (
          <Alert variant="success" role="status">
            <CheckCircle2 aria-hidden="true" />
            <AlertDescription>{successMsg}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          {PHOTOGRAPHER_ALERT_PREF_DEFS.map((def) => {
            const checked = Boolean(prefs[def.event]);
            const catMeta = STUDIO_NOTIFICATION_CATEGORY_META[def.category];
            return (
              <div
                key={def.event}
                className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background p-3.5"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {def.label}
                    </p>
                    <Badge variant="outline">{catMeta.label}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground leading-snug">
                    {def.description}
                  </p>
                </div>

                <Switch
                  aria-label={`Receber WhatsApp/E-mail para: ${def.label}`}
                  checked={checked}
                  disabled={saving}
                  onCheckedChange={(next) => {
                    setSuccessMsg(null);
                    setPrefs((prev) => ({ ...prev, [def.event]: next }));
                  }}
                />
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
