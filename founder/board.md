# Parecer Consolidado do Conselho — Revelo

## 1. Votação e Nota Média

- **Voto do Conselho:** **2 FUND IF, 1 PASS**
  - **Lente de Ofertas (Offers lens):** `6/10` — `FUND IF` ([offers.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/board/offers.md))
  - **Lente de Monopólio (Monopoly lens):** `4/10` — `PASS` ([monopoly.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/board/monopoly.md))
  - **Lente de Produto (Product lens):** `5/10` — `FUND IF` ([product.md](file:///c:/Users/user/Documents/sistemas/fotogem/founder/board/product.md))
- **Nota Média:** **5,0 / 10** `(6 + 4 + 5) / 3`

---

## 2. Riscos Levantados por Mais de Um Membro (Prioridade Máxima)

1. **Armadilha de commodity nos planos de GB + vazamento silencioso de espaço no R2 *(todas as 3 lentes: Ofertas, Monopólio, Produto)***
   - Vender `"50 GB / 250 GB / 1 TB"` como manchete coloca o Revelo para competir em custo por gigabyte contra Google Drive/iCloud e concorrentes já estabelecidos.
   - No código atual (`src/lib/queues.ts`), o sistema ainda **guarda o arquivo `original` integral no bucket privado mesmo no Modo A (`PROOFING_FIRST`)** e o campo `archivedAt` não possui rotina automática de expiração pós-entrega. Sem reciclar arquivos brutos antigos, o consumo em R2 (`US$ 0,015/GB-mês` após `10 GB` grátis) cresce todo mês por cliente enquanto a mensalidade em R$ fica travada — além de somar `thumbs + previews` na cota visível e impor dupla trava (`GB + galerias/mês`) nos planos `Start` e `Pro`.

2. **Ausência de canal de aquisição validado e números cegos de mercado *(Ofertas e Monopólio)***
   - O fundador ainda não validou como conquistar os primeiros 100 fotógrafos pagantes com orçamento curto, nem possui dados verificados de tamanho de mercado no Brasil, preços/limites dos concorrentes, CAC, tempo de payback e taxa de churn.

3. **Dispersão de foco ("Síndrome do Canivete Suíço") + atrito nos primeiros 5 minutos *(Monopólio e Produto)***
   - Para uma operação com capital muito limitado, tentar entregar 6 a 8 módulos completos de uma vez (CRM, orçamentos com 3 tipos de entrada, contratos SHA-256, agenda `.ics`, controle de despesas, **dois** gateways completos Mercado Pago + Asaas, Evolution API v2 + Resend e dois modos de galeria) drena suporte técnico, cria uma barreira de configuração antes da primeira galeria no ar e impede o polimento das costuras críticas (upload direto, preservação de cor no WebP e estabilidade/risco de banimento na sessão WhatsApp Web).

4. **Modelo de taxa `split` (`1,50%–3,50%`) invertido e propenso a atrito/evasão *(Ofertas e Monopólio)***
   - A taxa opcional cai de `3,50%` (`Start`) para `1,50%` (`Studio`, justamente onde há `1 TB` e galerias ilimitadas) e compete com o Pix direto que o fotógrafo já faz fora da plataforma.

---

## 3. Divergências entre os Membros

- **Escopo inicial vs. Stack de Valor:**
  - A **Lente de Ofertas** enxerga os módulos já prontos (contratos SHA-256, entrada flexível, gamificação de fotos extras, templates de WhatsApp) como ativos prontos para empilhar um **Stack de Valor** (bônus + garantia condicional "paga-se sozinha") sem desenvolvimento pesado.
  - A **Lente de Produto** e a **Lente de Monopólio** discordam dessa amplitude no lançamento: **Produto** exige **cortar imediatamente** do dia 1 o controle de despesas (`/finance`), recursos secundários da agenda (`.ics`) e **um dos dois gateways de pagamento**, adiando configurações pesadas para depois dos primeiros 5 minutos; **Monopólio** reforça que a equipe enxuta não sustenta suporte de dois gateways + 6 módulos para nichos distintos antes de validar distribuição.
- **Público amplo vs. Cunha de subnicho:**
  - A **Lente de Monopólio** vota **PASS** enquanto não houver um subnicho pequeno para dominar primeiro (hipótese a testar: estúdios de ensaios de alta frequência e venda de extras no `PROOFING_FIRST`, como newborn/gestante/família, onde os links `/g/` viram motor B2B2C de indicação), em vez de atacar casamentos pesados + eventos + ensaios ao mesmo tempo.
  - A **Lente de Ofertas** considera o modelo viável (**FUND IF**) mesmo antes desse recorte restrito, desde que a promessa mude de "armazenamento" para "retorno financeiro em fotos extras".
- **Como cobrar a taxa transacional (`split`):**
  - A **Lente de Ofertas** sugere zerar o split no contrato/entrada base (ou no plano Studio) e cobrar taxa de sucesso apenas sobre as **fotos extras vendidas pela galeria** — ou testar mensalidade limpa sem split.
  - A **Lente de Monopólio** defende travar o fluxo financeiro ao desbloqueio imediato (Pix pago -> libera alta resolução + quita contrato SHA-256) para impedir contorno manual.

---

## 4. Checklist Consolidado de Condições

### Arquitetura de Armazenamento & Produto (antes do lançamento comercial)
- [ ] **Nunca usar disco de VPS cara para fotos:** manter toda mídia 100% no **Cloudflare R2** (`US$ 0,00` de egresso, `10 GB/mês` grátis, `US$ 0,015/GB-mês` sob demanda), usando VPS mínima apenas para Next.js, Redis, PostgreSQL e BullMQ workers *(Ofertas, Monopólio, Produto)*.
- [ ] **Eliminar o original bruto de prova no Modo A (`PROOFING_FIRST`):** alterar `src/lib/queues.ts` para descartar o `original` após gerar `thumbs/` (500px WebP) e `previews/` (1600px WebP com marca d'água) — salvando arquivos em alta resolução apenas na etapa final escolhida (`finals/`) *(Ofertas, Monopólio, Produto)*.
- [ ] **Automatizar `archivedAt` separando Álbum WebP Permanente vs. Janela Ativa de Alta Resolução:** após entrega e confirmação de download (com contagem regressiva visível e lembretes ao cliente final), remover apenas os originais/finais em alta do R2 e manter os previews WebP `1600px`/`500px` online indefinidamente com egresso zero, reciclando automaticamente o espaço do fotógrafo *(Ofertas, Monopólio, Produto)*.
- [ ] **Ajustar contabilidade da cota visível (`storageUsedBytes`) e remover dupla trava:** parar de cobrar `thumbs/`/`previews/` na cota visível e eliminar a limitação simultânea de `GB + galerias/mês` *(Produto)*.
- [ ] **Polir as costuras críticas:** upload direto navegador → R2 sem gargalar a VPS, preservação de perfil de cor (ICC/sRGB) no WebP do Sharp, download em lote testado no celular real dentro de navegadores do WhatsApp/Instagram e monitoramento claro de desconexão/risco de banimento da Evolution API v2 com fallback garantido por e-mail via Resend *(Produto)*.
- [ ] **Simplificar os primeiros 5 minutos e revisar cortes de lançamento:** permitir criar e testar uma primeira galeria/proposta em menos de 5 minutos sem travar o início em KYC de gateway/WhatsApp, e decidir conscientemente o corte ou ocultação de módulos secundários (despesas em `/finance`, `.ics` e escolha de um gateway principal prioritário) *(Produto, Monopólio)*.

### Posicionamento, Oferta & Validação de Mercado (via Founder Pack)
- [ ] **Mapear concorrentes e substitutos no Brasil:** levantar preços reais em R$, limites em GB/galerias e principais reclamações públicas de plataformas brasileiras de seleção/gestão e do uso de Drive/WeTransfer — via `/founder-competitors`.
- [ ] **Validar o subnicho-cunha, política de expiração e onboarding com compradores reais:** testar se estúdios de ensaio vs. casamentos aceitam a reciclagem automática pós-entrega (`archivedAt`), qual nome/âncora ressoa ("Espaço Ativo + Fotos Extras" vs. GBs), qual o impacto do split no pacote base vs. extras e onde esse público realmente compra — via `/founder-consumer` e `/founder-offer`.
- [ ] **Redesenhar escada de planos, eliminação da dupla trava, split e add-on de Cofre Estendido:** validar disposição real a pagar (Van Westendorp), corrigir a inversão de taxa no `Studio` e estruturar o adicional pago de retenção estendida de originais — via `/founder-pricing`.
- [ ] **Fechar Unit Economics completo em BRL antes de gastar em aquisição:** modelar custo R2 em USD convertido para BRL (incluindo ops Class A/B acima de 1M/10M se aplicável), custo mínimo de VPS + Evolution/Resend + impostos, margem líquida por plano (inclusive sob cenário de uso intenso com e sem descarte no Modo A), CAC máximo, payback e impacto da garantia condicional — via `/founder-cfo`.
- [ ] **Desenhar mecanismo orgânico de distribuição para os primeiros 100 clientes:** usar os links públicos `/p/` e `/g/` (selo discreto + indicação entre fotógrafos, se validado) e parcerias focadas no subnicho-cunha em vez de depender de anúncios caros sem caixa — via `/founder-marketing`.

---

## 5. Arquitetura de Planos & Estratégia de Armazenamento de Baixo Custo

### A. Por que você NÃO precisa comprar uma VPS com muito armazenamento
A VPS hospeda apenas código, filas Redis/BullMQ e metadados no PostgreSQL (cabe em uma VPS simples e barata). Toda a mídia já está estruturada em [r2.ts](file:///c:/Users/user/Documents/sistemas/fotogem/src/lib/r2.ts) para rodar no **Cloudflare R2**:
- **Zero risco de disco cheio na VPS:** o upload vai direto ao bucket R2 (e em produção via *Presigned PUT URLs* do navegador direto ao R2, sem nem pesar disco/banda da VPS).
- **Zero custo de tráfego/download (`US$ 0,00` de egresso):** se 200 convidados ou o cliente abrirem e baixarem o álbum várias vezes, você paga **zero** pela banda.
- **Você paga apenas pelo que estiver ocupado de fato (`US$ 0,015/GB-mês` após `10 GB/mês` grátis):** se um plano promete `100 GB` ativos e o fotógrafo ocupa `18 GB` naquele mês com suas galerias em andamento, seu custo de storage daquele cliente no R2 não é de `100 GB`, e sim de `18 GB` (`~US$ 0,27/mês` no câmbio do dia — valor exato em BRL a modelar no `/founder-cfo`).

### B. Como entregar armazenamento generoso gastando o mínimo no R2
Combinando a **Lente de Produto** e a **Lente de Ofertas** em cima do pipeline já existente:
1. **No Modo A (`PROOFING_FIRST`), não guarde o original da prova no R2:** durante a seleção do cliente, você só precisa de `thumbs/` (500px WebP) e `previews/` (1600px WebP com marca d'água). Cada foto em WebP `1600px` pesa uma fração mínima de um JPG original de câmera de 10–25 MB. Se `src/lib/queues.ts` descartar o arquivo bruto após gerar os WebPs (ou já redimensionar no navegador antes do upload no Modo A), **uma galeria inteira de 500 fotos de prova passa a ocupar poucos megabytes** no lugar de vários gigabytes. Você só armazena arquivos pesados (`finals/`) das poucas dezenas de fotos realmente escolhidas/pagas.
2. **Crie o ciclo "Entrega Ativa (Alta Resolução)" vs. "Álbum Online Permanente (WebP)":** ative uma rotina automática usando `archivedAt`:
   - Enquanto a galeria está em entrega ativa (ex.: até *N* dias após a conclusão/liberação das finais — prazo validado no `/founder-consumer`), os arquivos pesados (`finals/` ou Modo B) ficam no R2.
   - Depois de confirmado o download e encerrada a janela ativa (com avisos automáticos ao cliente final), o sistema apaga **somente os pesados em alta**, mantendo as provas `1600px` WebP no link `/g/` com `US$ 0,00` de egresso.
   - **Resultado prático:** o mesmo espaço contratado pelo fotógrafo **se recicla sozinho** mês a mês. Com `50 GB` a `150 GB` de espaço *ativo reciclável*, um fotógrafo ativo entrega dezenas de ensaios por ano sem nunca precisar apagar trabalhos antigos manualmente — e o pico médio ocupado por assinante no seu R2 cai drasticamente.
3. **Pare de contar `thumbs` e `previews` na cota do fotógrafo:** contabilize na cota visível apenas arquivos em alta resolução ativos (`finals/` + `originals` ativos do Modo B).
4. **Transforme retenção longa em receita de alta margem (Add-on "Cofre Permanente"):** para o fotógrafo (especialmente de casamentos) que exigir manter os originais em alta disponíveis por 1 a 5 anos sem expirar, venda pacotes extras de **"Cofre / Armazenamento Permanente"** precificados com folga sobre `US$ 0,015/GB-mês` *(a precificar no `/founder-pricing` e validar no `/founder-cfo`)*.

### C. Diretriz para desenhar os novos Planos (a testar em `/founder-consumer`, `/founder-pricing` e `/founder-cfo`)
- **Acabar com a trava dupla (`GB + galerias/mês`):** se a cota de espaço ativo + reciclagem automática já protege seu custo de R2, não trave o cliente por quantidade de galerias por mês — permita **galerias ilimitadas dentro do espaço ativo do plano** (aumenta o valor percebido sem aumentar risco técnico).
- **Redesenhar a escada por perfil real e fluxo comercial (ex. ilustrativo para validar no `/founder-pricing`):**
  - **Plano de Entrada (Solo / Ensaios):** espaço ativo reciclável suficiente para trabalhar em giro contínuo + **Provas WebP ilimitadas no Modo A** + fluxo de orçamento/Pix/venda automática de extras.
  - **Plano Principal (Estúdio / Crescimento):** mais espaço ativo para manter mais entregas simultâneas em alta + tabela progressiva de extras + automações completas + taxa reduzida ou zerada no pacote base.
  - **Plano Topo (Alto Volume + Cofre):** cota ampla de espaço ativo + retenção estendida sem reciclagem automática agressiva + menor ou zero taxa sobre vendas.
- **Corrigir o `split`:** validar no `/founder-consumer` e `/founder-pricing` entre **mensalidade limpa (0% de taxa do Revelo)** ou cobrar taxa de sucesso **somente sobre fotos extras geradas pela plataforma**, para que o plano de maior volume nunca puna ou afugente o melhor cliente.

---

## 6. A Versão Mais Forte Deste Negócio

Em vez de construir um "SaaS tudo-em-um com nuvem barata em VPS grande para fotógrafos em geral", a versão mais forte do **Revelo** — combinando a disciplina da **Lente de Ofertas**, da **Lente de Monopólio** e da **Lente de Produto** — é começar como **a máquina de entrega e venda automática de fotos extras para estúdios brasileiros de ensaios em alta rotação (`PROOFING_FIRST`)**, rodando mídia 100% fora da VPS via **Cloudflare R2 (`US$ 0,00` de egresso) com provas leves em WebP (sem guardar o arquivo bruto de seleção), reciclagem automática de originais pós-download (`archivedAt`) mantendo álbuns WebP no ar para sempre, onboarding em menos de 5 minutos e distribuição orgânica embutida nos links públicos entregues aos clientes finais**. Isso difere diretamente do enquadramento atual por eliminar a ideia de "VPS com muito disco + pacote de GBs comoditizado + 8 módulos horizontais no dia 1", trocando custo fixo pesado por giro de alta margem e clareza comercial.
