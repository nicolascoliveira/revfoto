# 02 · Biblioteca de Componentes & Estados de Domínio

> Todos os componentes seguem a geometria **Soft Pill & Architectural Card**, piso tipográfico **`>= 14px`**, ícones **Lucide (`1.75px`)** e contraste verificado em **Light Mineral** e **Darkroom Atelier**.

---

## 1. Botões (`Button`)

| Variante | Fundo | Texto | Borda | Uso Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`pine` (Default)** | `#0D2A24` | `#FFFFFF` (`15.29:1`) | nenhuma | Ação primária do sistema (Salvar Proposta, Assinar Contrato, Exportar Lista, Enviar Cobrança) |
| **`lime` (Accent CTA)** | `#95EA63` | `#0D2A24` (`10.36:1`) | nenhuma | CTA de conversão/dinheiro imediato (`Sacar via Pix`, `Pagar Entrada Pix`, `Finalizar & Pagar Extras`, `Upgrade Studio`) |
| **`mist` (Secondary)** | `#FFFFFF` | `#0D2A24` (`15.29:1`) | `1px solid #DCE1DE` | Ações secundárias sobre canvas (`Nova Galeria`, `Baixar PDF`, `Copiar Pix`) |
| **`outline`** | transparente | `#0D2A24` | `1px solid #85908C` | Filtros de barra, `Log in`, ações terciárias reversíveis |
| **`ghost`** | transparente | `#475450` | nenhuma | Navegação auxiliar, botões de fechamento e toolbar |
| **`destructive`** | `#C81E1E` | `#FFFFFF` | nenhuma | Excluir álbum, cancelar contrato, revogar acesso |

### Tamanhos & Alvos Touch
- `pill-lg`: `height: 48px`, `padding: 0 24px`, `font-size: 16px`, `border-radius: 9999px` (CTAs principais).
- `pill-md`: `height: 44px`, `padding: 0 20px`, `font-size: 15px`, `border-radius: 9999px` (Padrão em formulários e modais — garante alvo mínimo mobile `44px`).
- `pill-sm`: `height: 36px` (`44px` em `pointer: coarse`), `padding: 0 14px`, `font-size: 14px`, `border-radius: 9999px`.
- `icon-circle`: `44px × 44px`, `border-radius: 9999px` (Ações `+`, `↗`, `Heart`, `ZoomIn`, `MessageSquare`).

---

## 2. Badges & Pílulas de Domínio (Mapeamento Completo do Prisma)

**Regra WCAG 1.4.1:** Nenhum badge comunica estado apenas pela cor; todo badge combina texto claro + ícone Lucide `14px` ou indicador circular sólido.

### 2.1. Propostas (`ProposalStatus`)
- `DRAFT`: Fundo `#F4F6F5`, Borda `#DCE1DE`, Texto `#5B6662` — *"Rascunho"*
- `SENT`: Fundo `#E5ECEA`, Borda `#B8C7C2`, Texto `#0D2A24` — *"Enviada"*
- `VIEWED`: Fundo `#FEF3C7`, Borda `#E9C96B`, Texto `#714908` — *"Visualizada"*
- `ACCEPTED`: Fundo `#E3F7D5`, Borda `#B5E697`, Texto `#14532D` — *"Aprovada"*
- `EXPIRED` / `CANCELED`: Fundo `#FEE2E2`, Borda `#ECA7A7`, Texto `#8C1D1D` — *"Expirada"* / *"Cancelada"*

### 2.2. Contratos (`ContractStatus`)
- `PENDING_SIGNATURE`: Fundo `#FEF3C7`, Texto `#714908` — *"Aguardando Assinatura"*
- `AWAITING_ENTRY_PAYMENT`: Fundo `#FEF3C7`, Texto `#714908` — *"Aguardando Sinal"*
- `ACTIVE`: Fundo `#E3F7D5`, Texto `#14532D` — *"Contrato Ativo · Data Reservada"*
- `COMPLETED`: Fundo `#0D2A24`, Texto `#FFFFFF` — *"Quitado e Concluído"*
- `CANCELED`: Fundo `#FEE2E2`, Texto `#8C1D1D` — *"Cancelado"*

### 2.3. Galerias: Modos A vs B (`GalleryMode`) & Estados (`GalleryStatus`)
- **Modo A (`PROOFING_FIRST`):** Pílula `#E5ECEA` + Borda `#B8C7C2` + Texto `#0D2A24` — *"Modo A · Seleção Primeiro"*
- **Modo B (`READY_TO_DOWNLOAD`):** Pílula `#E3F7D5` + Borda `#B5E697` + Texto `#14532D` — *"Modo B · Download Imediato"*
- `DRAFT` -> *"Em Upload"*
- `AWAITING_SELECTION` -> *"Aguardando Seleção"*
- `PENDING_EXTRA_PAY` -> *"Aguardando Pix Extras"*
- `IN_POST_PRODUCTION` -> *"Em Tratamento (Lightroom)"*
- `DELIVERED` -> *"Alta Resolução Liberada"*

### 2.4. Pagamentos & Saques (`PaymentStatus`, `PayoutStatus`)
- `RECEIVED` / `CONFIRMED` / `DONE`: Fundo `#E3F7D5`, Texto `#14532D`
- `PENDING` / `PROCESSING`: Fundo `#FEF3C7`, Texto `#714908`
- `OVERDUE` / `FAILED`: Fundo `#FEE2E2`, Texto `#8C1D1D`

---

## 3. Cards & Módulos KPI (Padrão Bento Inspirado nas Referências)

1. **Card Hero Financeiro (Studio Lime `#95EA63`):**
   - `border-radius: 24px`, fundo chapado `#95EA63`, texto `#0D2A24`.
   - Cabeçalho com label (`Saldo Disponível para Saque`) + botão circular `+` (`44px` branco).
   - Valor gigante em `tabular-nums` (`R$ 14.820,00`).
   - Par de botões pill no rodapé: `Sacar via Pix` (branco `#FFFFFF` + texto `#0D2A24`) e `Nova Cobrança` (Deep Pine `#0D2A24` + texto `#FFFFFF`).
2. **Sub-KPI Card Neutro (`#FFFFFF`):**
   - Cápsula circular `40px` (`#F4F6F5`) com ícone Lucide, título em `#5B6662`, valor grande `#0D2A24` + pílula de variação (`+18%` em `#E3F7D5`).
3. **Cluster Dot-Matrix (Conversão / Adesão):**
   - Cards comparativos de `3` colunas onde o indicador central recebe destaque `#95EA63` e cada cartão exibe uma fileira de `10` pontos circulares (`12px` de diâmetro, preenchidos em `#0D2A24` ou `#95EA63` vs anel vazado).
4. **Card Dark Pine de Ação na Sidebar (`#0D2A24`):**
   - `border-radius: 20px`, texto `#FFFFFF`, ícone em cápsula translúcida `rgba(255,255,255,0.12)` e CTA full-pill `#95EA63` (`Conectar WhatsApp` ou `Gerenciar Plano Studio`).

---

## 4. Formulários, Sliders & Controles de Regra de Negócio

- **Campos (`Input` / `Select` / `Textarea`):** Altura mínima `44px`, raio `12px`, borda `1px solid #85908C` (`3.30:1` em `#FFFFFF`), foco `outline: 2px solid #0D2A24; outline-offset: 2px`.
- **Busca Global em Pílula:** `height: 44px`, `border-radius: 9999px`, ícone `Search` à esquerda, atalho visual discreto ou limpar à direita.
- **Seletor de Modalidade de Entrada (`EntryPaymentType`):** Grupo de 3 radio-cards clicáveis (`100% no Ato`, `Entrada Fixa R$`, `Entrada Percentual %`) com borda `2px solid #0D2A24` + fundo `#E3F7D5` quando selecionado, e simulação em tempo real do sinal vs parcelas restantes.
- **Controles Nativos Tematizados:** Checkboxes, radios, `<input type="range">` (opacidade da marca d'água) e `<progress>` (fila de upload R2 em lotes de 5) usam `accent-color: var(--fg-primary)` para consistência nativa sem hacks.

---

## 5. Visualização de Dados (Zero Gradientes Decorativos em Botões/Textos)

1. **Gráfico de Barras Empilhadas (`Faturamento vs Fotos Extras vs Despesas`):**
   - Colunas mensais com cantos arredondados (`rx: 6px`), cor sólida `#0D2A24` (Pacotes/Contratos), `#95EA63` (Fotos Extras) e `#C5CCC8` (Despesas), com tooltip interativo em hover/foco.
2. **Donut Segmentado (`Origem da Receita`):**
   - Abas no topo (`Entradas & Parcelas` | `Fotos Extras`) usando `.fg-tablist` com indicador de borda inferior `3px solid #95EA63`. Centro mostra o total consolidado em `tabular-nums`.
3. **Medidor Linear / Semicírculo (`Cota R2` & `Taxa de Conversão`):**
   - Trilho `#E3E7E5`, preenchimento `#0D2A24` ou `#95EA63`, texto de percentual sempre `>= 14px`.
4. **Stepper Horizontal de Jornada:**
   - Trilha contínua ligando `Proposta` -> `Assinatura` -> `Sinal Pix` -> `Galeria` -> `Seleção / Extras` -> `Entrega`. Etapas concluídas em `#95EA63`, etapa atual com tag pill `#95EA63` + `#0D2A24`.

---

## 6. Componentes Exclusivos de Galeria & Cliente Final

### 6.1. Card de Foto em Prova (`/g/[galleryToken]`)
- Aspecto preservando proporção original (`aspect-[4/5]` ou `aspect-[3/2]`), `border-radius: 16px`, `overflow: hidden`.
- **Estado Não Selecionado:** Imagem limpa + botão circular `44px` no canto superior direito (`Heart` outline em pílula translúcida `rgba(255,255,255,0.92)`), nome técnico do arquivo (`IMG_4821.JPG`) no rodapé em `14px` mono legível sobre faixa sólida/translúcida escura.
- **Estado Selecionado Inclusa (`SELECTED_INCLUDED`):** Borda anel `3px solid #0D2A24`, badge pill `"Inclusa"` (`#0D2A24` + `#FFFFFF`), botão `Heart` preenchido.
- **Estado Selecionado Extra (`SELECTED_EXTRA`):** Borda anel `3px solid #95EA63`, badge pill `"Extra · R$ 20"` (`#95EA63` + `#0D2A24`), facilitando percepção imediata sem ambiguidade.
- **Ações no Card:** Zoom (abre `<dialog>` Darkroom Lightbox) e Comentário (`MessageSquare` para pedido de edição no Modo A, ex.: *"Suavizar sombra no rosto"*).

### 6.2. Barra Fixa Inferior de Seleção & Gamificação (`.fg-gallery-dock`)
- Ancorada no rodapé (`position: fixed; bottom: 0; padding-bottom: max(12px, env(safe-area-inset-bottom))`), superfície Deep Pine `#0D2A24` com texto branco (`15.29:1`) ou Surface `#FFFFFF` com borda superior estrutural.
- Exibe:
  1. Contador `Selecionadas: 22 de 20 inclusas` (`tabular-nums`);
  2. Pílula dinâmica de **Gamificação Progressiva** em `#95EA63` + `#0D2A24`: *"Faltam 4 fotos para o preço cair de R$ 25 para R$ 20!"*;
  3. Subtotal de extras (`2 extras · R$ 50,00`);
  4. Botão CTA pill `#95EA63`: *"Finalizar Seleção"* (ou *"Pagar R$ 50,00 via Pix"*).

### 6.3. Tabelas Responsivas (`.fg-table-wrapper`)
- Usa `container-type: inline-size`. Acima de `600px`: tabela semântica completa com `<thead>` sticky e `<tbody> th` sticky. Abaixo de `600px`: transforma cada `<tr>` automaticamente em um cartão empilhado com rótulos via `::before` (`--label-N`).

### 6.4. Modais Nativos (`<dialog>`) & Lightbox Darkroom
- Todos os modais (Saque Pix, Checkout Pix QR Code, Exportação Lightroom, Lightbox) usam `<dialog>` nativo com `showModal()`, `overscroll-behavior: contain` no modal e `overflow: hidden; overscroll-behavior: contain` no `::backdrop`.
- O Lightbox força `color-scheme: dark` (`#081411`) via classe isolada `.fg-lightbox-darkroom`, independentemente de a página estar no tema claro.
