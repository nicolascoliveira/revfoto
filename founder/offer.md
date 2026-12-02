# Arquitetura de Oferta & Re-teste — Revelo

> Construído pelo método da **Lente de Ofertas** sobre dados reais de [competitors.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/competitors.md), [results.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/panel/results.md) (painel v1 de 100 compradores), [pricing.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/pricing.md) e [numbers.json](file:///c:/Users/user/Documents/sistemas/fotogem/founder/numbers.json).

---

## 1. Lista de Problemas do Comprador (Antes, Durante e Depois)

Mapeados diretamente das objeções dos 100 compradores e das reclamações públicas em concorrentes:

### Antes de assinar (Medo, Preço e Hábito)
1. *"Faço poucos ensaios no mês; mensalidade fixa de `R$ 59–119` pesa quando a agenda cai."* (`P001`, `P003`)
2. *"No Google One pago `R$ 14,99` por `200 GB` sem prazo para vencer — por que pagar mais caro por menos GB?"* (`P009`, `P017`)
3. *"Já pago `R$ 50–60` em outro sistema brasileiro (Alboom/EPICS/Beeld/Seleto/AgendaFoto); não vejo ganho claro para migrar."* (`P002`, `P009`)
4. *"Não há prova real de que o cliente vai mesmo comprar mais fotos extras e pagar a assinatura."* (`P009`, `P094`)
5. *"Não sei pelo anúncio se a galeria parece editorial e sofisticada no celular para justificar meu ticket."* (`P020`, `P023`, `P084`)
6. *"Tenho medo de perder horas à noite configurando gateway (Asaas/Mercado Pago), contratos e automações antes de testar."* (`P005`, `P011`, `P087`)
7. *"Já cobro na chave Pix direta sem comissão — acho injusto pagar taxa ou criar conta em gateway técnico só para testar."* (`competitors.md`, `P009`)

### Durante o uso (Atrito de Setup, Entrega e Cliente Leigo)
8. *"Trabalho sozinho; preciso publicar uma galeria em minutos pelo celular, não parar a semana inteira."* (`P004`, `P041`)
9. *"Tenho medo de conectar meu WhatsApp comercial principal numa integração não-oficial e tomar bloqueio."* (`P020`, `P098`)
10. *"Se eu enviar aviso só por e-mail, meu cliente não vê — ele resolve tudo no WhatsApp."* (`P001`, `P011`)
11. *"No Google Drive, cliente leigo se enrola com permissão e `.zip` no celular; tenho medo de mudar e continuar dando suporte braçal."* (`P010`, `P095`)
12. *"Subir centenas de fotos em alta trava o navegador e demora horas em internet instável."* (`competitors.md`, `Alboom`)
13. *"Cliente leigo se confunde na barra de contagem de fotos inclusas vs. extras cobradas."* (`competitors.md`)
14. *"Não tenho plugin do Lightroom pronto para agilizar meu fluxo atual."* (`P015`, `P050`)

### Depois da entrega (Retenção, Confiança e Custo Futuro)
15. *"O prazo de `60 dias` para arquivos em alta assusta: em casamentos/ensaios, o cliente pede o link de novo meses depois."* (`P004`, `P007`, `P092`)
16. *"Não quero que o link antigo da galeria abra quebrado ('álbum morto') e queime meu nome com o cliente."* (`board.md`)
17. *"Tenho medo de a cota encher rápido e eu ser forçado a pular para plano caro ou pagar Cofre surpresa à parte."* (`P008`, `P009`, `competitors.md`)
18. *"Tenho receio de confiar contrato, Pix e entregas de clientes em uma plataforma recém-lançada."* (`P005`, `P020`)

---

## 2. Soluções Pontuadas, Cortadas e Empilhadas (Valor × Custo CFO)

Escala `1–5` (Valor percebido pelo fotógrafo × Custo real para o Revelo considerando `numbers.json` e `R$ 5,90/USD`):

| Problema | Solução | Valor (1–5) | Custo (1–5) | Decisão |
| :--- | :--- | :---: | :---: | :--- |
| 1, 2 | **Passe Avulso (`R$ 19,90/galeria`, `5 GB`, `180 dias`) + Start `R$ 29,90`** sem mensalidade pesada no mês fraco | 5 | 1 *(custo R2 `R$ 0,44/mês`)* | **Manter no Core** |
| 15, 16 | **Janela confortável (`180d–2 anos`) + Álbum WebP `1600px` permanente** no link `/g/` (`US$ 0,00` egresso) | 5 | 1 *(WebP pesa fração de MB)* | **Manter no Core** |
| 2, 17 | **Provas WebP do Modo A ilimitadas fora da cota em GB** + descartar `original` bruto na prova (`src/lib/queues.ts`) | 5 | 1 *(economiza 70–90% R2)* | **Manter no Core** |
| 7 | **`0%` comissão do Revelo** nas vendas + recebimento via gateway próprio | 4 | 1 *(monetiza na assinatura)* | **Manter no Core** |
| 6, 8 | **"Comece só pela galeria em 2 min"**: adiar contrato/gateway para depois da 1ª galeria | 5 | 1 *(UX / fluxo onboarding)* | **Manter no Core** |
| 9, 10 | **E-mail oficial (Resend) + mensagem WhatsApp 1-clique** sem obrigar plugar WhatsApp principal (conexão direta opcional) | 4 | 1 *(Resend quase zero)* | **Manter no Stack** |
| 5, 11 | **Galeria Demonstrativa Interativa no celular antes de cadastrar** | 5 | 1 *(link `/g/demo` estático)* | **Bônus 1** |
| 4, 6 | **Kit Início Rápido + Preset Gamificado de Fotos Extras** (templates prontos + setup assistido `15 min`) | 4 | 2 *(tempo do fundador nos 30 primeiros)* | **Bônus 2** |
| 4, 18 | **14 dias grátis sem cartão + Garantia Condicional 30 dias "Paga com Extras"** | 5 | 2 *(modelado em `R$ 4,99` a 10% claim)* | **Garantia** |
| 17 | **Add-on Cofre Permanente (`+100 GB` por `R$ 19,90/mês`)** para quem exige anos de arquivo bruto | 3 | 2 *(custo R2 `R$ 8,85`; margem `55%`)* | **Add-on opcional** |
| 14 | Construir plugin nativo de Adobe Lightroom do zero agora | 3 | 5 *(alto custo dev / atrasa lançamento)* | **CORTADO no Dia 1** |
| 2 | Dar `1 TB` bruto sem expiração por `R$ 19,90` para competir com Google One | 5 | 5 *(R2 cheio `R$ 88,50` — quebra caixa)* | **CORTADO (suicídio de margem)** |

---

## 3. O Stack da Oferta (`Kit Entrega Lucrativa Revelo — Turma Fundadores`)

- **Core (baseado em resultado, não em "GB de disco"):**
  Sistema online brasileiro que transforma ensaios em venda automática de fotos extras (faixas progressivas de desconto + Pix automático), orçamento interativo e contrato digital com `0%` comissão da plataforma:
  - **Passe Avulso (`R$ 19,90/galeria`):** `5 GB` ativos em alta por `180 dias`, sem mensalidade fixa.
  - **Start (`R$ 29,90/mês`):** `30 GB` ativos em alta por `180 dias`, galerias e provas WebP ilimitadas.
  - **Pro (`R$ 49,90/mês` — Principal):** `120 GB` ativos em alta por `365 dias`, automação completa e galerias/provas ilimitadas.
  - **Scale (`R$ 89,90/mês`):** `350 GB` ativos por `730 dias` (2 anos).
  - **Em todos:** álbum WebP permanente no ar no mesmo link (`US$ 0,00` egresso R2) + Cofre Permanente opcional (`+100 GB` por `R$ 19,90/mês`).
- **Bônus 1 — Galeria Demonstrativa Real no Celular (Custo R$ 0):** link de teste público para o fotógrafo abrir como cliente leigo e comprovar a estética editorial e o checkout em 2 cliques antes mesmo de criar conta.
- **Bônus 2 — Ativação Express em 2 Minutos + Setup Assistido de `15 min` (Custo marginal):** começa só pela galeria de extras sem burocracia prévia de contrato/gateway, com modelos pré-prontos de faixas progressivas, orçamento, contrato e lembrete em 1 clique no WhatsApp (sem arriscar bloqueio do número comercial).
- **Garantia — 14 dias grátis sem cartão + Garantia Condicional 30 dias *"Paga com Extras"*:**
  Se publicar pelo menos 1 galeria com venda progressiva de extras no primeiro mês pago e não recuperar pelo menos o valor da assinatura, devolvemos `100%` da mensalidade no Pix.
  - **Validação CFO (`unit_economics.py` a `R$ 49,90`):** mesmo provisionando **`10%` de pedidos de reembolso** (`+R$ 4,99` no custo variável, subindo de `R$ 8,15` para `R$ 13,14`), a contribuição permanece em **`R$ 36,76` (`74%`)**, break-even sobe apenas de `4` para **`5` assinantes/mês**, margem no plano é **`68%`** e payback ocorre no **mês `5`** (caixa mínimo `R$ 379,44`).
- **Escassez e Urgência Reais (sem contagem regressiva falsa):**
  **Turma Fundadores limitada aos primeiros `30` estúdios até `19/12/2026`** (limite real de agenda do fundador para entregar o setup assistido de `15 min` e travar o preço da primeira turma por `12` meses).

---

## 4. Pontuação na Equação de Valor (Antes vs. Depois, `1–10`)

| Variável da Equação de Valor | Antes (`pitch-v1.md`) | Depois (`pitch.md` v2) | O que moveu a nota |
| :--- | :---: | :---: | :--- |
| **Dream Outcome (Resultado dos Sonhos)** ↑ | `5/10` | `7/10` | Saiu de "armazenamento + sistema" para "máquina de vender extras com `0%` comissão e álbum WebP que nunca sai do ar". |
| **Perceived Likelihood (Probabilidade Percebida)** ↑ | `3/10` | `6/10` | Galeria demo no celular antes de cadastrar + Garantia "Paga com Extras" + retenção ampliada para `180–730 dias`. |
| **Time Delay (Tempo até o Resultado)** ↓ *(quanto maior, mais rápido)* | `3/10` | `6/10` | Entrar só pela galeria em 2 min + setup assistido de 15 min sem obrigar gateway/contrato/WhatsApp logo na porta. |
| **Effort & Sacrifice (Esforço e Sacrifício)** ↓ *(quanto maior, menos esforço)* | `3/10` | `6/10` | Passe Avulso de `R$ 19,90` elimina compromisso mensal no mês fraco; e-mail oficial + link 1-clique zera risco no WhatsApp principal. |

*(Observação: "Probabilidade" e "Esforço" ainda não passam de `6/10` porque ainda faltam estudos de caso reais de clientes pagantes no Brasil e integração direta sem precisar abrir conta em gateway separado.)*

---

## 5. Re-teste no Painel de Compradores (`pitch-v1.md` vs. `pitch.md` — Mesma `seed 119899`)

Re-executamos os mesmos primeiros `20` perfis (`P001..P020`) do `customer.json` em [founder/panel-v2/results.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/panel-v2/results.md):

| Métrica (`P001..P020`, `seed 119899`) | Pitch v1 ([pitch-v1.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/pitch-v1.md)) | Oferta v2 ([pitch.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/pitch.md)) | Variação |
| :--- | :---: | :---: | :--- |
| **Taxa de compra (`P001..P020`)** | `0 / 20` (**`0%`**) *(no painel de 100 foi `1%`)* | `1 / 20` (**`5%`**) | **`+5 p.p.`** *(ainda muito baixa)* |
| Recusas por **`price`** | `8` | `4` | **Caiu pela metade (`-50%`)** |
| Recusas por **`convenience`** | `4` | `1` | **Caiu `-75%`** |
| Recusas por **`trust`** | `2` | `1` | **Caiu pela metade (`-50%`)** |
| Recusas por **`habit`** | `4` | **`12`** | **Saltou 3x** *(virou o gargalo central)* |
| Taxa no nicho **`Focado em venda de fotos extras`** | `0%` *(em `P001..P020`; `6%` no v1 total)* | **`33%`** (`1/3`, comprador `P006`) | Único perfil que realmente converteu |

### Diagnóstico Franco (Regra do `/founder-offer`: se moveu pouco, diga a verdade)
A oferta v2 **reduziu pela metade as objeções de preço (`8 -> 4`) e derrubou o medo de atrito (`4 -> 1`)**, trazendo conversão no único perfil certo (`P006`: fotógrafo de ensaios que ganha dinheiro vendendo extras e entrou pelo **Passe Avulso de `R$ 19,90` + garantia**).

**Porém, passar de `0%` para `5%` deixa claro que o problema restante NÃO é só bônus ou garantia — é recorte de mercado e posicionamento:**
1. **Fotógrafos de casamento/eventos pesados (`Estúdio consolidado`: `0%` em v1 e v2)** e **iniciantes de fluxo manual que NÃO vendem extras (`0%` em v1 e v2)** simplesmente **preferem continuar no Google One (`R$ 14,99` / `200 GB`) + WhatsApp + Pix direto (`habit: 12/19`)**, porque para entrega simples sem venda de extras não há dor suficiente para trocar de ferramenta.
2. Além disso, quem depende de **WhatsApp automático** quer entrega/lembrete no WhatsApp sem ter que "mandar só e-mail" e sem abrir conta técnica em gateway separado antes de receber o primeiro Pix.

**Decisão antes de gastar com marketing (`/founder-cfo` e `/founder-marketing`):**
- Parar de mirar *"todos os fotógrafos (casamentos, eventos e ensaios)"* e concentrar o **Revelo** exclusivamente na cunha validada pelos dois painéis: **fotógrafos de ensaios em crescimento que vendem fotos extras** (onde o painel foi de `6%` para `33%`), usando o **Passe Avulso (`R$ 19,90`)** ou **Pro (`R$ 49,90`)** + link da **galeria demo no celular**.
- Confirmar o unit economics completo desse modelo híbrido no **`/founder-cfo`** antes de montar os testes reais do **`/founder-marketing`**.
