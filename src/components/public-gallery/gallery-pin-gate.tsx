"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, KeyRound, Loader2, Lock } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function GalleryPinGate({
  publicToken,
  galleryTitle,
  studioDisplayName,
  clientName,
}: {
  publicToken: string;
  galleryTitle: string;
  studioDisplayName: string;
  clientName: string;
}) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const cleaned = pin.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length < 4) {
      setErrorMsg("Digite o PIN de 4 a 6 dígitos fornecido pelo fotógrafo.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/g/${publicToken}/verify-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "PIN inválido. Tente novamente.");
        return;
      }
      router.refresh();
    } catch {
      setErrorMsg("Falha de conexão ao validar o PIN.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8 sm:py-16">
      <Card className="shadow-[var(--fg-shadow-float)]">
        <CardHeader className="text-center space-y-3 pb-4">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full border border-border bg-secondary text-foreground">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              {studioDisplayName}
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground">
              {galleryTitle}
            </h1>
            <CardDescription className="text-base">
              Olá, <strong className="text-foreground">{clientName}</strong>.
              Digite o código de acesso para abrir as fotografias.
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {errorMsg && (
              <Alert id="gallery-pin-error" variant="destructive">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label
                htmlFor="gallery-pin-input"
                className="inline-flex items-center gap-1.5"
              >
                <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                Código PIN (4 a 6 dígitos)
              </Label>
              <Input
                id="gallery-pin-input"
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                placeholder="Digite o PIN"
                value={pin}
                aria-invalid={Boolean(errorMsg)}
                aria-describedby={errorMsg ? "gallery-pin-error" : undefined}
                onChange={(e) =>
                  setPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                className="h-12 text-center text-xl tracking-[0.35em] font-semibold placeholder:text-base placeholder:tracking-normal placeholder:font-normal"
              />
            </div>

            <Button
              type="submit"
              variant="accent"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Validando acesso...
                </>
              ) : (
                <>
                  Entrar na Galeria
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
