# PRD — Documento de Requisitos de Produto (SaaS de Gestão e Galerias para Fotógrafos)

## 1. Visão Geral do Produto
Plataforma SaaS multi-tenant (Studio Management System + Galeria de Prova e Venda de Fotos Extras) voltada para fotógrafos independentes e estúdios fotográficos no Brasil. O sistema centraliza todo o fluxo comercial, contratual, financeiro, comunicação via WhatsApp/E-mail e entrega de galerias em uma única jornada automatizada.

## 2. Perfis de Usuário (Personas e Permissões)

| Perfil | Escopo de Acesso | Autenticação |
| :--- | :--- | :--- |
| **Super Admin (Dono do SaaS)** | Gestão de planos de assinatura, monitoramento de consumo de armazenamento (R2), taxas de split da plataforma e métricas globais (MRR, Churn, Volume Transacionado). | Login com E-mail/Senha + 2FA |
| **Fotógrafo / Estúdio (Tenant)** | Dashboard financeiro e comercial, CRM de clientes, criação de orçamentos, templates de contrato, upload de álbuns, configuração de preços de fotos extras, conexão de WhatsApp (Evolution API) e saque de saldo (Asaas). | Login com E-mail/Senha ou Google OAuth |
| **Cliente Final (Contratante)** | Acesso via link único (Magic Link / Token) e opcionalmente protegido por PIN/CPF para visualizar proposta, assinar contrato digitalmente, pagar entrada/parcelas, selecionar fotos na galeria e comprar fotos extras. | Link Público Assinado + Validação de CPF/PIN |

## 3. Módulos e Regras de Negócio Detalhadas

### 3.1. Módulo de Orçamentos Interativos e Pacotes
* **Catálogo de Pacotes e Adicionais:** O fotógrafo cadastra pacotes base (ex.: "Ensaio Gestante Ouro") contendo preço base, quantidade de fotos inclusas (ex.: 20 fotos), tempo de cobertura e entregáveis físicos/digitais, além de itens opcionais avulsos (ex.: maquiagem, álbum impresso, vídeo making-of).
* **Proposta Interativa:** Ao criar um orçamento para um lead, o sistema gera uma URL pública (`/p/[slug-proposta]`).
* **Escolha pelo Cliente:** Na página da proposta, o cliente seleciona o pacote desejado, marca itens opcionais (o valor total recalcula em tempo real no frontend) e escolhe a condição de pagamento dentre as permitidas pelo fotógrafo naquele orçamento.

### 3.2. Regra de Pagamento Flexível no Orçamento/Contrato
O fotógrafo define, por orçamento ou como padrão do estúdio, como deseja receber pelo serviço contratado:

| Modalidade Configurada pelo Fotógrafo | Comportamento no Checkout do Cliente | Regra de Reserva de Data e Liberação |
| :--- | :--- | :--- |
| **Opção 1: 100% do Valor no Fechamento** | O cliente paga o valor integral no ato da assinatura (via Pix à vista com desconto opcional ou Cartão de Crédito em até 12x). | O contrato muda para `ACTIVE` e a agenda é bloqueada assim que o pagamento único é confirmado. |
| **Opção 2: Entrada Fixa (R$) + Restante** | O fotógrafo estipula um valor fixo de sinal (ex.: R$ 300,00 agora) e define como o saldo restante será cobrado (ex.: 1x antes do ensaio ou parcelado via Pix/Boleto/Cartão). | O contrato muda para `ACTIVE` assim que a **Entrada (Sinal)** é paga. As cobranças do saldo restante ficam agendadas com vencimento automático. |
| **Opção 3: Entrada Percentual (%) + Restante** | O fotógrafo estipula uma porcentagem de entrada (ex.: 30% no ato da assinatura e 70% até X dias antes do evento). | O sistema calcula automaticamente os 30%, gera a cobrança imediata para ativar o contrato e agenda a cobrança dos 70% restantes. |

### 3.3. Módulo de Contratos e Assinatura Eletrônica
* **Templates Dinâmicos:** O fotógrafo cria modelos de contrato com variáveis dinâmicas: `{{cliente_nome}}`, `{{cliente_cpf}}`, `{{cliente_endereco}}`, `{{pacote_nome}}`, `{{qtd_fotos_inclusas}}`, `{{valor_foto_extra}}`, `{{valor_total}}`, `{{forma_pagamento}}`, `{{data_evento}}`.
* **Transição Automática Orçamento -> Contrato:** Quando o cliente clica em "Aprovar Proposta", ele preenche seus dados cadastrais na mesma tela e já visualiza o contrato preenchido.
* **Validade Jurídica (Trilha de Auditoria):** Ao clicar em "Li e Assino Digitalmente", o backend grava o hash SHA-256 do texto exato do contrato, o endereço IP do cliente, o User-Agent do navegador, a data/hora exata em UTC e gera um PDF imutável com página de certificado de assinatura.

### 3.4. Módulo de Galeria de Fotos (Modos A e B) e Venda de Fotos Extras
Ao criar um álbum/galeria para um cliente, o fotógrafo escolhe obrigatoriamente o **Modo de Operação da Galeria**:

#### Modo A: Seleção primeiro, Tratamento depois (`PROOFING_FIRST`)
1. O fotógrafo faz upload das fotos de prova (baixa resolução gerada pelo sistema + marca d'água automática).
2. O cliente acessa a galeria, visualiza as fotos com marca d'água e seleciona suas favoritas.
3. O sistema exibe uma barra fixa no rodapé: `Selecionadas: X de Y inclusas no pacote`.
4. Se `X <= Y`: O cliente clica em "Finalizar Seleção". O status do álbum muda para `SELECTION_COMPLETED` e o fotógrafo recebe notificação no WhatsApp/painel com a lista de códigos de arquivo (ex.: `IMG_0452, IMG_0489`) para editar no Lightroom/Photoshop.
5. Se `X > Y` (Fotos Extras): O sistema calcula o valor adicional conforme a regra do álbum (preço unitário fixo ou tabela progressiva por quantidade) e abre o modal de pagamento (Pix QR Code instantâneo ou Cartão).
6. Após o pagamento das extras (`EXTRA_PHOTOS_PAID`), o fotógrafo é notificado, edita apenas as fotos escolhidas (pacote + extras pagas), faz o upload das versões finais na aba "Fotos Finais Tratadas" e o sistema libera o download em alta resolução para o cliente (enviando aviso automático no WhatsApp).

#### Modo B: Fotos Prontas para Download Imediato (`READY_TO_DOWNLOAD`)
1. O fotógrafo faz upload das fotos já editadas em alta resolução.
2. O servidor armazena o arquivo original em bucket privado e exibe na galeria apenas a versão reduzida com marca d'água.
3. O cliente seleciona as fotos desejadas (`X de Y inclusas`).
4. Se `X <= Y` e o contrato principal já estiver 100% quitado: O sistema libera na mesma hora o botão de download em alta resolução (sem marca d'água) apenas das `X` fotos escolhidas.
5. Se `X > Y` (Fotos Extras): O cliente paga o excedente na tela. Assim que o Webhook do gateway confirma o pagamento (em segundos no caso de Pix), o sistema libera automaticamente o download em alta resolução das fotos do pacote + fotos extras adquiridas, sem exigir ação manual do fotógrafo.

#### Precificação de Fotos Extras (Configurável por Álbum)
* **Valor Unitário Padrão:** Ex.: R$ 25,00 por foto adicional.
* **Faixas de Desconto Progressivo (Opcional):** O fotógrafo pode adicionar faixas de incentivo (ex.: de 1 a 5 extras = R$ 25/un; de 6 a 15 extras = R$ 20/un; acima de 16 extras = R$ 15/un). O barra de seleção mostra avisos de gamificação: *"Faltam 2 fotos para o preço por foto cair de R$ 25 para R$ 20!"*.
* **Bloqueio de Inadimplência Contratual:** O fotógrafo pode marcar a opção `"Exigir quitação total do contrato antes de liberar download final"`, impedindo que o cliente baixe as fotos em alta caso ainda tenha parcelas do ensaio em aberto.

### 3.5. Módulo Financeiro e Carteira Digital (Split e Saque)
* **Painel Financeiro (ERP):** Exibe 4 indicadores principais:
  1. **Saldo Disponível para Saque** (valores já compensados na subconta Asaas do fotógrafo).
  2. **Saldo a Receber** (parcelas de cartão a compensar ou boletos/Pix agendados).
  3. **Receita com Fotos Extras no Mês** (total faturado apenas com upsell de galerias).
  4. **Inadimplência** (parcelas vencidas e não pagas).
* **Saque (Payout):** O fotógrafo clica em "Solicitar Saque", informa o valor e o sistema transfere via Pix para a conta bancária cadastrada no onboarding dele.
* **Despesas por Evento:** Registro opcional de custos atrelados a um contrato (ex.: pagamento de segundo fotógrafo, maquiador, frete de álbum) para cálculo do lucro líquido real por trabalho.

### 3.6. Módulo de Automação de Mensagens (Evolution API + E-mail)
* **Conexão WhatsApp:** No painel, o fotógrafo lê um QR Code gerado pela Evolution API para conectar o número do seu estúdio.
* **Eventos Disparadores Automáticos (com Templates Editáveis):**
  * `PROPOSAL_SENT`: Envia link do orçamento com saudação personalizada.
  * `PROPOSAL_EXPIRING`: Lembrete automático 48h antes do orçamento vencer.
  * `CONTRACT_SIGNED_PENDING_ENTRY`: Link do Pix/Cartão da entrada caso o cliente tenha assinado mas fechado a aba antes de pagar.
  * `EVENT_REMINDER`: Disparado `N` dias antes da data do ensaio/evento confirmando horário e local.
  * `GALLERY_PUBLISHED`: Envia link da galeria e senha/PIN quando as fotos estão prontas para seleção.
  * `SELECTION_DEADLINE_WARNING`: Avisa quando faltam 2 dias para expirar o prazo de seleção das fotos.
  * `FINAL_PHOTOS_READY`: Avisa que o download em alta resolução está liberado.
  * `INSTALLMENT_DUE_REMINDER`: Lembrete de parcela do contrato vencendo no dia seguinte (com código Pix Copia e Cola incluso na mensagem).
