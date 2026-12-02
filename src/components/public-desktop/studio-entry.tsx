import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { PublicWordmark } from "./public-wordmark";
import "./public-desktop.css";

export function StudioEntry() {
  return (
    <main data-public-desktop className="studio-entry min-h-screen bg-background text-foreground">
      <header className="flex items-center justify-between gap-4">
        <PublicWordmark href={null} />
        <nav aria-label="Acesso ao estúdio" className="flex items-center gap-3">
          <ThemeToggle />
          <Link className="btn" href="/login">Entrar <ArrowUpRight aria-hidden="true" /></Link>
        </nav>
      </header>
      <section className="entry-spread">
        <div className="entry-intro">
          <h1>Seu estúdio de fotografia.</h1>
          <p>Envie orçamentos, assine contratos e entregue as fotos de cada ensaio em um só lugar.</p>
          <div className="flex flex-wrap gap-3">
            <Link className="btn btn--primary" href="/login">Acessar meu estúdio <ArrowUpRight aria-hidden="true" /></Link>
            <Link className="btn" href="/cadastro">Criar conta</Link>
          </div>
        </div>
        <figure className="entry-photo">
          <Image src="/images/studio-auth.jpg" alt="Câmera e álbum sobre a mesa do estúdio" fill priority sizes="(min-width: 1024px) 51vw, 100vw" className="object-cover object-[72%_center] grayscale" />
        </figure>
      </section>
    </main>
  );
}
