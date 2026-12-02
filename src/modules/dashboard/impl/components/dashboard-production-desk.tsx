"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  MessageSquare,
  Wallet,
} from "lucide-react";
import type {
  DashboardPlannerItem,
  DashboardStudioContext,
  StudioDashboardAnalytics,
} from "@/modules/dashboard/api";
import { cn, formatBytesToGb, formatCurrencyBrl } from "@/lib/utils";

const PT_WEEKDAYS_FULL = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const PT_WEEKDAYS_SHORT_TITLE = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

const PT_WEEKDAYS_ABBR = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const PT_MONTHS_LOWER = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

const PT_MONTHS_CAP = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function parseIsoDayUtc(isoDay: string): Date {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(isoDay) ? isoDay : "2026-12-02";
  return new Date(`${safe}T12:00:00.000Z`);
}

function addDaysIso(isoDay: string, delta: number): string {
  const dt = parseIsoDayUtc(isoDay);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function formatFullDatePtBr(isoDay: string): string {
  const dt = parseIsoDayUtc(isoDay);
  const weekday = PT_WEEKDAYS_FULL[dt.getUTCDay()] ?? "";
  const day = dt.getUTCDate();
  const month = PT_MONTHS_LOWER[dt.getUTCMonth()] ?? "";
  const year = dt.getUTCFullYear();
  return `${weekday}, ${day} de ${month} de ${year}`;
}

function formatAgendaDaySubtitle(isoDay: string): string {
  const dt = parseIsoDayUtc(isoDay);
  const weekday = PT_WEEKDAYS_SHORT_TITLE[dt.getUTCDay()] ?? "";
  const day = String(dt.getUTCDate()).padStart(2, "0");
  const month = PT_MONTHS_LOWER[dt.getUTCMonth()] ?? "";
  return `${weekday}, ${day} de ${month}`;
}

function formatShortDayMonth(isoDay: string): string {
  const dt = parseIsoDayUtc(isoDay);
  const day = String(dt.getUTCDate()).padStart(2, "0");
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
}

function formatCurrentMonthYear(isoDay: string): string {
  const dt = parseIsoDayUtc(isoDay);
  const month = PT_MONTHS_CAP[dt.getUTCMonth()] ?? "";
  return `${month} de ${dt.getUTCFullYear()}`;
}

function formatKpiBrl(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const hasCents = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(rounded);
}

function formatPercentCompact(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) {
    return `${rounded}%`;
  }
  return `${rounded.toFixed(1).replace(".", ",")}%`;
}

function getFiveDayWindow(centerIso: string): Array<{
  iso: string;
  weekdayAbbr: string;
  dayNumber: string;
}> {
  return [-2, -1, 0, 1, 2].map((offset) => {
    const iso = addDaysIso(centerIso, offset);
    const dt = parseIsoDayUtc(iso);
    return {
      iso,
      weekdayAbbr: PT_WEEKDAYS_ABBR[dt.getUTCDay()] ?? "",
      dayNumber: String(dt.getUTCDate()).padStart(2, "0"),
    };
  });
}

function formatNextShootSchedule(
  eventDateIso: string,
  timeLabel: string,
  referenceDateIso: string
): string {
  if (eventDateIso === referenceDateIso) {
    return `Hoje · ${timeLabel}`;
  }
  if (eventDateIso === addDaysIso(referenceDateIso, 1)) {
    return `Amanhã · ${timeLabel}`;
  }
  return `${formatShortDayMonth(eventDateIso)} · ${timeLabel}`;
}

interface DashboardProductionDeskProps {
  analytics: StudioDashboardAnalytics;
  photographer: DashboardStudioContext;
  belowTheFold?: React.ReactNode;
}

export function DashboardProductionDesk({
  analytics,
  photographer,
  belowTheFold,
}: DashboardProductionDeskProps) {
  const todayIso = analytics.referenceDateIso;
  const [selectedDayIso, setSelectedDayIso] = useState<string>(todayIso);
  const [windowCenterIso, setWindowCenterIso] = useState<string>(todayIso);
  const [periodMode, setPeriodMode] = useState<"day" | "week">("day");

  const fiveDays = useMemo(
    () => getFiveDayWindow(windowCenterIso),
    [windowCenterIso]
  );

  const itemsByDay = useMemo(() => {
    const map = new Map<string, DashboardPlannerItem[]>();
    for (const item of analytics.plannerItems) {
      const list = map.get(item.dateIso) ?? [];
      list.push(item);
      map.set(item.dateIso, list);
    }
    return map;
  }, [analytics.plannerItems]);

  const maxLoadInWindow = useMemo(() => {
    let peak = 1;
    for (const d of fiveDays) {
      const count = itemsByDay.get(d.iso)?.length ?? 0;
      if (count > peak) peak = count;
    }
    return Math.max(peak, 4);
  }, [fiveDays, itemsByDay]);

  const weekEndIso = useMemo(
    () => addDaysIso(selectedDayIso, 6),
    [selectedDayIso]
  );

  const visibleAgendaItems = useMemo(() => {
    if (periodMode === "day") {
      return itemsByDay.get(selectedDayIso) ?? [];
    }
    return analytics.plannerItems.filter(
      (item) => item.dateIso >= selectedDayIso && item.dateIso <= weekEndIso
    );
  }, [analytics.plannerItems, itemsByDay, periodMode, selectedDayIso, weekEndIso]);

  const agendaHeading =
    periodMode === "day" ? "Agenda do dia" : "Agenda da semana";
  const agendaSubtitle =
    periodMode === "day"
      ? formatAgendaDaySubtitle(selectedDayIso)
      : `${formatShortDayMonth(selectedDayIso)} a ${formatShortDayMonth(weekEndIso)} · ${visibleAgendaItems.length} ${
          visibleAgendaItems.length === 1 ? "compromisso" : "compromissos"
        }`;

  function handleShiftWindow(deltaDays: number) {
    const nextCenter = addDaysIso(windowCenterIso, deltaDays);
    setWindowCenterIso(nextCenter);
    setSelectedDayIso(addDaysIso(selectedDayIso, deltaDays));
  }

  function handleDayKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (index < fiveDays.length - 1) {
        const nextDay = fiveDays[index + 1];
        if (nextDay) setSelectedDayIso(nextDay.iso);
      } else {
        handleShiftWindow(1);
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (index > 0) {
        const prevDay = fiveDays[index - 1];
        if (prevDay) setSelectedDayIso(prevDay.iso);
      } else {
        handleShiftWindow(-1);
      }
    }
  }

  const usedGb = formatBytesToGb(photographer.storageUsedBytes);
  const limitGb = formatBytesToGb(photographer.storageLimitBytes);

  const onboardingChecklist = [
    {
      step: "01",
      title: "Conta do Estúdio e Multi-Tenancy",
      description: `${analytics.counts.clientsCount} cliente(s), ${analytics.counts.activeContractsCount} contrato(s) ativo(s) e ${analytics.counts.galleriesCount} galeria(s) isolada(s).`,
      done: true,
      href: "/settings",
      cta: "Ver dados do estúdio",
    },
    {
      step: "02",
      title: "Conta Mercado Pago",
      description:
        photographer.activeGatewayStatus === "APPROVED"
          ? "Conta própria Mercado Pago conectada para recebimento direto com repasse de taxas."
          : "Conecte sua conta Mercado Pago via Access Token, OAuth2 ou Sandbox Local.",
      done: photographer.activeGatewayStatus === "APPROVED",
      href: "/finance/onboarding",
      cta: "Configurar Mercado Pago",
    },
    {
      step: "03",
      title: "WhatsApp do Estúdio (Evolution API v2)",
      description: photographer.evolutionConnected
        ? "Instância conectada! Disparos de propostas, assinatura e galerias ativos."
        : "Conecte seu número via QR Code para automatizar mensagens (fallback Resend ativo).",
      done: photographer.evolutionConnected,
      href: "/settings",
      cta: photographer.evolutionConnected ? "Gerenciar WhatsApp" : "Conectar WhatsApp",
    },
    {
      step: "04",
      title: "CRM, Pacotes de Serviço e Template de Contrato",
      description:
        "Cadastre clientes, monte pacotes comerciais e mantenha modelos com variáveis dinâmicas.",
      done:
        analytics.counts.clientsCount > 0 &&
        analytics.counts.packagesCount > 0 &&
        analytics.counts.templatesCount > 0,
      href: "/clients",
      cta: "Acessar CRM",
    },
  ];

  const { weeklySummary, nextShoot } = analytics;
  const galleriesDeadlineSubtitle =
    weeklySummary.expiringGalleriesCount === 0
      ? "Nenhum prazo próximo"
      : weeklySummary.expiringGalleriesCount === 1
        ? "1 cliente tem prazo próximo"
        : `${weeklySummary.expiringGalleriesCount} clientes têm prazo próximo`;

  const proposalsExpiringSubtitle =
    weeklySummary.expiringProposalsCount === 0
      ? "Nenhum em aberto"
      : `${weeklySummary.expiringProposalsCount} em aberto`;

  const paymentsDueSubtitle =
    weeklySummary.dueOrOverduePaymentsCount === 0
      ? "Nenhuma parcela pendente"
      : formatKpiBrl(weeklySummary.dueOrOverduePaymentsAmount);

  return (
    <div>
      {/* Cabeçalho da Mesa de Produção (y=29px no 1440x1000) */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold leading-[17px] text-[#5B5B5B]">
            {formatFullDatePtBr(todayIso)}
          </p>
          <h1 className="mt-[6px] text-[34px] font-bold leading-[41px] tracking-[-0.02em] text-[#111111]">
            Visão geral
          </h1>
        </div>

        <Link
          href="/galleries"
          className="mb-[2px] inline-flex h-[42px] min-w-[153px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#111111] px-6 text-[14px] font-semibold text-white transition-colors hover:bg-[#262626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F1F1F1]"
        >
          <span>Abrir galerias</span>
          <span aria-hidden="true">↗</span>
        </Link>
      </header>

      {/* Controles do Planner: Faixa Semanal + Alternador Dia/Semana (y=112px) */}
      <section
        aria-label="Seletor de data e período do planner"
        data-qa-section="week-strip"
        className="mt-[19px] flex flex-wrap items-center gap-[14px]"
      >
        <div
          role="group"
          aria-label="Navegação semanal de dias"
          className="flex h-[53px] w-full max-w-[500px] items-center justify-between gap-[2px] rounded-full border border-[#DDDDDD] bg-white px-[5px]"
        >
          <button
            type="button"
            onClick={() => handleShiftWindow(-5)}
            aria-label="Semana anterior"
            className="inline-flex h-[37px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDDDDD] bg-white text-[14px] font-semibold text-[#111111] transition-colors hover:bg-[#F1F1F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <div className="grid flex-1 grid-cols-5 gap-[2px]">
            {fiveDays.map((day, idx) => {
              const isSelected = day.iso === selectedDayIso;
              const isToday = day.iso === todayIso;
              const loadCount = itemsByDay.get(day.iso)?.length ?? 0;
              const loadPercent =
                loadCount === 0
                  ? 0
                  : Math.min(100, Math.max(18, Math.round((loadCount / maxLoadInWindow) * 100)));

              return (
                <button
                  key={day.iso}
                  type="button"
                  onClick={() => setSelectedDayIso(day.iso)}
                  onKeyDown={(e) => handleDayKeyDown(e, idx)}
                  aria-pressed={isSelected}
                  aria-label={`${formatAgendaDaySubtitle(day.iso)}${isToday ? " (Hoje)" : ""}, ${loadCount} compromisso(s)`}
                  className={cn(
                    "relative flex h-[41px] w-full cursor-pointer flex-col justify-between overflow-hidden rounded-full px-[11px] py-[5px] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-1",
                    isSelected
                      ? "bg-[#111111] text-white"
                      : "bg-white text-[#111111] hover:bg-[#F5F5F5]"
                  )}
                >
                  <div className="flex items-start justify-between gap-1 leading-none">
                    <div className="flex flex-col leading-none">
                      <span
                        className={cn(
                          "text-[12px] font-semibold leading-none",
                          isSelected ? "text-white" : "text-[#5B5B5B]"
                        )}
                      >
                        {day.weekdayAbbr}
                      </span>
                      {isToday && (
                        <span
                          className={cn(
                            "mt-[2px] text-[10px] font-bold leading-none",
                            isSelected ? "text-[#DDDDDD]" : "text-[#5B5B5B]"
                          )}
                        >
                          Hoje
                        </span>
                      )}
                    </div>
                    <span
                      className={cn(
                        "text-[17px] font-bold leading-none fg-tabular",
                        isSelected ? "text-white" : "text-[#111111]"
                      )}
                    >
                      {day.dayNumber}
                    </span>
                  </div>

                  <span
                    aria-hidden="true"
                    className={cn(
                      "block h-[3px] w-full overflow-hidden rounded-[3px]",
                      isSelected ? "bg-[#535353]" : "bg-[#DDDDDD]"
                    )}
                  >
                    {loadPercent > 0 && (
                      <span
                        className={cn(
                          "block h-full rounded-[3px] transition-[width] duration-200",
                          isSelected ? "bg-white" : "bg-[#111111]"
                        )}
                        style={{ width: `${loadPercent}%` }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => handleShiftWindow(5)}
            aria-label="Próxima semana"
            className="inline-flex h-[37px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDDDDD] bg-white text-[14px] font-semibold text-[#111111] transition-colors hover:bg-[#F1F1F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div
          role="tablist"
          data-desk-seg
          aria-label="Período da agenda"
          className="inline-grid h-[34px] w-[144px] grid-cols-[58px_1fr] items-center rounded-[10px] border border-[#DDDDDD] bg-[#E5E5E5] p-[2px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={periodMode === "day"}
            onClick={() => setPeriodMode("day")}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                setPeriodMode("week");
              }
            }}
            className={cn(
              "h-[28px] cursor-pointer rounded-[8px] text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]",
              periodMode === "day"
                ? "border border-[#DDDDDD] bg-white text-[#111111]"
                : "border border-transparent text-[#5B5B5B] hover:text-[#111111]"
            )}
          >
            Dia
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={periodMode === "week"}
            onClick={() => setPeriodMode("week")}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                setPeriodMode("day");
              }
            }}
            className={cn(
              "h-[28px] cursor-pointer rounded-[8px] text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]",
              periodMode === "week"
                ? "border border-[#DDDDDD] bg-white text-[#111111]"
                : "border border-transparent text-[#5B5B5B] hover:text-[#111111]"
            )}
          >
            Semana
          </button>
        </div>

        {selectedDayIso !== todayIso && (
          <button
            type="button"
            onClick={() => {
              setSelectedDayIso(todayIso);
              setWindowCenterIso(todayIso);
            }}
            className="inline-flex h-[34px] cursor-pointer items-center rounded-full border border-[#DDDDDD] bg-white px-3.5 text-[13px] font-semibold text-[#111111] transition-colors hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            Voltar para hoje
          </button>
        )}
      </section>

      {/* Bloco Principal: Agenda do Dia/Semana + Coluna de Contexto (300px) (y=181px) */}
      <section
        aria-label="Agenda operacional e prazos"
        data-qa-section="agenda-grid"
        className="mt-[16px] grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]"
      >
        {/* Card Esquerdo: Agenda do Dia / Semana (min-h 415px sem cortar se crescer) */}
        <div className="flex min-h-[415px] min-w-0 flex-col rounded-[24px] border border-[#DDDDDD] bg-white px-[19px] pt-[17px] pb-[14px]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[22px] font-bold leading-[27px] text-[#111111]">
                {agendaHeading}
              </h2>
              <p className="mt-[5px] text-[14px] font-normal leading-[17px] text-[#5B5B5B]">
                {agendaSubtitle}
              </p>
            </div>

            <Link
              href="/agenda"
              className="inline-flex h-[36px] min-w-[140px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#DDDDDD] bg-white px-4 text-[14px] font-semibold text-[#111111] transition-colors hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              <span>Abrir agenda</span>
              <span aria-hidden="true">↗</span>
            </Link>
          </div>

          <div className="mt-[17px] h-px w-full bg-[#DDDDDD]" />

          {visibleAgendaItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#DDDDDD] bg-[#F8F8F8] text-[#111111]">
                <CalendarDays className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-[16px] font-semibold text-[#111111]">
                {periodMode === "day"
                  ? "Nenhum compromisso nesta data"
                  : "Nenhum compromisso nos próximos 7 dias"}
              </p>
              <p className="mt-1 max-w-md text-[14px] text-[#5B5B5B]">
                {periodMode === "day"
                  ? "Alterne para a visão de semana ou abra a agenda completa para acompanhar prazos e ensaios."
                  : "Quando você aprovar orçamentos, publicar galerias ou agendar parcelas, eles aparecerão aqui automaticamente."}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {periodMode === "day" && (
                  <button
                    type="button"
                    onClick={() => setPeriodMode("week")}
                    className="inline-flex h-[36px] cursor-pointer items-center rounded-full border border-[#DDDDDD] bg-white px-4 text-[14px] font-semibold text-[#111111] transition-colors hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                  >
                    Ver semana
                  </button>
                )}
                <Link
                  href="/proposals"
                  className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-[#111111] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#262626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                >
                  <span>Novo orçamento</span>
                  <span aria-hidden="true">↗</span>
                </Link>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-[#DDDDDD]">
              {visibleAgendaItems.map((item) => {
                const isShoot = item.kind === "SHOOT";
                return (
                  <li
                    key={item.id}
                    className="flex min-h-[75px] items-center gap-4 py-3"
                  >
                    <div className="w-[73px] shrink-0">
                      <span className="block text-[15px] font-bold leading-tight text-[#111111] fg-tabular">
                        {item.timeLabel}
                      </span>
                      {periodMode === "week" && (
                        <span className="mt-0.5 block text-[12px] font-semibold text-[#5B5B5B] fg-tabular">
                          {formatShortDayMonth(item.dateIso)}
                        </span>
                      )}
                    </div>

                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-[39px] w-[3px] shrink-0 rounded-[2px]",
                        isShoot ? "bg-[#111111]" : "bg-[#B0B0B0]"
                      )}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px] font-semibold leading-snug text-[#111111]">
                        {item.title}
                      </p>
                      <p className="mt-[2px] truncate text-[13px] font-normal text-[#5B5B5B]">
                        {item.subtitle}
                        {typeof item.amount === "number" && item.amount > 0
                          ? ` · ${formatCurrencyBrl(item.amount)}`
                          : ""}
                      </p>
                    </div>

                    <Link
                      href={item.href}
                      className="inline-flex h-[34px] min-w-[108px] shrink-0 items-center justify-center rounded-full border border-[#DDDDDD] bg-white px-4 text-[14px] font-semibold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                    >
                      {item.badgeLabel}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Coluna Direita (300px): Próximo Ensaio + Próximos 7 Dias */}
        <div className="flex flex-col gap-4">
          {/* Card Inverso: Próximo Ensaio */}
          <div className="flex min-h-[144px] flex-col justify-between rounded-[24px] bg-[#111111] p-[18px] text-white">
            <div>
              <p className="text-[13px] font-semibold leading-normal text-[#DADADA]">
                Próximo ensaio
              </p>
              <p className="mt-1 truncate text-[22px] font-bold leading-tight text-white">
                {nextShoot ? nextShoot.clientName : "Agenda livre"}
              </p>
              <p className="mt-1 truncate text-[14px] font-normal text-[#E8E8E8]">
                {nextShoot
                  ? formatNextShootSchedule(
                      nextShoot.eventDateIso,
                      nextShoot.timeLabel,
                      todayIso
                    )
                  : "Nenhum ensaio confirmado"}
              </p>
            </div>

            <Link
              href={nextShoot ? nextShoot.href : "/agenda"}
              className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-md text-[13px] font-semibold text-white transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#111111]"
            >
              <span>{nextShoot ? "Abrir contratos" : "Abrir agenda"}</span>
              <span aria-hidden="true">↗</span>
            </Link>
          </div>

          {/* Card Branco: Próximos 7 Dias */}
          <div className="flex min-h-[255px] flex-1 flex-col rounded-[24px] border border-[#DDDDDD] bg-white px-[17px] py-[17px]">
            <h2 className="text-[20px] font-bold leading-tight text-[#111111]">
              Próximos 7 dias
            </h2>

            <ul className="mt-[13px] flex flex-1 flex-col divide-y divide-[#DDDDDD] border-t border-[#DDDDDD]">
              <li>
                <Link
                  href="/proposals"
                  className="group flex items-start justify-between gap-2 py-[10px] transition-colors hover:opacity-80 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold leading-snug text-[#111111]">
                      Orçamentos a vencer
                    </p>
                    <p className="mt-[2px] text-[13px] font-normal text-[#5B5B5B]">
                      {proposalsExpiringSubtitle}
                    </p>
                  </div>
                  <span
                    aria-hidden="true"
                    className="mt-0.5 text-[13px] font-semibold text-[#111111] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  >
                    ↗
                  </span>
                </Link>
              </li>

              <li>
                <Link
                  href="/galleries"
                  className="group flex items-start justify-between gap-2 py-[10px] transition-colors hover:opacity-80 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold leading-snug text-[#111111]">
                      Seleções de galeria
                    </p>
                    <p className="mt-[2px] text-[13px] font-normal text-[#5B5B5B]">
                      {galleriesDeadlineSubtitle}
                    </p>
                  </div>
                  <span
                    aria-hidden="true"
                    className="mt-0.5 text-[13px] font-semibold text-[#111111] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  >
                    ↗
                  </span>
                </Link>
              </li>

              <li>
                <Link
                  href="/finance"
                  className="group flex items-start justify-between gap-2 py-[10px] transition-colors hover:opacity-80 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold leading-snug text-[#111111]">
                      Parcelas a vencer
                    </p>
                    <p className="mt-[2px] text-[13px] font-normal text-[#5B5B5B] fg-tabular">
                      {paymentsDueSubtitle}
                    </p>
                  </div>
                  <span
                    aria-hidden="true"
                    className="mt-0.5 text-[13px] font-semibold text-[#111111] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  >
                    ↗
                  </span>
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Indicadores do Mês (título y=625px, 4 KPIs 124px em y=663px) */}
      <section aria-label="Indicadores do mês" className="mt-[29px]">
        <h2 className="mb-[12px] text-[22px] font-bold leading-[26px] text-[#111111]">
          Indicadores do mês
        </h2>

        <div
          data-qa-section="kpi-grid"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <Link
            href="/finance"
            className="group flex h-[124px] flex-col justify-between rounded-[24px] border border-[#DDDDDD] bg-white px-[17px] py-[15px] transition-colors hover:border-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <div>
              <p className="text-[13px] font-semibold leading-normal text-[#5B5B5B]">
                Faturamento no mês
              </p>
              <p className="mt-[6px] text-[22px] font-semibold leading-tight text-[#111111] fg-tabular">
                {formatKpiBrl(analytics.totals.monthlyGrossCurrent)}
              </p>
            </div>
            <p className="text-[12px] font-semibold leading-normal text-[#5B5B5B]">
              {formatCurrentMonthYear(todayIso)}
            </p>
          </Link>

          <Link
            href="/galleries"
            className="group flex h-[124px] flex-col justify-between rounded-[24px] border border-[#DDDDDD] bg-white px-[17px] py-[15px] transition-colors hover:border-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <div>
              <p className="text-[13px] font-semibold leading-normal text-[#5B5B5B]">
                Receita com fotos extras
              </p>
              <p className="mt-[6px] text-[22px] font-semibold leading-tight text-[#111111] fg-tabular">
                {formatKpiBrl(analytics.totals.extraPhotosRevenue)}
              </p>
            </div>
            <p className="text-[12px] font-semibold leading-normal text-[#5B5B5B]">
              Vendas em galerias
            </p>
          </Link>

          <Link
            href="/proposals"
            className="group flex h-[124px] flex-col justify-between rounded-[24px] border border-[#DDDDDD] bg-white px-[17px] py-[15px] transition-colors hover:border-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            <div>
              <p className="text-[13px] font-semibold leading-normal text-[#5B5B5B]">
                Conversão de propostas
              </p>
              <p className="mt-[6px] text-[22px] font-semibold leading-tight text-[#111111] fg-tabular">
                {formatPercentCompact(analytics.conversion.conversionRatePercent)}
              </p>
            </div>
            <p className="text-[12px] font-semibold leading-normal text-[#5B5B5B]">
              Propostas aceitas
            </p>
          </Link>

          <Link
            href="/contracts"
            className="group flex h-[124px] flex-col justify-between rounded-[24px] bg-[#111111] px-[18px] py-[16px] text-white transition-colors hover:bg-[#1E1E1E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F1F1F1]"
          >
            <div>
              <p className="text-[13px] font-semibold leading-normal text-[#E5E5E5]">
                Lucro líquido real
              </p>
              <p className="mt-[6px] text-[22px] font-semibold leading-tight text-white fg-tabular">
                {formatKpiBrl(analytics.totals.netProfit)}
              </p>
            </div>
            <p className="text-[12px] font-semibold leading-normal text-[#E5E5E5]">
              Receitas menos despesas
            </p>
          </Link>
        </div>
      </section>

      {/* Alerta real de falhas de envio (quando houver) */}
      {analytics.counts.failedMessagesCount > 0 && (
        <div
          role="alert"
          className="mt-6 flex flex-col gap-3 rounded-[24px] border border-[#111111] bg-white px-5 py-4 text-[#111111] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[#111111]"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="text-[15px] font-semibold">
                {analytics.counts.failedMessagesCount}{" "}
                {analytics.counts.failedMessagesCount === 1
                  ? "notificação falhou no envio"
                  : "notificações falharam no envio"}
              </p>
              <p className="text-[14px] text-[#5B5B5B]">
                Verifique o histórico de disparos e a conexão do WhatsApp em
                Configurações para não atrasar respostas aos clientes.
              </p>
            </div>
          </div>
          <Link
            href="/settings"
            className="inline-flex h-[40px] shrink-0 items-center justify-center rounded-full bg-[#111111] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[#262626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
          >
            Revisar disparos ↗
          </Link>
        </div>
      )}

      {/* Conteúdo Analítico e Operacional Detalhado (Abaixo da dobra — preservado) */}
      {belowTheFold && (
        <div className="mt-[216px] space-y-6 border-t border-[#DDDDDD] pt-10">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-[22px] font-bold leading-tight text-[#111111]">
                Desempenho, despesas e ativação do estúdio
              </h2>
              <p className="mt-1 text-[14px] text-[#5B5B5B]">
                Evolução dos últimos 6 meses, rentabilidade por contrato e saúde da operação.
              </p>
            </div>
          </div>

          {belowTheFold}

          {/* Checklist de Ativação + Saúde da Infraestrutura */}
          <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="rounded-[24px] border border-[#DDDDDD] bg-white p-5">
              <div className="mb-4">
                <h3 className="text-[18px] font-bold text-[#111111]">
                  Checklist de Ativação do Estúdio
                </h3>
                <p className="mt-0.5 text-[14px] text-[#5B5B5B]">
                  Etapas essenciais para operar propostas, assinaturas, Pix, WhatsApp e galerias.
                </p>
              </div>
              <div className="divide-y divide-[#DDDDDD] border-t border-[#DDDDDD]">
                {onboardingChecklist.map((item) => (
                  <div
                    key={item.step}
                    className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={cn(
                          "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold",
                          item.done
                            ? "bg-[#111111] text-white"
                            : "border border-[#DDDDDD] bg-[#F8F8F8] text-[#111111]"
                        )}
                      >
                        {item.done ? (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          item.step
                        )}
                      </span>
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[15px] font-semibold text-[#111111]">
                            {item.title}
                          </p>
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
                              item.done
                                ? "bg-[#111111] text-white"
                                : "border border-[#DDDDDD] bg-[#F8F8F8] text-[#5B5B5B]"
                            )}
                          >
                            {item.done ? "Concluído" : "Pendente"}
                          </span>
                        </div>
                        <p className="text-[13px] text-[#5B5B5B]">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <Link
                      href={item.href}
                      className="inline-flex h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DDDDDD] bg-white px-4 text-[13px] font-semibold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                    >
                      <span>{item.cta}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-[24px] border border-[#DDDDDD] bg-white p-5">
              <h3 className="text-[18px] font-bold text-[#111111]">
                Saúde da Infraestrutura
              </h3>
              <p className="mt-0.5 text-[13px] text-[#5B5B5B]">
                Status em tempo real da conta multi-tenant.
              </p>

              <div className="mt-4 divide-y divide-[#DDDDDD] border-t border-[#DDDDDD]">
                <div className="py-3.5">
                  <div className="flex items-center justify-between gap-2 text-[14px]">
                    <span className="inline-flex items-center gap-2 font-semibold text-[#111111]">
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                      WhatsApp Evolution v2
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
                        photographer.evolutionConnected
                          ? "bg-[#111111] text-white"
                          : "border border-[#DDDDDD] bg-[#F8F8F8] text-[#5B5B5B]"
                      )}
                    >
                      {photographer.evolutionConnected ? "Conectado" : "Offline"}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-[#5B5B5B]">
                    {photographer.evolutionConnected
                      ? "Disparos de orçamento, contrato e galeria ativos."
                      : `${analytics.counts.pendingMessagesFallbackCount} aviso(s) via fallback de e-mail.`}
                  </p>
                </div>

                <div className="py-3.5">
                  <div className="flex items-center justify-between gap-2 text-[14px]">
                    <span className="inline-flex items-center gap-2 font-semibold text-[#111111]">
                      <HardDrive className="h-4 w-4" aria-hidden="true" />
                      Cota Cloudflare R2
                    </span>
                    <span className="font-semibold text-[#111111] fg-tabular">
                      {usedGb}/{limitGb} GB
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-[#5B5B5B]">
                    Plano atual: <strong className="text-[#111111]">{photographer.planTier}</strong>
                  </p>
                </div>

                <div className="py-3.5">
                  <div className="flex items-center justify-between gap-2 text-[14px]">
                    <span className="inline-flex items-center gap-2 font-semibold text-[#111111]">
                      <Wallet className="h-4 w-4" aria-hidden="true" />
                      Gateway Mercado Pago
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
                        photographer.activeGatewayStatus === "APPROVED"
                          ? "bg-[#111111] text-white"
                          : "border border-[#DDDDDD] bg-[#F8F8F8] text-[#5B5B5B]"
                      )}
                    >
                      {photographer.activeGatewayStatus === "APPROVED"
                        ? "Conectado"
                        : "Pendente"}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-[#5B5B5B]">
                    {analytics.counts.proposalsCount} orçamento(s) ·{" "}
                    {analytics.counts.activeContractsCount} contrato(s) ·{" "}
                    {analytics.counts.galleriesCount} galeria(s).
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
