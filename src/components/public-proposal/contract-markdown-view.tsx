import React from "react";
import { cn } from "@/lib/utils";

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Renderiza o texto Markdown do contrato de forma declarativa em React
 * sem dangerouslySetInnerHTML, preservando hierarquia editorial legível.
 */
export function ContractMarkdownView({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const lines = content.split(/\r?\n/);

  return (
    <div className={cn("space-y-2.5 text-foreground/90", className)}>
      {lines.map((rawLine, index) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={index} className="h-1" aria-hidden="true" />;
        }

        if (line.startsWith("### ")) {
          return (
            <h4
              key={index}
              className="pt-2 text-sm font-semibold uppercase tracking-wide text-accent-text"
            >
              {renderInlineBold(line.slice(4))}
            </h4>
          );
        }

        if (line.startsWith("## ")) {
          return (
            <h3
              key={index}
              className="pt-3 text-base font-semibold text-foreground border-b border-border/60 pb-1"
            >
              {renderInlineBold(line.slice(3))}
            </h3>
          );
        }

        if (line.startsWith("# ")) {
          return (
            <h2
              key={index}
              className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-foreground pt-1"
            >
              {renderInlineBold(line.slice(2))}
            </h2>
          );
        }

        if (line.startsWith("- ") || line.startsWith("* ")) {
          return (
            <div key={index} className="flex items-start gap-2.5 pl-2 text-sm sm:text-base leading-relaxed">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-primary dark:bg-accent shrink-0" aria-hidden="true" />
              <p>{renderInlineBold(line.slice(2))}</p>
            </div>
          );
        }

        return (
          <p key={index} className="text-sm sm:text-base leading-relaxed">
            {renderInlineBold(line)}
          </p>
        );
      })}
    </div>
  );
}

