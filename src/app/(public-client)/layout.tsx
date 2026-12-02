import { PublicWordmark } from "@/components/public-desktop/public-wordmark";
import "@/components/public-desktop/public-desktop.css";
import { ThemeToggle } from "@/components/theme-toggle";

export default function PublicClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div data-public-desktop className="desktop-studio-public min-h-screen flex flex-col bg-background text-foreground">
      <a
        href="#conteudo-proposta"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-foreground"
      >
        Ir para o conteúdo da proposta
      </a>

      <header className="border-b border-border bg-card/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <PublicWordmark href={null} tone="dark" />
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-sm text-muted-foreground">
              Proposta e Assinatura Segura
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main
        id="conteudo-proposta"
        className="flex-1 mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10"
      >
        {children}
      </main>

      <footer className="border-t border-border bg-card/50 py-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 px-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} Fotogem — Infraestrutura Comercial para Fotógrafos</p>
          <p>Assinatura eletrônica auditada com IP, carimbo UTC e hash SHA-256</p>
        </div>
      </footer>
    </div>
  );
}

