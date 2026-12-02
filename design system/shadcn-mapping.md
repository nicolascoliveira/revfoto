# Mapeamento shadcn/ui + CVA (Pronto para Adoção Futura)

> **Importante:** Este documento serve como guia de implementação quando você decidir aplicar o Design System ao código em `src/`. **Nada em `src/` foi alterado agora.**

---

## 1. `src/components/ui/button.tsx` (Receita CVA)

```tsx
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4.5 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-[#153E35]",
        accent: "bg-accent text-accent-foreground hover:bg-[#86DF52]",
        secondary: "border border-border bg-card text-foreground hover:bg-secondary",
        outline: "border border-input bg-transparent text-foreground hover:bg-card",
        ghost: "text-secondary-foreground hover:bg-secondary",
        destructive: "bg-destructive text-destructive-foreground hover:bg-[#A81818]",
        link: "text-[#14532D] dark:text-accent underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 px-5 text-base",     // 44px touch target, 16px text
        sm: "h-10 px-4 text-sm",            // 40px, 14px floor
        lg: "h-12 px-6 text-base",          // 48px hero CTA
        icon: "h-11 w-11",                  // 44x44px circular icon pill
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);
```

---

## 2. `src/components/ui/badge.tsx` (Piso `14px` + Estados do Domínio)

```tsx
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold leading-snug transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        accent: "border-transparent bg-accent text-accent-foreground",
        secondary: "border-border bg-secondary text-foreground",
        outline: "border-input bg-card text-foreground",
        success: "border-[#B5E697] bg-[#E3F7D5] text-[#14532D] dark:border-[#2B6A40] dark:bg-[#163B24] dark:text-[#B5F28E]",
        warning: "border-[#E9C96B] bg-[#FEF3C7] text-[#714908] dark:border-[#785A14] dark:bg-[#3A2C0A] dark:text-[#FDE68A]",
        destructive: "border-[#ECA7A7] bg-[#FEE2E2] text-[#8C1D1D] dark:border-[#7F292E] dark:bg-[#3E1518] dark:text-[#FECACA]",
        info: "border-[#B8C7C2] bg-[#E5ECEA] text-[#0D2A24] dark:border-[#2F5C50] dark:bg-[#18352D] dark:text-[#D7E8E2]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);
```

---

## 3. `src/components/ui/card.tsx` (Architectural Card `20px–24px`)

```tsx
const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { tone?: "default" | "lime" | "pine" | "highlight" }
>(({ className, tone = "default", ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "rounded-[20px] border transition-shadow",
      tone === "default" && "border-border bg-card text-card-foreground shadow-[var(--fg-shadow-card)]",
      tone === "lime" && "border-transparent bg-accent text-accent-foreground rounded-[24px]",
      tone === "pine" && "border-transparent bg-[#0D2A24] text-white rounded-[24px]",
      tone === "highlight" && "border-[#B5E697] bg-[#E3F7D5] text-[#0D2A24]",
      className
    )}
    {...props}
  />
));
```

---

## 4. `src/components/ui/input.tsx` (Contraste `3.3:1` WCAG 1.4.11 + `>= 16px` Anti-Zoom iOS)

```tsx
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      className={cn(
        "flex h-11 w-full rounded-xl border border-input bg-card px-4 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  )
);
```
> *Nota iOS Safari:* usar `text-base` (`16px`) em `<input>` evita zoom automático indesejado ao focar campos no mobile.

---

## 5. Checklist Rápido de Migração (Quando Você Quiser Aplicar)

1. Copiar as variáveis e utilitários de [`tokens.css`](./tokens.css) para `src/app/globals.css` (mantendo as regras existentes de `.gallery-photo-grid-chunk`, `.progress-ring` e `.fotogem-spinner`).
2. Atualizar `Button`, `Badge`, `Card` e `Input` conforme os snippets acima.
3. Ajustar `DashboardShell` para usar sidebar `#F4F6F5`, links ativos em pílula branca com ícone em cápsula circular e card inferior Deep Pine (`#0D2A24`) para status de WhatsApp / Plano.
4. Aplicar `.fg-lightbox-darkroom` no `<dialog>` do Lightbox e o dock Deep Pine `#0D2A24` + gamificação Studio Lime `#95EA63` na barra fixa da galeria pública `/g/[galleryToken]`.
5. Rodar `npm run typecheck`, `npm test` e auditoria visual Playwright em `1440px`, `390px` e `500px`.
