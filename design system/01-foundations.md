# 01 · Fundamentos do Design System Fotogem

> **Posicionamento Visual:** *Editorial Mineral Pine & Studio Lime* — clareza financeira institucional unida à respiração de galeria fotográfica autoral.

---

## 1. Princípios de Direção de Arte

1. **Neutralidade Mineral a Serviço da Fotografia:**
   Um SaaS para fotógrafos não pode competir em saturação com os ensaios do usuário. O canvas Mineral Mist (`#EBEEEC`) e os cartões brancos (`#FFFFFF`) atuam como *passe-partout* neutro — deixando casamentos, ensaios gestante e retratos de estúdio com fidelidade cromática absoluta.
2. **Uma Única Cor de Destaque Chapada (`#95EA63`):**
   Zero gradientes em botões, zero títulos em `background-clip: text`, zero brilhos neon artificiais. O **Studio Lime** (`#95EA63`) destaca apenas o que gera ação financeira ou conversão imediata (Saldo para Saque, CTA principal de pagamento Pix, metas batidas e desconto progressivo de fotos extras), sempre com texto **Deep Pine (`#0D2A24`)** para contraste `10.36:1` (AAA).
3. **Gramática Editorial em Dois Tons & Prefixos `/Seção`:**
   Títulos de página e manifesto usam contraste de peso e valor tonal entre a cláusula principal (`#0D2A24`, peso `600`, `tracking: -0.03em`) e a cláusula complementar (`#646E6A`, peso `400`). Subseções iniciam com prefixo arquitetônico `/Visão Geral`, `/Modo A · Prova`, `/Contratos`.
4. **Esforço Cognitivo Zero & Lei de Jakob:**
   Sidebar fixa à esquerda no desktop (`268px`), busca global no topo, ação financeira primária no topo direito do card hero, e barra fixa inferior na galeria pública mobile-first. Inove na direção visual e fluidez — nunca escondendo onde clicar.
5. **Piso Tipográfico Inegociável (`>= 14px`):**
   Nenhum texto funcional (eixo de gráfico, badge, legenda de tabela, helper de formulário, botão) fica abaixo de `14px` (`0.875rem`). Corpo e botões principais usam `16px` (`1rem`). Apenas avisos legais discretos no `<footer>` podem usar `12px`.

---

## 2. Identidade da Marca & Grade de Construção (`Fotogem`)

O emblema **Fotogem** combina um **prisma lapidado** (gem) com a **abertura diagonal do diafragma** (aperture blade) em ângulos precisos de `45°` e `60°`, sempre alinhado a uma grade modular de `24 × 24` unidades com respiro mínimo de `4` unidades ao redor.

```text
Unidades da Grade Modular (Proporção 4 : 16 : 14 : 85)
┌────┬────────────────┬────┬─────────────────────────────────┐
│ 4  │                │    │                                 │
├────┼────────────────┼────┼─────────────────────────────────┤
│    │   ╔════════╗   │    │                                 │
│ 16 │   ║  [FG]  ║   │ 14 │    Fotogem                      │
│    │   ╚════════╝   │    │    Wordmark Plus Jakarta 600    │
├────┼────────────────┼────┼─────────────────────────────────┤
│ 4  │     16 u       │    │              85 u               │
└────┴────────────────┴────┴─────────────────────────────────┘
```

### Aplicações Oficiais do Símbolo
- **App Tile Primário (Claro):** Fundo chapado `#95EA63` (`border-radius: 16px` ou `22%`), símbolo em `#0D2A24`.
- **App Tile Institucional (Escuro):** Fundo chapado `#0D2A24`, símbolo em `#95EA63`.
- **Wordmark:** `Fotogem` em **Plus Jakarta Sans Variable** `600`, tracking `-0.03em`, cor `#0D2A24` (claro) ou `#F0F4F2` (Darkroom).

---

## 3. Sistema de Cores & Matriz de Contraste WCAG

### 3.1. Escala Primitiva Mineral & Deep Pine

| Token | Hex | Função Principal |
| :--- | :--- | :--- |
| `--fg-canvas` | `#EBEEEC` | Fundo global da viewport e área de trabalho |
| `--fg-canvas-subtle` | `#F4F6F5` | Sidebar do estúdio, cabeçalhos de tabela e painéis secundários |
| `--fg-surface` | `#FFFFFF` | Cartões de conteúdo, modais, tabelas e células principais |
| `--fg-surface-muted` | `#E3E7E5` | Trilhos inativos, fundos de avatar e agrupamentos de ícones |
| `--fg-border` | `#DCE1DE` | Bordas estruturais `1px` em cartões e divisores |
| `--fg-border-input` | `#85908C` | Bordas de `<input>`, `<select>` e controles (`3.30:1` em `#FFFFFF` — WCAG 1.4.11) |
| `--fg-ink` | `#0D2A24` | Títulos, números hero, texto primário, botões escuros, barras principais |
| `--fg-ink-secondary` | `#475450` | Corpo de texto, descrições e cláusulas de contrato |
| `--fg-ink-muted` | `#5B6662` | Rótulos auxiliares, metadados de tabela e legendas (`>= 14px`) |
| `--fg-ink-twotone` | `#646E6A` | Segunda cláusula dos títulos editoriais em dois tons (`4.52:1` no canvas) |

### 3.2. Destaque Único & Estados Semânticos

| Token | Superfície | Borda | Texto / Tinta | Regra de Uso |
| :--- | :--- | :--- | :--- | :--- |
| **Studio Lime (Accent)** | `#95EA63` | — | `#0D2A24` (`10.36:1` AAA) | Card Hero de Saldo, CTA Pix Principal, Fotos Extras Selecionadas, Progress Bar ativa |
| **Lime Soft Tint** | `#E3F7D5` | `#B5E697` | `#14532D` (`8.04:1` AAA) | Card de destaque analítico, deltas positivos (`+18%`), modo B liberado |
| **Success / Recebido** | `#E3F7D5` | `#B5E697` | `#14532D` (`8.04:1` AAA) | Pagamento confirmado, Contrato `ACTIVE`, WhatsApp conectado, Download liberado |
| **Warning / Pendente** | `#FEF3C7` | `#E9C96B` | `#714908` (`7.09:1` AAA) | Aguardando Pix, Proposta expira em 48h, Parcela a vencer |
| **Danger / Inadimplente** | `#FEE2E2` | `#ECA7A7` | `#8C1D1D` (`7.45:1` AAA) | Parcela vencida (`OVERDUE`), Falha de saque, Bloqueio de download |
| **Info / Pós-Produção** | `#E5ECEA` | `#B8C7C2` | `#0D2A24` (`12.6:1` AAA) | Galeria Modo A (`PROOFING_FIRST`), `IN_POST_PRODUCTION` |

### 3.3. Modo Darkroom Atelier (`.dark` / Lightbox)
Para galerias públicas noturnas, edição em estúdio com baixa luminosidade e **obrigatoriamente dentro do Lightbox (`<dialog>`)** via escopo isolado de tema:
- Canvas: `#081411` | Superfície: `#132A24` | Borda: `#244239`
- Texto Principal: `#F0F4F2` (`16.92:1` AAA) | Secundário: `#9BA8A3` (`6.16:1` AA+)
- Destaque Lime: `#95EA63` com tinta `#0D2A24` (`10.36:1` AAA)

---

## 4. Tipografia & Ritmo Vertical

| Papel | Família | Peso | Tamanho | Line-Height | Tracking | Uso |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Hero Editorial** | Plus Jakarta Sans | 600 / 400 | `clamp(2.25rem, 4vw, 3.25rem)` (36–52px) | `1.08` | `-0.03em` | Capas, Landing, Empty States |
| **Editorial Serif Accent** | Newsreader Variable | 400 Italic | Igual ao pai | `1.08` | `-0.01em` | Ênfase seletiva em galerias de cliente e propostas |
| **KPI Hero Metric** | Plus Jakarta Sans (`tabular-nums`) | 700 | `clamp(2rem, 3vw, 2.75rem)` (32–44px) | `1.10` | `-0.03em` | Saldo disponível, valor total da proposta |
| **Título de Página (`H2`)** | Plus Jakarta Sans | 600 | `2rem` (`32px`) | `1.15` | `-0.025em` | Cabeçalhos `/dashboard`, `/galleries` |
| **Título de Módulo (`H3`)** | Plus Jakarta Sans | 600 | `1.5rem` (`24px`) | `1.22` | `-0.02em` | Seções e cabeçalhos de modal |
| **Título de Card (`H4`)** | Plus Jakarta Sans | 600 | `1.25rem` (`20px`) | `1.30` | `-0.015em` | Cards de métrica, pacotes e contratos |
| **Corpo & CTAs (`Body`)** | Plus Jakarta Sans | 400 / 600 | `1rem` (`16px`) | `1.55` | `0` | Parágrafos, contratos, botões padrão |
| **UI Piso Mínimo (`UI-14`)** | Plus Jakarta Sans | 500 / 600 | `0.875rem` (`14px`) | `1.40` | `0` | Badges, labels de form, eixos de gráfico, células de tabela |
| **Dados Técnicos (`Mono`)** | JetBrains Mono | 500 | `0.875rem` (`14px`) | `1.45` | `0` | `IMG_4821.JPG`, Hash SHA-256, Código Pix, Tokens |
| **Rodapé Legal (`Footer`)** | Plus Jakarta Sans | 400 | `0.75rem` (`12px`) | `1.40` | `0` | **Exclusivo** para copyright e CNPJ no `<footer>` |

---

## 5. Raios, Elevação, Grid & Iconografia

### 5.1. Escala de Raios (Arquitetura Suave)
- **Pill (`9999px`):** Todos os botões primários/secundários/outline, badges de status, itens ativos da sidebar, campos de busca, linhas de metadados (`/Project`).
- **Hero & Shell Containers (`24px` / `1.5rem`):** Card hero `Total Balance`, modais `<dialog>`, mockup de vitrine, container principal de galeria.
- **Cards Padrão (`20px` / `1.25rem`):** Cards de KPI, gráficos, lista de clientes, cartões de pacote.
- **Wells & Fotos (`16px` / `1rem`):** Miniaturas de fotos na grade `/g/[token]`, blocos internos de gráfico, área de upload R2.
- **Inputs (`12px` / `0.75rem`):** Campos de texto, textareas de cláusulas contratuais, selects.

### 5.2. Elevação Tonal (Sem Bordas Brilhantes)
- Nível 0 (Canvas): `#EBEEEC` sem sombra.
- Nível 1 (Cartão): `#FFFFFF` + `border: 1px solid #DCE1DE` + `box-shadow: 0 1px 2px rgba(13,42,36,0.04), 0 8px 24px -12px rgba(13,42,36,0.06)`.
- Nível 2 (Flutuante / Sticky Bar / Modal): `box-shadow: 0 18px 40px -12px rgba(13,42,36,0.16)`.

### 5.3. Iconografia Real (`Lucide Icons`)
- Biblioteca obrigatória: `lucide-react` (stroke `1.75px`, tamanho `18px` em botões, `20px` em cápsulas de card, `22px` em barras de ação).
- **Padrão de Cápsula Circular:** Ícones de categoria/ação nos cards sentam dentro de um círculo `40px × 40px` (ou `44px × 44px` em áreas touch) com fundo `#F4F6F5` ou `#FFFFFF` e borda `#DCE1DE` — exatamente como nos painéis de referência.

---

## 6. Movimento & Acessibilidade

- **Curva Editorial Padrão:** `cubic-bezier(0.22, 1, 0.36, 1)` (`150ms` micro-interações, `240ms` abertura de cards/abas, `380ms` transições de fluxo).
- **Respeito Absoluto ao Hardware:** Toda animação (GSAP/CSS) deve obedecer `@media (prefers-reduced-motion: reduce)` mantendo visibilidade imediata (`opacity: 1`, `transform: none`) sem FOUC.
- **Alvos de Toque:** Em dispositivos `pointer: coarse` (mobile de clientes escolhendo fotos), todo botão interativo (coração, comentário, zoom, fechar) garante área mínima de `44px × 44px`.
