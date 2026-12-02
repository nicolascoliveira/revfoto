# Enquadra — Brand Guidelines v2.0

> Última atualização: 2026-11-18
> Status: Ativo (Fonte oficial de identidade da marca e alinhamento de tokens UI)
> Direção estética: **Monocromático Acromático (Estilo Leica / Editorial P&B)**

## Quick Reference

| Element | Value |
|---------|-------|
| Brand Name | Enquadra |
| Positioning | Studio Management System & Galeria de Prova/Venda para Fotógrafos |
| Primary Color | #111114 |
| Secondary Color | #E8E8EC |
| Accent Color (Light) | #18181B |
| Accent Color (Dark / Darkroom) | #FAFAFA |
| Primary Font | Plus Jakarta Sans Variable |
| Editorial Serif Accent | Newsreader Variable |
| Monospace Font | JetBrains Mono |
| Voice | Editorial, Direto, Transparente, Confiável |
| UI Typography Floor | 14px (`0.875rem`; 12px restrito a rodapé legal) |

---

## 1. Color Palette

Princípio central de contraste fotográfico (**Estilo Leica / Editorial P&B**): as superfícies neutras acromáticas (*Galeria Alabastro* no modo claro e *Obsidiana Darkroom* no modo escuro) não disputam atenção cromática com as fotografias dos ensaios. Somente a fotografia do cliente e os sinais semânticos transacionais (`success`, `warning`, `danger`) carregam cor.

### Primary Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Obsidian Ink (Primary) | #111114 | rgb(17,17,20) | Tinta principal no tema claro, botões primários e monograma Enquadra |
| Graphite Hover | #27272B | rgb(39,39,43) | Estado `:hover` de botões primários no tema claro |
| Obsidian Darkroom | #09090B | rgb(9,9,11) | Fundo global Darkroom Atelier, backdrop de modais, Lightbox e dock inferior |

### Secondary & Accent Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Mineral Mist Secondary | #E8E8EC | rgb(232,232,236) | Trilhos de progresso, pílulas secundárias e fundos neutros |
| Accent Solid (Light UI) | #18181B | rgb(24,24,27) | Ação principal em fundos claros (com texto `#FFFFFF`) |
| Accent Solid (Darkroom) | #FAFAFA | rgb(250,250,250) | Ação principal em fundos escuros e Lightbox (com texto `#09090B`) |
| Alabaster Cream | #FAFAFA | rgb(250,250,250) | Texto principal sobre fundos Darkroom e superfícies estruturais |

### Neutral & Chart Scale

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Background (Alabaster Canvas) | #F4F4F5 | rgb(244,244,245) | Fundo global no tema claro |
| Surface Subtle (Sidebar) | #FAFAFA | rgb(250,250,250) | Barra lateral e cabeçalhos sutis claros |
| Surface Card | #FFFFFF | rgb(255,255,255) | Cartões principais, inputs e modais claros |
| Text Secondary | #3F3F46 | rgb(63,63,70) | Corpo auxiliar no tema claro |
| Text Muted | #52525B | rgb(82,82,91) | Rótulos auxiliares e metadados claros |
| Border | #DEDEE3 | rgb(222,222,227) | Divisores e bordas estruturais (`1px`) |
| Input Border | #71717A | rgb(113,113,122) | Bordas de campos e controles acessíveis |
| Chart Secondary | #686873 | rgb(104,104,115) | Segunda série gráfica (ex.: Fotos extras no comparativo mensal) |
| Chart Tertiary | #D1D1D8 | rgb(209,209,216) | Terceira série gráfica (ex.: Despesas no comparativo mensal) |
| Darkroom Card | #16161A | rgb(22,22,26) | Superfície de cartões no modo Darkroom |
| Darkroom Sidebar | #111114 | rgb(17,17,20) | Barra lateral e painéis do Lightbox Darkroom |
| Darkroom Border | #27272D | rgb(39,39,45) | Bordas estruturais no modo Darkroom |

### Semantic Colors

| State | Hex | Surface / Border (Light) | Darkroom Text | Usage |
|-------|-----|--------------------------|---------------|-------|
| Success | #065F46 | `#ECFDF5` / `#A7F3D0` | `#A7F3D0` | Contrato `ACTIVE`, pagamento confirmado, WhatsApp online, download liberado |
| Warning | #713F12 | `#FEF9C3` / `#EAB308` | `#FDE68A` | Aguardando Pix/entrada, prazo próximo do vencimento, 2FA pendente |
| Danger (Alert) | #991B1B | `#FEF2F2` / `#FCA5A5` | `#FECACA` | Parcela `OVERDUE`, erro de validação, falha de envio/saque |
| Danger (Action) | #B91C1C | `#B91C1C` (`:hover` `#991B1B`) | `#EF4444` | Botões destrutivos (`variant="destructive"`) |
| Info | #18181B | `#F4F4F5` / `#D4D4D8` | `#E4E4E7` | Galeria Modo A (`PROOFING_FIRST`), status informativos neutros |

### Accessibility

- **Contraste Acromático Puro:** `#111114` sobre `#FFFFFF` e `#FAFAFA` sobre `#09090B` garantem contraste WCAG AAA.
- **Escopo `.fg-darkroom-surface`:** painéis escuros fixos (como a dock inferior da galeria e o card lateral do estúdio) reatribuem `--accent` para `#FAFAFA` com `#09090B`, evitando conflito de contraste no modo claro.
- **Anti-AI-Slop Cromático:** proibido gradiente em texto (`background-clip: text`), botões neon ou degradês coloridos.

---

## 2. Typography

### Font Stack

```css
--font-heading: 'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, sans-serif;
--font-body: 'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, sans-serif;
--font-serif: 'Newsreader Variable', 'Newsreader', Georgia, Cambria, serif;
--font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
```

### Type Scale

| Element | Size (Desktop) | Size (Mobile) | Weight | Line Height | Usage |
|---------|----------------|---------------|--------|-------------|-------|
| Hero Display (`H1`) | `clamp(2.25rem, 4vw, 3.25rem)` | `36px` | 500–600 | `1.08` | Capas de galeria e títulos editoriais (`tracking: -0.03em`) |
| Page Title (`H2`) | `32px` (`2rem`) | `28px` | 500–600 | `1.15` | Títulos principais de módulos e telas |
| Card / Section (`H3`) | `24px` (`1.5rem`) | `20px` | 500–600 | `1.22` | Seções, cabeçalhos de modal e subcards |
| Body | `16px` (`1rem`) | `16px` | 400 | `1.5` | Corpo de leitura, descrições e botões padrão |
| UI Small (Floor) | `14px` (`0.875rem`) | `14px` | 400–600 | `1.45` | **Piso absoluto** para badges, rótulos, tabelas e helpers |
| Legal Caption | `12px` (`0.75rem`) | `12px` | 400 | `1.4` | Uso exclusivo para avisos legais no `<footer>` |

---

## 3. Logo Usage

Implementação oficial em código: [brand-logo.tsx](file:///c:/Users/user/Documents/sistemas/fotogem/src/components/brand-logo.tsx) e ativos oficiais em `public/images/`.

### Construction & Official Files

- **Símbolo:** cantoneiras arquitetônicas de visor óptico (viewfinder) envolvendo o monograma contínuo **"R"** com ponto central de foco em proporção 1:1.
- **Wordmark:** `Enquadra` em **Newsreader Variable**, peso `500`, `tracking: -0.03em`.
- **Arquivos oficiais gerados:**
  - `src/app/icon.svg` e `public/images/enquadra-mark.svg` (vetor adaptativo Light/Dark para favicon e UI)
  - `public/images/enquadra-mark-light.png` (`1024x1024` preto `#111113` sobre branco `#FFFFFF`)
  - `public/images/enquadra-mark-dark.png` (`1024x1024` branco `#FAFAFA` sobre preto `#0D0D0F`)
  - `public/images/enquadra-logo-full.png` (`1600x900` lockup horizontal claro)
  - `public/images/enquadra-logo-full-dark.png` (`1600x900` lockup horizontal escuro)

### Client Gallery Brand Priority

- Nas galerias públicas (`/g/[galleryToken]`), o estúdio fotográfico do tenant assume protagonismo no cabeçalho (`studioLogoUrl` + `studioDisplayName`), mantendo a assinatura **Enquadra** discreta no rodapé.

---

## 4. Changelog

| Version | Date | Changes |
|---------|------|---------|
| 2.0 | 2026-11-18 | Rebranding completo para **Enquadra**, migração da paleta para **Monocromático Acromático (Estilo Leica / Editorial P&B)**, geração dos novos logotipos vetoriais/PNG e reformulação UX da Galeria do Cliente (Masonry, Busca, Comparação Lado a Lado, Lightbox com Filmstrip e Dock com Revisão). |
| 1.0 | 2026-11-18 | Documentação inicial Fotogem (Editorial Pine & Studio Lime). |
