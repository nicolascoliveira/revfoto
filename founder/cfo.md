# Nota do CFO — Revelo

> **Moeda e premissas:** Todos os valores em [numbers.json](file:///c:/Users/user/Documents/sistemas/fotogem/founder/numbers.json) e neste relatório estão em **Reais brasileiros (`R$`)** *(o script `unit_economics.py` imprime o símbolo `$` por padrão da biblioteca, mas cada cifra abaixo corresponde exatamente a `R$` usando câmbio de `R$ 5,90/USD` em `19/11/2026`, conforme [cfo-sources.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/cfo-sources.md))*. A receita inclui provisão tributária estimada de `~6%` (`R$ 3,00/assinante`), e o cenário base assume **operação bootstrap com `R$ 0` de pró-labore inicial**.
> **Aviso:** Isto **não** é consultoria financeira, tributária ou jurídica — um contador deve revisar estrutura societária, alíquota real de impostos (Simples Nacional/Fator R/INSS) e custos trabalhistas/pró-labore antes de movimentar dinheiro.

- **A margem (cenário base Pro a `R$ 49,90/mês`, já descontando `10%` de provisão da garantia condicional):**
  - Margem de lucro operacional no plano (`52` assinantes no Mês `12`): **`68%`** (`67,9%` exatos; lucro operacional Ano `1` = **`R$ 8.419`**, ou **`R$ 8.119`** após descontar `R$ 300` de startup).
  - Contribuição unitária por assinante-mês: **`R$ 36,76` (`74%`)** após `R$ 13,14` de custos variáveis (`R$ 2,66` R2 médio `30 GB` + `R$ 1,99` Asaas Pix + `R$ 0,50` Resend/ops + `R$ 3,00` imposto estimado + `R$ 4,99` garantia `10%`).
  - Ponto de equilíbrio operacional da infra (`R$ 150/mês` fixo bootstrap): apenas **`5` assinantes ativos/mês** (`4,08`).

- **A linha para vigiar (what-ifs rodados no `unit_economics.py`):**
  - O que mais move o resultado **não é o custo do Cloudflare R2** (`R$ 2,66/mês` por `30 GB`, ou mesmo `R$ 10,62/mês` se um assinante lotar `120 GB` inteiros), e sim **o mix de preço (`ARPU`) + pró-labore + velocidade da rampa**:
    1. **Armadilha se todos ficarem no Passe Avulso (`--price 19.90`):** se o preço médio cair para `R$ 19,90` com `R$ 13,14` de custo variável (mantendo `R$ 4,99` de garantia e `30 GB`), a contribuição desaba para **`R$ 6,76` (`34%`)**, o break-even dispara para **`23` clientes/mês** (`22,19`), o caixa exigido sobe para **`R$ 828,20`** e o investimento inicial **não se paga no Ano `1`** (resultado líquido pós-startup **`-R$ 220,72`**). *Regra obrigatória:* o Passe Avulso de `R$ 19,90` deve limitar-se a `5 GB` (`R$ 0,44/mês` no R2) e **não** carregar garantia de reembolso de assinatura recorrente, funcionando apenas como degrau de teste para o Pro `R$ 49,90`.
    2. **Impacto de volume pela metade (`--volume 0.5`, fechando o mês `12` com `26` assinantes):** o lucro operacional do Ano `1` cai **`61%`** (de `R$ 8.419` para **`R$ 3.309,64`**), o payback empurra para o **mês `7`** e o caixa mínimo sobe para **`R$ 511,06`**.
    3. **Teste de realidade com Pró-labore de `R$ 3.000/mês` (`fixed_monthly = R$ 3.150/mês`):** o break-even salta de `5` para **`86` assinantes ativos/mês** (`85,69`). Com a rampa de `52` estúdios no Ano `1`, daria prejuízo operacional de **`-R$ 27.580,72`**, exigindo **`R$ 27.880,72`** de caixa. *Conclusão direta:* o Revelo é altamente lucrativo como **operação enxuta paralela** até cruzar `~86` clientes pagantes em `R$ 49,90`; antes disso, não suporta salário fixo de `R$ 3.000/mês`.
    4. **Mix intermediário (`--price 39.90`, `40%` Start/Avulso + `60%` Pro/Scale):** mantém **`60%`** de margem no plano (`59,8%`), contribuição de **`R$ 26,76` (`67%`)**, break-even **`6` assinantes**, lucro operacional Ano `1` de **`R$ 5.639,28`** (`R$ 5.339,28` pós-startup) e payback no **mês `6`**.

- **Caixa necessário antes de se pagar (Cenário Base Pro):** **`R$ 379,44`** (cobrindo os `R$ 300,00` de startup + pequenos déficits dos meses `1` e `2`), com retorno completo (**payback**) no **mês `5`**. *(No cenário `50%` de volume, sobe para `R$ 511,06`, payback mês `7`.)*

- **Três formas concretas de melhorar a margem (cada uma testada no `unit_economics.py`):**
  1. **Subir o `ARPU` de `R$ 49,90` para `R$ 59,90` via add-on Cofre Permanente (`+R$ 19,90`) em metade da base ou upgrade para Scale (`R$ 89,90`) (`--price 59.90`):** aumenta a contribuição em `+R$ 10,00` (`R$ 36,76 -> R$ 46,76`, **`78,1%`**), sobe a margem no plano de **`67,9%` para `73,2%`**, derruba o break-even para **`4` assinantes** (`3,21`), antecipa o payback para o **mês `4`** e eleva o lucro operacional do Ano `1` de `R$ 8.419` para **`R$ 11.199,28`** (**`+33%`**).
  2. **Acelerar a rampa em `+25%` (`65` assinantes no Mês `12` via link demo no celular + selo orgânico nas galerias `/g/`) (`--volume 1.25`):** eleva o lucro operacional do Ano `1` de `R$ 8.419` para **`R$ 10.974,10`** (**`+30%`**), sobe a margem no plano para **`69,0%`**, reduz o caixa necessário para **`R$ 358,10`** e antecipa o payback para o **mês `4`**.
  3. **Reduzir sinistralidade da garantia de `10%` (`R$ 4,99`) para `3%` (`R$ 1,50`) com onboarding em 2 min + VPS entrada enxuta (`R$ 45/mês` em vez de `R$ 90/mês`, ex. Hetzner/KVM 1):** reduz custo variável para `R$ 9,65` e fixo para `R$ 105/mês`, eleva a contribuição para **`R$ 40,25` (`80,7%`)**, sobe a margem no plano para **`76,6%`**, cai o break-even para **`3` assinantes** (`2,61`), corta o caixa necessário para **`R$ 324,50`** e aumenta o lucro operacional Ano `1` para **`R$ 9.929,50`** (**`+18%`**).

- **Atendimento às condições financeiras do Conselho (`founder/board.md`):**
  - ✅ **R2 em USD modelado em BRL (`R$ 5,90/USD`) + VPS mínima:** provado que a VPS não precisa de disco gigante (`R$ 90/mês` de infra fixa já atende compute/DB/Redis) e o R2 (`R$ 2,66/mês` médios) preserva `74%` de contribuição mesmo com `10%` de provisão de garantia.
  - ✅ **Impacto da Garantia Condicional quantificado:** cabe com folga no Pro (`R$ 49,90`), **não** cabe no Passe Avulso (`R$ 19,90`) sem drenar payback no Ano `1`.
  - ⚠️ **Condições ainda dependentes de validação real fora da planilha:** (a) implementar de fato no código o descarte do `original` no Modo A + reciclagem em `archivedAt` (sem isso, um usuário que guardar `500 GB` em `Pro R$ 49,90` custaria `R$ 44,25` só de R2 — comendo quase toda a margem!); (b) confirmar `CAC = R$ 0–50` nos primeiros testes orgânicos e validar com contador a alíquota tributária real e o momento seguro para retirar pró-labore.

---

# Unit economics: Revelo SaaS — Cunha Ensaios & Extras (Pro R$ 49,90 c/ garantia 10%)

Every number below comes from the input file. Nothing is looked up or guessed.

## One assinante-mês

| line | per assinante-mês |
| --- | ---: |
| Price | $49.90 |
| Cloudflare R2 médio (30 GB efetivos × US$ 0,015 × R$ 5,90) | -$2.66 |
| Taxa Asaas Pix recorrente (padrão pós-promo) | -$1.99 |
| E-mail Resend + ops extras R2 (estimativa) | -$0.50 |
| Reserva tributária estimada (~6% Simples - validar contador) | -$3.00 |
| Provisão garantia condicional 30 dias (10% claim × R$ 49,90) | -$4.99 |
| **Contribution** (what each assinante-mês leaves to pay the fixed costs) | **$36.76** (74%) |

## The margin that matters

Fixed costs: $150 a month (VPS Aplicação/Postgres/Redis (KVM 2 ref. ~US$ 14,99 × 5,90) $90, Domínio e backup/monitoramento (estimativa) $20, Contingência infra / ferramentas (pró-labore R$ 0 bootstrap) $40).

- **Break-even: 5 assinante-mêss a day.** Below that you lose money every month.
- **Profit margin at your plan** (52 a day): **68%** of every sale, after every cost.

## Year 1, month by month

| month | assinante-mêss a day | revenue | profit | cumulative (after $300 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 2 | $100 | -$76 | -$376 |
| 2 | 4 | $200 | -$3 | -$379 |
| 3 | 7 | $349 | $107 | -$272 |
| 4 | 10 | $499 | $218 | -$55 |
| 5 | 14 | $699 | $365 | $310 |
| 6 | 18 | $898 | $512 | $822 |
| 7 | 23 | $1,148 | $695 | $1,517 |
| 8 | 28 | $1,397 | $879 | $2,397 |
| 9 | 34 | $1,697 | $1,100 | $3,496 |
| 10 | 40 | $1,996 | $1,320 | $4,817 |
| 11 | 46 | $2,295 | $1,541 | $6,358 |
| 12 | 52 | $2,595 | $1,762 | $8,119 |

- **Year 1 operating profit: $8,419** on $13,872 of revenue.
- After the $300 startup spend: $8,119.
- Startup money earned back: month 5.
- Cash you need before it pays for itself: **$379**.

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 68% | 5 | $8,419 |
| Price -10% | 64% | 5 | $7,032 |
| Volume -20% | 66% | 5 | $6,375 |
| Unit costs +15% | 64% | 5 | $7,871 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.
