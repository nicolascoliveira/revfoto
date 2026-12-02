import Image from "next/image";
import "@/components/public-desktop/public-desktop.css";
import { PublicWordmark } from "@/components/public-desktop/public-wordmark";
import { ThemeToggle } from "@/components/theme-toggle";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div data-public-desktop className="desktop-studio-auth min-h-screen grid lg:grid-cols-12 bg-background">
      {/* Coluna Editorial com Fotografia Real do Estúdio */}
      <aside className="desktop-studio-auth-editorial relative hidden lg:flex lg:col-span-5 xl:col-span-6 flex-col justify-between overflow-hidden bg-fg-pine p-10 xl:p-14">
        <Image
          src="/images/studio-auth.jpg"
          alt="Mesa de estúdio fotográfico com câmera médio formato e álbum de linho"
          fill
          priority
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-cover object-[72%_center]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-fg-darkroom/95 via-fg-pine/55 to-fg-pine/60"
        />

        <div className="relative z-10">
          <PublicWordmark href="/login" tone="light" size="lg" />
        </div>

        <div className="relative z-10 max-w-lg space-y-4">
          <p className="inline-flex items-center gap-2 rounded-full border border-accent/35 bg-fg-darkroom/75 px-4 py-1.5 text-sm font-medium text-fg-cream backdrop-blur-sm">
            Plataforma para Estúdios Fotográficos
          </p>
          <h2 className="font-serif text-3xl xl:text-4xl font-medium leading-[1.12] tracking-tight text-fg-cream">
            Do primeiro orçamento à{" "}
            <em className="italic text-accent">entrega em alta</em>, em um só
            estúdio.
          </h2>
          <p className="text-base leading-relaxed text-fg-cream-subtle">
            Centralize propostas interativas, assinatura eletrônica, cobrança via
            Pix com split automático e galerias que vendem fotos extras sem
            esforço manual.
          </p>
        </div>
      </aside>

      {/* Coluna Funcional de Autenticação */}
      <div className="desktop-studio-auth-form lg:col-span-7 xl:col-span-6 flex flex-col justify-between px-5 py-6 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between lg:justify-end pb-4">
          <PublicWordmark href="/login" tone="dark" className="desktop-studio-auth-brand lg:hidden" />
          <ThemeToggle />
        </header>

        <main className="flex-1 flex items-center justify-center py-6">
          <div className="w-full max-w-[460px]">{children}</div>
        </main>

        <footer className="pt-6 text-center lg:text-left">
          <p className="text-xs text-muted-foreground">
            © 2026 Fotogem. Infraestrutura comercial, contratual e galerias para
            fotógrafos no Brasil.
          </p>
        </footer>
      </div>
    </div>
  );
}

