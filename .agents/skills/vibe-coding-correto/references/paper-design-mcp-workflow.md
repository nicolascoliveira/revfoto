# Referência — Fluxo de Design via MCP (Paper / Figma)

Baseado na inspeção integral das telas do projeto *Bíblia Ouvida — iOS* no **Paper Desktop** conectado via MCP ao agente (`05:10–09:05` e `20:30–20:44`).

## 1. Estrutura Obrigatória da Página Inicial (`00 · Comece aqui` / `Guia · app como fonte da verdade`)

Crie sempre uma página inicial de governança no arquivo de design contendo:

1. **Declaração de Fonte da Verdade:**
   - Ex.: *"O app iOS é a fonte da verdade."*
   - Data da última atualização.
   - **Referência exata de rastreabilidade:** `versão X.Y · build N · código <hash-git>`.
   - Aviso explícito: *"Retrato da versão implementada e entregue. Mudanças futuras no app precisam ser refletidas aqui; não há sincronização automática."*
2. **Índice de Navegação (`Como navegar`):**
   - Liste as páginas numeradas por fluxo de produto (ex.: `01 · Primeiros passos`, `02 · Hoje e Bíblia`, `03 · Ouvir e rezar`, `04 · Conta e preferências`, `05 · Apoio mensal`, `06 · Escuro e iPad`, `07 · Orações dos santos`).
   - Páginas adicionais de evolução podem ser numeradas por fluxo/revisão (ex.: `23 · iPad · Leitura e escuta`, `31 · Orações tradicionais`, `32 · Orações · fluxo e player`, `35 · Terço · Antes e depois`).
3. **Seção `Fidelidade e exemplos`:**
   - Declare o que é fiel vs. aproximação no canvas (ex.: telas altas mostram conteúdo rolável completo enquanto o app fixa barras; fontes substitutas no canvas como `Inter` e `Georgia` representando tipografia nativa; `Liquid Glass`, `SF Symbols` e controles nativos como aproximações — validar detalhes finos em capturas nativas e no app real).
   - Sinalize dados fictícios/de teste (ex.: favoritos, progresso, e-mail, preço de teste não consultado em produção).
   - Informe que versões anteriores são mantidas em áreas de **`Histórico`**.
4. **Seção `Fontes de implementação`:**
   - Mapeie os diretórios reais do código e auditoria de loja (no caso de referência: `ios/BibliaOuvida/Views · AppModel · Resources/SaintPrayers`, `ios/AppStore/audit · capturas dos builds 13, 14 e 17`, `Xcode · MARKETING_VERSION · CURRENT_PROJECT_VERSION`).

## 2. Protocolo de Iteração Visual no Canvas MCP

1. **Exploração divergente (3 direções):** para qualquer tela nova ou redesign, peça **3 direções visuais** contrastantes (ex.: *catálogo*, *imersivo*, *clássico*).
2. **Convergência com comparativo Antes e Depois:** ao alterar uma tela existente, monte lado a lado:
   - `Antes · <Nome da Tela>` (*existente no arquivo · rolagem completa*)
   - `01 · Depois · <Nome da Tela>` (*nova alteração · rolagem completa*)
3. **Preservação de histórico:** nunca apague a versão anterior sem mover para um bloco `Histórico · <fluxo>` (ex.: `Histórico · boas-vindas`, `Histórico · telas anteriores`).
4. **Consistência de modais e estados:** desenhe todos os estados e modais/bottom sheets em sequência numerada (ex.: `03 · Player · arte e escuta`, `04 · Player · ajustes da escuta`, `05 · Ajustes · escolher voz`, `06 · Ajustes · ambiente e volume`, `07 · Ler enquanto escuta`, `08 · Navegar sem interromper`, `09 · O mesmo player nas histórias`, `10 · Versões de narração`).
5. **Documentação de mídia e dados reais:** inclua uma nota `Arte de referência e conteúdo` no rodapé do canvas citando licenças/origens das imagens (ex.: Wikimedia Commons, Unsplash) e regras de vínculo com dados reais (*"As versões exibidas no app devem vir da disponibilidade real de cada áudio."*).

## 3. Por que Não Iterar UI Diretamente no Código

- Evita ciclos caros de compilação/build e redistribuição a cada ajuste estético.
- Reduz drasticamente o consumo de tokens e impede o inchaço precoce da janela de contexto.
- Evita conflitos em ambientes multi-sessão (ex.: até 8 sessões paralelas trabalhando no mesmo repositório que monitoram e detectam conflitos entre si): o agente de código só deve receber telas já validadas.
