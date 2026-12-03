"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCheck2,
  FolderLock,
  HardDrive,
  Images,
  Lock,
  Menu,
  MessageSquare,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./trustly-landing.css";

type AudienceMode = "studios" | "clients";
type ShowcaseStage = "proposal" | "gallery" | "pix";
type PlanId = "START" | "PRO" | "STUDIO";

const MARQUEE_ITEMS = [
  { label: "Cloudflare R2 Privado", icon: HardDrive },
  { label: "Mercado Pago Pix", icon: QrCode },
  { label: "Contratos SHA-256", icon: FileCheck2 },
  { label: "WhatsApp Evolution", icon: MessageSquare },
  { label: "Filtro Lightroom", icon: Images },
  { label: "Modo Prova & Modo Pronto", icon: Camera },
  { label: "Segurança 2FA TOTP", icon: ShieldCheck },
  { label: "Isolamento Multi-Tenant", icon: FolderLock },
] as const;

const WORKFLOW_SLIDES = [
  {
    quote:
      "No Modo A, envio 600 provas leves com marca d'água automática. A cliente escolhe no celular, paga as fotos extras via Pix e eu copio a lista de códigos direto para o filtro do Lightroom.",
    author: "Fluxo Modo A · Seleção antes da edição",
    role: "Ideal para ensaios de gestante, família e retratos",
    metricBadge: "Zero retrabalho editando fotos não escolhidas",
  },
  {
    quote:
      "No Modo B, subo o ensaio já tratado. Assim que o webhook confirma o Pix das fotos extras, o sistema libera o download em alta resolução sozinho — inclusive de madrugada.",
    author: "Fluxo Modo B · Liberação imediata pós-Pix",
    role: "Ideal para coberturas rápidas, eventos e corporativo",
    metricBadge: "Entrega em segundos após confirmação do pagamento",
  },
  {
    quote:
      "Na proposta interativa, o cliente escolhe o pacote, adiciona álbum ou maquiagem, assina o contrato com validade jurídica SHA-256 e já paga o sinal para reservar a data na agenda.",
    author: "Orçamento -> Contrato -> Sinal em uma única tela",
    role: "Receba 100% no ato, valor fixo de entrada ou percentual",
    metricBadge: "Trilha completa com IP, carimbo UTC e PDF imutável",
  },
] as const;

const STATS_ITEMS = [
  {
    value: "0%",
    label: "Taxa de comissão cobrada pela plataforma nas suas vendas e contratos",
  },
  {
    value: "Até 350 GB",
    label: "Armazenamento ativo em Cloudflare R2 com provas WebP fora da cota",
  },
  {
    value: "2 Modos",
    label: "Operação flexível por galeria: seleção pré-edição ou download imediato",
  },
  {
    value: "SHA-256",
    label: "Assinatura eletrônica com hash criptográfico, IP e certificado em PDF",
  },
] as const;

const SPECIALTIES = [
  {
    title: "Casamentos & Elopements",
    description:
      "Contratos com sinal percentual, parcelas agendadas e galerias extensas em alta resolução no R2.",
    image: "/images/landing/wedding-editorial.jpg",
    alt: "Casal de noivos sorrindo ao ar livre na luz dourada do fim de tarde",
    href: "/cadastro",
  },
  {
    title: "Gestantes & Família",
    description:
      "Modo A com barra de seleção intuitiva e faixas progressivas que multiplicam a venda de fotos extras.",
    image: "/images/landing/maternity-family.jpg",
    alt: "Gestante em vestido de linho natural ao lado de janela iluminada no estúdio",
    href: "/cadastro",
  },
  {
    title: "Retratos & Posicionamento",
    description:
      "Propostas enxutas e Modo B com liberação instantânea das fotos finais assim que o Pix compensa.",
    image: "/images/landing/portrait-studio.jpg",
    alt: "Retrato editorial masculino em estúdio minimalista com iluminação suave",
    href: "/cadastro",
  },
  {
    title: "Eventos & Formaturas",
    description:
      "Álbuns protegidos por PIN individual, avisos automáticos no WhatsApp e controle de repasses.",
    image: "/images/landing/events-graduation.jpg",
    alt: "Brinde de celebração noturna sob luzes quentes em evento",
    href: "/cadastro",
  },
] as const;

const PLANS: Record<
  PlanId,
  {
    name: string;
    price: string;
    storage: string;
    retention: string;
    badge?: string;
    highlights: string[];
  }
> = {
  START: {
    name: "Start",
    price: "R$ 29,90",
    storage: "30 GB ativos no R2",
    retention: "180 dias em alta resolução + WebP permanente",
    highlights: [
      "0% de comissão em contratos e fotos extras",
      "Orçamentos interativos e contratos SHA-256 ilimitados",
      "Provas WebP do Modo A sem consumir sua cota R2",
    ],
  },
  PRO: {
    name: "Pro",
    price: "R$ 49,90",
    storage: "120 GB ativos no R2",
    retention: "365 dias em alta resolução + WebP permanente",
    badge: "Mais escolhido",
    highlights: [
      "Faixas progressivas de desconto para fotos extras",
      "Liberação automática de download pós-Pix em segundos",
      "Automações WhatsApp Evolution + e-mail transacional",
    ],
  },
  STUDIO: {
    name: "Studio",
    price: "R$ 89,90",
    storage: "350 GB ativos no R2",
    retention: "730 dias em alta resolução + WebP permanente",
    highlights: [
      "Volume elevado para casamentos e múltiplos eventos",
      "Controle financeiro de despesas líquidas por contrato",
      "Expansível sob demanda conforme o crescimento do estúdio",
    ],
  },
};

const FAQ_ITEMS = [
  {
    q: "A plataforma cobra alguma porcentagem sobre meus contratos ou fotos extras?",
    a: "Não. A comissão da plataforma é 0% em todos os planos. Os pagamentos via Pix ou cartão caem diretamente na sua conta conectada do Mercado Pago ou Asaas.",
  },
  {
    q: "Qual a diferença prática entre o Modo A e o Modo B nas galerias?",
    a: "No Modo A (Seleção primeiro), você sobe provas leves com marca d'água automática, o cliente escolhe e paga as extras, e você edita apenas as selecionadas usando a lista de códigos para o Lightroom. No Modo B (Prontas para download), você sobe as fotos já editadas em bucket privado e o sistema libera o download em alta resolução automaticamente após a seleção e o Pix.",
  },
  {
    q: "Como posso cobrar a entrada dos meus orçamentos e contratos?",
    a: "Em cada proposta você escolhe livremente entre 3 regras: cobrar 100% do valor no ato da assinatura, definir um valor fixo em reais de sinal (ex.: R$ 300) ou estipular um percentual de entrada (ex.: 30% agora e 70% antes do ensaio).",
  },
  {
    q: "As fotos originais sem marca d'água ficam protegidas contra acesso direto?",
    a: "Sim. Os arquivos originais em alta resolução ficam em um bucket privado no Cloudflare R2 sem URL pública. O sistema gera links temporários pré-assinados exclusivamente para fotos liberadas após quitação.",
  },
  {
    q: "O cliente final precisa criar conta e senha para aprovar orçamento ou escolher fotos?",
    a: "Não. Seu cliente acessa por link exclusivo do orçamento ou da galeria no celular, com proteção opcional por PIN ou validação de CPF, sem precisar instalar aplicativo nem decorar senhas.",
  },
] as const;

function SlidingArrow() {
  return (
    <span className="tl-arrow-slot" aria-hidden="true">
      <span className="tl-arrow-first">
        <ArrowRight className="h-4 w-4" />
      </span>
      <span className="tl-arrow-second">
        <ArrowRight className="h-4 w-4" />
      </span>
    </span>
  );
}

export function StudioEntry() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroMediaRef = useRef<HTMLDivElement | null>(null);

  const [audience, setAudience] = useState<AudienceMode>("studios");
  const [stage, setStage] = useState<ShowcaseStage>("gallery");
  const [activeSlide, setActiveSlide] = useState(0);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>("PRO");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const root = rootRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      if (heroMediaRef.current) {
        gsap.fromTo(
          heroMediaRef.current,
          { scale: 0.965 },
          {
            scale: 1,
            ease: "none",
            scrollTrigger: {
              trigger: heroMediaRef.current,
              start: "top 88%",
              end: "top 25%",
              scrub: 0.5,
            },
          }
        );
      }

      const revealBlocks = root.querySelectorAll<HTMLElement>("[data-tl-reveal]");
      revealBlocks.forEach((block) => {
        gsap.from(block, {
          y: 24,
          duration: 0.65,
          ease: "power2.out",
          immediateRender: false,
          scrollTrigger: {
            trigger: block,
            start: "top 88%",
            once: true,
          },
        });
      });
    });

    return () => {
      mm.revert();
    };
  }, []);

  function handleAudienceSwitch(next: AudienceMode) {
    setAudience(next);
    setStage(next === "clients" ? "pix" : "gallery");
  }

  const currentSlide = WORKFLOW_SLIDES[activeSlide] ?? WORKFLOW_SLIDES[0];
  const currentPlan = PLANS[selectedPlan];

  return (
    <div ref={rootRef} data-trustly-landing className="min-h-screen">
      {/* =====================================================================
          HEADER FIXO (Espelho fiel da Navbar Trustly BR)
      ===================================================================== */}
      <header className="sticky top-0 z-50 h-[72px] border-b border-[#E5E5E5] bg-white/95 backdrop-blur-md">
        <div className="tl-container flex h-full items-center justify-between gap-4">
          <div className="flex items-center gap-5">
            <Link
              href="/"
              aria-label="Rev — Página inicial"
              className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#070B0A] rounded-lg"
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

            {/* Dual Pill Switch idêntico a "Negócios | Pessoal" da Trustly */}
            <div
              role="group"
              aria-label="Alternar visão entre Estúdios e Clientes"
              className="hidden sm:inline-flex items-center rounded-full border border-[#E5E5E5] bg-white p-1"
            >
              <button
                type="button"
                onClick={() => handleAudienceSwitch("studios")}
                aria-pressed={audience === "studios"}
                className={`rounded-full px-3.5 py-1 text-sm font-medium transition-colors cursor-pointer ${
                  audience === "studios"
                    ? "bg-[#DBE5DB] text-[#070B0A]"
                    : "text-[#5A5A5A] hover:text-[#070B0A]"
                }`}
              >
                Estúdios
              </button>
              <button
                type="button"
                onClick={() => handleAudienceSwitch("clients")}
                aria-pressed={audience === "clients"}
                className={`rounded-full px-3.5 py-1 text-sm font-medium transition-colors cursor-pointer ${
                  audience === "clients"
                    ? "bg-[#DBE5DB] text-[#070B0A]"
                    : "text-[#5A5A5A] hover:text-[#070B0A]"
                }`}
              >
                Clientes
              </button>
            </div>

            <nav
              aria-label="Navegação principal"
              className="hidden xl:flex items-center gap-6 pl-3"
            >
              <a
                href="#valor"
                className="text-sm font-medium text-[#070B0A] hover:text-[#5A5A5A] transition-colors"
              >
                Produto
              </a>
              <a
                href="#especialidades"
                className="text-sm font-medium text-[#070B0A] hover:text-[#5A5A5A] transition-colors"
              >
                Especialidades
              </a>
              <a
                href="#fluxo"
                className="text-sm font-medium text-[#070B0A] hover:text-[#5A5A5A] transition-colors"
              >
                Fluxo Pix
              </a>
              <a
                href="#planos"
                className="text-sm font-medium text-[#070B0A] hover:text-[#5A5A5A] transition-colors"
              >
                Planos
              </a>
              <a
                href="#duvidas"
                className="text-sm font-medium text-[#070B0A] hover:text-[#5A5A5A] transition-colors"
              >
                Ajuda
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex h-10 items-center gap-2 rounded-full border border-[#E5E5E5] bg-white px-3.5 text-sm font-medium text-[#070B0A]">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-full bg-[#0EE06E]"
              />
              BR
            </span>

            <Link
              href="/login"
              className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-sm font-medium text-[#070B0A] hover:border-[#070B0A] transition-colors whitespace-nowrap"
            >
              Entrar
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <Link href="/cadastro" className="tl-btn-nav-cta">
              Começar agora
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Fechar menu" : "Abrir menu"}
              className="inline-flex xl:hidden h-10 w-10 items-center justify-center rounded-full border border-[#E5E5E5] bg-white text-[#070B0A] cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Drawer Mobile Limpo */}
        {mobileMenuOpen && (
          <div className="xl:hidden border-b border-[#E5E5E5] bg-white px-5 py-5 shadow-lg">
            <div className="flex items-center gap-2 pb-4 sm:hidden">
              <button
                type="button"
                onClick={() => handleAudienceSwitch("studios")}
                className={`flex-1 rounded-full py-2 text-sm font-medium ${
                  audience === "studios"
                    ? "bg-[#DBE5DB] text-[#070B0A]"
                    : "border border-[#E5E5E5] text-[#5A5A5A]"
                }`}
              >
                Para Estúdios
              </button>
              <button
                type="button"
                onClick={() => handleAudienceSwitch("clients")}
                className={`flex-1 rounded-full py-2 text-sm font-medium ${
                  audience === "clients"
                    ? "bg-[#DBE5DB] text-[#070B0A]"
                    : "border border-[#E5E5E5] text-[#5A5A5A]"
                }`}
              >
                Para Clientes
              </button>
            </div>
            <nav
              aria-label="Menu móvel"
              className="flex flex-col divide-y divide-[#E5E5E5]"
            >
              {[
                { label: "Produto", href: "#valor" },
                { label: "Especialidades", href: "#especialidades" },
                { label: "Fluxo Pix", href: "#fluxo" },
                { label: "Planos", href: "#planos" },
                { label: "Perguntas frequentes", href: "#duvidas" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-3 text-base font-medium text-[#070B0A]"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="mt-4 flex flex-col sm:hidden gap-2.5">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="tl-btn-outline w-full"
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
            SEÇÃO 1 — HERO CENTRALIZADO + SHOWCASE WIDESCREEN 16:9
        =================================================================== */}
        <section className="pt-14 pb-12 sm:pt-20 sm:pb-16 lg:pt-24">
          <div className="tl-container">
            <div className="mx-auto max-w-[900px] text-center space-y-6">
              <h1 className="tl-h1">
                {audience === "studios"
                  ? "Impulsione seu estúdio com gestão e galerias via Pix"
                  : "Aprove orçamentos, assine e escolha suas fotos sem atrito"}
              </h1>

              <p className="mx-auto max-w-[760px] text-lg sm:text-xl leading-relaxed text-[#5A5A5A]">
                {audience === "studios"
                  ? "Envie propostas interativas, colete assinaturas digitais SHA-256 e venda fotos extras com liberação automática no Cloudflare R2 — a 0% de comissão."
                  : "Uma experiência limpa no celular para escolher pacotes, assinar o contrato do ensaio, selecionar suas fotos favoritas e baixar tudo em alta resolução."}
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-3.5">
                <Link href="/cadastro" className="tl-btn-primary">
                  <span>
                    {audience === "studios"
                      ? "Criar meu estúdio"
                      : "Conhecer a plataforma"}
                  </span>
                  <SlidingArrow />
                </Link>
                <Link href="/login" className="tl-btn-outline">
                  <span>Acessar painel</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Container Widescreen Arredondado (Espelho do bloco Wistia 16:9 da Trustly) */}
            <div
              ref={heroMediaRef}
              className="mt-12 sm:mt-16 relative overflow-hidden rounded-[20px] sm:rounded-[24px] border border-[#E5E5E5] bg-[#070B0A] shadow-[0_24px_60px_rgba(7,11,10,0.12)]"
            >
              {/* Fotografia real de fundo com atmosfera escura */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/studio-auth.jpg"
                alt="Câmera fotográfica e mesa de edição de estúdio"
                width={1600}
                height={1000}
                className="absolute inset-0 h-full w-full object-cover opacity-35"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-[#070B0A]/65"
              />

              <div className="relative z-10 p-5 sm:p-8 lg:p-12">
                {/* Seletor superior de etapa interativa */}
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between pb-6 border-b border-white/15">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#0EE06E] text-[#070B0A]">
                      <Camera className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-white">
                        Jornada integrada em tempo real
                      </p>
                      <p className="text-sm text-[#CAC6C3]">
                        Clique nas etapas para inspecionar o fluxo do sistema
                      </p>
                    </div>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Etapas do sistema"
                    className="flex flex-wrap gap-2"
                  >
                    {(
                      [
                        {
                          id: "proposal",
                          label: "1. Proposta & Contrato",
                        },
                        {
                          id: "gallery",
                          label: "2. Seleção de Galeria",
                        },
                        {
                          id: "pix",
                          label: "3. Pix & Download R2",
                        },
                      ] as const
                    ).map((tab) => {
                      const active = stage === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setStage(tab.id)}
                          className={`min-h-10 rounded-full px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-[#0EE06E] text-[#070B0A]"
                              : "bg-white/10 text-white hover:bg-white/20"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Painel vivo da etapa selecionada */}
                <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
                  <div className="lg:col-span-7 rounded-[20px] bg-white p-5 sm:p-7 text-[#070B0A] flex flex-col justify-between gap-6">
                    {stage === "proposal" && (
                      <>
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DBE5DB] px-3 py-1 text-sm font-medium text-[#070B0A]">
                              <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                              Proposta #2048 · Ensaio Gestante Ouro
                            </span>
                            <span className="text-sm font-medium text-[#5A5A5A]">
                              Entrada configurada: 30% no ato
                            </span>
                          </div>
                          <h2 className="text-xl sm:text-2xl font-medium tracking-tight">
                            Pacote 20 fotos tratadas + Álbum Linho 25×25
                          </h2>
                          <p className="text-sm sm:text-base text-[#5A5A5A]">
                            O cliente marca adicionais opcionais, revisa o contrato
                            preenchido automaticamente e assina na mesma tela.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-2xl border border-[#E5E5E5] p-4">
                            <p className="text-sm text-[#5A5A5A]">Valor total aprovado</p>
                            <p className="mt-1 text-2xl font-semibold">R$ 1.850,00</p>
                            <p className="mt-1 text-sm text-[#09B858] font-medium">
                              Sinal Pix agora: R$ 555,00
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#F5F5F5] p-4">
                            <p className="text-sm text-[#5A5A5A]">Assinatura SHA-256</p>
                            <p className="mt-1 text-base font-semibold">
                              Certificado PDF gerado
                            </p>
                            <p className="mt-1 text-sm text-[#5A5A5A]">
                              IP + Data UTC + Reserva de agenda
                            </p>
                          </div>
                        </div>
                      </>
                    )}

                    {stage === "gallery" && (
                      <>
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DBE5DB] px-3 py-1 text-sm font-medium text-[#070B0A]">
                              <Images className="h-4 w-4" aria-hidden="true" />
                              Galeria protegida por PIN · 28 selecionadas
                            </span>
                            <span className="text-sm font-medium text-[#09B858]">
                              Faixa de desconto ativada
                            </span>
                          </div>
                          <h2 className="text-xl sm:text-2xl font-medium tracking-tight">
                            20 fotos inclusas no pacote + 8 fotos extras escolhidas
                          </h2>
                          <p className="text-sm sm:text-base text-[#5A5A5A]">
                            Barra inteligente avisa ao cliente quantas fotos faltam
                            para reduzir o valor unitário, elevando seu ticket médio.
                          </p>
                        </div>

                        <div className="rounded-2xl bg-[#F5F5F5] p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="font-medium text-[#070B0A]">
                              Códigos prontos para o Lightroom:
                            </span>
                            <span className="rounded-full bg-white px-3 py-1 font-medium border border-[#E5E5E5]">
                              Copiar 28 códigos
                            </span>
                          </div>
                          <p className="font-mono text-sm text-[#5A5A5A] truncate">
                            IMG_0412, IMG_0419, IMG_0448, IMG_0452, IMG_0489, IMG_0503...
                          </p>
                        </div>
                      </>
                    )}

                    {stage === "pix" && (
                      <>
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0EE06E] px-3 py-1 text-sm font-medium text-[#070B0A]">
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              Webhook Mercado Pago confirmado em 3s
                            </span>
                            <span className="text-sm font-medium text-[#5A5A5A]">
                              0% de taxa da plataforma
                            </span>
                          </div>
                          <h2 className="text-xl sm:text-2xl font-medium tracking-tight">
                            Download em alta resolução liberado automaticamente
                          </h2>
                          <p className="text-sm sm:text-base text-[#5A5A5A]">
                            URLs pré-assinadas geradas sob demanda no Cloudflare R2
                            e aviso enviado direto no WhatsApp do cliente.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-2xl border border-[#E5E5E5] p-4">
                            <p className="text-sm text-[#5A5A5A]">Upsell de fotos extras</p>
                            <p className="mt-1 text-2xl font-semibold">+ R$ 160,00</p>
                            <p className="mt-1 text-sm text-[#09B858] font-medium">
                              100% líquido na sua conta
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#DBE5DB] p-4">
                            <p className="text-sm text-[#070B0A]">Arquivo ZIP + Fotos</p>
                            <p className="mt-1 text-base font-semibold text-[#070B0A]">
                              Sem marca d&apos;água
                            </p>
                            <p className="mt-1 text-sm text-[#070B0A]/80">
                              Worker BullMQ dedicado
                            </p>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Coluna lateral escura de status em tempo real */}
                  <div className="lg:col-span-5 rounded-[20px] bg-[#1A1A1A] border border-white/10 p-5 sm:p-7 text-white flex flex-col justify-between gap-5">
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-[#0EE06E]">
                        Automação de ponta a ponta
                      </p>
                      <h3 className="text-xl font-medium leading-snug">
                        Enquanto você fotografa, o sistema cobra, lembra e entrega.
                      </h3>
                    </div>

                    <ul className="space-y-3">
                      {[
                        "Aviso no WhatsApp quando a proposta está perto de vencer",
                        "Marca d'água aplicada automaticamente nas provas WebP",
                        "Bloqueio opcional de download se houver parcela pendente",
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-sm text-[#CAC6C3]">
                          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0EE06E]/20 text-[#0EE06E]">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-3">
                      <span className="text-sm text-[#CAC6C3]">
                        Pronto para produção
                      </span>
                      <Link
                        href="/cadastro"
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0EE06E] hover:underline"
                      >
                        Testar no meu estúdio
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 2 — MARQUEE CONTÍNUO DE INFRAESTRUTURA E INTEGRAÇÕES
        =================================================================== */}
        <section
          aria-label="Tecnologias e recursos integrados"
          className="py-10 sm:py-12 border-b border-[#E5E5E5]"
        >
          <div className="tl-container">
            <div className="tl-marquee-viewport">
              <div className="tl-marquee-track">
                {[0, 1].map((copyIdx) => (
                  <div
                    key={copyIdx}
                    aria-hidden={copyIdx === 1 ? "true" : undefined}
                    className="flex items-center gap-10 pr-10"
                  >
                    {MARQUEE_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={`${copyIdx}-${item.label}`}
                          className="inline-flex items-center gap-3 rounded-full border border-[#E5E5E5] bg-[#F5F5F5] px-5 py-2.5 text-base font-medium text-[#070B0A] whitespace-nowrap"
                        >
                          <Icon
                            className="h-4 w-4 text-[#070B0A]"
                            aria-hidden="true"
                          />
                          <span>{item.label}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 3 — PROPOSTA DE VALOR EM 3 CARDS (Foto | Sálvia | Preto)
        =================================================================== */}
        <section id="valor" className="py-20 sm:py-24 lg:py-28">
          <div className="tl-container space-y-12" data-tl-reveal>
            <div className="max-w-[780px] space-y-4">
              <h2 className="tl-h2">
                A plataforma de crescimento para estúdios fotográficos
              </h2>
              <p className="text-lg text-[#5A5A5A]">
                Substitua links improvisados de pastas, contratos manuais em PDF e
                cobranças soltas no WhatsApp por um motor comercial único.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Card 1: Foto full-bleed + overlay escuro + avatares */}
              <article className="relative min-h-[420px] overflow-hidden rounded-[24px] p-7 sm:p-8 flex flex-col justify-between text-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/landing/wedding-editorial.jpg"
                  alt="Fotografia editorial de casamento ao pôr do sol"
                  width={1024}
                  height={1024}
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#070B0A]/90 via-[#070B0A]/45 to-[#070B0A]/30"
                />

                <div className="relative z-10 flex items-center -space-x-2">
                  {["CM", "RA", "LF"].map((initials, idx) => (
                    <span
                      key={initials}
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-white text-sm font-semibold ${
                        idx === 2
                          ? "bg-[#0EE06E] text-[#070B0A]"
                          : "bg-[#070B0A] text-white"
                      }`}
                    >
                      {initials}
                    </span>
                  ))}
                </div>

                <div className="relative z-10 space-y-2.5">
                  <p className="text-sm font-semibold uppercase tracking-wider text-[#0EE06E]">
                    100% do valor é seu
                  </p>
                  <h3 className="text-2xl sm:text-[26px] font-medium leading-snug">
                    0% de comissão sobre contratos e fotos extras
                  </h3>
                  <p className="text-base text-white/85 leading-relaxed">
                    Receba direto na sua conta Mercado Pago ou Asaas sem dividir
                    sua margem a cada foto vendida.
                  </p>
                </div>
              </article>

              {/* Card 2: Verde-sálvia sólido (#DBE5DB) + círculo verde neon */}
              <article className="min-h-[420px] rounded-[24px] bg-[#DBE5DB] p-7 sm:p-8 flex flex-col justify-between text-[#070B0A]">
                <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#0EE06E] text-[#070B0A]">
                  <Clock className="h-6 w-6" aria-hidden="true" />
                </div>

                <div className="space-y-2.5">
                  <p className="text-sm font-semibold uppercase tracking-wider text-[#070B0A]/75">
                    Automação via Webhook
                  </p>
                  <h3 className="text-2xl sm:text-[26px] font-medium leading-snug">
                    Liberação de download em poucos segundos
                  </h3>
                  <p className="text-base text-[#070B0A]/80 leading-relaxed">
                    No Modo B, o cliente paga o excedente via Pix e baixa as fotos
                    em alta resolução sem esperar ação manual.
                  </p>
                </div>
              </article>

              {/* Card 3: Preto profundo (#070B0A) + gráfico de barras verde neon */}
              <article className="min-h-[420px] rounded-[24px] bg-[#070B0A] p-7 sm:p-8 flex flex-col justify-between text-white">
                <div className="flex items-end justify-between gap-4">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#0EE06E] text-[#070B0A] text-base font-bold">
                    R$
                  </span>
                  <div
                    aria-hidden="true"
                    className="flex items-end gap-2 h-16 pr-2"
                  >
                    <span className="w-3 h-6 rounded-t-md bg-white/20" />
                    <span className="w-3 h-9 rounded-t-md bg-white/35" />
                    <span className="w-3 h-12 rounded-t-md bg-[#0EE06E]/75" />
                    <span className="w-3 h-16 rounded-t-md bg-[#0EE06E]" />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <p className="text-sm font-semibold uppercase tracking-wider text-[#0EE06E]">
                    Upsell inteligente na galeria
                  </p>
                  <h3 className="text-2xl sm:text-[26px] font-medium leading-snug">
                    Desconto progressivo por quantidade de extras
                  </h3>
                  <p className="text-base text-[#CAC6C3] leading-relaxed">
                    Incentive o cliente a levar mais fotos com faixas automáticas
                    calculadas ao vivo na barra de seleção.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 4 — ROTINA DO ESTÚDIO (CARROSSEL) + 4 ESTATÍSTICAS (#F5F5F5)
        =================================================================== */}
        <section className="bg-[#F5F5F5] py-20 sm:py-24">
          <div
            className="tl-container grid grid-cols-1 gap-12 lg:grid-cols-12 items-start"
            data-tl-reveal
          >
            {/* Coluna Esquerda: Carrossel */}
            <div className="lg:col-span-6 space-y-8">
              <h2 className="tl-h3 text-[#070B0A]">
                Os fotógrafos ganham tempo em cada etapa
              </h2>

              <div className="rounded-[24px] bg-white p-7 sm:p-9 border border-[#E5E5E5] space-y-6">
                <span className="inline-flex items-center gap-2 rounded-full bg-[#DBE5DB] px-3.5 py-1 text-sm font-medium text-[#070B0A]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {currentSlide.metricBadge}
                </span>

                <blockquote className="text-xl sm:text-2xl font-medium leading-snug text-[#070B0A]">
                  &ldquo;{currentSlide.quote}&rdquo;
                </blockquote>

                <div className="pt-2 border-t border-[#E5E5E5]">
                  <p className="text-base font-semibold text-[#070B0A]">
                    {currentSlide.author}
                  </p>
                  <p className="text-sm text-[#5A5A5A]">{currentSlide.role}</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSlide(
                        (prev) =>
                          (prev - 1 + WORKFLOW_SLIDES.length) %
                          WORKFLOW_SLIDES.length
                      )
                    }
                    aria-label="Cenário anterior"
                    className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#CFCFCF] bg-white text-[#070B0A] hover:border-[#070B0A] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSlide(
                        (prev) => (prev + 1) % WORKFLOW_SLIDES.length
                      )
                    }
                    aria-label="Próximo cenário"
                    className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#CFCFCF] bg-white text-[#070B0A] hover:border-[#070B0A] transition-colors cursor-pointer"
                  >
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center gap-2" aria-hidden="true">
                  {WORKFLOW_SLIDES.map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2.5 rounded-full transition-all ${
                        idx === activeSlide
                          ? "w-7 bg-[#0EE06E]"
                          : "w-2.5 bg-[#CFCFCF]"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Coluna Direita: 4 Estatísticas Grandes separadas por linha */}
            <div className="lg:col-span-6 divide-y divide-[#DCDCDC] border-t border-b border-[#DCDCDC]">
              {STATS_ITEMS.map((stat) => (
                <div
                  key={stat.value}
                  className="py-6 sm:py-7 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-6 items-baseline"
                >
                  <p className="sm:col-span-5 text-3xl sm:text-4xl font-medium tracking-tight text-[#070B0A]">
                    {stat.value}
                  </p>
                  <p className="sm:col-span-7 text-base text-[#5A5A5A] leading-relaxed">
                    {stat.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 5 — PRODUTO & MOCKUP DE CHECKOUT MOBILE PIX (#FFFFFF)
        =================================================================== */}
        <section id="fluxo" className="py-20 sm:py-24 lg:py-28">
          <div
            className="tl-container grid grid-cols-1 gap-12 lg:grid-cols-12 items-center"
            data-tl-reveal
          >
            {/* Esquerda: 2 blocos empilhados com botões pílula outline */}
            <div className="lg:col-span-6 space-y-12">
              <div className="space-y-4">
                <h2 className="tl-h3 text-[#070B0A]">
                  Melhor do que cobrar manualmente em todos os sentidos
                </h2>
                <p className="text-base sm:text-lg text-[#5A5A5A] leading-relaxed">
                  Esqueça comprovantes soltos no WhatsApp. Seu cliente aprova o
                  orçamento, assina digitalmente e paga o sinal com confirmação
                  automática de reserva na sua agenda.
                </p>
                <div className="pt-1">
                  <Link href="/cadastro" className="tl-btn-outline">
                    <span>Criar propostas interativas</span>
                    <SlidingArrow />
                  </Link>
                </div>
              </div>

              <div className="border-t border-[#E5E5E5] pt-10 space-y-4">
                <h3 className="text-2xl sm:text-3xl font-medium tracking-tight text-[#070B0A]">
                  Galerias inteligentes, vendas extras no piloto automático
                </h3>
                <p className="text-base sm:text-lg text-[#5A5A5A] leading-relaxed">
                  Quando o cliente seleciona fotos além do pacote contratado, o
                  checkout Pix abre na própria galeria com QR Code instantâneo e
                  cálculo exato das faixas de desconto.
                </p>
                <div className="pt-1">
                  <Link href="/cadastro" className="tl-btn-outline">
                    <span>Explorar galerias Modo A e B</span>
                    <SlidingArrow />
                  </Link>
                </div>
              </div>
            </div>

            {/* Direita: Mockup Mobile de Checkout de Fotos Extras */}
            <div className="lg:col-span-6 flex justify-center">
              <div className="w-full max-w-[440px] rounded-[36px] border-[8px] border-[#070B0A] bg-[#F5F5F5] p-5 sm:p-6 shadow-[0_24px_60px_rgba(7,11,10,0.14)] space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#070B0A]">
                    Galeria · Ensaio Família
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#DBE5DB] px-3 py-1 text-sm font-medium text-[#070B0A]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    HTTPS
                  </span>
                </div>

                <div className="rounded-2xl bg-white p-4 border border-[#E5E5E5] flex items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/landing/maternity-family.jpg"
                    alt="Prévia do ensaio selecionado"
                    width={160}
                    height={160}
                    className="h-16 w-16 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-[#070B0A] truncate">
                      +8 Fotos Extras Selecionadas
                    </p>
                    <p className="text-sm text-[#5A5A5A]">
                      Faixa aplicada: R$ 20,00 / foto
                    </p>
                  </div>
                  <p className="text-lg font-semibold text-[#070B0A] whitespace-nowrap">
                    R$ 160
                  </p>
                </div>

                <div className="space-y-2.5">
                  <p className="text-sm font-medium text-[#5A5A5A]">
                    Forma de pagamento
                  </p>

                  {/* Opção Pix Selecionada (estilo Pay by Bank da Trustly) */}
                  <div className="rounded-2xl border-2 border-[#070B0A] bg-white p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0EE06E] text-[#070B0A]">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span className="text-base font-semibold text-[#070B0A]">
                          Pix Instantâneo
                        </span>
                      </div>
                      <span className="rounded-full bg-[#DBE5DB] px-2.5 py-0.5 text-sm font-medium text-[#070B0A]">
                        Liberação imediata
                      </span>
                    </div>
                    <p className="pl-7 text-sm text-[#5A5A5A]">
                      Confirmação automática via webhook em segundos.
                    </p>
                  </div>

                  {/* Opção secundária */}
                  <div className="rounded-2xl border border-[#E5E5E5] bg-white/80 p-4 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-block h-5 w-5 rounded-full border border-[#CFCFCF]" />
                      <span className="text-base font-medium text-[#5A5A5A]">
                        Cartão de crédito
                      </span>
                    </div>
                    <span className="text-sm text-[#5A5A5A]">Até 12x</span>
                  </div>
                </div>

                <Link href="/cadastro" className="tl-btn-primary w-full">
                  <span>Pagar R$ 160,00 e liberar fotos</span>
                  <SlidingArrow />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 6 — ESPECIALIDADES FOTOGRÁFICAS (4 COLUNAS COM '+' EXPANSÍVEL)
        =================================================================== */}
        <section id="especialidades" className="py-20 sm:py-24">
          <div className="tl-container space-y-12" data-tl-reveal>
            <div className="max-w-[640px] space-y-3">
              <h2 className="tl-h2">Temos seu estúdio coberto em cada nicho</h2>
              <p className="text-lg text-[#5A5A5A]">
                Do ensaio intimista em luz natural aos grandes eventos com
                centenas de convidados.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {SPECIALTIES.map((item) => (
                <Link
                  key={item.title}
                  href={item.href}
                  className="tl-specialty-card group flex flex-col gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#070B0A] rounded-[20px]"
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden rounded-[20px] bg-[#F5F5F5]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.image}
                      alt={item.alt}
                      width={800}
                      height={1000}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute bottom-3.5 right-3.5">
                      <span className="tl-expand-pill">
                        <span className="tl-expand-pill-label">
                          Explorar fluxo
                        </span>
                        <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 pr-2">
                    <h3 className="text-xl font-medium text-[#070B0A]">
                      {item.title}
                    </h3>
                    <p className="text-sm sm:text-base text-[#5A5A5A] leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 7 — BENTO GRID ESCURO (#070B0A) + PLANOS & SEGURANÇA
        =================================================================== */}
        <section id="planos" className="py-16 sm:py-24">
          <div className="tl-container space-y-10" data-tl-reveal>
            {/* Parte Superior: Bento Grid Escuro idêntico ao Case Study da Trustly */}
            <div className="rounded-[28px] bg-[#070B0A] p-5 sm:p-8 lg:p-10 text-white">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Coluna 1 Principal */}
                <div className="lg:col-span-6 rounded-[20px] bg-[#1A1A1A] p-7 sm:p-9 flex flex-col justify-between gap-8">
                  <div className="space-y-5">
                    <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1 text-sm font-medium text-[#0EE06E]">
                       Arquitetura de Produção
                    </span>
                    <h2 className="tl-h3 text-white">
                      &ldquo;Do link do orçamento no WhatsApp ao ZIP final sem
                      marca d&apos;água, tudo acontece em um único lugar.&rdquo;
                    </h2>
                  </div>

                  <p className="text-base text-[#CAC6C3] leading-relaxed">
                    Construído com isolamento estrito por fotógrafo, filas
                    dedicadas para compactação de álbuns pesados e entrega segura
                    via Cloudflare R2.
                  </p>
                </div>

                {/* Coluna 2: 2 subcards empilhados */}
                <div className="lg:col-span-3 flex flex-col gap-5">
                  <div className="flex-1 rounded-[20px] bg-[#1A1A1A] p-6 flex flex-col justify-between gap-6">
                    <div className="flex items-center justify-between">
                      <TrendingUp
                        className="h-6 w-6 text-[#0EE06E]"
                        aria-hidden="true"
                      />
                      <span className="text-sm font-medium text-[#0EE06E]">
                        Receita extra
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-2xl font-medium text-white">
                        Upsell nativo
                      </p>
                      <p className="text-sm text-[#CAC6C3]">
                        Cada galeria entregue trabalha como vitrine automática de
                        fotos adicionais.
                      </p>
                    </div>
                  </div>

                  <div className="flex-1 rounded-[20px] bg-[#DBE5DB] p-6 text-[#070B0A] flex flex-col justify-between gap-6">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#070B0A] text-white">
                      <Zap className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="space-y-1.5">
                      <p className="text-2xl font-semibold">Filtro 1-clique</p>
                      <p className="text-sm text-[#070B0A]/80">
                        Copie os códigos escolhidos pelo cliente direto para o
                        Adobe Lightroom.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Coluna 3: Subcard verde-musgo + foto de estúdio */}
                <div className="lg:col-span-3 flex flex-col gap-5">
                  <div className="rounded-[20px] bg-[#3F463F] p-6 space-y-2">
                    <p className="text-base font-medium text-white">
                      Originais protegidos em bucket privado R2
                    </p>
                    <p className="text-sm text-[#DBE5DB]">
                      Acesso liberado somente por links assinados temporários.
                    </p>
                  </div>

                  <div className="relative flex-1 min-h-[210px] overflow-hidden rounded-[20px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/images/studio-auth.jpg"
                      alt="Equipamento fotográfico profissional em bancada de estúdio"
                      width={800}
                      height={600}
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Parte Inferior: Planos Transparentes (Esquerda) + 2 Cards Empilhados (Direita) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-6 rounded-[24px] bg-[#F5F5F5] p-7 sm:p-9 flex flex-col justify-between gap-7">
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="tl-h3 text-[#070B0A]">
                      Planos simples, zero surpresa
                    </h3>
                  </div>

                  {/* Seletor em pílula dos 3 planos do PRD */}
                  <div
                    role="tablist"
                    aria-label="Escolher plano"
                    className="inline-flex flex-wrap gap-2 rounded-full border border-[#E5E5E5] bg-white p-1.5"
                  >
                    {(["START", "PRO", "STUDIO"] as const).map((planKey) => {
                      const active = selectedPlan === planKey;
                      return (
                        <button
                          key={planKey}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedPlan(planKey)}
                          className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-[#070B0A] text-white"
                              : "text-[#5A5A5A] hover:text-[#070B0A]"
                          }`}
                        >
                          {PLANS[planKey].name}
                        </button>
                      );
                    })}
                  </div>

                  <div className="rounded-2xl bg-white p-6 border border-[#E5E5E5] space-y-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="text-3xl sm:text-4xl font-semibold text-[#070B0A]">
                          {currentPlan.price}
                        </span>
                        <span className="text-sm text-[#5A5A5A]"> / mês</span>
                      </div>
                      <span className="rounded-full bg-[#DBE5DB] px-3 py-1 text-sm font-medium text-[#070B0A]">
                        {currentPlan.badge ?? currentPlan.storage}
                      </span>
                    </div>

                    <p className="text-sm font-medium text-[#5A5A5A]">
                      {currentPlan.storage} · {currentPlan.retention}
                    </p>

                    <ul className="space-y-2.5 pt-2 border-t border-[#E5E5E5]">
                      {currentPlan.highlights.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 text-sm sm:text-base text-[#070B0A]"
                        >
                          <Check
                            className="mt-1 h-4 w-4 shrink-0 text-[#09B858]"
                            aria-hidden="true"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div>
                  <Link href="/cadastro" className="tl-btn-primary">
                    <span>Começar com o plano {currentPlan.name}</span>
                    <SlidingArrow />
                  </Link>
                </div>
              </div>

              {/* Direita: 2 Cards Brancos Empilhados (Espelho de "Dados" e "Pagamentos") */}
              <div className="lg:col-span-6 flex flex-col gap-6">
                <div className="flex-1 rounded-[24px] border border-[#E5E5E5] bg-white p-7 sm:p-8 flex flex-col justify-between gap-5">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#DBE5DB] text-[#070B0A]">
                    <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="space-y-2">
                    <h4 className="text-2xl font-medium text-[#070B0A]">
                      Segurança & Proteção de Acervo
                    </h4>
                    <p className="text-base text-[#5A5A5A] leading-relaxed">
                      Marca d&apos;água automática nas prévias, acesso por PIN
                      individual, autenticação em duas etapas (2FA TOTP) e
                      isolamento multi-tenant no banco de dados.
                    </p>
                  </div>
                </div>

                <div className="flex-1 rounded-[24px] border border-[#E5E5E5] bg-white p-7 sm:p-8 flex flex-col justify-between gap-5">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#DBE5DB] text-[#070B0A]">
                    <Wallet className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="space-y-2">
                    <h4 className="text-2xl font-medium text-[#070B0A]">
                      Pagamentos & Controle Líquido
                    </h4>
                    <p className="text-base text-[#5A5A5A] leading-relaxed">
                      Conecte sua conta Mercado Pago via OAuth2 ou Asaas, registre
                      despesas por evento (maquiagem, segundo fotógrafo, álbum) e
                      acompanhe o lucro real do estúdio.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 8 — PRÉ-FOOTER DUAL CTA (2 CARDS SPLIT GRANDES)
        =================================================================== */}
        <section className="py-12 sm:py-20">
          <div
            className="tl-container grid grid-cols-1 gap-6 lg:grid-cols-2"
            data-tl-reveal
          >
            {/* Card Esquerdo: Foto Full-Bleed Escura + Botão Pílula Branco */}
            <div className="relative min-h-[440px] overflow-hidden rounded-[24px] p-8 sm:p-10 flex flex-col justify-between text-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/landing/events-graduation.jpg"
                alt="Celebração de evento fotografada à noite"
                width={1024}
                height={1024}
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-b from-[#070B0A]/85 via-[#070B0A]/55 to-[#070B0A]/85"
              />

              <div className="relative z-10 max-w-md space-y-3">
                <h2 className="tl-h4 text-white">
                  Avisos automáticos 24/7 no WhatsApp e E-mail
                </h2>
                <p className="text-base text-white/85 leading-relaxed">
                  Lembretes de orçamento prestes a vencer, ensaio chegando, prazo
                  de seleção e link de fotos finais liberadas — enviados sem você
                  precisar cobrar manualmente.
                </p>
              </div>

              <div className="relative z-10">
                <Link
                  href="/login"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 py-3 text-base font-medium text-[#070B0A] hover:bg-[#DBE5DB] transition-colors"
                >
                  <span>Acessar meu estúdio</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Card Direito: Cinza Claro (#F5F5F5) + CTA Preto */}
            <div className="min-h-[440px] rounded-[24px] bg-[#F5F5F5] p-8 sm:p-10 flex flex-col justify-between gap-8">
              <div className="max-w-md space-y-3">
                <h2 className="tl-h4 text-[#070B0A]">
                  Pronto para elevar a entrega do seu estúdio?
                </h2>
                <p className="text-base text-[#5A5A5A] leading-relaxed">
                  Crie sua conta em menos de dois minutos, personalize seus
                  pacotes e envie hoje mesmo seu primeiro orçamento interativo ou
                  galeria de seleção.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-6">
                <Link href="/cadastro" className="tl-btn-primary">
                  <span>Criar conta agora</span>
                  <SlidingArrow />
                </Link>

                <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 border border-[#E5E5E5]">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#DBE5DB] text-[#070B0A]">
                    <QrCode className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#070B0A]">
                      Pix + R2 ativos
                    </p>
                    <p className="text-sm text-[#5A5A5A]">0% de comissão</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SEÇÃO 9 — PERGUNTAS FREQUENTES (ACORDEÃO SUAVE EM #F5F5F5)
        =================================================================== */}
        <section id="duvidas" className="bg-[#F5F5F5] py-20 sm:py-24 border-t border-[#E5E5E5]">
          <div
            className="tl-container grid grid-cols-1 gap-10 lg:grid-cols-12"
            data-tl-reveal
          >
            <div className="lg:col-span-5 space-y-4">
              <h2 className="tl-h2">Perguntas frequentes</h2>
              <p className="text-base sm:text-lg text-[#5A5A5A] leading-relaxed">
                Tudo o que você precisa saber sobre comissões, armazenamento de
                alta resolução e funcionamento das galerias.
              </p>
            </div>

            <div className="lg:col-span-7 space-y-3">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-[20px] border border-[#E5E5E5] bg-white px-6 py-5"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 text-left cursor-pointer"
                    >
                      <span className="text-base sm:text-lg font-medium text-[#070B0A]">
                        {item.q}
                      </span>
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E5E5E5] transition-transform duration-300 ${
                          isOpen
                            ? "rotate-180 bg-[#070B0A] text-white border-[#070B0A]"
                            : "bg-[#F5F5F5] text-[#070B0A]"
                        }`}
                      >
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>

                    <div
                      data-open={isOpen ? "true" : "false"}
                      className="tl-accordion-grid"
                    >
                      <div className="tl-accordion-inner">
                        <p className="pt-4 text-base text-[#5A5A5A] leading-relaxed">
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
      </main>

      {/* =====================================================================
          SEÇÃO 10 — FOOTER EDITORIAL CLARO (Espelho do #b2b-footer da Trustly)
      ===================================================================== */}
      <footer className="bg-[#F5F5F5] border-t border-[#DCDCDC] pt-16 pb-12">
        <div className="tl-container space-y-14">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/rev-logo.svg"
                alt="Rev"
                width={326}
                height={156}
                className="block h-8 w-auto select-none"
              />
              <p className="tl-h3 text-[#070B0A] max-w-[440px]">
                Orçamentos, contratos e galerias duas vezes mais simples.
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-2 gap-8 sm:grid-cols-3">
              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#070B0A] pb-2 border-b border-[#DCDCDC]">
                  Plataforma
                </p>
                <ul className="space-y-2.5 text-sm text-[#5A5A5A]">
                  <li>
                    <a href="#valor" className="hover:text-[#070B0A]">
                      Propostas Interativas
                    </a>
                  </li>
                  <li>
                    <a href="#fluxo" className="hover:text-[#070B0A]">
                      Contratos SHA-256
                    </a>
                  </li>
                  <li>
                    <a href="#fluxo" className="hover:text-[#070B0A]">
                      Galerias Modo A &amp; B
                    </a>
                  </li>
                  <li>
                    <a href="#planos" className="hover:text-[#070B0A]">
                      Planos &amp; Armazenamento
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#070B0A] pb-2 border-b border-[#DCDCDC]">
                  Especialidades
                </p>
                <ul className="space-y-2.5 text-sm text-[#5A5A5A]">
                  <li>
                    <a href="#especialidades" className="hover:text-[#070B0A]">
                      Casamentos
                    </a>
                  </li>
                  <li>
                    <a href="#especialidades" className="hover:text-[#070B0A]">
                      Gestantes &amp; Família
                    </a>
                  </li>
                  <li>
                    <a href="#especialidades" className="hover:text-[#070B0A]">
                      Retratos &amp; Estúdio
                    </a>
                  </li>
                  <li>
                    <a href="#especialidades" className="hover:text-[#070B0A]">
                      Eventos &amp; Formaturas
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#070B0A] pb-2 border-b border-[#DCDCDC]">
                  Acesso
                </p>
                <ul className="space-y-2.5 text-sm text-[#5A5A5A]">
                  <li>
                    <Link href="/login" className="hover:text-[#070B0A]">
                      Entrar no painel
                    </Link>
                  </li>
                  <li>
                    <Link href="/cadastro" className="hover:text-[#070B0A]">
                      Criar conta de estúdio
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/esqueci-minha-senha"
                      className="hover:text-[#070B0A]"
                    >
                      Recuperar senha
                    </Link>
                  </li>
                  <li>
                    <a href="#duvidas" className="hover:text-[#070B0A]">
                      Perguntas frequentes
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="border-t border-[#DCDCDC] pt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#5A5A5A]">
              Operação sem cookies de rastreamento publicitário de terceiros ·
              Armazenamento criptografado em Cloudflare R2 e pagamentos processados
              via Mercado Pago / Asaas.
            </p>
            <p className="text-xs text-[#5A5A5A] whitespace-nowrap">
              © 2026 RevFoto. Todos os direitos reservados.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
