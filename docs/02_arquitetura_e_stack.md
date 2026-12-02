# Especificação de Arquitetura e Stack Técnica (`ARCHITECTURE.md`)

## 1. Diretrizes para o Agente de IA (Antigravity)
Este documento define a arquitetura técnica obrigatória do projeto. Todas as implementações geradas pelo agente no Antigravity devem seguir estritamente esta stack, padrão de pastas e fluxo de processamento de arquivos.

## 2. Stack Tecnológica Definida

| Camada | Tecnologia Escolhida | Justificativa Técnica |
| :--- | :--- | :--- |
| **Framework Fullstack** | **Next.js 15 (App Router) + TypeScript** | Renderização híbrida (SSR para galerias públicas rápidas e Server Actions / Route Handlers para APIs tipadas). |
| **Estilização e UI** | **Tailwind CSS + shadcn/ui + Lucide Icons** | Componentes acessíveis, responsivos (mobile-first para seleção de fotos pelo celular) e rápidos de manter. |
| **Banco de Dados & ORM** | **PostgreSQL + Prisma ORM** | Integridade transacional (ACID) indispensável para controle financeiro, contratos, parcelas e seleções de fotos. |
| **Autenticação** | **Auth.js (NextAuth v5) ou Better-Auth** | Suporte a sessões seguras para fotógrafos/admin e validação por token/CPF para clientes finais. |
| **Armazenamento de Fotos** | **Cloudflare R2 (compatível com API AWS S3)** | Custo zero de tráfego de saída (*Zero Egress Fees*), essencial para galerias de fotos com milhares de visualizações e downloads. |
| **Processamento de Imagem** | **Sharp (Node.js)** | Redimensionamento ultra-rápido em memória, conversão para `.webp` e aplicação de marca d'água em lote. |
| **Filas em Background** | **Redis + BullMQ** | Processamento assíncrono de uploads pesados, geração de ZIP para download de álbuns e fila de disparos do WhatsApp. |
| **Gateway Financeiro (BaaS)** | **Asaas API (Subcontas + Split + Pix/Cartão)** | Criação automática de subcontas por fotógrafo, split nativo de pagamentos, checkout transparente e saques via API. |
| **Mensageria WhatsApp** | **Evolution API v2 + Resend (E-mail)** | Conexão multi-instância via QR Code para cada fotógrafo sem custo por mensagem disparada. |

## 3. Arquitetura de Armazenamento e Pipeline de Imagens (Crítico)

Nunca trafegue lotes de fotos em alta resolução diretamente pelo corpo de requisições padrão do Next.js para evitar estouro de memória e limite de payload. Siga este fluxo em 3 etapas:

### Etapa 1: Upload Direto para Bucket Privado (`originals`)
1. O frontend do fotógrafo seleciona 500 fotos JPG/PNG e envia apenas os metadados (nome, tamanho, tipo MIME) para `POST /api/galleries/[id]/upload-urls`.
2. O backend valida a cota de armazenamento do fotógrafo e gera **Presigned PUT URLs** do Cloudflare R2 apontando para o caminho privado: `tenants/{tenantId}/galleries/{galleryId}/originals/{photoId}.jpg`.
3. O navegador faz o upload direto para o Cloudflare R2 em paralelo (lotes de 5 em 5 arquivos com barra de progresso).

### Etapa 2: Processamento de Miniaturas e Marca d'Água via Worker
1. Ao concluir o upload de cada foto, o frontend notifica `POST /api/galleries/[id]/photos/confirm` (ou o R2 dispara evento para a fila).
2. Um job no **BullMQ (`image-processing-queue`)** baixa o buffer original do R2 e utiliza o `sharp` para gerar duas versões derivadas:
   * **Thumbnail (`thumb`):** Largura máxima de `500px`, formato `.webp` (qualidade 80) para carregamento instantâneo da grade.
   * **Preview de Prova (`preview`):** Largura máxima de `1600px`, formato `.webp` (qualidade 85) com sobreposição composta (`composite`) da imagem PNG de marca d'água do fotógrafo (se ativada no álbum).
3. As versões `thumb` e `preview` são salvas no caminho público/CDN, enquanto o arquivo `original` permanece 100% inacessível publicamente.

### Etapa 3: Entrega Segura de Alta Resolução (`Download`)
* O arquivo original sem marca d'água (`originals/{photoId}.jpg` ou `finals/{photoId}.jpg` no Modo A) **nunca** possui URL pública fixa.
* Quando o cliente solicita o download, o backend verifica:
  1. Se a foto faz parte da seleção aprovada do cliente.
  2. Se há fotos extras pendentes de pagamento (`SelectionOrder.status === 'PAID'`).
  3. Se a regra do álbum exige quitação total do contrato principal.
* Somente após passar nas 3 validações, o backend gera uma **Presigned GET URL** com expiração curta (15 minutos) ou gera o pacote `.zip` assíncrono das fotos liberadas.

## 4. Estrutura de Pastas do Projeto (Padrão Monolito Modular no Next.js)

```text
/
├── docs/                                # Dossiê de Especificação para o Antigravity
│   ├── 01_PRD_PRODUTO_E_REGRAS.md
│   ├── 02_ARQUITETURA_E_STACK.md
│   ├── 03_DATABASE_SCHEMA.md
│   ├── 04_API_PAGAMENTOS_E_EVOLUTION.md
│   └── 05_GUIA_EXECUCAO_ANTIGRAVITY.md
├── prisma/
│   ├── schema.prisma                    # Modelagem completa do banco de dados
│   └── seed.ts                          # Dados iniciais para teste local
├── src/
│   ├── app/
│   │   ├── (auth)/                      # Telas de login, cadastro e onboarding KYC
│   │   ├── (dashboard)/                 # Painel logado do Fotógrafo (ERP/CRM/Galerias)
│   │   │   ├── dashboard/               # Visão geral e métricas
│   │   │   ├── clients/                 # Gestão de clientes
│   │   │   ├── proposals/               # Criação de orçamentos e pacotes
│   │   │   ├── contracts/               # Gestão de contratos e templates
│   │   │   ├── galleries/               # Upload e gestão de álbuns (Modo A e B)
│   │   │   ├── finance/                 # Carteira Asaas, extrato, parcelas e saques
│   │   │   └── settings/                #Marca d'água, WhatsApp (QR Code), Dados Bancários
│   │   ├── (public-client)/             # Área externa do Cliente Final (Mobile-First)
│   │   │   ├── p/[proposalToken]/       # Visualização de orçamento, assinatura e checkout
│   │   │   └── g/[galleryToken]/        # Galeria de seleção de fotos, upsell e download
│   │   └── api/
│   │       ├── webhooks/
│   │       │   ├── asaas/route.ts       # Recebe confirmações de Pix/Cartão/Transferências
│   │       │   └── evolution/route.ts   # Recebe status de conexão do WhatsApp
│   │       └── ...                      # Demais endpoints REST internos
│   ├── components/
│   │   ├── ui/                          # Componentes base shadcn/ui
│   │   ├── dashboard/                   # Componentes do painel do fotógrafo
│   │   └── gallery-viewer/              # Lightbox, barra contadora de fotos, modal de Pix
│   ├── lib/
│   │   ├── db.ts                        # Instância singleton do Prisma
│   │   ├── r2.ts                        # Cliente S3/Cloudflare R2 e Presigned URLs
│   │   ├── asaas.ts                     # SDK/Cliente HTTP para Subcontas, Cobranças e Saques
│   │   ├── evolution.ts                 # Cliente HTTP para instâncias e envios WhatsApp
│   │   └── contract-parser.ts           # Substituição de variáveis {{...}} e hash SHA-256
│   ├── services/                        # Camada de Regras de Negócio (isolada das rotas)
│   │   ├── pricing.service.ts           # Cálculo de entrada flexível e faixas de fotos extras
│   │   ├── payment.service.ts           # Criação de cobranças com Split e repasses
│   │   ├── gallery.service.ts           # Máquina de estados Modo A vs Modo B
│   │   └── notification.service.ts      # Disparo de mensagens na fila
│   └── workers/                         # Processadores em segundo plano (BullMQ)
│       ├── image.worker.ts              # Geração de thumbs, previews e marca d'água com Sharp
│       ├── zip.worker.ts                # Compactação de fotos finais para download em lote
│       └── whatsapp.worker.ts           # Envio cadenciado de mensagens via Evolution API
└── .env.example                         # Variáveis de ambiente documentadas
```

## 5. Variáveis de Ambiente Obrigatórias (`.env.example`)

```ini
# Banco de Dados e Filas
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/fotosaas?schema=public"
REDIS_URL="redis://localhost:6379"

# Autenticação e Segurança
NEXTAUTH_SECRET="chave-secreta-gerada-com-openssl"
NEXTAUTH_URL="http://localhost:3000"
ENCRYPTION_KEY="chave-32-bytes-para-criptografar-api-keys-dos-tenants"

# Cloudflare R2 (Armazenamento de Fotos)
R2_ACCOUNT_ID="seu-account-id"
R2_ACCESS_KEY_ID="sua-access-key"
R2_SECRET_ACCESS_KEY="sua-secret-key"
R2_PRIVATE_BUCKET_NAME="fotosaas-private-originals"
R2_PUBLIC_BUCKET_NAME="fotosaas-public-previews"
R2_PUBLIC_CDN_URL="https://cdn.seudominio.com.br"

# Asaas (Conta Master da Plataforma para Split e Subcontas)
ASAAS_API_URL="https://sandbox.asaas.com/api/v3"
ASAAS_MASTER_API_KEY="sua-chave-master-asaas"
ASAAS_MASTER_WALLET_ID="id-carteira-master-para-receber-split"
ASAAS_WEBHOOK_SECRET="token-secreto-para-validar-webhook-asaas"

# Evolution API (WhatsApp)
EVOLUTION_API_URL="https://evolution.seudominio.com.br"
EVOLUTION_GLOBAL_API_KEY="sua-global-api-key-evolution"
```
