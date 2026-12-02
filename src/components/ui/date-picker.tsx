"use client";

import * as React from "react";
import { Calendar as CalendarIcon, X } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const ISO_DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Converte uma data civil `YYYY-MM-DD` em objeto `Date` local sem deslocamento de fuso horário
 * (evita bug clássico de UTC meia-noite virar dia anterior no Brasil).
 */
export function parsePlainIsoDay(isoDay: string | null | undefined): Date | undefined {
  if (!isoDay) return undefined;
  const match = ISO_DAY_PATTERN.exec(isoDay.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return undefined;
  }
  return dt;
}

/**
 * Formata um objeto `Date` local como data civil `YYYY-MM-DD`.
 */
export function toPlainIsoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayPlainIsoDay(): string {
  return toPlainIsoDay(new Date());
}

export function formatPlainIsoDayBr(
  isoDay: string | null | undefined,
  options?: { includeWeekday?: boolean }
): string {
  const dt = parsePlainIsoDay(isoDay);
  if (!dt) return isoDay || "";
  if (options?.includeWeekday) {
    return dt.toLocaleDateString("pt-BR", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }
  return dt.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export interface DatePickerBlockedInfo {
  date: string;
  reason?: string;
}

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (isoDay: string) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  blockedDates?: DatePickerBlockedInfo[];
  disableBlockedDates?: boolean;
  busyDates?: string[];
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  className?: string;
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder = "Selecionar data",
  disabled = false,
  allowClear = true,
  blockedDates = [],
  disableBlockedDates = false,
  busyDates = [],
  ariaInvalid,
  ariaDescribedBy,
  className,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selectedDate = React.useMemo(() => parsePlainIsoDay(value), [value]);

  const blockedDateObjects = React.useMemo(
    () =>
      blockedDates
        .map((item) => parsePlainIsoDay(item.date))
        .filter((d): d is Date => Boolean(d)),
    [blockedDates]
  );

  const busyDateObjects = React.useMemo(
    () =>
      busyDates
        .map((d) => parsePlainIsoDay(d))
        .filter((d): d is Date => Boolean(d)),
    [busyDates]
  );

  const blockedMap = React.useMemo(
    () => new Map(blockedDates.map((item) => [item.date, item.reason || "Data bloqueada"])),
    [blockedDates]
  );

  const busySet = React.useMemo(() => new Set(busyDates), [busyDates]);

  const selectedBlockedReason = value ? blockedMap.get(value) : undefined;
  const selectedIsBusy = value ? busySet.has(value) : false;

  return (
    <div className="space-y-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <div className="relative flex items-center">
          <PopoverTrigger asChild>
            <button
              id={id}
              type="button"
              disabled={disabled}
              data-invalid={ariaInvalid ? "true" : undefined}
              aria-describedby={ariaDescribedBy}
              translate="no"
              className={cn(
                "flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-input bg-card px-3.5 py-2 text-left text-base text-foreground shadow-xs transition-[border-color,box-shadow] cursor-pointer",
                "hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
                "disabled:cursor-not-allowed disabled:opacity-50",
                "data-[invalid=true]:border-destructive data-[invalid=true]:ring-destructive/20",
                allowClear && value ? "pr-10" : "",
                className
              )}
            >
              <span
                className={cn(
                  "inline-flex items-center gap-2 truncate",
                  !value && "text-muted-foreground"
                )}
              >
                <CalendarIcon
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                {value ? formatPlainIsoDayBr(value) : placeholder}
              </span>
            </button>
          </PopoverTrigger>

          {allowClear && value && !disabled && (
            <button
              type="button"
              aria-label="Limpar data selecionada"
              onClick={() => onChange("")}
              className="absolute right-2.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <PopoverContent align="start" className="w-auto p-3" translate="no">
          <Calendar
            mode="single"
            selected={selectedDate}
            defaultMonth={selectedDate ?? new Date()}
            disabled={disableBlockedDates ? blockedDateObjects : undefined}
            modifiers={{
              blocked: blockedDateObjects,
              busy: busyDateObjects,
            }}
            modifiersClassNames={{
              blocked:
                "[&>button]:bg-fg-danger-bg [&>button]:text-fg-danger-text [&>button]:line-through [&>button]:border [&>button]:border-fg-danger-border/70",
              busy: "[&>button]:after:content-[''] [&>button]:after:absolute [&>button]:after:bottom-1 [&>button]:after:h-1.5 [&>button]:after:w-1.5 [&>button]:after:rounded-full [&>button]:after:bg-fg-success-text",
            }}
            onSelect={(day) => {
              if (!day) return;
              onChange(toPlainIsoDay(day));
              setOpen(false);
            }}
          />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {blockedDateObjects.length > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-fg-danger-border" />
                  Bloqueada
                </span>
              )}
              {busyDateObjects.length > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-fg-success-text" />
                  Com ensaio
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 ml-auto">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  const todayIso = getTodayPlainIsoDay();
                  if (!disableBlockedDates || !blockedMap.has(todayIso)) {
                    onChange(todayIso);
                    setOpen(false);
                  }
                }}
              >
                Hoje
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {selectedBlockedReason && (
        <p className="text-sm text-fg-danger-text">
          Data bloqueada na agenda: {selectedBlockedReason}
        </p>
      )}
      {!selectedBlockedReason && selectedIsBusy && (
        <p className="text-sm text-fg-warning-text">
          Atenção: já existe ensaio confirmado nesta data.
        </p>
      )}
    </div>
  );
}
