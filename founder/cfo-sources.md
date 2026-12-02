# Fontes de Custos e Premissas — Revelo (`numbers.json`)

> **Aviso de honestidade:** Os valores abaixo combinam preços públicos verificados em **19/11/2026** com estimativas operacionais declaradas de bootstrap (`R$ 0` de pró-labore e `R$ 0` de tráfego pago pesado nos meses iniciais). **Não é consultoria financeira, contábil ou jurídica** — um contador deve revisar regime tributário, pró-labore e encargos antes de movimentar valores reais.

## 1. Taxas Públicas e Cotações Verificadas (`19/11/2026`)
- **Dólar comercial de referência:** **`R$ 5,90 / US$ 1,00`** *(pregão de 19/11/2026 entre `R$ 5,89` e `R$ 5,91`; PTAX de fechamento anterior em 18/11/2026: `R$ 5,8102` — Banco Central / mercado)*.
- **Cloudflare R2 (Armazenamento de fotos):**
  - Free tier permanente: `10 GB/mês` grátis + `1 milhão` de operações Class A + `10 milhões` de operações Class B.
  - Armazenamento Standard: **`US$ 0,015 / GB-mês`** (`R$ 0,0885 / GB-mês` a `R$ 5,90`).
  - Egresso / download para internet: **`US$ 0,00`**.
- **Asaas (Recebimento de assinaturas via Pix):**
  - Mensalidade da conta: **`R$ 0,00`**.
  - Tarifa por Pix recebido: **`R$ 1,99 / transação`** *(padrão após 3 meses promocionais de `R$ 0,99`)*.
- **VPS de Aplicação + Banco PostgreSQL + Redis + BullMQ (`Hostinger KVM 2` referência pública):**
  - `2 vCPUs`, `8 GB` RAM, `100 GB` NVMe: `US$ 8,79–9,99/mês` (promo 24m adiantado) / `US$ 14,99/mês` (renovação `~R$ 88,44/mês` a `R$ 5,90`). Alternativa horária europeia de referência: `Hetzner CX22/sucessores` em `€ 4,49–5,99/mês` (câmbio EUR/BRL não cotado nesta etapa).

## 2. Composição de `founder/numbers.json` (Cenário Base Pro `R$ 49,90`)
- **`price`: `R$ 49,90`** *(plano âncora Pro de [pricing.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/pricing.md) e [offer.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/offer.md), encostado no `IPP R$ 49,14` do Van Westendorp)*.
- **Custos Variáveis (`R$ 13,14 / assinante-mês`):**
  1. **Cloudflare R2 médio (`30 GB` ativos efetivos/mês):** **`R$ 2,66`** *(Estimativa após aplicar descarte do original de prova no Modo A + reciclagem pós-entrega; em pior caso a `120 GB` cheios seria `R$ 10,62`)*.
  2. **Taxa Asaas Pix padrão:** **`R$ 1,99`** *(Tabela pública Asaas)*.
  3. **E-mail transacional Resend + ops extras R2:** **`R$ 0,50`** *(Estimativa operacional)*.
  4. **Reserva tributária estimada (`~6%` Simples Nacional sobre `R$ 49,90`):** **`R$ 3,00`** *(Estimativa provisória — contador deve confirmar anexo/alíquota real)*.
  5. **Provisão Garantia Condicional 30 dias (`10%` de pedidos × `R$ 49,90`):** **`R$ 4,99`** *(Estimativa prudente de sinistralidade da garantia em [offer.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/offer.md))*.
- **Custos Fixos Mensais (`R$ 150,00 / mês`):**
  - **VPS KVM 2 (`R$ 90,00`):** referência pública de renovação com pequena folga cambial.
  - **Domínio `.com.br` + backups/monitoramento (`R$ 20,00`):** estimativa.
  - **Contingência de ferramentas (`R$ 40,00`):** estimativa. *(Pró-labore do fundador = `R$ 0` durante validação inicial; impacto com pró-labore de `R$ 3.000/mês` testado separadamente nos what-ifs do CFO.)*
- **Investimento Inicial (`startup = R$ 300,00`):** domínio, registros e micro-testes de validação *(sem compra de tráfego paga pesada, aquisição 100% via prospecção direta + links `/g/` + galeria demo)*.
- **Rampa Ano 1 (`ramp_per_day`, `days_per_month: 1` -> assinantes ativos/mês):**
  - `[2, 4, 7, 10, 14, 18, 23, 28, 34, 40, 46, 52]`
  - **Sanity-check pelo Painel (`founder/panel/results.md` e `founder/panel-v2/results.md`):** No v2, a taxa foi `5%` no painel amplo e **`33%` no nicho *"Focado em venda de fotos extras"***, com média de `1,0` compra no mês 1. Aplicando desconto conservador (porque IAs concordam mais que humanos) sobre o nicho focado, assumimos `~5%` a `10%` de conversão real sobre `30–40` demonstrações diretas/mês para fechar **`2` novos pagantes líquidos no Mês 1** e escalar organicamente até `52` no Mês 12.
