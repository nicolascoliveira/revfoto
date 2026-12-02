# Briefing para o Conselho — Revelo

## 1. Resumo da Ideia (`founder/idea.md`)

- **O que é:** Plataforma SaaS multi-tenant para fotógrafos no Brasil que unifica orçamentos interativos (com entrada flexível 100%, fixa ou percentual), contratos digitais com assinatura eletrônica SHA-256, cobranças via Pix/Cartão (Mercado Pago e Asaas), automação de WhatsApp e galerias de prova/entrega com venda automática de fotos extras.
- **Para quem é:** Fotógrafos independentes e estúdios fotográficos no Brasil (ensaios, casamentos, eventos) que hoje dependem de ferramentas soltas (Google Drive/WeTransfer, planilhas, contratos em Word/PDF e cobrança manual via WhatsApp).
- **O que vende e a que preço:** Assinatura mensal SaaS com cota de armazenamento em nuvem + taxa percentual (split) opcional por transação. Os planos iniciais hoje configurados no seed do sistema (`prisma/seed.ts`) são:
  - **Start:** R$ 79,90/mês — 50 GB de cota, até 15 galerias/mês, taxa split de 3,50%.
  - **Pro:** R$ 149,90/mês — 250 GB de cota, até 60 galerias/mês, taxa split de 2,50%.
  - **Studio:** R$ 299,90/mês — 1.000 GB (1 TB) de cota, galerias ilimitadas/mês, taxa split de 1,50%.
  *(Estes planos e a oferta de armazenamento estão em revisão pelo fundador antes do lançamento comercial.)*
- **Onde e como opera:** 100% online no Brasil, com aplicação web Next.js 15 mobile-first para fotógrafos (`/dashboard`, `/proposals`, `/contracts`, `/galleries`, `/agenda`, `/finance`) e para clientes finais via link público (`/p/[proposalToken]` e `/g/[galleryToken]`). Canal de aquisição ainda não validado.
- **Orçamento e restrições do fundador:** Capital inicial muito limitado. O fundador não tem recursos para contratar uma VPS com grande volume de armazenamento em disco, precisa manter o custo de infraestrutura/armazenamento o mais baixo possível no começo, mas quer oferecer uma quantidade generosa e atrativa de armazenamento ao cliente quando ele contratar um plano.

## 2. Produto e Arquitetura Já Construídos no Código

- **Modos de operação de galeria:**
  - **Modo A (`PROOFING_FIRST` — Seleção primeiro, tratamento depois):** O fotógrafo sobe fotos de prova (que geram miniatura + preview WebP 1600px com marca d'água repetida). O cliente acessa via link/PIN, seleciona suas favoritas até a franquia do pacote e pode comprar fotos extras na hora (preço fixo ou faixas progressivas com gamificação). Após confirmação/pagamento das extras, o fotógrafo trata apenas as escolhidas, sobe as versões finais em alta resolução (`finals/`) e o cliente baixa o álbum final.
  - **Modo B (`READY_TO_DOWNLOAD` — Prontas para download imediato):** O fotógrafo sobe as fotos já editadas em alta resolução no bucket privado; o cliente vê provas em WebP com marca d'água e, ao concluir seleção/pagamento das extras (e quitação do contrato, se exigida), o download em alta resolução é liberado automaticamente.
- **Módulos comerciais, financeiros e operacionais existentes:**
  - Orçamentos interativos com pacotes e adicionais opcionais, além de 3 modalidades de pagamento da entrada (`FULL_AMOUNT` 100% no ato, `FIXED_VALUE` entrada fixa + restante, `PERCENTAGE` entrada % + restante).
  - Contratos gerados automaticamente a partir de templates com variáveis dinâmicas, hash SHA-256, registro de IP/User-Agent e PDF com certificado de assinatura.
  - Multi-gateway de pagamentos (Mercado Pago OAuth2/API e Asaas Subcontas/Split com Pix, Cartão e Boleto).
  - Notificações híbridas (in-app + WhatsApp via Evolution API v2 + fallback e-mail via Resend) e Agenda com calendário visual, bloqueio de datas e feed `.ics`.
- **Arquitetura real de armazenamento (`src/lib/r2.ts`, `src/lib/queues.ts`, `docs/02_ARQUITETURA_E_STACK.md`):**
  - O sistema **já é preparado para Cloudflare R2** (object storage compatível com AWS S3), portanto os arquivos das fotos **não precisam ficar no disco local da VPS** (a VPS precisa apenas rodar Next.js, workers BullMQ, PostgreSQL e Redis).
  - Tabela pública de preços do Cloudflare R2 (verificada):
    - **Free tier mensal permanente:** `10 GB/mês` grátis de armazenamento Standard + `1 milhão` de operações Class A + `10 milhões` de operações Class B.
    - **Armazenamento Standard pago:** `US$ 0,015 por GB-mês` (~`US$ 15 por TB-mês`), pago sob demanda pelo que for efetivamente ocupado.
    - **Egresso / tráfego de saída (downloads e visualizações):** `US$ 0,00` (zero taxa de transferência de saída para a internet).
  - Comportamento atual do pipeline de upload (`src/lib/queues.ts`):
    - No upload de qualquer foto, o sistema gera e salva derivados públicos (`thumbs/` 500px WebP e `previews/` 1600px WebP com marca d'água) **e mantém também o arquivo `original` integral no bucket privado**, inclusive no Modo A (`PROOFING_FIRST`).
    - Ainda não existe rotina automática de expiração/remoção de originais antigos após entrega (`archivedAt` existe no schema `Gallery`, mas sem automação de limpeza/liberação de espaço).
    - A cota por tenant (`storageUsedBytes` vs `storageLimitBytes`) soma `original + thumb + preview`.

## 3. Questões em Aberto & Missão desta Reunião do Conselho

- **Questão central:** Como estruturar os planos do Revelo e a política técnica/comercial de armazenamento para que o fundador consiga operar com gasto mínimo de infraestrutura (sem contratar VPS cara com disco gigante) e, ao mesmo tempo, entregar uma proposta de armazenamento forte e desejável quando o fotógrafo contratar um plano?
- **Avaliação geral pedida ao conselho:** Pressão crítica sobre a viabilidade do negócio Revelo, riscos que podem matar a operação, desenho dos planos/preços/cotas e condições mínimas antes de escalar. Números não informados pelo fundador (como tamanho exato de mercado, CAC, churn real e preços validados de concorrentes locais) devem ser marcados explicitamente como perguntas em aberto.
