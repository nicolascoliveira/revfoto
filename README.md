# RevFoto

Plataforma SaaS multi-tenant para gestão de estúdios fotográficos e fotógrafos independentes no Brasil — centralizando orçamentos interativos, contratos eletrônicos, pagamentos com split, galerias de prova e entrega em alta resolução com venda automatizada de fotos extras.

## Principais Recursos

- **Orçamentos Interativos e Pagamento Flexível:** escolha de pacotes e adicionais pelo cliente final, com entrada 100% no ato (`FULL_AMOUNT`), valor fixo (`FIXED_VALUE`) ou percentual (`PERCENTAGE`).
- **Contratos com Assinatura Eletrônica:** templates com variáveis dinâmicas e trilha de auditoria (hash SHA-256, IP, User-Agent e carimbo UTC).
- **Galerias de Prova e Entrega (Modos A e B):**
  - `PROOFING_FIRST` (Modo A): seleção de prova com marca d'água, cálculo/pagamento de fotos extras e upload posterior das fotos finais tratadas.
  - `READY_TO_DOWNLOAD` (Modo B): fotos finais protegidas em bucket privado, liberação automática após seleção e confirmação do pagamento via webhook.
- **Armazenamento Seguro:** arquivos originais servidos exclusivamente por *Presigned GET URLs* temporárias após validação de permissões e pagamento, com geração de ZIP em segundo plano.
- **Pagamentos e Notificações:** integração com Asaas (subcontas, split, Pix e cartão), Mercado Pago (OAuth2 marketplace), Evolution API v2 (WhatsApp) e Resend (e-mail).

## Stack Tecnológica

- **Framework:** Next.js 15 (App Router) + React 19 + TypeScript
- **Interface:** Tailwind CSS v4 + shadcn/ui + Lucide Icons
- **Banco de Dados & ORM:** PostgreSQL 15 + Prisma ORM
- **Autenticação:** Auth.js / NextAuth v5
- **Armazenamento & Imagem:** Cloudflare R2 (SDK S3) + Sharp
- **Filas & Workers:** Redis 7 + BullMQ
- **Testes & Qualidade:** Vitest + ESLint + TypeScript (`tsc --noEmit`)

## Estrutura do Projeto

```text
.
├── docs/              # Especificações do produto, arquitetura, banco e integrações
├── prisma/            # Schema Prisma e seed inicial
├── src/
│   ├── app/           # Rotas Next.js (auth, dashboard, área pública do cliente e APIs)
│   ├── components/    # Componentes de UI, dashboard e visualizador de galeria
│   ├── lib/           # Clientes e utilitários (db, R2, gateways, Evolution, contratos)
│   ├── services/      # Regras de negócio isoladas
│   └── workers/       # Workers BullMQ (imagens, ZIP, WhatsApp, webhooks, scheduler)
├── scripts/           # Scripts operacionais e de verificação (go-live-check)
├── deploy/            # Stack de produção (Docker Compose + Caddy + initdb)
└── tests/             # Suíte de testes automatizados (Vitest)
```

## Como Rodar Localmente

### 1. Subir serviços de apoio (PostgreSQL, Redis e Evolution API)

```bash
docker compose up -d
```

### 2. Configurar variáveis de ambiente

Copie `.env.example` para `.env` e preencha os valores necessários:

```bash
cp .env.example .env
```

> Nunca versione o arquivo `.env` nem chaves reais no repositório.

### 3. Instalar dependências e preparar o banco

```bash
npm ci
npm run db:generate
npm run db:push
npm run db:seed
```

### 4. Iniciar aplicação e workers

```bash
npm run dev
```

Em terminais separados (quando usar processamento externo em fila):

```bash
npm run worker:images
npm run worker:zip
npm run worker:whatsapp
npm run worker:webhooks
npm run worker:scheduler
```

## Scripts de Qualidade e Verificação

```bash
npm run typecheck   # Checagem estrita de tipos (tsc --noEmit)
npm run lint        # Verificação ESLint
npm test            # Execução dos testes com Vitest (requer PostgreSQL ativo)
npm run check:golive
```

## Documentação Complementar

Consulte a pasta [`docs/`](docs/) para detalhes completos de regras de negócio, arquitetura, schema do banco e integrações.
