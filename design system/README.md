# Fotogem Design System — Editorial Pine & Studio Lime

> **Escopo isolado:** Este diretório (`design system/`) contém toda a especificação visual, tokens W3C, stylesheet base, mapeamento de componentes e showcase interativo de UI/UX do **Fotogem** (SaaS de Gestão, Orçamentos, Contratos, Financeiro Asaas, WhatsApp Evolution e Galerias Modo A/B para Fotógrafos).
> **Nenhuma linha do sistema atual (`src/`, `prisma/`, `package.json`, `docs/`) foi alterada.**

---

## 1. Diagnóstico dos Primeiros 50 Milissegundos (Efeito Halo)

De acordo com a pesquisa de Lindgaard et al. (50ms), o visitante — seja um **fotógrafo avaliando contratar o Fotogem** ou a **noiva/gestante abrindo `/p/[token]` e `/g/[token]` no celular** — forma uma percepção de confiabilidade, sofisticação e valor percebido em **50 milissegundos**.

### Síntese entre Referência Visual & Domínio Fotográfico

| Dimensão | Sistema Atual (`src/app/globals.css`) | Nova Direção Proposta (**Editorial Pine & Studio Lime**) |
| :--- | :--- | :--- |
| **Atmosfera & Canvas** | Papel quente (`#FAF9F6`) + areia (`#F2EFE9`) | **Mineral Mist Stone** (`#EBEEEC` / `#F4F6F5`) com cards brancos (`#FFFFFF`) nítidos e separação tonal limpa, deixando a fotografia do estúdio brilhar sem interferência cromática quente. |
| **Tinta Principal (Ink)** | Preto carvão (`#141413`) | **Deep Pine Forest** (`#0D2A24`) — autoridade editorial, sofisticação arquitetônica e contraste AAA (`15.29:1` no branco; `13.08:1` no canvas). |
| **Cor de Destaque Única** | Terracota (`#B84A27`) | **Studio Lime** (`#95EA63`) **100% chapada (flat solid)** com tinta obrigatória Deep Pine (`#0D2A24`, contraste `10.36:1`) — nunca texto branco sobre lima, nunca gradientes em botões ou títulos. |
| **Gramática Tipográfica** | Sans + Serif (`Plus Jakarta Sans` + `Newsreader`) | Mantém **`Plus Jakarta Sans Variable`** (UI/Dados/Tabelas com `tabular-nums`) + **`Newsreader Variable`** (apenas itálico editorial seletivo em galerias/propostas públicas) + **`JetBrains Mono`** (hashes SHA-256, tokens e nomes `IMG_4821.JPG`). Introduz **títulos em dois tons** (`#0D2A24` forte + `#646E6A` suave) e prefixos de seção `/Seção`. |
| **Geometria & Ritmo** | `radius: 0.5rem` (`8px`) padrão | **Cartões arquitetônicos suaves** (`20px–24px`), painéis aninhados (`14px–16px`), **botões, pílulas de status e buscas em pílula cheia (`9999px`)** e ícones Lucide em **cápsulas circulares (`40px–44px`)**. |
| **Piso de Legibilidade** | Variável | **Piso estrito de `14px` (`0.875rem`)** em 100% dos textos de interface, badges, eixos de gráfico, células de tabela e botões (`16px` para corpo/CTAs; `12px` exclusivo em rodapé legal). |

---

## 2. Mapa de Arquivos da Pasta `design system/`

| Arquivo | Finalidade |
| :--- | :--- |
| [`index.html`](./index.html) | **Showcase Interativo (Estilo `claude.ai/design/`)**: artboard vivo navegável no navegador com tokens, grade de construção do logo, calculadora interativa de entrada (`100% / Fixo / %`), simulador de galeria Modo A/B com desconto progressivo, Lightbox Darkroom nativo, checkout Pix e alternância Light / Darkroom. |
| [`01-foundations.md`](./01-foundations.md) | Fundamentos completos: identidade, grid de construção da marca, paleta Mineral + Pine + Lime + Darkroom, matriz de contraste WCAG verificada, escala tipográfica, espaçamento, raios, elevação, iconografia Lucide e regras de movimento/acessibilidade. |
| [`02-components.md`](./02-components.md) | Especificação exaustiva de componentes genéricos e de domínio Fotogem: botões, badges de todos os enums do Prisma, KPI hero cards, dot-matrix metrics, gráficos (Stacked Bar, Donut, Spline, Gauge, Timeline), tabelas responsivas por container query, modais `<dialog>`, galeria de prova e barra fixa de seleção. |
| [`03-screens-blueprints.md`](./03-screens-blueprints.md) | Arquitetura de telas e fluxos ponta a ponta: Landing Hero, Auth & Onboarding Asaas, Dashboard (`/dashboard`), Orçamentos & Proposta Pública (`/p/[token]`), Galerias Modo A & B (`/galleries/[id]` e `/g/[token]`), Financeiro & Saque Pix (`/finance`), Configurações & Evolution WhatsApp (`/settings`) e Console Super Admin (`/admin`). |
| [`tokens.json`](./tokens.json) | Pacote de tokens no formato **W3C Design Tokens** (pronto para Figma / Tokens Studio / automações). |
| [`tokens.css`](./tokens.css) | Folha CSS pronta para **Tailwind CSS v4 (`@theme inline`)**, variáveis `:root` / `.dark`, `@media (forced-colors: active)`, `prefers-reduced-motion` e padrões modernos (`dialog`, `tabs`, `table-wrapper`, `progress-ring`). |
| [`shadcn-mapping.md`](./shadcn-mapping.md) | Receitas de código CVA/React (`Button`, `Badge`, `Card`, `Input`, `Dialog`, `Tabs`, `GallerySelectionBar`) prontas para aplicar no projeto Next.js 15 + shadcn/ui quando desejar. |
| `assets/` | Fotografias editoriais de estúdio usadas exclusivamente no showcase visual do Design System (`index.html`). |

---

## 3. Como Visualizar Agora (Sem Alterar o Sistema)

1. Abra [`design system/index.html`](./index.html) diretamente no navegador ou sirva a pasta localmente (ex.: `npx serve "design system"`).
2. Teste no Showcase:
   - Alterne entre **Mineral Light** e **Darkroom Atelier** no cabeçalho;
   - Simule a **Calculadora de Orçamento Flexível** (`100% no ato`, `Entrada Fixa R$`, `Entrada %`);
   - Selecione fotos na **Galeria Interativa de Prova (Modo A/B)** para ver a barra fixa inferior mudar dinamicamente ao ultrapassar a franquia inclusa, ativar a **gamificação de faixa progressiva** (*"Faltam X fotos para o preço cair!"*), abrir o **Lightbox Darkroom (`<dialog>`)** e simular o **Checkout Pix QR Code**.

---

## 4. Regras Inegociáveis de Qualidade (Anti-AI-Slop)

1. **Proibido texto ou botão com gradiente** (`background-clip: text`, degradê roxo/rosa/laranja).
2. **Proibido brilho neon artificial** ou bordas luminosas em cartões escuros.
3. **Máximo 1 cor de destaque chapada** (`#95EA63`), sempre combinada com `#0D2A24` para contraste AAA.
4. **Proibido texto < `14px`** fora do copyright no `<footer>` (`12px`).
5. **Ícones apenas via biblioteca real** (`Lucide Icons`, traço `1.75px`, nunca SVGs complexos improvisados).
6. **Sem alterações na aplicação:** todas as definições acima vivem isoladamente nesta pasta até aprovação explícita para migração.
