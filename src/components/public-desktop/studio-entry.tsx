"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  FileText,
  FolderOpen,
  Heart,
  Images,
  Menu,
  MessageCircle,
  Plus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./rev-landing.css";

type PlatformChapterId = "dashboard" | "proposals" | "galleries" | "agenda";
type RoutineView = "before" | "after";

const STUDIO_PILLARS_MARQUEE = [
  { label: "Agenda de ensaios", icon: Calendar },
  { label: "Propostas interativas", icon: FileText },
  { label: "Contratos prontos", icon: FileText },
  { label: "Galerias de seleção", icon: Images },
  { label: "Fotos extras", icon: Heart },
  { label: "Cadastro de clientes", icon: Users },
  { label: "Controle financeiro", icon: Wallet },
  { label: "Lembretes automáticos", icon: MessageCircle },
] as const;

const MANIFESTO_WORDS =
  "Você abriu seu estúdio para fotografar pessoas e histórias. Chega de perder a noite editando contrato no Word, mandando pasta solta no Drive e anotando pagamento em planilha.".split(
    " "
  );

const PLATFORM_CHAPTERS: Array<{
  id: PlatformChapterId;
  step: string;
  title: string;
  subtitle: string;
  description: string;
  screen: string;
  screenAlt: string;
  urlBar: string;
  points: string[];
}> = [
  {
    id: "dashboard",
    step: "01",
    title: "Visão geral do estúdio",
    subtitle: "Abra o dia sabendo exatamente o que importa.",
    description:
      "Veja num relance os ensaios da semana, quanto entrou no mês, quanto falta receber e o lucro real de cada trabalho depois das suas despesas.",
    screen: "/images/platform/screen-dashboard.png",
    screenAlt: "Tela real da Visão Geral do estúdio na plataforma Rev",
    urlBar: "revfoto.duckdns.org/dashboard",
    points: [
      "Faturamento mensal e despesas do estúdio lado a lado",
      "Acompanhamento de propostas abertas e fechadas",
    ],
  },
  {
    id: "proposals",
    step: "02",
    title: "Propostas que o cliente entende",
    subtitle: "Envie um link bonito em vez de um PDF travado.",
    description:
      "Monte seus pacotes uma vez e mande uma proposta clara pelo celular. Seu cliente escolhe o pacote, inclui extras como álbum impresso e já fecha com o contrato preenchido.",
    screen: "/images/platform/screen-proposals.png",
    screenAlt: "Tela real de Propostas do Estúdio na plataforma Rev",
    urlBar: "revfoto.duckdns.org/proposals",
    points: [
      "O cliente escolhe pacote e adicionais na mesma página",
      "Contrato gerado automaticamente com os dados preenchidos",
    ],
  },
  {
    id: "galleries",
    step: "03",
    title: "Galerias para escolher com calma",
    subtitle: "Uma experiência elegante no celular do cliente.",
    description:
      "Chega de receber print cortado no WhatsApp com o número da foto. Seu cliente navega em uma galeria limpa, marca as favoritas com um toque e escolhe fotos extras quando se apaixona pelo ensaio.",
    screen: "/images/platform/screen-galleries.png",
    screenAlt: "Tela real de Galerias de Fotos na plataforma Rev",
    urlBar: "revfoto.duckdns.org/galleries",
    points: [
      "Contagem automática das fotos do pacote e das extras",
      "Entrega em alta resolução organizada no mesmo link",
    ],
  },
  {
    id: "agenda",
    step: "04",
    title: "Agenda, prazos e clientes",
    subtitle: "Nada fica perdido entre conversas antigas.",
    description:
      "Cada cliente tem seu histórico completo: datas de ensaio, contratos fechados, galerias entregues e prazos da semana organizados em uma linha do tempo limpa.",
    screen: "/images/platform/screen-agenda.png",
    screenAlt: "Tela real da Agenda do Estúdio na plataforma Rev",
    urlBar: "revfoto.duckdns.org/agenda",
    points: [
      "Datas reservadas automaticamente ao fechar o trabalho",
      "Lembretes de entrega e ensaios próximos num só painel",
    ],
  },
];

const SIMULATOR_PHOTOS = [
  {
    id: "DSC_0412",
    title: "Caminhada no jardim",
    image: "/images/landing/wedding-editorial.jpg",
    alt: "Noivos caminhando juntos ao ar livre no fim de tarde",
  },
  {
    id: "DSC_0438",
    title: "Luz da janela",
    image: "/images/landing/maternity-family.jpg",
    alt: "Gestante em vestido claro ao lado de janela com cortina",
  },
  {
    id: "DSC_0461",
    title: "Retrato no estúdio",
    image: "/images/landing/portrait-studio.jpg",
    alt: "Retrato masculino em estúdio minimalista",
  },
  {
    id: "DSC_0489",
    title: "Brinde à noite",
    image: "/images/landing/events-graduation.jpg",
    alt: "Pessoas brindando sob luzes quentes em festa",
  },
  {
    id: "DSC_0514",
    title: "Bastidores do ensaio",
    image: "/images/studio-auth.jpg",
    alt: "Câmera fotográfica sobre bancada de madeira no estúdio",
  },
  {
    id: "DSC_0532",
    title: "Detalhes da cerimônia",
    image: "/images/landing/wedding-editorial.jpg",
    alt: "Detalhe do ensaio de casamento ao pôr do sol",
  },
] as const;

const NICHES = [
  {
    title: "Casamentos",
    caption:
      "Acompanhe reuniões, parcelas do casal e galerias grandes sem perder nenhuma data do calendário.",
    image: "/images/landing/wedding-editorial.jpg",
    alt: "Casal de noivos sorrindo ao ar livre na luz natural",
    offsetClass: "lg:mt-0",
    parallax: -18,
  },
  {
    title: "Gestantes e Família",
    caption:
      "Galerias simples para as mães escolherem as fotos no sofá e adicionarem memórias extras sem burocracia.",
    image: "/images/landing/maternity-family.jpg",
    alt: "Retrato de gestante em luz natural no estúdio",
    offsetClass: "lg:mt-14",
    parallax: 18,
  },
  {
    title: "Retratos e Marcas",
    caption:
      "Propostas diretas, agendamento rápido e entrega ágil para clientes que precisam das fotos para ontem.",
    image: "/images/landing/portrait-studio.jpg",
    alt: "Retrato editorial de posicionamento em estúdio",
    offsetClass: "lg:mt-0",
    parallax: -18,
  },
  {
    title: "Eventos e Formaturas",
    caption:
      "Organize múltiplos álbuns por turma ou evento com acesso organizado e acompanhamento do financeiro.",
    image: "/images/landing/events-graduation.jpg",
    alt: "Celebração noturna com brinde sob luzes",
    offsetClass: "lg:mt-14",
    parallax: 18,
  },
] as const;

const ROUTINE_COMPARE: Record<
  RoutineView,
  {
    heading: string;
    summary: string;
    items: Array<{ title: string; detail: string }>;
  }
> = {
  before: {
    heading: "Quando tudo fica espalhado",
    summary:
      "Quatro ferramentas diferentes que não conversam entre si e consomem horas toda semana.",
    items: [
      {
        title: "Orçamento em PDF estático",
        detail:
          "Você manda um arquivo pelo WhatsApp, o cliente pede ajuste e você refaz tudo de novo.",
      },
      {
        title: "Contrato copiado no Word",
        detail:
          "Troca nome, CPF e data na mão correndo risco de deixar dados do cliente anterior.",
      },
      {
        title: "Seleção por print no WhatsApp",
        detail:
          "O cliente manda 30 prints fora de ordem e você perde uma hora procurando cada arquivo.",
      },
      {
        title: "Caixa anotado em planilha",
        detail:
          "Fica difícil saber quanto entrou de sinal, o que vence na semana e quanto sobrou líquido.",
      },
    ],
  },
  after: {
    heading: "Tudo no ritmo do seu estúdio",
    summary:
      "Um painel limpo que acompanha cada cliente desde a primeira mensagem até a entrega final.",
    items: [
      {
        title: "Proposta interativa por link",
        detail:
          "O cliente compara seus pacotes no celular, marca os opcionais e aprova com um clique.",
      },
      {
        title: "Contrato preenchido na hora",
        detail:
          "Os dados do cliente entram sozinhos no seu modelo e ficam salvos na ficha do trabalho.",
      },
      {
        title: "Galeria de seleção limpa",
        detail:
          "O cliente marca as fotos favoritas com um coração, vê quantas faltam e já escolhe as extras.",
      },
      {
        title: "Financeiro sempre em dia",
        detail:
          "Entradas, parcelas, fotos extras e custos do ensaio aparecem claros no painel do mês.",
      },
    ],
  },
};

const PLANS = [
  {
    name: "Start",
    price: "R$ 29,90",
    tagline: "Para fotógrafos independentes organizando os primeiros ensaios.",
    storage: "30 GB para galerias",
    featured: false,
    items: [
      "Propostas interativas e contratos ilimitados",
      "Agenda de ensaios e cadastro de clientes",
      "Galerias de seleção com venda de fotos extras",
      "Painel financeiro mensal do estúdio",
    ],
  },
  {
    name: "Pro",
    price: "R$ 49,90",
    tagline: "Para estúdios com agenda cheia que entregam galerias toda semana.",
    storage: "120 GB para galerias",
    featured: true,
    badge: "Mais escolhido",
    items: [
      "Tudo do plano Start com 4x mais espaço",
      "Faixas de desconto para incentivar fotos extras",
      "Lembretes automáticos de ensaio e seleção",
      "Controle de despesas e lucro real por evento",
    ],
  },
  {
    name: "Studio",
    price: "R$ 89,90",
    tagline: "Para quem fotografa casamentos, eventos grandes e alto volume.",
    storage: "350 GB para galerias",
    featured: false,
    items: [
      "Espaço amplo para entregas de grande porte",
      "Histórico estendido de galerias em alta resolução",
      "Gestão completa de vários eventos simultâneos",
      "Expansão simples conforme o estúdio cresce",
    ],
  },
] as const;

const FAQ_ITEMS = [
  {
    q: "Preciso instalar algum programa no computador?",
    a: "Não. O Rev funciona direto no navegador, tanto no computador quanto no celular. Seu cliente também acessa propostas e galerias por um link simples, sem baixar aplicativo.",
  },
  {
    q: "Posso usar meus próprios pacotes e meu modelo de contrato?",
    a: "Sim. Você cadastra os pacotes do seu jeito, coloca seus valores, seus opcionais e o texto do seu contrato. Depois disso o sistema reaproveita tudo nos próximos atendimentos.",
  },
  {
    q: "Como o cliente escolhe as fotos na galeria?",
    a: "Você sobe as fotos do ensaio e envia o link da galeria. O cliente abre no celular, marca as favoritas com um coração e vê na hora quantas fotos ainda cabem no pacote ou quantas extras escolheu.",
  },
  {
    q: "Consigo acompanhar parcelas e custos de cada ensaio?",
    a: "Sim. O painel financeiro mostra o que já entrou, o que está previsto para receber nos próximos dias e permite lançar custos como assistente, maquiagem ou álbum para ver seu lucro real.",
  },
  {
    q: "Posso trocar de plano quando meu estúdio crescer?",
    a: "Pode mudar a qualquer momento dentro das configurações da sua conta, mantendo todas as suas galerias, clientes e contratos intactos.",
  },
] as const;

function SlidingArrow() {
  return (
    <span className="rl-arrow-slot" aria-hidden="true">
      <span className="rl-arrow-a">
        <ArrowRight className="h-4 w-4" />
      </span>
      <span className="rl-arrow-b">
        <ArrowRight className="h-4 w-4" />
      </span>
    </span>
  );
}

export function StudioEntry() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroFrameRef = useRef<HTMLDivElement | null>(null);
  const heroLeftFloatRef = useRef<HTMLDivElement | null>(null);
  const heroRightFloatRef = useRef<HTMLDivElement | null>(null);
  const manifestoRef = useRef<HTMLElement | null>(null);
  const chaptersWrapRef = useRef<HTMLDivElement | null>(null);
  const nichesRef = useRef<HTMLElement | null>(null);

  const [activeChapter, setActiveChapter] =
    useState<PlatformChapterId>("dashboard");
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([
    "DSC_0412",
    "DSC_0438",
    "DSC_0461",
  ]);
  const [routineView, setRoutineView] = useState<RoutineView>("after");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const includedCount = 3;
  const extraPriceEach = 25;
  const extraCount = Math.max(0, selectedPhotos.length - includedCount);
  const extraTotal = extraCount * extraPriceEach;

  function toggleSimulatorPhoto(id: string) {
    setSelectedPhotos((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const root = rootRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();

    // 1. Interatividade #1 (Hero 3D Perspective + Parallax de planos fotográficos)
    mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
      if (heroFrameRef.current) {
        gsap.fromTo(
          heroFrameRef.current,
          { rotateX: 8, scale: 0.94, y: 18 },
          {
            rotateX: 0,
            scale: 1,
            y: 0,
            ease: "none",
            scrollTrigger: {
              trigger: heroFrameRef.current,
              start: "top 92%",
              end: "top 24%",
              scrub: 0.6,
            },
          }
        );
      }

      if (heroLeftFloatRef.current) {
        gsap.to(heroLeftFloatRef.current, {
          y: -44,
          ease: "none",
          scrollTrigger: {
            trigger: heroFrameRef.current,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.7,
          },
        });
      }

      if (heroRightFloatRef.current) {
        gsap.to(heroRightFloatRef.current, {
          y: 44,
          ease: "none",
          scrollTrigger: {
            trigger: heroFrameRef.current,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.7,
          },
        });
      }

      // 5. Interatividade #5 (Parallax vertical oposto nas colunas de especialidades)
      if (nichesRef.current) {
        const cards =
          nichesRef.current.querySelectorAll<HTMLElement>("[data-niche-parallax]");
        cards.forEach((card) => {
          const shift = Number(card.dataset.nicheParallax ?? 0);
          if (!shift) return;
          gsap.fromTo(
            card,
            { y: -shift },
            {
              y: shift,
              ease: "none",
              scrollTrigger: {
                trigger: nichesRef.current,
                start: "top bottom",
                end: "bottom top",
                scrub: 0.6,
              },
            }
          );
        });
      }
    });

    // 2. Interatividade #2 (Manifesto palavra por palavra ligado ao scroll)
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      if (manifestoRef.current) {
        const words =
          manifestoRef.current.querySelectorAll<HTMLElement>(".rl-manifesto-word");
        gsap.fromTo(
          words,
          { opacity: 0.22 },
          {
            opacity: 1,
            stagger: 0.04,
            ease: "none",
            scrollTrigger: {
              trigger: manifestoRef.current,
              start: "top 80%",
              end: "bottom 55%",
              scrub: 0.4,
            },
          }
        );
      }

      // 3. Interatividade #3 (Sticky Tour: troca automática da tela real conforme o scroll)
      if (chaptersWrapRef.current) {
        const blocks =
          chaptersWrapRef.current.querySelectorAll<HTMLElement>("[data-chapter-id]");
        blocks.forEach((block) => {
          const id = block.dataset.chapterId as PlatformChapterId | undefined;
          if (!id) return;
          ScrollTrigger.create({
            trigger: block,
            start: "top 55%",
            end: "bottom 45%",
            onEnter: () => setActiveChapter(id),
            onEnterBack: () => setActiveChapter(id),
          });
        });
      }
    });

    return () => {
      mm.revert();
    };
  }, []);

  const currentChapter =
    PLATFORM_CHAPTERS.find((c) => c.id === activeChapter) ??
    PLATFORM_CHAPTERS[0]!;
  const currentRoutine = ROUTINE_COMPARE[routineView];

  return (
    <div ref={rootRef} data-rev-landing className="min-h-screen">
      {/* =====================================================================
          HEADER MONOCROMÁTICO LIMPO
      ===================================================================== */}
      <header className="sticky top-0 z-50 h-[72px] border-b border-[#E4E4E7] bg-white/92 backdrop-blur-md">
        <div className="rl-container flex h-full items-center justify-between gap-4">
          <div className="flex items-center gap-8">
            <Link
              href="/"
              aria-label="Rev — Página inicial"
              className="inline-flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#09090B]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/rev-logo.svg"
                alt="Rev"
                width={326}
                height={156}
                className="block h-7 w-auto select-none"
              />
            </Link>

            <nav
              aria-label="Navegação principal"
              className="hidden lg:flex items-center gap-7"
            >
              <a
                href="#plataforma"
                className="text-sm font-medium text-[#52525B] hover:text-[#09090B] transition-colors"
              >
                A plataforma
              </a>
              <a
                href="#galeria-viva"
                className="text-sm font-medium text-[#52525B] hover:text-[#09090B] transition-colors"
              >
                Galeria viva
              </a>
              <a
                href="#estilos"
                className="text-sm font-medium text-[#52525B] hover:text-[#09090B] transition-colors"
              >
                Para quem é
              </a>
              <a
                href="#planos"
                className="text-sm font-medium text-[#52525B] hover:text-[#09090B] transition-colors"
              >
                Planos
              </a>
              <a
                href="#duvidas"
                className="text-sm font-medium text-[#52525B] hover:text-[#09090B] transition-colors"
              >
                Dúvidas
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-white px-4 text-sm font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap"
            >
              Entrar
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <Link
              href="/cadastro"
              className="inline-flex h-10 items-center justify-center rounded-full bg-[#09090B] px-5 text-sm font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
            >
              Criar conta
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Fechar menu" : "Abrir menu"}
              className="inline-flex lg:hidden h-10 w-10 items-center justify-center rounded-full border border-[#E4E4E7] bg-white text-[#09090B] cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-[#E4E4E7] bg-white px-5 py-5 shadow-lg">
            <nav
              aria-label="Menu móvel"
              className="flex flex-col divide-y divide-[#E4E4E7]"
            >
              {[
                { label: "A plataforma", href: "#plataforma" },
                { label: "Galeria viva", href: "#galeria-viva" },
                { label: "Para quem é", href: "#estilos" },
                { label: "Planos", href: "#planos" },
                { label: "Dúvidas", href: "#duvidas" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-3 text-base font-medium text-[#09090B]"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="mt-4 sm:hidden">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="rl-btn-outline w-full"
              >
                Entrar no estúdio
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* ===================================================================
            SEÇÃO 1 — HERO EDITORIAL DIMENSIONAL COM PRINT REAL DO PAINEL
            (Interatividade #1: Perspectiva 3D + planos fotográficos em parallax)
        =================================================================== */}
        <section className="pt-14 pb-16 sm:pt-20 sm:pb-24 lg:pt-24 bg-white">
          <div className="rl-container">
            <div className="mx-auto max-w-[920px] text-center space-y-6">
              <p className="inline-flex items-center gap-2 rounded-full border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-1.5 text-sm font-medium text-[#52525B]">
                <Camera className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
                Gestão e galerias feitas para estúdios de fotografia
              </p>

              <h1 className="rl-h1">
                Seu estúdio organizado, do primeiro{" "}
                <span className="rl-serif-italic">orçamento</span> à entrega das
                fotos.
              </h1>

              <p className="mx-auto max-w-[660px] text-lg sm:text-xl leading-relaxed text-[#52525B]">
                Reúna agenda, propostas interativas, contratos, seleção de fotos e
                financeiro em um espaço calmo e bonito para você e para o seu
                cliente.
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-3.5">
                <Link href="/cadastro" className="rl-btn-primary">
                  <span>Começar no meu estúdio</span>
                  <SlidingArrow />
                </Link>
                <a href="#plataforma" className="rl-btn-outline">
                  <span>Ver a plataforma por dentro</span>
                </a>
              </div>
            </div>

            {/* Palco Dimensional com o Print Real do Dashboard + Fotos Flutuantes */}
            <div className="rl-hero-stage relative mt-12 sm:mt-16">
              {/* Plano fotográfico flutuante esquerdo (somente telas largas 2xl) */}
              <div
                ref={heroLeftFloatRef}
                aria-hidden="true"
                className="hidden 2xl:block absolute -left-14 top-16 z-20 w-40 overflow-hidden rounded-2xl border-4 border-white bg-white shadow-[0_24px_48px_rgba(9,9,11,0.18)]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/landing/wedding-editorial.jpg"
                  alt=""
                  width={360}
                  height={440}
                  className="aspect-[4/5] w-full object-cover"
                />
                <div className="px-3 py-2 text-sm font-medium text-[#09090B]">
                  Casamento · 118 fotos
                </div>
              </div>

              {/* Plano fotográfico flutuante direito (somente telas largas 2xl) */}
              <div
                ref={heroRightFloatRef}
                aria-hidden="true"
                className="hidden 2xl:block absolute -right-14 bottom-10 z-20 w-40 overflow-hidden rounded-2xl border-4 border-white bg-white shadow-[0_24px_48px_rgba(9,9,11,0.18)]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/landing/maternity-family.jpg"
                  alt=""
                  width={360}
                  height={440}
                  className="aspect-[4/5] w-full object-cover"
                />
                <div className="px-3 py-2 text-sm font-medium text-[#09090B]">
                  Gestante · +9 extras
                </div>
              </div>

              {/* Janela do Sistema Real */}
              <div
                ref={heroFrameRef}
                className="rl-browser-frame mx-auto max-w-[1100px] overflow-hidden rounded-[22px] border border-[#E4E4E7] bg-[#FAFAFA]"
              >
                <div className="flex items-center justify-between border-b border-[#E4E4E7] bg-white px-4 py-3">
                  <div className="flex items-center gap-2" aria-hidden="true">
                    <span className="h-3 w-3 rounded-full bg-[#E4E4E7]" />
                    <span className="h-3 w-3 rounded-full bg-[#E4E4E7]" />
                    <span className="h-3 w-3 rounded-full bg-[#E4E4E7]" />
                  </div>
                  <span className="rounded-full bg-[#F4F4F5] px-4 py-1 text-sm text-[#52525B]">
                    Painel do Estúdio · Visão Geral
                  </span>
                  <span className="hidden sm:inline text-sm font-medium text-[#09090B]">
                    Rev
                  </span>
                </div>

                <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#F4F4F5]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/platform/screen-dashboard.png"
                    alt="Visão Geral real do painel do estúdio na plataforma Rev"
                    width={1360}
                    height={840}
                    className="h-full w-full object-cover object-top"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            FAIXA CONTÍNUA DE ROTINAS DO ESTÚDIO (MARQUEE MONOCROMÁTICO)
        =================================================================== */}
        <section
          aria-label="Módulos do estúdio"
          className="border-y border-[#E4E4E7] bg-[#FAFAFA] py-6"
        >
          <div className="rl-container">
            <div className="rl-marquee-mask">
              <div className="rl-marquee-track">
                {[0, 1].map((copy) => (
                  <div
                    key={copy}
                    aria-hidden={copy === 1 ? "true" : undefined}
                    className="flex items-center gap-8 pr-8"
                  >
                    {STUDIO_PILLARS_MARQUEE.map((item) => {
                      const Icon = item.icon;
                      return (
                        <span
                          key={`${copy}-${item.label}`}
                          className="inline-flex items-center gap-2.5 text-base font-medium text-[#18181B] whitespace-nowrap"
                        >
                          <Icon
                            className="h-4 w-4 text-[#71717A]"
                            aria-hidden="true"
                          />
                          {item.label}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 2 — MANIFESTO PALAVRA POR PALAVRA AO SCROLL
            (Interatividade #2: Revelação tipográfica progressiva no scroll)
        =================================================================== */}
        <section
          ref={manifestoRef}
          className="bg-[#FAFAFA] py-20 sm:py-28 lg:py-32"
        >
          <div className="rl-container">
            <p className="mx-auto max-w-[960px] text-center text-3xl sm:text-4xl lg:text-[46px] font-medium leading-[1.2] tracking-[-0.024em]">
              {MANIFESTO_WORDS.map((word, idx) => (
                <span
                  key={`${word}-${idx}`}
                  className="rl-manifesto-word inline-block mr-[0.28em]"
                >
                  {word}
                </span>
              ))}
            </p>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 3 — TOUR INTERATIVO COM AS TELAS REAIS DA PLATAFORMA
            (Interatividade #3: Sticky Screen Switcher por scroll e clique)
        =================================================================== */}
        <section
          id="plataforma"
          className="border-t border-[#E4E4E7] bg-white py-20 sm:py-28"
        >
          <div className="rl-container space-y-14">
            <div className="max-w-[700px] space-y-4">
              <p className="text-sm font-medium uppercase tracking-widest text-[#71717A]">
                A plataforma por dentro
              </p>
              <h2 className="rl-h2">
                Cada parte da sua rotina, com a tela certa na{" "}
                <span className="rl-serif-italic">hora certa</span>.
              </h2>
              <p className="text-lg text-[#52525B] leading-relaxed">
                Role pelos passos abaixo ou clique em qualquer módulo para ver
                como o painel funciona no dia a dia de um estúdio real.
              </p>
            </div>

            {/* Navegação rápida em pílulas (útil no mobile e desktop) */}
            <div
              role="tablist"
              aria-label="Telas da plataforma"
              className="flex flex-wrap gap-2"
            >
              {PLATFORM_CHAPTERS.map((chapter) => {
                const active = chapter.id === activeChapter;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveChapter(chapter.id)}
                    className={`min-h-11 rounded-full px-5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-[#09090B] text-white"
                        : "border border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]"
                    }`}
                  >
                    {chapter.step} · {chapter.title}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 items-start">
              {/* Coluna Esquerda: Capítulos que ativam a tela fixa ao rolar */}
              <div ref={chaptersWrapRef} className="lg:col-span-5 space-y-5">
                {PLATFORM_CHAPTERS.map((chapter) => {
                  const active = chapter.id === activeChapter;
                  return (
                    <button
                      key={chapter.id}
                      type="button"
                      data-chapter-id={chapter.id}
                      onClick={() => setActiveChapter(chapter.id)}
                      className={`w-full text-left rounded-[22px] border p-6 sm:p-7 transition-all duration-300 cursor-pointer ${
                        active
                          ? "border-[#09090B] bg-[#FAFAFA] shadow-[0_14px_34px_-16px_rgba(9,9,11,0.16)]"
                          : "border-[#E4E4E7] bg-white hover:border-[#A1A1AA]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold ${
                            active
                              ? "bg-[#09090B] text-white"
                              : "bg-[#F4F4F5] text-[#52525B]"
                          }`}
                        >
                          {chapter.step}
                        </span>
                        <span className="text-sm font-medium text-[#71717A]">
                          {active ? "Em exibição" : "Ver tela"}
                        </span>
                      </div>

                      <h3 className="mt-4 text-xl sm:text-2xl font-medium text-[#09090B]">
                        {chapter.title}
                      </h3>
                      <p className="mt-2 text-base text-[#52525B] leading-relaxed">
                        {chapter.description}
                      </p>

                      <ul className="mt-4 space-y-2 border-t border-[#E4E4E7] pt-4">
                        {chapter.points.map((pt) => (
                          <li
                            key={pt}
                            className="flex items-start gap-2 text-sm text-[#18181B]"
                          >
                            <Check
                              className="mt-0.5 h-4 w-4 shrink-0 text-[#09090B]"
                              aria-hidden="true"
                            />
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>

              {/* Coluna Direita Fixa: Print Real em Crossfade */}
              <div className="lg:col-span-7 lg:sticky lg:top-24">
                <div className="overflow-hidden rounded-[24px] border border-[#E4E4E7] bg-[#F4F4F5] shadow-[0_24px_60px_-20px_rgba(9,9,11,0.18)]">
                  <div className="flex items-center justify-between border-b border-[#E4E4E7] bg-white px-5 py-3.5">
                    <div className="flex items-center gap-2" aria-hidden="true">
                      <span className="h-3 w-3 rounded-full bg-[#E4E4E7]" />
                      <span className="h-3 w-3 rounded-full bg-[#E4E4E7]" />
                      <span className="h-3 w-3 rounded-full bg-[#E4E4E7]" />
                    </div>
                    <span className="text-sm font-medium text-[#52525B]">
                      {currentChapter.title}
                    </span>
                    <span className="text-sm font-semibold text-[#09090B]">
                      {currentChapter.step} / 04
                    </span>
                  </div>

                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#FAFAFA]">
                    {PLATFORM_CHAPTERS.map((chapter) => {
                      const isCurrent = chapter.id === activeChapter;
                      return (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={chapter.id}
                          src={chapter.screen}
                          alt={chapter.screenAlt}
                          width={1360}
                          height={840}
                          className={`absolute inset-0 h-full w-full object-cover object-top transition-all duration-500 ${
                            isCurrent
                              ? "opacity-100 scale-100"
                              : "opacity-0 scale-[1.02] pointer-events-none"
                          }`}
                        />
                      );
                    })}
                  </div>

                  <div className="border-t border-[#E4E4E7] bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-medium text-[#18181B]">
                      {currentChapter.subtitle}
                    </p>
                    <Link
                      href="/cadastro"
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#09090B] hover:underline"
                    >
                      Testar esta tela
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 4 — GALERIA VIVA (DARKROOM #09090B)
            (Interatividade #4: Simulador real clicável de seleção de fotos)
        =================================================================== */}
        <section
          id="galeria-viva"
          className="bg-[#09090B] py-20 sm:py-28 text-white"
        >
          <div className="rl-container space-y-12">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-[680px] space-y-4">
                <p className="text-sm font-medium uppercase tracking-widest text-[#A1A1AA]">
                  Experiência do seu cliente
                </p>
                <h2 className="rl-h2 text-white">
                  Clique nas fotos abaixo e sinta como seu cliente{" "}
                  <span className="rl-serif-italic">escolhe o ensaio</span>.
                </h2>
                <p className="text-lg text-[#A1A1AA] leading-relaxed">
                  Experimente marcar mais de 3 fotos para ver a contagem de fotos
                  extras reagir na hora, exatamente como acontece na galeria do
                  Rev.
                </p>
              </div>

              <div className="rounded-2xl border border-[#27272D] bg-[#141417] px-5 py-3.5 text-sm text-[#D4D4D8]">
                Pacote de exemplo: <strong className="text-white">3 fotos inclusas</strong> · Foto extra: <strong className="text-white">R$ 25</strong>
              </div>
            </div>

            {/* Grade clicável de fotos */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {SIMULATOR_PHOTOS.map((photo) => {
                const isSelected = selectedPhotos.includes(photo.id);
                return (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => toggleSimulatorPhoto(photo.id)}
                    aria-pressed={isSelected}
                    className={`group relative overflow-hidden rounded-[20px] border text-left transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "border-white ring-2 ring-white/80"
                        : "border-[#27272D] hover:border-[#71717A]"
                    }`}
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#141417]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.image}
                        alt={photo.alt}
                        width={800}
                        height={600}
                        className={`h-full w-full object-cover transition-transform duration-500 ${
                          isSelected
                            ? "scale-[1.03]"
                            : "group-hover:scale-[1.04]"
                        }`}
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25"
                      />

                      <span
                        className={`absolute top-3.5 right-3.5 inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                          isSelected
                            ? "bg-white text-[#09090B]"
                            : "bg-black/55 text-white border border-white/25"
                        }`}
                      >
                        <Heart
                          className={`h-5 w-5 ${isSelected ? "fill-current" : ""}`}
                          aria-hidden="true"
                        />
                      </span>

                      <div className="absolute inset-x-4 bottom-3.5 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-white">
                          {photo.title}
                        </span>
                        <span className="rounded-full bg-black/65 px-2.5 py-0.5 text-sm text-[#D4D4D8]">
                          {isSelected ? "Selecionada" : "Escolher"}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Barra de seleção ao vivo (idêntica à galeria real do sistema) */}
            <div className="rounded-[22px] border border-[#27272D] bg-[#141417] p-5 sm:p-6 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-base sm:text-lg font-medium text-white">
                  {selectedPhotos.length} de {includedCount} fotos do pacote
                  selecionadas
                </p>
                <p className="text-sm sm:text-base text-[#A1A1AA]">
                  {extraCount > 0
                    ? `Você incluiu ${extraCount} ${
                        extraCount === 1 ? "foto extra" : "fotos extras"
                      } (adicional de R$ ${extraTotal},00).`
                    : "Toque em mais fotos acima para ver o cálculo de fotos extras aparecer automaticamente."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPhotos(["DSC_0412", "DSC_0438", "DSC_0461"])}
                  className="inline-flex min-h-11 items-center rounded-full border border-[#3F3F46] px-4 py-2 text-sm font-medium text-[#D4D4D8] hover:border-white hover:text-white transition-colors cursor-pointer"
                >
                  Reiniciar exemplo
                </button>
                <Link href="/cadastro" className="rl-btn-light">
                  <span>Criar minha primeira galeria</span>
                  <SlidingArrow />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 5 — ESTILOS DE FOTOGRAFIA COM PARALLAX OPOSTO
            (Interatividade #5: Colunas com movimento vertical em velocidades opostas)
        =================================================================== */}
        <section id="estilos" ref={nichesRef} className="bg-white py-20 sm:py-28">
          <div className="rl-container space-y-14">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-[660px] space-y-4">
                <p className="text-sm font-medium uppercase tracking-widest text-[#71717A]">
                  Para cada jeito de fotografar
                </p>
                <h2 className="rl-h2">
                  Feito para acompanhar o ritmo do{" "}
                  <span className="rl-serif-italic">seu trabalho</span>.
                </h2>
              </div>
              <p className="max-w-[420px] text-base text-[#52525B] leading-relaxed">
                Seja um ensaio intimista de uma hora ou um casamento de dia
                inteiro, a organização continua leve e previsível.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 items-start">
              {NICHES.map((item) => (
                <Link
                  key={item.title}
                  href="/cadastro"
                  data-niche-parallax={item.parallax}
                  className={`rl-niche-card group flex flex-col gap-4 rounded-[20px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#09090B] ${item.offsetClass}`}
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden rounded-[20px] bg-[#F4F4F5]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.image}
                      alt={item.alt}
                      width={800}
                      height={1000}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute bottom-3.5 right-3.5">
                      <span className="rl-niche-pill">
                        <span className="rl-niche-pill-text">Usar no estúdio</span>
                        <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xl font-medium text-[#09090B]">
                      {item.title}
                    </h3>
                    <p className="text-sm sm:text-base text-[#52525B] leading-relaxed">
                      {item.caption}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 6 — COMPARADOR INTERATIVO DA ROTINA DO ESTÚDIO
            (Interatividade #6: Alternador tátil "Antes vs. Com o Rev")
        =================================================================== */}
        <section className="border-t border-[#E4E4E7] bg-[#F4F4F5] py-20 sm:py-28">
          <div className="rl-container space-y-12">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-[660px] space-y-4">
                <p className="text-sm font-medium uppercase tracking-widest text-[#71717A]">
                  Menos abas abertas
                </p>
                <h2 className="rl-h2">
                  Veja o que sai da sua mesa quando o estúdio entra no{" "}
                  <span className="rl-serif-italic">mesmo lugar</span>.
                </h2>
              </div>

              <div
                role="tablist"
                aria-label="Comparar rotina do estúdio"
                className="inline-flex rounded-full border border-[#D4D4D8] bg-white p-1.5 self-start"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={routineView === "before"}
                  onClick={() => setRoutineView("before")}
                  className={`min-h-10 rounded-full px-5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                    routineView === "before"
                      ? "bg-[#09090B] text-white"
                      : "text-[#52525B] hover:text-[#09090B]"
                  }`}
                >
                  Sem sistema
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={routineView === "after"}
                  onClick={() => setRoutineView("after")}
                  className={`min-h-10 rounded-full px-5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                    routineView === "after"
                      ? "bg-[#09090B] text-white"
                      : "text-[#52525B] hover:text-[#09090B]"
                  }`}
                >
                  Com o Rev
                </button>
              </div>
            </div>

            <div
              className={`rounded-[26px] border p-6 sm:p-10 transition-colors duration-300 ${
                routineView === "after"
                  ? "border-[#09090B] bg-[#09090B] text-white"
                  : "border-[#E4E4E7] bg-white text-[#09090B]"
              }`}
            >
              <div className="flex flex-col gap-2 pb-8 border-b border-current/15 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h3 className="rl-h3">{currentRoutine.heading}</h3>
                  <p
                    className={`mt-2 text-base ${
                      routineView === "after"
                        ? "text-[#A1A1AA]"
                        : "text-[#52525B]"
                    }`}
                  >
                    {currentRoutine.summary}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium self-start sm:self-auto ${
                    routineView === "after"
                      ? "bg-white text-[#09090B]"
                      : "bg-[#F4F4F5] text-[#52525B]"
                  }`}
                >
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                  {routineView === "after"
                    ? "1 único painel"
                    : "4 ferramentas soltas"}
                </span>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {currentRoutine.items.map((item, idx) => (
                  <div
                    key={item.title}
                    className={`rounded-[20px] border p-6 space-y-3 ${
                      routineView === "after"
                        ? "border-[#27272D] bg-[#141417]"
                        : "border-[#E4E4E7] bg-[#FAFAFA]"
                    }`}
                  >
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold ${
                        routineView === "after"
                          ? "bg-white text-[#09090B]"
                          : "bg-[#E4E4E7] text-[#18181B]"
                      }`}
                    >
                      0{idx + 1}
                    </span>
                    <h4 className="text-lg font-medium">{item.title}</h4>
                    <p
                      className={`text-sm sm:text-base leading-relaxed ${
                        routineView === "after"
                          ? "text-[#A1A1AA]"
                          : "text-[#52525B]"
                      }`}
                    >
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 7 — PLANOS SIMPLES EM PRETO E BRANCO
        =================================================================== */}
        <section id="planos" className="bg-white py-20 sm:py-28">
          <div className="rl-container space-y-12">
            <div className="mx-auto max-w-[640px] text-center space-y-4">
              <p className="text-sm font-medium uppercase tracking-widest text-[#71717A]">
                Planos transparentes
              </p>
              <h2 className="rl-h2">
                Escolha o tamanho ideal para o momento do seu estúdio.
              </h2>
              <p className="text-lg text-[#52525B]">
                Todos os planos incluem agenda, propostas, contratos, galerias e
                financeiro. Você escolhe apenas o espaço para suas fotos.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 items-stretch">
              {PLANS.map((plan) => (
                <div
                  key={plan.name}
                  className={`rounded-[24px] border p-7 sm:p-8 flex flex-col justify-between gap-8 ${
                    plan.featured
                      ? "border-[#09090B] bg-[#09090B] text-white shadow-[0_24px_60px_-20px_rgba(9,9,11,0.3)]"
                      : "border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B]"
                  }`}
                >
                  <div className="space-y-6">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-2xl font-medium">{plan.name}</h3>
                      {"badge" in plan && plan.badge ? (
                        <span className="rounded-full bg-white px-3.5 py-1 text-sm font-medium text-[#09090B]">
                          {plan.badge}
                        </span>
                      ) : (
                        <span className="rounded-full border border-[#E4E4E7] bg-white px-3.5 py-1 text-sm font-medium text-[#52525B]">
                          {plan.storage}
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="text-4xl font-semibold tracking-tight">
                        {plan.price}
                      </span>
                      <span
                        className={`text-sm ${
                          plan.featured ? "text-[#A1A1AA]" : "text-[#52525B]"
                        }`}
                      >
                        {" "}
                        / mês
                      </span>
                      <p
                        className={`mt-2 text-sm font-medium ${
                          plan.featured ? "text-[#D4D4D8]" : "text-[#52525B]"
                        }`}
                      >
                        {plan.storage}
                      </p>
                    </div>

                    <p
                      className={`text-base leading-relaxed ${
                        plan.featured ? "text-[#A1A1AA]" : "text-[#52525B]"
                      }`}
                    >
                      {plan.tagline}
                    </p>

                    <ul
                      className={`space-y-3 border-t pt-6 ${
                        plan.featured ? "border-[#27272D]" : "border-[#E4E4E7]"
                      }`}
                    >
                      {plan.items.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 text-sm sm:text-base"
                        >
                          <Check
                            className={`mt-1 h-4 w-4 shrink-0 ${
                              plan.featured ? "text-white" : "text-[#09090B]"
                            }`}
                            aria-hidden="true"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href="/cadastro"
                    className={
                      plan.featured
                        ? "rl-btn-light w-full"
                        : "rl-btn-primary w-full"
                    }
                  >
                    <span>Começar no plano {plan.name}</span>
                    <SlidingArrow />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 8 — PERGUNTAS FREQUENTES (ACORDEÃO SUAVE)
        =================================================================== */}
        <section
          id="duvidas"
          className="border-t border-[#E4E4E7] bg-[#FAFAFA] py-20 sm:py-24"
        >
          <div className="rl-container grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-sm font-medium uppercase tracking-widest text-[#71717A]">
                Dúvidas comuns
              </p>
              <h2 className="rl-h2">Perguntas diretas, respostas simples.</h2>
              <p className="text-base sm:text-lg text-[#52525B] leading-relaxed">
                O essencial para você começar a usar no próximo ensaio sem
                complicação.
              </p>
            </div>

            <div className="lg:col-span-7 space-y-3">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-[20px] border border-[#E4E4E7] bg-white px-6 py-5"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 text-left cursor-pointer"
                    >
                      <span className="text-base sm:text-lg font-medium text-[#09090B]">
                        {item.q}
                      </span>
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-transform duration-300 ${
                          isOpen
                            ? "rotate-180 bg-[#09090B] text-white border-[#09090B]"
                            : "bg-[#F4F4F5] text-[#09090B] border-[#E4E4E7]"
                        }`}
                      >
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>

                    <div
                      data-open={isOpen ? "true" : "false"}
                      className="rl-accordion-grid"
                    >
                      <div className="rl-accordion-inner">
                        <p className="pt-4 text-base text-[#52525B] leading-relaxed">
                          {item.a}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 9 — CTA FINAL EDITORIAL SOBRE FOTOGRAFIA DE ESTÚDIO
        =================================================================== */}
        <section className="bg-white py-16 sm:py-24">
          <div className="rl-container">
            <div className="relative overflow-hidden rounded-[28px] bg-[#09090B] px-7 py-16 sm:px-14 sm:py-20 text-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/studio-auth.jpg"
                alt="Mesa de trabalho de um estúdio fotográfico"
                width={1600}
                height={1000}
                className="absolute inset-0 h-full w-full object-cover grayscale opacity-35"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-r from-[#09090B]/92 via-[#09090B]/75 to-[#09090B]/55"
              />

              <div className="relative z-10 max-w-[640px] space-y-6">
                <h2 className="rl-h2 text-white">
                  Deixe a parte chata com o sistema e volte para a{" "}
                  <span className="rl-serif-italic">câmera</span>.
                </h2>
                <p className="text-lg text-[#D4D4D8] leading-relaxed">
                  Crie sua conta em poucos minutos, cadastre seus pacotes e envie
                  sua próxima proposta ou galeria ainda hoje.
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3.5">
                  <Link href="/cadastro" className="rl-btn-light">
                    <span>Criar minha conta</span>
                    <SlidingArrow />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex min-h-[3.25rem] items-center gap-2 rounded-full border border-white/30 px-6 py-3 text-base font-medium text-white hover:bg-white/10 transition-colors"
                  >
                    <span>Já tenho conta</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* =====================================================================
          FOOTER MONOCROMÁTICO EDITORIAL
      ===================================================================== */}
      <footer className="border-t border-[#E4E4E7] bg-[#FAFAFA] pt-16 pb-12">
        <div className="rl-container space-y-14">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/rev-logo.svg"
                alt="Rev"
                width={326}
                height={156}
                className="block h-8 w-auto select-none"
              />
              <p className="rl-h3 text-[#09090B] max-w-[420px]">
                Gestão, propostas e galerias pensadas para quem vive de
                fotografia.
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-2 gap-8 sm:grid-cols-3">
              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#09090B] pb-2 border-b border-[#E4E4E7]">
                  Sistema
                </p>
                <ul className="space-y-2.5 text-sm text-[#52525B]">
                  <li>
                    <a href="#plataforma" className="hover:text-[#09090B]">
                      Visão geral
                    </a>
                  </li>
                  <li>
                    <a href="#plataforma" className="hover:text-[#09090B]">
                      Propostas e contratos
                    </a>
                  </li>
                  <li>
                    <a href="#galeria-viva" className="hover:text-[#09090B]">
                      Galeria de seleção
                    </a>
                  </li>
                  <li>
                    <a href="#planos" className="hover:text-[#09090B]">
                      Planos
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#09090B] pb-2 border-b border-[#E4E4E7]">
                  Fotografia
                </p>
                <ul className="space-y-2.5 text-sm text-[#52525B]">
                  <li>
                    <a href="#estilos" className="hover:text-[#09090B]">
                      Casamentos
                    </a>
                  </li>
                  <li>
                    <a href="#estilos" className="hover:text-[#09090B]">
                      Gestantes e Família
                    </a>
                  </li>
                  <li>
                    <a href="#estilos" className="hover:text-[#09090B]">
                      Retratos e Marcas
                    </a>
                  </li>
                  <li>
                    <a href="#estilos" className="hover:text-[#09090B]">
                      Eventos e Formaturas
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#09090B] pb-2 border-b border-[#E4E4E7]">
                  Acesso
                </p>
                <ul className="space-y-2.5 text-sm text-[#52525B]">
                  <li>
                    <Link href="/login" className="hover:text-[#09090B]">
                      Entrar no estúdio
                    </Link>
                  </li>
                  <li>
                    <Link href="/cadastro" className="hover:text-[#09090B]">
                      Criar conta
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/esqueci-minha-senha"
                      className="hover:text-[#09090B]"
                    >
                      Recuperar senha
                    </Link>
                  </li>
                  <li>
                    <a href="#duvidas" className="hover:text-[#09090B]">
                      Perguntas frequentes
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="border-t border-[#E4E4E7] pt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#52525B]">
              Sem rastreamento publicitário de terceiros. Seus dados e as fotos
              dos seus clientes ficam protegidos na sua conta.
            </p>
            <p className="text-xs text-[#52525B] whitespace-nowrap">
              © 2026 Rev. Todos os direitos reservados.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
