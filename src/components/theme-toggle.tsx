"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentIcon = !mounted ? (
    <Sun className="h-4.5 w-4.5" />
  ) : resolvedTheme === "dark" ? (
    <Moon className="h-4.5 w-4.5" />
  ) : (
    <Sun className="h-4.5 w-4.5" />
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Alternar tema claro ou escuro"
          className={cn("h-11 w-11 sm:h-10 sm:w-10 rounded-full bg-card", className)}
        >
          {currentIcon}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem
          onClick={() => setTheme("light")}
          className={cn(mounted && theme === "light" && "bg-secondary font-semibold")}
        >
          <Sun className="h-4 w-4 text-accent-text" />
          Tema claro
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setTheme("dark")}
          className={cn(mounted && theme === "dark" && "bg-secondary font-semibold")}
        >
          <Moon className="h-4 w-4 text-accent-text" />
          Tema escuro
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setTheme("system")}
          className={cn(mounted && theme === "system" && "bg-secondary font-semibold")}
        >
          <Monitor className="h-4 w-4 text-muted-foreground" />
          Sistema
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const THEME_OPTIONS = [
  {
    value: "light",
    label: "Claro",
    description: "Mineral Mist e contraste diurno",
    icon: Sun,
  },
  {
    value: "dark",
    label: "Escuro",
    description: "Darkroom Atelier para edição prolongada",
    icon: Moon,
  },
  {
    value: "system",
    label: "Automático",
    description: "Acompanha o tema do seu sistema",
    icon: Monitor,
  },
] as const;

export function ThemeSelectorCards() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {THEME_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = mounted && theme === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => setTheme(opt.value)}
            aria-pressed={active}
            className={cn(
              "flex flex-col items-start gap-2.5 rounded-2xl border p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "border-2 border-primary bg-fg-surface-highlight/65 dark:border-accent"
                : "border-border bg-card hover:bg-secondary/50"
            )}
          >
            <span
              className={cn(
                "inline-flex h-10 w-10 items-center justify-center rounded-full",
                active
                  ? "bg-accent text-accent-foreground"
                  : "bg-secondary text-foreground"
              )}
            >
              <Icon className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">{opt.label}</p>
              <p className="mt-0.5 text-sm text-muted-foreground leading-snug">
                {opt.description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
