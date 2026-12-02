"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarOff,
  CalendarPlus,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Link2,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { DayButtonProps } from "react-day-picker";
import type {
  AgendaTimelineItem,
  StudioBlockedDateItem,
} from "@/lib/calendar-ics";
import { detectAgendaConflicts } from "@/lib/calendar-ics";
import { fetchWithSessionGuard } from "@/lib/client-fetch";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  formatPlainIsoDayBr,
  getTodayPlainIsoDay,
  parsePlainIsoDay,
  toPlainIsoDay,
} from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function formatLongDayPt(isoDay: string): string {
  const dt = parsePlainIsoDay(isoDay);
  if (!dt) return isoDay;
  return dt.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function formatMonthLabelPt(date: Date): string {
  return date.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
}

const KIND_META: Record<
  AgendaTimelineItem["kind"],
  {
    label: string;
    shortLabel: string;
    variant: "success" | "warning" | "secondary" | "destructive" | "outline";
    dotClass: string;
  }
> = {
  SHOOT: {
    label: "Ensaio confirmado",
    shortLabel: "Ensaio",
    variant: "success",
    dotClass: "bg-fg-success-text",
  },
  PROPOSAL_HOLD: {
    label: "Proposta em aberto",
    shortLabel: "Proposta",
    variant: "outline",
    dotClass: "bg-foreground/60",
  },
  GALLERY_DEADLINE: {
    label: "Prazo de seleção",
    shortLabel: "Seleção",
    variant: "warning",
    dotClass: "bg-fg-warning-text",
  },
  PAYMENT_DUE: {
    label: "Vencimento",
    shortLabel: "Cobrança",
    variant: "secondary",
    dotClass: "bg-muted-foreground",
  },
  BLOCKED: {
    label: "Data bloqueada",
    shortLabel: "Bloqueio",
    variant: "destructive",
    dotClass: "bg-destructive",
  },
};

export function StudioAgendaManager({
  initialEvents,
  initialBlockedDates,
  initialFeedToken,
  conflictsByDate: initialConflictsByDate,
  baseUrl,
}: {
  initialEvents: AgendaTimelineItem[];
  initialBlockedDates: StudioBlockedDateItem[];
  initialFeedToken: string;
  conflictsByDate: Record<string, string>;
  baseUrl: string;
}) {
  const router = useRouter();
  const todayIso = useMemo(() => getTodayPlainIsoDay(), []);
  const [blockedDates, setBlockedDates] =
    useState<StudioBlockedDateItem[]>(initialBlockedDates);
  const [feedToken, setFeedToken] = useState(initialFeedToken);
  const [selectedIsoDay, setSelectedIsoDay] = useState<string>(todayIso);
  const [visibleMonth, setVisibleMonth] = useState<Date>(
    () => parsePlainIsoDay(todayIso) ?? new Date()
  );
  const [blockReasonInput, setBlockReasonInput] = useState("");
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<"MONTH" | "ALL">("MONTH");
  const [kindFilter, setKindFilter] = useState<string>("ALL");
  const [agendaTab, setAgendaTab] = useState<"agenda" | "availability" | "blocks">("agenda");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const feedUrl = `${baseUrl}/api/calendar/${feedToken}/feed.ics`;

  const allEvents = useMemo<AgendaTimelineItem[]>(() => {
    return [
      ...initialEvents.filter((e) => e.kind !== "BLOCKED"),
      ...blockedDates.map((b) => ({
        id: `block-${b.date}`,
        date: b.date,
        kind: "BLOCKED" as const,
        title: b.reason,
        subtitle: "Bloqueio de agenda cadastrado pelo estúdio",
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));
  }, [initialEvents, blockedDates]);

  const conflictsByDate = useMemo(() => {
    const computed = detectAgendaConflicts(allEvents);
    return Object.keys(computed).length > 0 || blockedDates !== initialBlockedDates
      ? computed
      : initialConflictsByDate;
  }, [allEvents, blockedDates, initialBlockedDates, initialConflictsByDate]);

  const conflictEntries = Object.entries(conflictsByDate);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, AgendaTimelineItem[]>();
    for (const evt of allEvents) {
      const list = map.get(evt.date) ?? [];
      list.push(evt);
      map.set(evt.date, list);
    }
    return map;
  }, [allEvents]);

  const selectedDateObj = useMemo(
    () => parsePlainIsoDay(selectedIsoDay),
    [selectedIsoDay]
  );

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedIsoDay) ?? [],
    [eventsByDate, selectedIsoDay]
  );

  const selectedDayBlocked = useMemo(
    () => blockedDates.find((b) => b.date === selectedIsoDay) ?? null,
    [blockedDates, selectedIsoDay]
  );

  const visibleMonthKey = useMemo(() => {
    const y = visibleMonth.getFullYear();
    const m = String(visibleMonth.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }, [visibleMonth]);

  const monthEventsCount = useMemo(
    () => allEvents.filter((evt) => evt.date.startsWith(visibleMonthKey)).length,
    [allEvents, visibleMonthKey]
  );

  const visibleTimelineEvents = useMemo(() => {
    const scoped =
      scopeFilter === "MONTH"
        ? allEvents.filter((evt) => evt.date.startsWith(visibleMonthKey))
        : allEvents;
    if (kindFilter === "ALL") return scoped;
    return scoped.filter((item) => item.kind === kindFilter);
  }, [allEvents, scopeFilter, visibleMonthKey, kindFilter]);

  function focusIsoDay(isoDay: string) {
    const dt = parsePlainIsoDay(isoDay);
    setSelectedIsoDay(isoDay);
    if (dt) {
      setVisibleMonth(new Date(dt.getFullYear(), dt.getMonth(), 1));
    }
    setShowBlockForm(false);
    setBlockReasonInput("");
  }

  async function handleAddBlockForSelectedDay(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!selectedIsoDay) {
      setErrorMsg("Selecione uma data no calendário para bloquear.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/agenda",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "add_blocked_date",
            date: selectedIsoDay,
            reason: blockReasonInput,
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível bloquear a data.");
        return;
      }
      setBlockedDates(data.blockedDates ?? []);
      setBlockReasonInput("");
      setShowBlockForm(false);
      setSuccessMsg(
        `Data ${formatPlainIsoDayBr(selectedIsoDay)} bloqueada na agenda do estúdio.`
      );
      router.refresh();
    } catch {
      setErrorMsg("Erro de rede ao bloquear data.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveBlock(date: string) {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/agenda",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "remove_blocked_date",
            date,
          }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível desbloquear a data.");
        return;
      }
      setBlockedDates(data.blockedDates ?? []);
      setSuccessMsg(`Bloqueio de ${formatPlainIsoDayBr(date)} removido.`);
      router.refresh();
    } catch {
      setErrorMsg("Erro de rede ao remover bloqueio.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRotateToken() {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetchWithSessionGuard(
        "/api/photographer/agenda",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "rotate_feed_token" }),
        },
        "photographer"
      );
      const data = await res.json();
      if (!res.ok || !data?.calendarFeedToken) {
        setErrorMsg(data?.error || "Não foi possível gerar novo link .ics.");
        return;
      }
      setFeedToken(data.calendarFeedToken);
      setSuccessMsg(
        "Novo link privado .ics gerado. O endereço anterior foi invalidado."
      );
      router.refresh();
    } catch {
      setErrorMsg("Erro de rede ao rotacionar link da agenda.");
    } finally {
      setBusy(false);
    }
  }

  function renderAgendaDayButton({
    day,
    modifiers,
    className,
    children,
    ...buttonProps
  }: DayButtonProps) {
    const iso = toPlainIsoDay(day.date);
    const dayEvents = eventsByDate.get(iso) ?? [];
    const hasConflict = Boolean(conflictsByDate[iso]);
    const isBlocked = dayEvents.some((e) => e.kind === "BLOCKED");
    const uniqueKinds = Array.from(new Set(dayEvents.map((e) => e.kind))).slice(
      0,
      4
    );

    return (
      <button
        type="button"
        translate="no"
        {...buttonProps}
        className={cn(
          className,
          "flex flex-col items-center justify-center gap-0.5 py-1",
          hasConflict &&
            !modifiers.selected &&
            "bg-fg-warning-bg text-fg-warning-text ring-1 ring-fg-warning-border",
          isBlocked &&
            !hasConflict &&
            !modifiers.selected &&
            "bg-fg-danger-bg/80 text-fg-danger-text border border-fg-danger-border/60"
        )}
      >
        <span className="leading-none">{children}</span>
        <span className="flex h-1.5 items-center justify-center gap-0.5">
          {uniqueKinds.map((kind) => (
            <span
              key={kind}
              aria-hidden="true"
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                modifiers.selected
                  ? "bg-accent-foreground"
                  : KIND_META[kind].dotClass
              )}
            />
          ))}
        </span>
      </button>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Agenda
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Ensaios, vencimentos e bloqueios do estúdio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Dialog>
            <DialogTrigger asChild>
              <Button type="button" variant="outline" className="min-h-11">
                <Link2 className="h-4 w-4" aria-hidden="true" />
                Sincronizar externo
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle className="inline-flex items-center gap-2">
                  <CalendarIcon className="h-5 w-5 text-accent-text" />
                  Sincronizar Google / Apple Calendar (.ics)
                </DialogTitle>
                <DialogDescription>
                  Opcional: assine esta URL privada no Google Calendar, iPhone
                  ou macOS para espelhar seus compromissos do estúdio.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-2">
                <div className="rounded-xl border border-border bg-background p-3 font-mono text-sm text-foreground break-all">
                  {feedUrl}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton
                    text={feedUrl}
                    label="Copiar link .ics"
                    copiedLabel="Link .ics copiado"
                    ariaLabel="Copiar link do calendário iCalendar"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleRotateToken()}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Gerar novo link
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

          <Button asChild variant="outline" className="min-h-11">
            <Link href={`/proposals?new=1&date=${selectedIsoDay}`}>
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Novo orçamento
            </Link>
          </Button>

          <Button
            type="button"
            variant="accent"
            className="min-h-11"
            onClick={() => {
              setAgendaTab("agenda");
              setShowBlockForm(true);
            }}
          >
            <CalendarOff className="h-4 w-4" aria-hidden="true" />
            Bloquear horário
          </Button>
        </div>
      </div>

      {/* Abas principais (frame 12:4) */}
      <div role="tablist" aria-label="Visões da agenda" className="inline-flex flex-wrap gap-2">
        {[
          { key: "agenda" as const, label: "Agenda" },
          { key: "availability" as const, label: "Disponibilidade" },
          { key: "blocks" as const, label: `Bloqueios (${blockedDates.length})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={agendaTab === tab.key}
            onClick={() => {
              setAgendaTab(tab.key);
              if (tab.key === "blocks") setKindFilter("BLOCKED");
              else if (tab.key === "agenda" && kindFilter === "BLOCKED") setKindFilter("ALL");
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {conflictEntries.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-fg-warning-border bg-fg-warning-bg p-4 text-sm text-fg-warning-text space-y-2"
        >
          <div className="flex items-center gap-2 font-semibold text-base">
            <AlertTriangle
              className="h-5 w-5 shrink-0 text-fg-warning-text"
              aria-hidden="true"
            />
            <span>
              {conflictEntries.length} conflito(s) de agenda detectado(s)
            </span>
          </div>
          <ul className="space-y-1 pl-7 list-disc">
            {conflictEntries.map(([date, msg]) => (
              <li key={date}>
                <button
                  type="button"
                  translate="no"
                  onClick={() => focusIsoDay(date)}
                  className="font-semibold underline underline-offset-2 hover:opacity-80 cursor-pointer"
                >
                  {formatPlainIsoDayBr(date, { includeWeekday: true })}:
                </button>{" "}
                {msg}
              </li>
            ))}
          </ul>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-fg-danger-border bg-fg-danger-bg px-4 py-3 text-sm text-fg-danger-text"
        >
          <AlertCircle
            className="h-4.5 w-4.5 shrink-0 text-fg-danger-text mt-0.5"
            aria-hidden="true"
          />
          <p>{errorMsg}</p>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-fg-success-border bg-fg-success-bg px-4 py-3 text-sm text-fg-success-text"
        >
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{successMsg}</p>
        </div>
      )}

      <div className="desktop-studio-calendar grid gap-6 lg:grid-cols-12 items-start">
        {/* Calendário Mensal shadcn/ui */}
        <Card className="lg:col-span-6 xl:col-span-5">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="font-serif text-2xl font-medium">
                  Calendário Mensal
                </CardTitle>
                <CardDescription>
                  Clique em qualquer dia para ver compromissos ou bloquear.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => focusIsoDay(todayIso)}
              >
                Hoje
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div
              translate="no"
              className="rounded-2xl border border-border bg-background/60 p-3"
            >
              <Calendar
                fullWidth
                mode="single"
                month={visibleMonth}
                onMonthChange={setVisibleMonth}
                selected={selectedDateObj}
                onSelect={(day) => {
                  if (!day) return;
                  focusIsoDay(toPlainIsoDay(day));
                }}
                components={{
                  DayButton: renderAgendaDayButton,
                }}
              />
            </div>

            {/* Legenda limpa */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-border bg-background/50 p-3 text-sm text-muted-foreground">
              {(
                [
                  "SHOOT",
                  "PROPOSAL_HOLD",
                  "GALLERY_DEADLINE",
                  "PAYMENT_DUE",
                  "BLOCKED",
                ] as const
              ).map((kind) => (
                <span key={kind} className="inline-flex items-center gap-2">
                  <span
                    className={cn(
                      "h-2.5 w-2.5 rounded-full shrink-0",
                      KIND_META[kind].dotClass
                    )}
                    aria-hidden="true"
                  />
                  <span>{KIND_META[kind].label}</span>
                </span>
              ))}
              <span className="inline-flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0 border border-fg-warning-border bg-fg-warning-bg"
                  aria-hidden="true"
                />
                <span>Conflito de agenda</span>
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Coluna Direita: Dia Selecionado + Linha do Tempo */}
        <div className="space-y-6 lg:col-span-6 xl:col-span-7">
          {/* Painel do Dia Selecionado */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-muted-foreground">
                    Dia selecionado
                  </p>
                  <CardTitle
                    translate="no"
                    className="font-serif text-2xl font-medium capitalize text-foreground"
                  >
                    {formatLongDayPt(selectedIsoDay)}
                  </CardTitle>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedDayBlocked ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleRemoveBlock(selectedIsoDay)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Desbloquear dia
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => setShowBlockForm((prev) => !prev)}
                    >
                      <CalendarOff className="h-4 w-4" aria-hidden="true" />
                      {showBlockForm ? "Cancelar bloqueio" : "Bloquear este dia"}
                    </Button>
                  )}

                  {!selectedDayBlocked && (
                    <Button asChild variant="accent" size="sm">
                      <Link href={`/proposals?new=1&date=${selectedIsoDay}`}>
                        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                        Agendar aqui
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {conflictsByDate[selectedIsoDay] && (
                <div className="rounded-xl border border-fg-warning-border bg-fg-warning-bg px-3.5 py-2.5 text-sm text-fg-warning-text flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{conflictsByDate[selectedIsoDay]}</span>
                </div>
              )}

              {showBlockForm && !selectedDayBlocked && (
                <form
                  onSubmit={handleAddBlockForSelectedDay}
                  className="rounded-xl border border-border bg-background p-4 space-y-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="agenda-block-reason">
                      Motivo do bloqueio (opcional)
                    </Label>
                    <Input
                      id="agenda-block-reason"
                      value={blockReasonInput}
                      onChange={(e) => setBlockReasonInput(e.target.value)}
                      placeholder="Ex.: Viagem, Folga, Congresso de Fotografia"
                      maxLength={160}
                      disabled={busy}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => setShowBlockForm(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      variant="accent"
                      size="sm"
                      disabled={busy}
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Salvando...
                        </>
                      ) : (
                        "Confirmar bloqueio"
                      )}
                    </Button>
                  </div>
                </form>
              )}

              {selectedDayEvents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-background/50 p-6 text-center text-sm text-muted-foreground">
                  Dia livre na agenda. Nenhum ensaio, prazo ou bloqueio
                  registrado para esta data.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {selectedDayEvents.map((evt) => {
                    const meta = KIND_META[evt.kind];
                    return (
                      <li
                        key={`${evt.kind}-${evt.id}`}
                        className="rounded-xl border border-border bg-background p-3.5 text-sm"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={meta.variant}>{meta.label}</Badge>
                            </div>
                            <p className="text-base font-semibold text-foreground">
                              {evt.title}
                            </p>
                            <p className="text-muted-foreground">
                              {evt.subtitle}
                            </p>
                          </div>

                          {evt.kind === "BLOCKED" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              aria-label={`Remover bloqueio de ${evt.date}`}
                              className="text-destructive hover:text-destructive shrink-0"
                              onClick={() => void handleRemoveBlock(evt.date)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          ) : evt.href ? (
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="shrink-0"
                            >
                              <Link href={evt.href}>Abrir</Link>
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Linha do Tempo / Bloqueios em largura total abaixo do calendário (frame 12:4) */}
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="font-serif text-2xl font-medium">
              {agendaTab === "blocks"
                ? `Bloqueios da agenda (${blockedDates.length})`
                : agendaTab === "availability"
                  ? `Disponibilidade e marcos (${visibleTimelineEvents.length})`
                  : `Compromissos & bloqueios (${visibleTimelineEvents.length})`}
            </CardTitle>

            <div className="inline-flex rounded-full border border-border bg-background p-1">
              <button
                type="button"
                translate="no"
                onClick={() => setScopeFilter("MONTH")}
                className={cn(
                  "rounded-full px-3 py-1 text-sm font-medium capitalize transition-colors cursor-pointer",
                  scopeFilter === "MONTH"
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {formatMonthLabelPt(visibleMonth)} ({monthEventsCount})
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter("ALL")}
                className={cn(
                  "rounded-full px-3 py-1 text-sm font-medium transition-colors cursor-pointer",
                  scopeFilter === "ALL"
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Todos ({allEvents.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { key: "ALL", label: "Todos" },
              { key: "SHOOT", label: "Ensaios" },
              { key: "PROPOSAL_HOLD", label: "Propostas" },
              { key: "GALLERY_DEADLINE", label: "Prazos de seleção" },
              { key: "PAYMENT_DUE", label: "Cobranças" },
              { key: "BLOCKED", label: "Bloqueios" },
            ].map((item) => (
              <Button
                key={item.key}
                type="button"
                size="sm"
                variant={kindFilter === item.key ? "accent" : "outline"}
                onClick={() => setKindFilter(item.key)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </CardHeader>

        <CardContent>
          {visibleTimelineEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              Nenhum evento ou marco encontrado para este período/filtro.
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {visibleTimelineEvents.map((evt) => {
                const meta = KIND_META[evt.kind];
                const hasConflict = Boolean(conflictsByDate[evt.date]);
                const isFocused = evt.date === selectedIsoDay;
                return (
                  <li
                    key={`${evt.kind}-${evt.id}`}
                    className={cn(
                      "rounded-xl border p-4 text-sm transition-colors",
                      hasConflict
                        ? "border-fg-warning-border bg-fg-warning-bg/50"
                        : isFocused
                          ? "border-foreground/45 bg-secondary/40"
                          : "border-border bg-background"
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            translate="no"
                            onClick={() => focusIsoDay(evt.date)}
                            className="font-semibold text-foreground inline-flex items-center gap-1.5 hover:underline underline-offset-2 cursor-pointer"
                          >
                            {evt.kind === "PAYMENT_DUE" ? (
                              <CircleDollarSign className="h-4 w-4 text-accent-text" />
                            ) : evt.kind === "GALLERY_DEADLINE" ? (
                              <Clock className="h-4 w-4 text-accent-text" />
                            ) : (
                              <CalendarIcon className="h-4 w-4 text-accent-text" />
                            )}
                            {formatPlainIsoDayBr(evt.date, {
                              includeWeekday: true,
                            })}
                          </button>
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                          {hasConflict && (
                            <Badge variant="warning">Conflito</Badge>
                          )}
                        </div>
                        <p className="text-base font-semibold text-foreground">
                          {evt.title}
                        </p>
                        <p className="text-muted-foreground">
                          {evt.subtitle}
                        </p>
                      </div>

                      {evt.kind === "BLOCKED" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          aria-label={`Remover bloqueio de ${evt.date}`}
                          className="text-destructive hover:text-destructive shrink-0"
                          onClick={() => void handleRemoveBlock(evt.date)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : evt.href ? (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                        >
                          <Link href={evt.href}>Abrir</Link>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
