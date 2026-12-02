import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { loadPublicGalleryData } from "@/lib/public-gallery";
import { PublicWordmark } from "@/components/public-desktop/public-wordmark";
import "@/components/public-desktop/public-desktop.css";
import { ThemeToggle } from "@/components/theme-toggle";
import { PublicGalleryClient } from "@/components/public-gallery/public-gallery-client";

function getStudioInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return (parts[0] ?? "ST").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? "S"}${parts[parts.length - 1]?.[0] ?? "T"}`.toUpperCase();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ galleryToken: string }>;
}): Promise<Metadata> {
  const { galleryToken } = await params;
  const gallery = await loadPublicGalleryData(galleryToken);

  if (!gallery) {
    return { title: "Galeria não encontrada" };
  }

  return {
    title: `${gallery.title} — ${gallery.studioDisplayName}`,
    description: `Seleção de fotos e entrega digital de ${gallery.studioDisplayName}.`,
  };
}

export default async function PublicGalleryPage({
  params,
}: {
  params: Promise<{ galleryToken: string }>;
}) {
  const { galleryToken } = await params;
  const gallery = await loadPublicGalleryData(galleryToken);

  if (!gallery) {
    notFound();
  }

  return (
    <div data-public-desktop className="desktop-studio-public min-h-screen flex flex-col bg-background text-foreground">
      <a
        href="#conteudo-galeria"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-foreground"
      >
        Ir para as fotos da galeria
      </a>

      {/* Cabeçalho White-Label focado no Estúdio do Fotógrafo */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {gallery.studioLogoUrl ? (
              <Image
                src={gallery.studioLogoUrl}
                alt={`Marca do estúdio ${gallery.studioDisplayName}`}
                width={36}
                height={36}
                unoptimized
                className="h-9 w-9 rounded-full object-cover border border-border shrink-0"
              />
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm font-semibold tracking-tight"
              >
                {getStudioInitials(gallery.studioDisplayName)}
              </span>
            )}
            <div className="min-w-0">
              <p className="font-serif text-lg sm:text-xl font-medium tracking-tight text-foreground truncate leading-tight">
                {gallery.studioDisplayName}
              </p>
              <p className="hidden sm:flex items-center gap-1.5 text-sm text-muted-foreground leading-none mt-0.5">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Galeria Privada de Provas</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {gallery.isPinAuthorized && gallery.photos.length > 0 && (
              <a
                href="#galeria-toolbar"
                className="hidden sm:inline-flex min-h-10 items-center rounded-full border border-border bg-background px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Ver fotos ({gallery.photos.length})
              </a>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main
        id="conteudo-galeria"
        tabIndex={-1}
        className="flex-1 mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 focus:outline-none"
      >
        <PublicGalleryClient
          key={`${gallery.id}-${gallery.isPinAuthorized ? "open" : "pin"}`}
          gallery={gallery}
        />
      </main>

      <footer className="border-t border-border bg-card/60 py-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="space-y-0.5">
            <p className="font-medium text-foreground">
              © {new Date().getFullYear()} {gallery.studioDisplayName}
            </p>
            <p>Provas protegidas e download seguro em alta resolução.</p>
          </div>
          <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <span>Entregue com</span>
            <PublicWordmark href={null} tone="dark" className="scale-90 origin-left" />
          </div>
        </div>
      </footer>
    </div>
  );
}
