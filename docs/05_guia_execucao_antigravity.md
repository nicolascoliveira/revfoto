# Guia de Execução e Roteiro de Prompts para o Antigravity (`ANTIGRAVITY_ROADMAP.md`)

## 1. Como Organizar os Arquivos dentro do Antigravity

Para que o agente do **Antigravity** programe o sistema inteiro com precisão cirúrgica e sem perder contexto entre as sessões:

1. Crie uma pasta vazia para o seu projeto no computador e abra-a no **Antigravity**.
2. Crie uma pasta chamada `docs/` na raiz do projeto e coloque os 5 arquivos deste dossiê dentro dela:
   * `docs/01_PRD_PRODUTO_E_REGRAS.md`
   * `docs/02_ARQUITETURA_E_STACK.md`
   * `docs/03_DATABASE_SCHEMA.md`
   * `docs/04_API_PAGAMENTOS_E_EVOLUTION.md`
   * `docs/05_GUIA_EXECUCAO_ANTIGRAVITY.md`
3. Crie um arquivo de regras de contexto na raiz do projeto (ex.: `GEMINI.md` ou `.antigravity/rules.md`) com o bloco abaixo para que o agente nunca desvie da arquitetura definida.

## 2. Regra Global do Agente (`GEMINI.md` / Contexto Fixo)

Copie e cole este texto no arquivo `GEMINI.md` na raiz do projeto:

```markdown
# Diretrizes Obrigatórias do Projeto (SaaS para Fotógrafos)

1. Fonte da Verdade: Antes de escrever qualquer código, consulte sempre os documentos em `docs/01_PRD_PRODUTO_E_REGRAS.md`, `docs/02_ARQUITETURA_E_STACK.md`, `docs/03_DATABASE_SCHEMA.md` e `docs/04_API_PAGAMENTOS_E_EVOLUTION.md`.
2. Stack Estrita: Utilize Next.js 15 (App Router), TypeScript estrito, Tailwind CSS + shadcn/ui, Prisma ORM com PostgreSQL, BullMQ + Redis, Sharp e SDK S3 para Cloudflare R2.
3. Isolamento Multi-Tenant: Todas as queries do painel do fotógrafo devem filtrar obrigatoriamente por `photographerId` da sessão autenticada.
4. Regras Críticas de Negócio:
   - Todo orçamento (`Proposal`) permite que o fotógrafo escolha entre receber 100% no ato (`FULL_AMOUNT`), valor fixo de entrada (`FIXED_VALUE`) ou percentual de entrada (`PERCENTAGE`).
   - Toda galeria (`Gallery`) opera em Modo A (`PROOFING_FIRST`: seleção primeiro -> edição -> upload das finais) ou Modo B (`READY_TO_DOWNLOAD`: fotos já sobem prontas e liberam download imediato após seleção/pagamento).
   - Jamais exponha a URL direta do bucket privado de fotos originais sem marca d'água; gere Presigned GET URLs apenas para fotos com `isUnlockedForDownload = true`.
```

## 3. Roteiro de Construção em 7 Fases (Prompts Prontos para Copiar e Colar)

Nunca peça ao Antigravity para criar o sistema inteiro em uma única mensagem. Execute **uma fase por vez**, teste na tela e só então envie o prompt da fase seguinte:

### Fase 1: Setup Inicial, Banco de Dados e Autenticação Multi-Tenant
> **Prompt para enviar ao Antigravity:**
> "Leia os arquivos em `docs/02_ARQUITETURA_E_STACK.md` e `docs/03_DATABASE_SCHEMA.md`. Inicialize o projeto Next.js 15 com TypeScript, Tailwind CSS e shadcn/ui. Configure o Prisma com o schema completo de `docs/03_DATABASE_SCHEMA.md`, crie o arquivo `.env.example` e implemente a autenticação do Fotógrafo (Login, Cadastro e layout base do Dashboard lateral com as rotas: Visão Geral, Clientes, Orçamentos, Contratos, Galerias, Financeiro e Configurações)."

### Fase 2: CRM de Clientes, Catálogo de Pacotes eTemplates de Contrato
> **Prompt para enviar ao Antigravity:**
> "Consultando `docs/01_PRD_PRODUTO_E_REGRAS.md` (seções 3.1 e 3.3), implemente o CRUD completo de Clientes (`Client`), Pacotes de Serviço (`ServicePackage`) e Templates de Contrato (`ContractTemplate`) com editor de variáveis dinâmicas (`{{cliente_nome}}`, `{{cliente_cpf}}`, `{{pacote_nome}}`, `{{qtd_fotos_inclusas}}`, `{{valor_foto_extra}}`, `{{valor_total}}`, `{{forma_pagamento}}`, `{{data_evento}}`). Crie também o serviço `src/lib/contract-parser.ts` que substitui essas variáveis e gera o hash SHA-256 do contrato."

### Fase 3: Orçamentos com Pagamento Flexível e Assinatura Digital do Cliente
> **Prompt para enviar ao Antigravity:**
> "Leia `docs/01_PRD_PRODUTO_E_REGRAS.md` (seções 3.2 e 3.3) e `docs/04_API_PAGAMENTOS_E_EVOLUTION.md` (seção 1.1). Implemente o módulo de criação de Orçamentos (`Proposal`) permitindo que o fotógrafo escolha a modalidade de entrada (`FULL_AMOUNT`, `FIXED_VALUE` em R$ ou `PERCENTAGE` em %) e o número de parcelas restantes. Em seguida, construa a página pública mobile-first `/p/[proposalToken]` onde o cliente visualiza a proposta, preenche seus dados, lê o contrato gerado dinamicamente, assina eletronicamente (gravando IP, User-Agent, Timestamp e Hash SHA-256 em `Contract`) e avança para a etapa de pagamento da entrada."

### Fase 4: Upload em Lote no Cloudflare R2 e Processamento de Marca d'Água (`Sharp`)
> **Prompt para enviar ao Antigravity:**
> "Siga `docs/02_ARQUITETURA_E_STACK.md` (seção 3) para implementar o módulo de criação de Galerias (`Gallery`) no painel do fotógrafo, permitindo escolher entre o Modo A (`PROOFING_FIRST`) e o Modo B (`READY_TO_DOWNLOAD`), definir a franquia de fotos inclusas (`includedPhotosLimit`), o preço da foto extra e faixas de desconto progressivo (`ExtraPhotoPricingTier`). Implemente o upload direto via Presigned URLs para o Cloudflare R2 e o processamento com `sharp` que gera a miniatura WebP (`500px`) e a imagem de prova WebP (`1600px`) com a marca d'água do fotógrafo aplicada."

### Fase 5: Galeria Pública do Cliente, Contador de Fotos Extras e Modos A e B
> **Prompt para enviar ao Antigravity:**
> "Consultando `docs/01_PRD_PRODUTO_E_REGRAS.md` (seção 3.4) e `docs/04_API_PAGAMENTOS_E_EVOLUTION.md` (seção 1.2), construa a experiência pública da galeria do cliente em `/g/[galleryToken]`. Inclua validação opcional por PIN, grade responsiva com Lightbox, botão de coração para selecionar fotos, comentários por foto e barra fixa inferior mostrando `Selecionadas: X de Y inclusas`, o cálculo em tempo real de fotos extras e os avisos de desconto progressivo. Implemente a finalização da seleção diferenciando o fluxo do Modo A (envia lista de códigos de arquivo para o fotógrafo editar e habilita aba para o fotógrafo subir as fotos finais tratadas) e do Modo B (libera download imediato via Presigned GET URL das fotos selecionadas assim que quitadas)."

### Fase 6: Integração Asaas (Subcontas, Split, Checkout Pix/Cartão e Saque)
> **Prompt para enviar ao Antigravity:**
> "Leia `docs/04_API_PAGAMENTOS_E_EVOLUTION.md` (seção 2). Implemente o cliente Asaas (`src/lib/asaas.ts`), a tela de Onboarding Financeiro do fotógrafo (criação automática da subconta Asaas e cadastro de chave Pix para saque), a geração de cobranças com Split para a Entrada do Contrato e para Pedidos de Fotos Extras (`ExtraPhotoOrder`) com QR Code Pix Copia e Cola na tela do cliente, o endpoint de Webhook `/api/webhooks/asaas` que ativa o contrato ou libera as fotos extras automaticamente, e a tela Financeira do fotógrafo com saldo disponível, extrato e botão de Solicitar Saque (`POST /v3/transfers`)."

### Fase 7: Automação de WhatsApp com Evolution API e Dashboard de Métricas
> **Prompt para enviar ao Antigravity:**
> "Leia `docs/01_PRD_PRODUTO_E_REGRAS.md` (seções 3.5 e 3.6) e `docs/04_API_PAGAMENTOS_E_EVOLUTION.md` (seção 3). Implemente a integração com a Evolution API v2 (`src/lib/evolution.ts`), a tela para o fotógrafo conectar seu WhatsApp lendo o QR Code no painel e os disparos automáticos (orçamento enviado, contrato assinado, galeria liberada, fotos extras pagas e fotos finais prontas). Por fim, construa a tela principal do Dashboard com os gráficos de faturamento mensal, receita gerada apenas com fotos extras, taxa de conversão de propostas e controle de despesas por evento."
