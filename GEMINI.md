# Diretrizes Obrigatórias do Projeto (SaaS para Fotógrafos)

1. Fonte da Verdade: Antes de escrever qualquer código, consulte sempre os documentos em `docs/01_PRD_PRODUTO_E_REGRAS.md`, `docs/02_ARQUITETURA_E_STACK.md`, `docs/03_DATABASE_SCHEMA.md` e `docs/04_API_PAGAMENTOS_E_EVOLUTION.md`.
2. Stack Estrita: Utilize Next.js 15 (App Router), TypeScript estrito, Tailwind CSS + shadcn/ui, Prisma ORM com PostgreSQL, BullMQ + Redis, Sharp e SDK S3 para Cloudflare R2.
3. Isolamento Multi-Tenant: Todas as queries do painel do fotógrafo devem filtrar obrigatoriamente por `photographerId` da sessão autenticada.
4. Regras Críticas de Negócio:
   - Todo orçamento (`Proposal`) permite que o fotógrafo escolha entre receber 100% no ato (`FULL_AMOUNT`), valor fixo de entrada (`FIXED_VALUE`) ou percentual de entrada (`PERCENTAGE`).
   - Toda galeria (`Gallery`) opera em Modo A (`PROOFING_FIRST`: seleção primeiro -> edição -> upload das finais) ou Modo B (`READY_TO_DOWNLOAD`: fotos já sobem prontas e liberam download imediato após seleção/pagamento).
   - Jamais exponha a URL direta do bucket privado de fotos originais sem marca d'água; gere Presigned GET URLs apenas para fotos com `isUnlockedForDownload = true`.
