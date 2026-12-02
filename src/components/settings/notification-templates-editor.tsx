"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Save,
} from "lucide-react";
import { EDITABLE_MESSAGE_TEMPLATES } from "@/lib/message-templates";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export function NotificationTemplatesEditor({
  initialTemplates,
}: {
  initialTemplates: Record<string, string>;
}) {
  const router = useRouter();
  const [selectedEvent, setSelectedEvent] = useState<string>(
    EDITABLE_MESSAGE_TEMPLATES[0]?.event ?? "PROPOSAL_SENT"
  );
  const [templatesMap, setTemplatesMap] = useState<Record<string, string>>(
    () => ({ ...initialTemplates })
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const activeDef =
    EDITABLE_MESSAGE_TEMPLATES.find((item) => item.event === selectedEvent) ??
    EDITABLE_MESSAGE_TEMPLATES[0]!;
  const currentValue =
    templatesMap[activeDef.event] ?? activeDef.defaultTemplate;
  const isCustomized = Boolean(templatesMap[activeDef.event]?.trim());

  async function handleSaveAll() {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const res = await fetch("/api/photographer/notifications/templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templates: templatesMap }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          data?.error || "Não foi possível salvar os modelos de mensagem."
        );
        return;
      }
      setTemplatesMap(data.templates ?? {});
      setSuccessMsg(
        "Modelos de mensagem salvos! Os próximos disparos para clientes usarão estes textos."
      );
      router.refresh();
    } catch {
      setErrorMsg("Falha de rede ao salvar os modelos de mensagem.");
    } finally {
      setSaving(false);
    }
  }

  function handleRestoreDefault() {
    setSuccessMsg(null);
    setErrorMsg(null);
    setTemplatesMap((prev) => {
      const next = { ...prev };
      delete next[activeDef.event];
      return next;
    });
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="inline-flex items-center gap-2.5">
              <MessageSquareText className="h-5 w-5 text-accent-text" />
              Modelos Editáveis de WhatsApp &amp; E-mail
            </CardTitle>
            <CardDescription className="mt-1">
              Personalize os textos enviados automaticamente para seus clientes em
              cada evento ou mantenha o texto padrão do sistema.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="accent"
            disabled={saving}
            onClick={() => void handleSaveAll()}
            className="min-h-11"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Salvando...
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                Salvar modelos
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

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-1.5">
            <Label htmlFor="msg-tpl-event">Evento disparador</Label>
            <NativeSelect
              id="msg-tpl-event"
              value={activeDef.event}
              onChange={(e) => {
                setSelectedEvent(e.target.value);
                setSuccessMsg(null);
              }}
            >
              {EDITABLE_MESSAGE_TEMPLATES.map((tpl) => (
                <option key={tpl.event} value={tpl.event}>
                  {tpl.label}
                  {templatesMap[tpl.event]?.trim() ? " (Personalizado)" : ""}
                </option>
              ))}
            </NativeSelect>
            <p className="text-sm text-muted-foreground pt-1">
              {activeDef.description}
            </p>
          </div>

          <div className="lg:col-span-8 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="msg-tpl-body">
                Texto do modelo ({isCustomized ? "Personalizado" : "Padrão"})
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isCustomized || saving}
                onClick={handleRestoreDefault}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restaurar padrão
              </Button>
            </div>

            <Textarea
              id="msg-tpl-body"
              rows={4}
              maxLength={1000}
              value={currentValue}
              onChange={(e) => {
                const nextText = e.target.value;
                setSuccessMsg(null);
                setTemplatesMap((prev) => ({
                  ...prev,
                  [activeDef.event]: nextText,
                }));
              }}
              disabled={saving}
              className="text-base leading-relaxed"
            />
            <p className="text-sm text-muted-foreground">
              Variáveis suportadas:{" "}
              <code className="rounded bg-secondary px-1.5 py-0.5 text-sm text-foreground">
                {activeDef.variablesHint}
              </code>
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
