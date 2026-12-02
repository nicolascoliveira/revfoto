# Lente de Ofertas (Offers lens)
Score: 6/10 | Vote: FUND IF

## O que é forte

### 1. Avaliação nos quatro filtros de mercado: comprador B2B com capacidade direta de monetização
Pela Lente de Ofertas, um negócio só se sustenta se passar em quatro filtros de mercado: **dor massiva**, **compradores com dinheiro**, **fáceis de encontrar/alcançar** e **mercado em crescimento**. No estado atual do briefing, dois filtros dão base promissora (mas ainda exigem validação empírica) e dois estão cegos (tratados nos riscos abaixo):
- **Dor massiva (potencial alto, enquadramento errado):** Fotógrafos independentes e estúdios (ensaios, casamentos, eventos) operam com ferramentas soltas (Google Drive/WeTransfer, planilhas, Word/PDF e cobrança manual no WhatsApp). A dor aguda não é falta de "nuvem", e sim perder vendas no orçamento, gastar horas cobrando sinal e entregar fotos no Drive sem faturar fotos extras.
- **Compradores com dinheiro para gastar (ponto forte):** Diferente de softwares puramente administrativos, o cliente usa o próprio Revelo para **receber Pix/Cartão, travar entrada e vender fotos extras com gamificação**. Como o produto participa diretamente da receita do comprador, a capacidade de pagar a assinatura sai do próprio fluxo de caixa gerado — embora falte validar os tickets reais entre iniciantes e estúdios no `/founder-consumer` e `/founder-pricing`.

### 2. A arquitetura já construída resolve o dilema da VPS cara e cria margem bruta potencial altíssima
O medo do fundador de precisar contratar uma VPS cara com disco gigante é um **falso problema técnico** já resolvido pela base construída (`src/lib/r2.ts` e `docs/02_ARQUITETURA_E_STACK.md`):
- Como as fotos ficam no **Cloudflare R2** e a VPS roda apenas Next.js, workers BullMQ, PostgreSQL e Redis, o servidor da aplicação não precisa armazenar mídia em disco local.
- Pelos valores públicos verificados em `brief.md` para o Cloudflare R2:
  - **Faixa gratuita permanente:** `10 GB/mês` grátis + `1 milhão` de operações Class A + `10 milhões` de operações Class B.
  - **Armazenamento pago sob demanda:** `US$ 0,015 por GB-mês` (`~US$ 15,00 por TB-mês`), cobrado apenas pelo que for efetivamente ocupado.
  - **Egresso / tráfego de download e visualização:** `US$ 0,00`.
- **Aritmética transparente de teto máximo de R2 sobre os planos atuais (`prisma/seed.ts`):**
  - **Start (`R$ 79,90/mês`, cota de `50 GB`):** mesmo se o fotógrafo ocupasse **100% dos 50 GB**, o teto de custo de armazenamento seria `50 × US$ 0,015 = US$ 0,75/mês`.
  - **Pro (`R$ 149,90/mês`, cota de `250 GB`):** se ocupasse **100% dos 250 GB**, o teto seria `250 × US$ 0,015 = US$ 3,75/mês`.
  - **Studio (`R$ 299,90/mês`, cota de `1.000 GB / 1 TB`):** se ocupasse **100% de 1 TB**, o teto seria `1.000 × US$ 0,015 = US$ 15,00/mês`.
  *(A conversão cambial exata em BRL, impostos e o rateio dos custos fixos de VPS, Evolution API e Resend permanecem abertos para fechamento no `/founder-cfo`.)*
- Isso significa que, com egress zero e cobrança sob demanda, o armazenamento **não** é um gargalo de capital inicial — desde que a política de arquivos pare de guardar peso morto desnecessário.

### 3. Módulos de monetização já prontos para virar Stack de Valor
Grande parte do que reduz atrito de venda já existe no código:
- Orçamento interativo com entrada flexível (`FULL_AMOUNT`, `FIXED_VALUE`, `PERCENTAGE`);
- Contrato com hash SHA-256 e certificado em PDF gerado automaticamente;
- Cobrança integrada (Mercado Pago e Asaas via Pix, Cartão e Boleto) + notificações de WhatsApp;
- Galeria nos modos `PROOFING_FIRST` (Modo A) e `READY_TO_DOWNLOAD` (Modo B) com faixas progressivas e gamificação de fotos extras + liberação instantânea pós-pagamento.

Tudo isso é matéria-prima excelente para montar uma oferta irresistível **sem depender de desenvolvimento pesado do zero**.

---

## O que mataria o negócio (top 3, mais perigoso primeiro)

### 1. Posicionar o Revelo como "GBs baratos + taxa no split" (Armadilha da Commodity e Vazamento Silencioso de Margem)
Hoje, a embalagem em `prisma/seed.ts` vende **"50 GB / 250 GB / 1 TB + até 15/60/ilimitadas galerias + taxa split de 3,50% / 2,50% / 1,50%"**. Pela Lente de Ofertas, isso falha por dois lados letais:
- **Competição por commodity:** Quando a manchete é gigabytes de armazenamento, o fotógrafo compara o Revelo com Google Drive/WeTransfer. Competir em "quanto custa o GB" destrói percepção de valor.
- **Atrito de dupla cobrança no split:** Além da mensalidade e das taxas normais dos gateways (Mercado Pago/Asaas), o Revelo cobra `1,50% a 3,50%` de split. Se o fotógrafo hoje recebe via Pix direto sem intermediário, ele sente que está pagando assinatura **e** perdendo margem sobre vendas que já fazia.
- **Vazamento técnico no pipeline atual (`src/lib/queues.ts`):** Hoje, ao subir fotos, o sistema gera derivados leves (`thumbs/` 500px WebP e `previews/` 1600px WebP com marca d'água) **e mantém também o arquivo `original` integral no bucket privado, inclusive no Modo A (`PROOFING_FIRST`)**. Além disso, o campo `archivedAt` no schema `Gallery` não possui rotina automática de limpeza. Resultado: no Modo A, o fotógrafo desperdiça cota com arquivos brutos que nem serão entregues; e, ao longo dos meses, galerias antigas já entregues ficam eternamente ocupando espaço para um plano de mensalidade fixa.

### 2. Quebra da Equação de Valor em Probabilidade Percebida e Esforço/Sacrifício
Pela Lente de Ofertas, uma oferta quebra quase sempre em **Probabilidade Percebida (falta de prova)** ou **Esforço/Sacrifício (exige trabalho demais do comprador)**. No desenho atual do Revelo, as quatro variáveis ficam desequilibradas:
- **Resultado dos Sonhos (hoje mal enquadrado):** Vendido como "organização e nuvem" em vez de "receber entrada garantida e multiplicar faturamento com fotos extras automáticas".
- **Probabilidade Percebida (MUITO BAIXA):** Não há nenhum caso comprovado, prova de aumento no ticket de fotos extras, nem qualquer garantia ou reversão de risco. Por que um fotógrafo confiaria o fechamento de um casamento inteiro a uma plataforma nova?
- **Tempo até o Resultado (ALTO):** Antes de ver R$ 1 cair na conta, o usuário precisa criar conta, configurar OAuth2 do Mercado Pago ou subconta Asaas, conectar WhatsApp (Evolution API), montar minutas de contrato com variáveis, cadastrar pacotes e subir uma galeria.
- **Esforço e Sacrifício (MUITO ALTO):** Operar 6 módulos (`/proposals`, `/contracts`, `/galleries`, `/agenda`, `/finance` + WhatsApp) de uma vez parece trabalhoso para quem trabalha sozinho. Pior: no Modo A, obrigar upload de originais pesados só para o cliente escolher favoritas aumenta tempo de upload e fricção.
- **Teste ácido da Lente de Ofertas ("Daria para dobrar o preço e continuar sendo a escolha óbvia?"):** **Hoje, NÃO.** Ao dobro do preço atual (`2 × R$ 79,90 = R$ 159,80/mês` no Start até `2 × R$ 299,90 = R$ 599,80/mês` no Studio), a proposta de valor atual (espaço em nuvem + sistema administrativo + split) não se sustenta diante das alternativas manuais que o fotógrafo já domina.

### 3. Falha nos Filtros de Mercado: Canal de Aquisição Inexistente e Demanda Não Validada
Os quatro filtros de mercado exigem que o comprador tenha dor massiva, dinheiro, **seja fácil de encontrar/alcançar** e esteja em **mercado crescente**.
- `brief.md` admite explicitamente: **"Canal de aquisição ainda não validado."**
- Além disso, não há dados validados sobre tamanho do mercado endereçável no Brasil, taxa de crescimento, preços dos concorrentes locais, nem disposição real a pagar entre fotógrafos iniciantes versus estúdios consolidados.
- Como o fundador tem capital inicial muito limitado, construir e lançar planos pagos sem saber onde está o comprador, quanto custa trazê-lo e qual objeção trava a assinatura pode exaurir o caixa antes da tração inicial.

---

## Perguntas que eu faria ao fundador

1. **Sobre concorrentes e preço de referência:** Quais plataformas de seleção/entrega de fotos e CRM fotográfico os fotógrafos brasileiros já usam hoje, quanto pagam por mês e do que reclamam nas avaliações públicas? *(Questão em aberto — validar em `/founder-competitors`.)*
2. **Sobre dor real e disposição a pagar:** Quantos fotógrafos entrevistados já disseram pagar por organização/contratos versus quantos pagariam especificamente para vender mais fotos extras? Qual faixa de mensalidade (`R$ 79,90`, `R$ 149,90`, `R$ 299,90`) faz sentido para quem faz ensaios pontuais versus estúdios de casamento? *(Questão em aberto — validar em `/founder-consumer` e `/founder-pricing`.)*
3. **Sobre tamanho e tendência do mercado:** Qual é o tamanho estimado e a tendência de crescimento do mercado de fotógrafos independentes e estúdios ativos no Brasil hoje? *(Questão em aberto — validar em `/founder-competitors` e `/founder-consumer`.)*
4. **Sobre o atrito da taxa split:** A taxa split de `1,50% a 3,50%` é cobrada **em cima** da taxa de processamento do Mercado Pago/Asaas? Se o cliente final paga no Pix do orçamento inicial (que o fotógrafo já fecharia fora da plataforma), qual argumento convence o fotógrafo a aceitar perder `3,50%` no plano Start? *(Validar em `/founder-consumer` e `/founder-pricing`.)*
5. **Sobre o descarte técnico no Modo A e expiração (`archivedAt`):** Existe algum impedimento técnico para descartar o `original` após gerar `thumbs/` e `previews/` WebP no Modo A (`PROOFING_FIRST`), e para expirar automaticamente arquivos em alta após janela de entrega? Fotógrafos e clientes finais aceitam baixar em até X dias sem achar que perderam um "backup"? *(Validar em `/founder-consumer`.)*
6. **Sobre viabilidade financeira e canais de aquisição:** Qual o custo fixo mensal real da operação mínima em BRL (VPS para Next.js/BullMQ/Postgres/Redis, Evolution API, Resend, câmbio USD/BRL e impostos sobre R2), qual o CAC máximo suportado e qual churn mensal quebra a conta? *(Questão em aberto — validar em `/founder-cfo`.)*
7. **Sobre Tempo até o Resultado:** Em quantos minutos reais um fotógrafo que acabou de assinar consegue conectar o pagamento e publicar a primeira galeria pronta para vender fotos extras?

---

## Se FUND IF: as condições

O voto pela Lente de Ofertas é **FUND IF**, condicionado a reempacotar a oferta e ajustar a política de armazenamento antes de investir em aquisição:

### Condição 1 — Resolver o dilema de armazenamento no R2 para manter custo perto de zero sem sacrificar percepção de abundância
- **Manter 100% da mídia no Cloudflare R2 (`US$ 0,00` de egresso) e rodar VPS mínima:** Jamais contratar VPS com disco grande para fotos. Usar VPS enxuta apenas para Next.js, Redis, PostgreSQL e workers.
- **Eliminar peso morto no Modo A (`PROOFING_FIRST`):** Ajustar `src/lib/queues.ts` para gerar `thumbs/` (500px WebP) e `previews/` (1600px WebP com marca d'água) e **não persistir o `original` bruto** durante a fase de seleção; armazenar arquivos pesados apenas quando o fotógrafo subir as escolhidas tratadas em `finals/`.
- **Ativar automação de Ciclo de Entrega usando `archivedAt`:** Em vez de prometer arquivo morto eterno (papel do Google Drive), definir **armazenamento de Entrega Ativa**: arquivos em alta resolução (`finals/` ou Modo B) ficam disponíveis para download por uma janela definida após entrega/conclusão (prazo a validar no `/founder-consumer`) e depois expiram automaticamente — preservando indefinidamente as miniaturas/provas WebP (que pesam pouco), os contratos SHA-256 e o histórico de pedidos.
  - **Duplo ganho na Lente de Ofertas:** (1) mantém o armazenamento ocupado real em rotação perto do mínimo no R2 mesmo prometendo cotas atrativas de galerias ativas; (2) cria **urgência real e honesta** para o cliente final baixar o álbum no prazo — ou permite oferecer um add-on pago de "Cofre Estendido" com alta margem.

### Condição 2 — Parar de vender "GBs baratos" e reconstruir a Oferta pelo Resultado Financeiro
- **Mudar a âncora dos planos de "50 GB / 250 GB / 1 TB" para capacidade comercial e receita:** Vender **"Galerias de Prova WebP amplas/ilimitadas + X GB de Entrega Ativa + Motor Automático de Fotos Extras"**. Assim o comprador não compara o preço da assinatura com o preço do GB no Google Drive, e sim com quanto ele fatura em um único ensaio ou pacote de extras.
- **Reestruturar o split para não punir a venda principal:** Testar no `/founder-pricing` e `/founder-cfo` zerar a taxa da plataforma no pacote base (ou no plano Studio) e aplicar taxa de sucesso apenas sobre **vendas extras geradas dentro da galeria** — ou eliminar o split cobrando uma mensalidade limpa caso a margem de R2 já suporte o plano com folga.

### Condição 3 — Montar o Stack de Valor completo (Redução de Esforço + Bônus + Garantia + Urgência Real + Nome)
Construir uma oferta tão boa que o fotógrafo se sinta tolo em dizer não:
1. **Ativação Guiada para reduzir Esforço e Tempo até o Resultado:**
   - **Bônus 1 — Kit "Primeira Galeria Lucrativa" (custo marginal zero de entrega):** templates pré-carregados de orçamento (Ensaio, Casamento, Eventos), minutas de contrato com assinatura SHA-256 e textos prontos de WhatsApp.
   - **Bônus 2 — Preset de Precificação de Fotos Extras:** faixas progressivas já configuradas com gamificação para maximizar compra adicional na 1ª galeria.
   - **Bônus 3 — Setup Assistido para os primeiros assinantes:** chamada rápida ou onboarding guiado para conectar Mercado Pago/Asaas e publicar a 1ª galeria ao vivo.
2. **Garantia Condicional "Paga-se Sozinha" (sem risco ao caixa enxuto):**
   - Em vez de devolução irrestrita que sangra o fundador, oferecer garantia condicionada a execução (prazo e regra exata a validar no `/founder-cfo`): se o fotógrafo publicar ao menos um número mínimo de orçamentos/galerias com cobrança de extras ativa no primeiro ciclo e não recuperar em vendas extras ou economia operacional o valor da assinatura, recebe reembolso integral ou crédito estendido. Isso força o cliente a usar o produto (aumentando a **Probabilidade Percebida** e real) e zera o medo de testar.
3. **Escassez e Urgência Reais (nunca inventadas):**
   - **Lote Fundador:** vagas limitadas com preço fundador travado e setup assistido pelo próprio fundador (escassez real por limite de agenda e capital inicial).
   - **Urgência nativa na entrega:** contagem regressiva real da janela de download da galeria (`archivedAt`) e faixas promocionais de fotos extras com prazo real para o cliente final.
4. **Nomeação orientada a resultado:**
   - Substituir nomes genéricos centrados em cota de disco por nomes que comuniquem fluxo comercial e estágio do fotógrafo (a testar em `/founder-consumer` e `/founder-pricing`).

### Condição 4 — Validar os números cegos antes de escalar aquisição
Antes de gastar capital em anúncios ou infraestrutura maior, concluir sequencialmente:
1. `/founder-competitors` — mapear preços, limites e reclamações públicas dos concorrentes no Brasil.
2. `/founder-consumer` — testar com compradores reais a dor aguda, a aceitação da expiração de alta resolução (`archivedAt`), a reação à taxa split vs. mensalidade pura e os canais onde esse público realmente compra.
3. `/founder-pricing` — definir escada de preços e sensibilidade real por faixa de fotógrafo.
4. `/founder-cfo` — fechar o unit economics completo em BRL (R2 em cenário realista com WebP vs. originais + câmbio + VPS + gateways + garantia condicional) e validar se a oferta suporta dobrar o ticket no futuro após comprovar ROI.
