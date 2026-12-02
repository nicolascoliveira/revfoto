import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Tabela semântica responsiva com piso mínimo de legibilidade text-sm (14px). */
export function Table({ className, ...rest }: ComponentProps<"table">) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table
        className={cn(
          "w-full caption-bottom border-collapse text-sm text-foreground",
          className
        )}
        {...rest}
      />
    </div>
  );
}

export function TableHeader({ className, ...rest }: ComponentProps<"thead">) {
  return (
    <thead
      className={cn("border-b border-border bg-secondary/45", className)}
      {...rest}
    />
  );
}

export function TableBody({ className, ...rest }: ComponentProps<"tbody">) {
  return (
    <tbody
      className={cn("[&_tr:last-child]:border-0", className)}
      {...rest}
    />
  );
}

export function TableFooter({ className, ...rest }: ComponentProps<"tfoot">) {
  return (
    <tfoot
      className={cn(
        "border-t border-border bg-secondary/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...rest}
    />
  );
}

export function TableRow({ className, ...rest }: ComponentProps<"tr">) {
  return (
    <tr
      className={cn(
        "border-b border-border/70 transition-colors hover:bg-secondary/35 data-[state=selected]:bg-secondary",
        className
      )}
      {...rest}
    />
  );
}

export function TableHead({ className, ...rest }: ComponentProps<"th">) {
  return (
    <th
      className={cn(
        "h-11 px-4 text-left align-middle text-sm font-semibold text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...rest}
    />
  );
}

export function TableCell({ className, ...rest }: ComponentProps<"td">) {
  return (
    <td
      className={cn(
        "px-4 py-3.5 align-middle text-sm [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...rest}
    />
  );
}

export function TableCaption({
  className,
  ...rest
}: ComponentProps<"caption">) {
  return (
    <caption
      className={cn("mt-3 text-sm text-muted-foreground", className)}
      {...rest}
    />
  );
}
