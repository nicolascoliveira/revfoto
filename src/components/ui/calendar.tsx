"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker, type DayPickerProps } from "react-day-picker";
import { ptBR } from "react-day-picker/locale";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type CalendarProps = DayPickerProps & {
  fullWidth?: boolean;
};

export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  fullWidth = false,
  locale = ptBR,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      locale={locale}
      showOutsideDays={showOutsideDays}
      className={cn(
        "select-none bg-transparent p-1",
        fullWidth ? "w-full" : "w-fit",
        className
      )}
      classNames={{
        root: cn("relative", fullWidth && "w-full"),
        months: cn(
          "flex flex-col gap-4 sm:flex-row",
          fullWidth && "w-full"
        ),
        month: cn("space-y-4", fullWidth && "w-full"),
        month_caption:
          "relative flex items-center justify-center pt-1 pb-1 min-h-10",
        caption_label:
          "text-base font-semibold capitalize tracking-tight text-foreground",
        nav: "flex items-center justify-between absolute inset-x-0 top-1 z-10 pointer-events-none",
        button_previous: cn(
          buttonVariants({ variant: "outline", size: "icon" }),
          "pointer-events-auto h-9 w-9 rounded-full bg-card p-0 text-foreground hover:bg-secondary"
        ),
        button_next: cn(
          buttonVariants({ variant: "outline", size: "icon" }),
          "pointer-events-auto h-9 w-9 rounded-full bg-card p-0 text-foreground hover:bg-secondary"
        ),
        month_grid: cn("w-full border-collapse", fullWidth && "table-fixed"),
        weekdays: "grid grid-cols-7 gap-1 mb-1",
        weekday:
          "text-center text-sm font-medium capitalize text-muted-foreground py-1.5",
        weeks: "space-y-1",
        week: "grid grid-cols-7 gap-1",
        day: cn(
          "relative flex items-center justify-center p-0 text-center text-sm focus-within:relative focus-within:z-20",
          fullWidth ? "min-h-11 sm:min-h-12" : "h-10 w-10"
        ),
        day_button: cn(
          "relative inline-flex items-center justify-center rounded-xl text-sm font-medium transition-colors cursor-pointer",
          "hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:opacity-45",
          fullWidth ? "h-11 w-full sm:h-12" : "h-10 w-10"
        ),
        selected:
          "[&>button]:bg-accent [&>button]:text-accent-foreground [&>button]:font-semibold [&>button]:hover:bg-accent-hover [&>button]:hover:text-accent-foreground [&>button]:shadow-xs",
        today:
          "[&>button]:ring-1 [&>button]:ring-foreground/35 [&>button]:font-semibold",
        outside: "text-muted-foreground/45 opacity-60",
        disabled: "text-muted-foreground/40 line-through",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, className: iconClassName, ...iconProps }) =>
          orientation === "left" ? (
            <ChevronLeft
              className={cn("h-4 w-4", iconClassName)}
              aria-hidden="true"
              {...iconProps}
            />
          ) : (
            <ChevronRight
              className={cn("h-4 w-4", iconClassName)}
              aria-hidden="true"
              {...iconProps}
            />
          ),
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";
