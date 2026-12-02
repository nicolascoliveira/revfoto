"use client";

import * as ProgressPrimitive from "@radix-ui/react-progress";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export type ProgressTone = "default" | "accent" | "warning" | "destructive";

export interface FotogemProgressProps
  extends ComponentProps<typeof ProgressPrimitive.Root> {
  tone?: ProgressTone;
}

const PROGRESS_TONES: Record<ProgressTone, string> = {
  default: "bg-primary dark:bg-accent",
  accent: "bg-accent",
  warning: "bg-fg-status-warning-fg",
  destructive: "bg-destructive",
};

/** Indicador linear acessível de progresso para armazenamento R2 e envios de mídia. */
export function Progress({
  className,
  value = 0,
  tone = "default",
  max = 100,
  ...rest
}: FotogemProgressProps) {
  const safeMax = max > 0 ? max : 100;
  const pct =
    typeof value === "number"
      ? Math.min(100, Math.max(0, (value / safeMax) * 100))
      : 0;

  return (
    <ProgressPrimitive.Root
      max={safeMax}
      value={value}
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-secondary",
        className
      )}
      {...rest}
    >
      <ProgressPrimitive.Indicator
        className={cn(
          "h-full rounded-full transition-[width] duration-300 ease-out",
          PROGRESS_TONES[tone]
        )}
        style={{ width: `${pct}%` }}
      />
    </ProgressPrimitive.Root>
  );
}
