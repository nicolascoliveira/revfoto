import * as React from "react";
import { cn } from "@/lib/utils";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: "default" | "subtle";
}

/**
 * Placeholder de carregamento que respeita prefers-reduced-motion via globals.css.
 */
export function Skeleton({
  className,
  tone = "default",
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-xl",
        tone === "subtle" ? "bg-secondary/55" : "bg-secondary/85",
        className
      )}
      {...props}
    />
  );
}
