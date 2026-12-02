# Lente de Monopólio (Monopoly lens)

Score: 4/10 | Vote: PASS

## O que é forte

- **Timing de infraestrutura para entrega visual no Brasil:** A combinação já implementada no código — Cloudflare R2 com egresso zerado (`US$ 0,00` de saída e `US$ 0,015 por GB-mês`), integração nativa a Pix/Cartão via Mercado Pago e Asaas, e automação de WhatsApp (Evolution API v2) — altera a equação econômica de entregar galerias em alta resolução no país sem depender de banda cara nem de VPS com disco gigante.
- **Disciplina de engenharia com capital restrito:** Com orçamento inicial muito limitado, o fundador evitou o erro de imobilizar caixa em infraestrutura pesada e já entregou um pipeline funcional (`src/lib/r2.ts`, `src/lib/queues.ts`, Next.js 15, BullMQ, Sharp, contratos com hash SHA-256 e agenda `.ics`).
- **Embrião de cunha monetizável no Modo A (`PROOFING_FIRST`):** O fluxo de prova com preview WebP 1600px com marca d'água, seleção pelo cliente, venda automática de fotos extras (preço fixo ou faixas progressivas com gamificação) e entrada flexível (`FULL_AMOUNT`, `FIXED_VALUE`, `PERCENTAGE`) resolve um vazamento direto de receita do fotógrafo. Isso é algo que Google Drive ou WeTransfer não capturam — e representa a única semente visível de diferenciação caso deixe de ser vendido como "espaço em disco".

## O que mataria o negócio (top 3, mais perigoso primeiro)

1. **Competição aberta sem fosso defensável e sem distribuição validada (a competição destrói o lucro):**
   Pela Lente de Monopólio, o Revelo mira um mercado amplo e fragmentado — *"fotógrafos independentes e estúdios fotográficos no Brasil (ensaios, casamentos, eventos)"* — enquanto o próprio briefing admite que o **canal de aquisição ainda não foi validado**. Nenhuma das quatro vantagens duráveis está construída hoje:
   - *Tecnologia proprietária (10x):* Não há salto tecnológico proprietário; o sistema é uma boa integração de peças de prateleira (Next.js, BullMQ, Sharp, R2, Mercado Pago/Asaas, Evolution API v2, SHA-256). Supera a colcha de retalhos manual (Drive + Word + WhatsApp), mas não há sequer mapeamento provando superioridade de 10x sobre ferramentas já existentes de fotografia (`/founder-competitors`). Um concorrente ou copião reproduz esse stack em poucos meses.
   - *Efeitos de rede:* Nulos. Trata-se de um SaaS single-player B2B cujos links públicos (`/p/[proposalToken]` e `/g/[galleryToken]`) não criam acúmulo de valor em rede nem loop de aquisição entre fotógrafos e clientes.
   - *Economias de escala:* Desfavoráveis no armazenamento (compra R2 a preço de tabela) e inexistentes em aquisição.
   - *Marca:* Nula no estágio pré-lançamento.
   Sem uma cunha de mercado pequeno para dominar primeiro e sem saber como chegam os primeiros 100 clientes pagos (CAC, payback e churn seguem desconhecidos — `/founder-cfo`, `/founder-consumer`), o capital limitado se esgota antes de encontrar tração.

2. **Armadilha de commodity no armazenamento e inversão de monetização nos planos (`prisma/seed.ts`):**
   Prometer *"quantidade generosa e atrativa de armazenamento"* em planos baratos (`50 GB` a `R$ 79,90/mês`, `250 GB` a `R$ 149,90/mês`, `1.000 GB / 1 TB` a `R$ 299,90/mês`) coloca o Revelo para competir no critério errado contra hiperescaladores (Google Drive, iCloud) e galerias comoditizadas. Quem compra armazenamento no varejo (`US$ 0,015/GB-mês` após apenas `10 GB/mês` grátis globais na conta R2) nunca vence gigantes com infraestrutura própria em "reais por gigabyte".
   A aritmética transparente sobre os dados do briefing expõe o risco oculto:
   - O custo puro de R2 a 100% da cota é `US$ 0,75/mês` (Start, 50 GB), `US$ 3,75/mês` (Pro, 250 GB) e `US$ 15,00/mês` (Studio, 1.000 GB). Embora pareça baixo no papel, há três armadilhas: (a) receita em BRL contra custo de storage em USD (câmbio não informado — `/founder-cfo`), além de custos omitidos de VPS, banco/Redis, Evolution API, Resend, operações Class A/B acima do free tier e suporte; (b) **o pipeline atual (`src/lib/queues.ts`) retém o arquivo `original` integral indefinidamente no bucket privado**, inclusive no Modo A (`PROOFING_FIRST`), sem nenhuma rotina de expiração ou limpeza (`archivedAt` existe no schema `Gallery`, mas sem automação); (c) **inversão do poder de preço no split**: a taxa cai de `3,50%` (Start) para `2,50%` (Pro) e `1,50%` (Studio justamente onde há `1 TB` + galerias ilimitadas) e ainda é **opcional**. Resultado: quem consome mais disco paga menos taxa transacional, pode desligar o split para receber Pix direto fora do sistema e transforma o Revelo em depósito perpétuo de arquivo morto com passivo mensal em dólar.

3. **Dispersão operacional e ausência de "segredo" em equipe enxuta:**
   Com capital inicial muito limitado, o fundador construiu seis módulos horizontais (orçamentos, contratos, dois gateways de pagamento, automação WhatsApp/e-mail, agenda e galerias em dois modos) para atender perfis operacionais incompatíveis (casamentos pesados em arquivo vs. estúdios de ensaios curtos vs. eventos), sem ter articulado o **segredo** do negócio — o que sabe sobre esse mercado que outros não veem. Suportar dois gateways (OAuth2 Mercado Pago + subcontas Asaas) e sessões de WhatsApp via Evolution API v2 para um público genérico tende a consumir toda a capacidade do fundador em suporte técnico de baixa margem antes de construir qualquer monopólio de nicho.

## Perguntas que eu faria ao fundador

1. **Engenharia (10x vs. incremental):** Onde o Revelo é 10x melhor do que plataformas dedicadas a fotógrafos já presentes no mercado — e não apenas melhor que planilhas e Google Drive? *(Apurar em `/founder-competitors`.)*
2. **Monopólio / Cunha inicial:** Qual subnicho específico dentro da fotografia brasileira você pode dominar com folga primeiro em vez de atacar "ensaios, casamentos e eventos" juntos? Qual o tamanho real desse subnicho e qual sua disposição de compra? *(Testar em `/founder-competitors` e `/founder-consumer`.)*
3. **O Segredo e o poder de preço:** Por que o fotógrafo aceitaria pagar `1,50%` a `3,50%` de split no Revelo se o Pix direto pelo banco sai a custo zero ou se ele já negocia taxas próprias no Mercado Pago/Asaas? Qual mecânica torna impossível ou antieconômico contornar o pagamento por dentro da plataforma? *(Validar em `/founder-consumer` e `/founder-pricing`.)*
4. **Economia real do armazenamento:** Quantos GB médios consome uma galeria típica do seu nicho-alvo e em quanto tempo esse arquivo deixa de gerar receita? Qual é a margem líquida real por plano em reais (incluindo câmbio USD/BRL do R2, VPS, WhatsApp, e-mail e custos de gateway) se os clientes preencherem 100% das cotas sem expiração automática? *(Calcular em `/founder-cfo`.)*
5. **Distribuição (primeiros 100 clientes):** Como exatamente chegam os primeiros 100 clientes pagantes com capital muito limitado? Qual é o CAC máximo aceitável, o tempo de payback sobre `R$ 79,90/mês` e a taxa de churn esperada? *(Investigar em `/founder-consumer` e `/founder-cfo`.)*
6. **Durabilidade no mês 6 e em dez anos:** Se um concorrente brasileiro já estabelecido copiar o fluxo de Pix + WhatsApp + R2 em seis meses, o que impede seus clientes de exportarem as fotos e cancelarem no mesmo dia?
7. **Timing e capacidade do time:** Por que o fotógrafo trocaria seu fluxo atual *agora* e como você sustentará vendas, produto e suporte de integrações sensíveis (Asaas/Mercado Pago e WhatsApp) mantendo a operação enxuta?

## Condições caso reconsiderado

Votaria pela reconsideração apenas se o plano passar pelas cinco mudanças estruturais abaixo:

1. **Definir uma cunha de mercado pequeno focada em venda de extras, não em armazenamento:**
   Abandonar o discurso amplo para casamentos/eventos pesados e escolher **um único subnicho brasileiro de alta frequência de sessões e alto potencial de upsell no `PROOFING_FIRST`** (hipótese principal a validar: estúdios/fotógrafos de ensaios como newborn, gestante, família, acompanhamento ou mini-ensaios sazonais). Nesse recorte, poucas dezenas de fotos selecionáveis geram venda recorrente de fotos extras via Pix e WhatsApp, tornando o ganho financeiro óbvio e o peso em GB pequeno.

2. **Eliminar a armadilha de commodity dos GBs no código e na precificação:**
   - Implementar automação de ciclo de vida usando `archivedAt` antes do lançamento comercial: no `PROOFING_FIRST`, expirar/remover automaticamente os `original` após a seleção ou *N* dias depois da entrega final (`finals/`), evitando guardar arquivos mortos para sempre.
   - Parar de anunciar "50 GB / 250 GB / 1 TB" como gancho principal contra Google Drive/iCloud; ancorar a precificação em **galerias ativas, entregas mensais ou automação comercial**, vendendo "Cofre / Arquivo Permanente" apenas como adicional pago separado que cubra o custo em dólar com folga.

3. **Reconstruir o poder de preço (travamento financeiro e de workflow):**
   Corrigir a distorção do split opcional que cai para `1,50%` no topo. O poder de preço do Revelo precisa vir de ligar o pagamento ao evento de desbloqueio instantâneo (Pix confirmado -> libera download em alta resolução, registra quitação no contrato SHA-256 e encerra cobranças no WhatsApp) — ou de cobrar mensalidade limpa sem atrito transacional combinada a uma taxa vinculada exclusivamente à receita *nova* gerada (venda automática de fotos extras), validada em `/founder-pricing`.

4. **Construir distribuição embutida no produto para viabilizar os primeiros 100 clientes:**
   Com orçamento muito limitado, usar os próprios links `/p/[proposalToken]` e `/g/[galleryToken]` como motor orgânico de aquisição B2B2C (selo discreto de confiança/entrega + programa de indicação entre fotógrafos, validando aceitação no `/founder-consumer`), aliado a canais concentrados do subnicho escolhido (mentores, workshops e laboratórios de impressão) em vez de tráfego pago genérico. Avaliar cortar escopo operacional no dia 1 (ex.: priorizar um único gateway principal até haver tração) para liberar foco do fundador em distribuição.

5. **Evidência quantitativa obrigatória antes de escalar:**
   Completar o ciclo com dados reais e verificáveis de `/founder-competitors` (concorrentes locais e preços públicos), `/founder-consumer` (validação do subnicho-cunha e rejeição à cobrança por split vs. mensalidade), `/founder-pricing` (escada de preços sem isca de GB barato) e `/founder-cfo` (DRE unitário completo em BRL com câmbio, infra, CAC máximo e payback).
