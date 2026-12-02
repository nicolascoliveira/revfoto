# Estratégia de Precificação e Escada de Planos — Revelo

> Calculado em **19/11/2026** combinando: (1) sensibilidade de preço **Van Westendorp** ([pricing-curve.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/pricing-curve.md), `n = 100` respostas válidas, `0` descartadas — todos os valores em **R$/mês**), (2) preços públicos dos concorrentes ([competitors.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/competitors.md)) e (3) margem real simulada no `unit_economics.py` ([numbers.json](file:///c:/Users/user/Documents/sistemas/fotogem/founder/numbers.json), [cfo-sources.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/cfo-sources.md)).
> **Regra de honestidade:** valores do painel simulado indicam **o que testar com clientes reais**, não prova final de conversão.

---

## 1. O Preço Recomendado — e Por Quê

### Curva Van Westendorp (100 compradores simulados, em R$/mês)
- **PMC (limite mínimo de confiança):** **`R$ 25,09`** *(abaixo disso, começa a parecer barato demais para ser confiável)*
- **OPP (ponto ótimo de menor resistência):** **`R$ 29,40`**
- **IPP (ponto de indiferença — "barato" vs. "caro" se empatam):** **`R$ 49,14`**
- **PME (teto aceitável):** **`R$ 88,57`** *(acima disso, a rejeição por preço dispara)*
- **Faixa aceitável:** **`R$ 25,09` a `R$ 88,57/mês`** (medianas: muito barato `R$ 19`, barato `R$ 39`, caro mas considerável `R$ 69`, caro demais `R$ 110`).

### Por que o pitch anterior (`R$ 59` e `R$ 119`, com `60 dias`) travou e qual preço adotar
1. **O degrau de entrada (`R$ 59/mês` fixo) já ficava acima do `IPP` (`R$ 49,14`)**, e o plano Estúdio (`R$ 119/mês`) ultrapassava o **`PME` (`R$ 88,57`)** — somado ao medo de apagar fotos em `60 dias`, resultando em `1%` de compra no painel.
2. **Preços comparáveis no Brasil (`competitors.md`):**
   - Entrada baixa: `R$ 19,90/mês` ([Beeld](https://beeld.com.br) `15 GB`) ou `R$ 19,90` avulso ([Selpics](https://selpics.com) `1.000` fotos);
   - Mediana de gestão + galeria: `R$ 49,90/mês` ([Seleto Foto](https://seletofoto.com.br)), `R$ 55,00/mês` ([EPICS 10K](https://epics.com.br)), `R$ 59,90/mês` ([AgendaFoto](https://agendafoto.com.br) e [Beeld Pro](https://beeld.com.br)) — **com `0%` de comissão da plataforma**;
   - Planos de alto volume: `R$ 85,00/mês` (EPICS 30K), `R$ 129,90/mês` (Beeld Studio), `R$ 179–599/mês` (Alboom Proof `200 GB–1 TB`).
3. **Margem comprovada no `unit_economics.py` (custo variável estimado = `R$ 8,15/assinante-mês` com `30 GB` médios em Cloudflare R2 + Pix Asaas `R$ 1,99` + e-mail `R$ 0,50` + imposto provisório ~6% `R$ 3,00`; fixo bootstrap = `R$ 150/mês`):**
   - **A `R$ 29,90/mês` (Entrada, colado no `OPP R$ 29,40`):** contribuição **`R$ 21,75` (`73%`)**, break-even em **`7` assinantes/mês**, margem no plano de `52` assinantes **`63%`**, payback mês `7`, caixa mínimo **`R$ 470`**.
   - **A `R$ 49,90/mês` (Principal, em cima do `IPP R$ 49,14`):** contribuição **`R$ 41,75` (`84%`)**, break-even em **`4` assinantes/mês**, margem no plano **`78%`**, payback mês `4`, caixa mínimo **`R$ 367`**.
   - **A `R$ 89,90/mês` (Topo, na borda do `PME R$ 88,57`):** contribuição **`R$ 81,75` (`91%`)**, break-even em **`2` assinantes/mês**, margem no plano **`88%`**, payback mês `3`, caixa mínimo **`R$ 300`**.

**Conclusão direta:** O **preço principal âncora do Revelo deve ser `R$ 49,90/mês`**, apoiado por um **plano de entrada em `R$ 29,90/mês`** (perto do `OPP`) e um **plano Estúdio em `R$ 89,90/mês`** (substituindo o antigo `R$ 149,90` e `R$ 299,90` que ficavam acima do `PME` e perdiam para concorrentes BR). Em paralelo, como `58` participantes do painel pediram cobrança por demanda para meses fracos, vale testar uma opção **avulsa por galeria (`R$ 19,90/galeria ativa`)** apenas no teste real de conversão.

---

## 2. A Escada de Planos (Good / Better / Best) — Sem VPS Cara e Sem Trava Dupla

Todos os planos rodam **100% com mídia no Cloudflare R2 (`US$ 0,015/GB-mês` após `10 GB` grátis, `US$ 0,00` de egresso)**, **`0%` de comissão do Revelo** nas vendas do fotógrafo (incidindo apenas a tarifa normal do gateway escolhido), **galerias ilimitadas** (sem trava mensal artificial) e **provas WebP `1600px` no Modo A (`PROOFING_FIRST`) sem consumir a cota em GB nem guardar o original bruto na seleção**.

| Degrau | Plano | Preço Mensal | Espaço Ativo (Alta Resolução) | Prazo dos Arquivos em Alta *(Álbum WebP fica no ar para sempre)* | Motivo Claro para Subir de Degrau | Teto Máximo R2 se 100% Cheio *(a `R$ 5,90/USD`)* |
| :--- | :--- | ---: | ---: | :--- | :--- | ---: |
| **Good (Entrada)** | **Start / Essencial** | **R$ 29,90/mês** *(ou teste de pacote avulso R$ 19,90/galeria)* | **`30 GB`** ativos *(provas WebP do Modo A ilimitadas fora da cota)* | **`180 dias` (6 meses)** após entrega *(substitui os 60 dias que geraram medo)* | Elimina desculpa de preço em meses fracos e entra no `OPP` (`R$ 29,40`). Quando fizer +4 ensaios simultâneos ou precisar de 1 ano de prazo, sobe para o Pro. | `US$ 0,45` (`~R$ 2,66/mês`) |
| **Better (Âncora Recomendada)** | **Pro / Estúdio** | **R$ 49,90/mês** | **`120 GB`** ativos *(provas WebP ilimitadas fora da cota)* | **`365 dias` (1 ano)** após entrega + renovação simples | **4x mais espaço ativo (`120 GB`) e dobro do prazo (`1 ano`) por +R$ 20/mês**, mais automação completa (orçamento → contrato SHA-256 → Pix → gamificação de extras → avisos). | `US$ 1,80` (`~R$ 10,62/mês`) *(média real esperada bem menor com reciclagem)* |
| **Best (Alto Volume)** | **Scale / Casamentos** | **R$ 89,90/mês** | **`350 GB`** ativos *(provas WebP ilimitadas fora da cota)* | **`730 dias` (2 anos)** sem reciclagem + onboarding assistido | Atende casamentos e eventos pesados com `350 GB` e `2 anos` em alta resolução custando menos que `Alboom 200 GB (R$ 179)` e `Beeld Studio (R$ 129,90)`. | `US$ 5,25` (`~R$ 30,98/mês`) *(margem líquida >R$ 50 mesmo lotado)* |

### Add-on de Alta Margem ("Cofre Permanente" — Opcional)
- **`+100 GB` Permanentes sem expiração:** **`R$ 19,90/mês`** por bloco (custo R2 de `100 GB` cheio = `US$ 1,50` = **`R$ 8,85/mês`**; sobra `~55%` de margem bruta mesmo se o cliente encher `100%` dos `100 GB`). Quem precisa de backup de anos paga pelo próprio espaço em vez de você subsidiar arquivo morto nos planos padrão.

---

## 3. Oferta de Abertura (Lançamento de Fundadores — Sem Âncora Falsa)

- **Proibido âncora falsa** ("de R$ 149 por R$ 49" nunca cobrado).
- **Oferta de Abertura Real ("Primeiros 30 Estúdios Fundadores — até 19/12/2026"):**
  1. **Preço Fundador travado por 12 meses** no plano escolhido (`R$ 29,90`, `R$ 49,90` ou `R$ 89,90/mês`), garantindo que futuros reajustes da tabela pública não afetem a primeira turma.
  2. **14 dias grátis sem cartão de crédito** + **Setup Express Assistido (15 minutos pelo fundador)** para subir a 1ª galeria de extras, escolher 1 modelo de orçamento/contrato pronto e ativar recebimento sem risco para o WhatsApp comercial.
  3. **Bônus real na entrada (custo R2 marginal):** o fundador ativa no **Pro (`R$ 49,90`)** `50 GB` extras de espaço de boas-vindas nos primeiros `90 dias` se publicar a 1ª galeria na primeira semana *(incentiva ativação imediata e reduz atrito de migração sem treinar o mercado a esperar desconto permanente)*.

---

## 4. O Que Testar com Compradores Reais (Antes de Escrever Mais Código de Planos)

Como números de painel simulado apenas selecionam hipóteses, executar um **teste real simples (1 a 2 semanas)** com tráfego orgânico em comunidades/Instagram de fotógrafos de ensaio usando duas páginas de destino com preço real e pré-cadastro / pagamento de reserva:
1. **Teste A — Escada de Assinatura Enxuta (`R$ 29,90` Start / `R$ 49,90` Pro):** medir clique no botão de contratar e conclusão do teste de `14 dias` / pré-reserva, verificando se `R$ 29,90` traz volume suficiente ou se `R$ 49,90` com `120 GB + 1 ano` converte quase igual com `+67%` de ticket por cliente.
2. **Teste B — Assinatura `R$ 49,90` vs. Pacote Avulso `R$ 19,90/galeria`:** testar especificamente para o público `Iniciante / Meio período` (`35%` da amostra que rejeitou mensalidade fixa nos meses parados) se o crédito avulso sem mensalidade destrava a primeira ativação e leva ao upgrade depois.

---

## 5. Top 3 Objeções Verbatim de Preço do Painel (Para `/founder-offer` e `/founder-marketing` Responderem)

1. **`price` — Mensalidade fixa pesando em mês fraco vs. custo zero no Drive/Pix (`36` recusas):**
   - > *"Com poucos ensaios no mês, assumir uma mensalidade fixa de R$ 59 pesa no meu orçamento quando a agenda cai, já que hoje resolvo orçamento, Pix e entrega pelo WhatsApp e Google Drive sem gastar nada."* (`P001`)
2. **`habit` — Comparação direta com concorrentes de `R$ 50–60` + `Google One R$ 14,99` (`29` recusas):**
   - > *"Já pago cerca de R$ 50 a R$ 60 no meu sistema atual e uso o Google One de R$ 14,99 pelos 200 GB, então não vou ter o trabalho de migrar tudo para pagar os mesmos R$ 59 no Revelo sem ter certeza de que vou vender mais fotos extras."* (`P009`)
3. **`trust / quality` — Receio de expiração curta + pagar `R$ 119` com cofre à parte (`15+` recusas):**
   - > *"Eu já me viro bem mandando orçamento e cobrando no WhatsApp com Pix direto e Drive sem pagar mensalidade. Pagar R$ 59 por mês para os arquivos em alta serem reciclados em 60 dias não me atende, e subir para o plano de R$ 119 com cofre pago à parte fica pesado."* (`P008`)

---

> *Nota contábil:* Os impostos e tarifas estimados em `numbers.json` (`~6%` Simples Nacional) são provisórios e devem ser confirmados por um contador antes da operação comercial formal.
