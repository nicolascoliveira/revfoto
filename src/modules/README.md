# Arquitetura Modular do Fotogem (`api` / `impl`)

Todos os domínios refatorados na Fase 1 (Redesign Desktop) e novas funcionalidades seguem a separação estrita **`api` vs. `impl`**, validada automaticamente em CI via `npm run check:arch` ([scripts/check-architecture.mjs](../../scripts/check-architecture.mjs)).

## Estrutura Obrigatória por Domínio

```text
src/modules/<dominio>/
  api/
    index.ts        # Barrel público de contratos
    contracts.ts    # Interfaces, DTOs e ViewModels
    schemas.ts      # Schemas Zod
    constants.ts    # Enums, labels e helpers 100% puros (sem I/O)
  impl/
    index.ts        # Exportações da implementação
    repository.ts   # Queries Prisma (sempre filtradas por photographerId)
    service.ts      # Regras de negócio, R2, BullMQ, gateways, Evolution
    actions.ts      # Server Actions do domínio (quando aplicável)
    components/     # Componentes React do domínio
```

## Domínios Previstos (criados sob demanda a cada tela aprovada)

- `auth` — login, cadastro, recuperação de senha, 2FA, sessão
- `dashboard` — overview, métricas, analytics, despesas de eventos
- `clients` — CRM de clientes e LGPD
- `proposals` — pacotes, opcionais, propostas interativas (`/p/[proposalToken]`)
- `contracts` — templates dinâmicos, variáveis, assinatura eletrônica, PDF imutável
- `galleries` — galerias Modo A (`PROOFING_FIRST`) e Modo B (`READY_TO_DOWNLOAD`), seleção, marca d'água, finais, ZIP e `/g/[galleryToken]`
- `finance` — gateways (Asaas / Mercado Pago), cobranças, split, webhooks, saques, onboarding financeiro
- `agenda` — calendário do estúdio e feed `.ics`
- `notifications` — WhatsApp (Evolution API), e-mail (Resend), templates, preferências, sininho
- `settings` — perfil do estúdio, planos, marca d'água padrão, retenção
- `admin` — painel Super Admin

## Regras de Dependência Enforçadas pelo CI

| Origem | Destino | Permitido? |
|---|---|---|
| `modules/A/impl` | `modules/A/api` ou `modules/B/api` | **Sim** |
| `modules/A/impl` | `modules/B/impl` | **Não** (`FORBIDDEN_IMPL_TO_IMPL`) |
| `modules/A/api` | `modules/B/api` | **Não** (`FORBIDDEN_API_TO_API`) |
| `modules/A/api` | qualquer `impl`, `services`, `workers`, `app` ou infra (`db`, `r2`, `queues`, `@aws-sdk`, `bullmq`, `sharp`, etc.) | **Não** (`FORBIDDEN_API_TO_IMPL` / `FORBIDDEN_API_INFRA`) |
| `modules/A/api` | `import type` de `@prisma/client` | **Sim** (controlado por `rules.allowPrismaTypeOnlyInApi` em `architecture-exceptions.json`) |
| `src/components/ui/**` | `impl`, `services`, `workers`, `app` | **Não** (`FORBIDDEN_UI_PRIMITIVE_DEP`) |

## Exceções Legadas (`architecture-exceptions.json`)

- O arquivo [architecture-exceptions.json](../../architecture-exceptions.json) congela exclusivamente os acoplamentos legados anteriores à modularização (ratchet).
- Qualquer **novo** acoplamento fora das regras falha o CI imediatamente.
- Quando uma tela/domínio é migrado para `src/modules/<dominio>/`, as exceções correspondentes devem ser removidas do JSON (exceções obsoletas também falham o validador).
