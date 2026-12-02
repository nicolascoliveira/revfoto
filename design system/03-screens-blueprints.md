# 03 · Blueprints de Telas & Fluxos Ponta a Ponta

> Mapeamento completo de todas as jornadas reais do **Fotogem** definidas nos documentos `docs/01` a `docs/05`, traduzidas para a linguagem visual **Editorial Pine & Studio Lime**.

---

## 1. Vitrine Pública & Landing Page (`/`) — Opcional / Aquisição SaaS
- **Navegação Superior:** Barra flutuante limpa em `#FFFFFF` (`border-radius: 9999px` ou container arredondado), logo `Fotogem` à esquerda, 4 links objetivos ao centro (`Recursos`, `Galerias Modo A/B`, `Financeiro Asaas`, `Planos`), botões `Entrar` (`outline` pill) e `Criar Estúdio` (`#0D2A24` pill).
- **Hero Assimétrica (Efeito Halo 50ms):**
  - Esquerda: Eyebrow `/Gestão & Galerias para Fotógrafos`, Headline em dois tons (`Feche contratos em minutos.` + `Entregue galerias que vendem extras sozinhas.`), parágrafo curto (`16px`) e CTA dual (`Começar Grátis` em `#0D2A24` + `Ver Galeria Demo` em `#FFFFFF` pill).
  - Direita: Composição em camadas com **fotografia real de estúdio** (`studio-desk-05.jpg` / retratos), sobreposta pelo **Widget Hero Lime** (`Saldo Disponível R$ 14.820,00`) e pelo **Card de Galeria + Pix** mostrando o produto real em ação.
- **Conformidade:** Integração prevista para **Cookiebot by Usercentrics + Google Consent Mode v2** caso scripts de marketing sejam carregados na vitrine pública.

---

## 2. Autenticação & Onboarding Financeiro Asaas (`(auth)` & `/finance/onboarding`)
- **Layout Split 50/50:**
  - Esquerda: Fotografia atmosférica em altura total (`studio-desk-05.jpg`) sem filtros artificiais, apenas um rodapé discreto com nome do estúdio ilustrativo e selo de segurança.
  - Direita: Cartão branco limpo (`max-w-[460px]`) com `BrandLogo`, abas limpas (`Entrar` / `Criar Conta`), validação campo-a-campo (`:user-invalid` sem limpar dados no submit) e botão `#0D2A24` pill.
- **Onboarding Financeiro (`/finance/onboarding`):** Stepper horizontal de 3 passos (`1. Dados CPF/CNPJ` -> `2. Chave Pix de Saque` -> `3. Subconta Asaas Aprovada`), exibindo feedback claro do split da plataforma (`2.50%`).

---

## 3. Painel do Fotógrafo — Shell & Visão Geral (`/dashboard`)
- **Shell Estrutural:**
  - **Sidebar (`268px` fixa no desktop / `<Sheet>` no mobile):** Fundo `#F4F6F5`, logo no topo, `/MENU PRINCIPAL` (`Visão Geral`, `Clientes`, `Orçamentos`, `Contratos`, `Galerias`, `Financeiro`), `/PREFERÊNCIAS` (`Configurações`), medidor de armazenamento R2 (`18,4 GB de 50 GB`), e **Card Dark Pine (`#0D2A24`)** no rodapé com status do WhatsApp Evolution ou upgrade de plano.
  - **Topbar:** Saudação em dois tons (`Olá, Estúdio Lumière`), busca global em pílula, pílulas de status (`WhatsApp Conectado`, `Asaas Ativo`), toggle Light/Darkroom e avatar.
- **Grid Bento do Dashboard (`/dashboard`):**
  1. **Linha 1 (12 colunas):**
     - `4 cols`: **Lime Hero Card (`#95EA63`)** — *Saldo Disponível para Saque* (`R$ 14.820,00`) + botões `Sacar via Pix` (branco pill) e `Novo Orçamento` (pine pill).
     - `5 cols`: **3 Mini KPI Cards** — *A Receber* (`R$ 9.400,00`), *Fotos Extras no Mês* (`R$ 3.640,00` + `+28%`), *Inadimplência* (`R$ 450,00`).
     - `3 cols`: **Taxa de Conversão** — Barra horizontal Deep Pine (`74%` · Propostas -> Contratos Ativos).
  2. **Linha 2 (12 colunas):**
     - `7 cols`: **Gráfico Empilhado 6 Meses** (`Faturamento Bruto` em `#0D2A24`, `Fotos Extras` em `#95EA63`, `Despesas` em `#C5CCC8`).
     - `5 cols`: **Donut de Receita por Origem** (`Entradas`, `Parcelas`, `Fotos Extras`) com tabs e total central.
  3. **Linha 3 (12 colunas):**
     - **Tabela Responsiva de Movimentações & Ações Rápidas** (container query adaptativo para cards no mobile).

---

## 4. Clientes, Pacotes, Orçamentos & Contratos (`/clients`, `/proposals`, `/contracts`)
- **CRM de Clientes (`/clients`):** Tabela responsiva com filtro por busca em pílula, telefone E.164 formatado e botão rápido de disparo WhatsApp / Novo Orçamento.
- **Construtor de Orçamentos (`/proposals`):**
  - Seleção de cliente + pacote (`ServicePackage`) + adicionais.
  - **Bloco de Regra Flexível de Pagamento:** 3 cartões de escolha (`FULL_AMOUNT`, `FIXED_VALUE`, `PERCENTAGE`) com cálculo instantâneo de `Entrada Agora` vs `Parcelas Restantes`.
  - Botão de geração e cópia do link público `/p/[proposalToken]` + envio direto via Evolution API.
- **Editor de Templates de Contrato (`/contracts`):**
  - Coluna esquerda: Editor markdown limpo com pílulas clicáveis de variáveis (`{{cliente_nome}}`, `{{cliente_cpf}}`, `{{valor_total}}`, `{{qtd_fotos_inclusas}}`, `{{valor_foto_extra}}`).
  - Coluna direita: Prévia tipográfica editorial do contrato renderizado.

---

## 5. Jornada Pública do Cliente — Proposta & Assinatura (`/p/[proposalToken]`)
- **Design Mobile-First (Coluna Central `max-w-3xl` sobre Canvas `#EBEEEC`):**
  1. **Cabeçalho do Estúdio:** Marca do fotógrafo + status badge (`Proposta Válida até 20/11`) + título em dois tons (`Ensaio Gestante Ouro` · `Studio Lumière`).
  2. **Resumo Interativo:** Pacote incluso (`20 fotos tratadas`, `2h de cobertura`), toggles de opcionais com recálculo imediato no rodapé e resumo da regra de pagamento definida pelo fotógrafo.
  3. **Dados Cadastrais + Contrato Preenchido em Tempo Real:** Inputs com borda `3.3:1` e validação inline; abaixo, o contrato com texto legível (`16px`, `line-height: 1.65`) e selo de auditoria jurídica (`Hash SHA-256 + IP + Carimbo UTC`).
  4. **Assinatura & Checkout Pix Instantâneo:** Botão `Li e Assino Digitalmente` -> transição direta para o **Card de Pagamento Pix** com QR Code limpo, código Copia e Cola em fonte mono e atualização automática ao confirmar o webhook Asaas.

---

## 6. Galerias do Fotógrafo (`/galleries` & `/galleries/[id]`)
- **Lista de Álbuns (`/galleries`):** Cards de capa limpa com thumbnail `16:10`, badge explícita de **Modo A** vs **Modo B**, barra de progresso da seleção (`18/20`), prazo (`selectionDeadline`) e status.
- **Workspace da Galeria (`/galleries/[id]`):**
  - **Barra de Cabeçalho + Stepper do Fluxo:** Mostra visualmente onde o álbum está (`Upload -> Aguardando Seleção -> Pagamento Extras -> Tratamento Modo A -> Entregue`).
  - **Abas Acessíveis (`.fg-tablist`):**
    1. `Fotos de Prova` (Upload em lote direto para R2 via Presigned PUT URLs com barras `<progress>` e badge `WebP 1600px + Marca d'Água`);
    2. `Seleção & Códigos Lightroom` (Lista copiável em 1 clique: `IMG_0452, IMG_0489, IMG_0510` + comentários por foto feitos pelo cliente);
    3. `Fotos Finais Tratadas` (Exclusivo **Modo A `PROOFING_FIRST`** para subir as versões finais sem marca d'água após o tratamento);
    4. `Regras & Desconto Progressivo` (Tabela editável `ExtraPhotoPricingTier`, bloqueio por inadimplência e senha PIN).

---

## 7. Galeria Pública do Cliente (`/g/[galleryToken]`) — O Produto Principal para o Cliente Final
- **Portão PIN Opcional (`GalleryPinGate`):** Cartão centralizado com 4–6 dígitos numéricos grandes (`tabular-nums`, `24px`), botão `Acessar Galeria`.
- **Cabeçalho da Galeria:** Título editorial com itálico seletivo em `Newsreader` (*"Memórias de **Clara & Rafael.**"*), badge do Modo (`Modo A` ou `Modo B`), prazo de escolha e filtros em pílula (`Todas (48)`, `Selecionadas (22)`, `Não selecionadas (26)`, `Com observações (3)`).
- **Grade Responsiva:** `1 col` mobile compacto / `2 cols` mobile grid, `3 cols` tablet, `4 cols` desktop (`gap: 16px`, `content-visibility: auto` em chunks para rolagem a 60fps).
- **Lightbox Darkroom (`<dialog class="fg-lightbox-darkroom">`):** Fundo `#081411`, navegação por teclado (`←` / `→` / `Esc`), botão gigante de favoritar (`Heart`), campo de observação para o fotógrafo (`clientComment`) e botão `Baixar Alta Resolução` quando `isUnlockedForDownload = true`.
- **Sticky Bottom Selection & Gamification Dock:** Sempre visível no rodapé respeitando `safe-area-inset-bottom`, atualizando instantaneamente contadores, faixa de desconto progressivo em **Studio Lime `#95EA63`** e abrindo o modal de Checkout Pix caso `extraCount > 0`.

---

## 8. Financeiro (`/finance`), Configurações (`/settings`) & Admin (`/admin`)
- **Financeiro (`/finance`):** Carteira Asaas, extrato filtrável por origem (`Entrada`, `Parcela`, `Fotos Extras`), registro de despesas por evento (`EventExpense`) calculando **Lucro Líquido Real**, e modal `<dialog>` de **Solicitação de Saque Pix**.
- **Configurações (`/settings`):** Upload de logo e marca d'água PNG com controle deslizante de opacidade (`range`), conexão WhatsApp via **QR Code Evolution API** com indicador pulsante de status (`open` / `connecting`) e edição dos templates dos 8 gatilhos automáticos.
- **Console Super Admin (`/admin`):** Cluster dot-matrix para MRR, Churn, Volume Transacionado, uso de armazenamento Cloudflare R2 por tenant e gestão de planos (`START`, `PRO`, `STUDIO`).
