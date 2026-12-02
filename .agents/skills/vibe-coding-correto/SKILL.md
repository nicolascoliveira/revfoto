---
name: vibe-coding-correto
description: Orquestra o desenvolvimento de aplicativos e softwares com agentes de IA usando o método de engenharia do vídeo "como vibe codar corretamente" (Lucas Montano). Ative esta skill sempre que o usuário pedir para construir, evoluir, refatorar ou publicar um app/produto usando agentes ("vibe coding" estruturado), quiser evitar UI com cara genérica de IA iterando antes via MCP de design (Paper/Figma), precisar definir metas de entrega fora do código (TestFlight/staging), estruturar validação independente via Client Agent em sandbox, exigir pré-revisão de contexto antes de editar código, ou aplicar modularização estrita (mod:api / mod:impl) com versionamento rastreável.
---

# Vibe Coding Correto — Engenharia Orientada por Agentes

## Objetivo e Escopo

Esta skill transforma o desenvolvimento assistido por IA em um processo determinístico de engenharia de software e produto, substituindo prompts soltos por **loops verificáveis, design validado antes do código, isolamento de validação, fronteiras arquiteturais rígidas e versionamento rastreável**.

**Quando usar:**
- Criação de aplicativos nativos (iOS/Android), web ou SaaS completos com agentes de IA.
- Evolução de funcionalidades em produtos existentes (inclusive portando apps web para nativo).
- Migração de infraestrutura via agentes ("Vibe Deploying", ex.: Replit → VPS/Vercel).

**Quando NÃO usar:**
- Scripts descartáveis de arquivo único, consultas rápidas de documentação ou correções triviais de 1 linha onde não há arquitetura modular, UI iterativa nem pipeline de distribuição.

---

## Pré-requisitos e Ambiente

Confirme o que está disponível antes de iniciar:
1. **Agente / Harness com suporte a loops e sessões paralelas** (ex.: Codex/OpenAI ou Claude/Anthropic), calibrando o nível de `effort` conforme o tamanho de cada tarefa (evite gastar esforço máximo em tarefas simples).
2. **Ferramenta de Design conectada via MCP** (preferencialmente Paper Desktop, Figma ou alternativa open source compatível com MCP). `[LACUNA NO VÍDEO: o comando exato de registro do servidor MCP no harness não é exibido no vídeo; configure conforme o conector oficial da ferramenta escolhida.]`
3. **Alvo de distribuição real fora do código:**
   - iOS: conta autenticada no App Store Connect + TestFlight.
   - Android: plataforma de distribuição de builds (ex.: App Center ou equivalente).
   - Web / Backend: ambiente de staging/dogfooding em VPS, Vercel ou servidor acessível.
4. **Simulador local + captura de mídia (vídeos e screenshots)** quando houver interface gráfica.
5. **Repositório Git** com branch `main` protegida/atualizada, suporte a tags e pipeline de CI/CD em Pull Requests (`PR`).
6. **Computer Use (opcional para burocracia de lojas/deploy):** iniciar **sempre** com aprovação humana ação a ação; nunca liberar execução autônoma irrestrita antes de validar o fluxo completo.

---

## Fluxo Passo a Passo (Execução)

Execute as fases nesta ordem. **Não pule para escrita de código antes de validar escopo e design.**

### Passo 1 — Definir Escopo de Produto e Linha de Chegada Fora do Código
1. Verifique se já existe um produto/MVP de referência (ex.: versão web funcionando):
   - **Se SIM:** use o produto existente como referência funcional de escopo mínimo (MVP). Caso haja integração com backend externo (ex.: Replit), isole a tarefa de integração em uma **sessão/thread separada** (via MCP do serviço externo, se disponível).
   - **Se NÃO:** documente explicitamente os **requisitos funcionais e não funcionais** antes de escrever código.
2. Defina uma **linha de chegada verificável fora do código** (ex.: *"Coloca na Loja e distribui pro meu TestFlight"*, ou *"Publica build funcional no ambiente de staging/dogfooding"*).
3. Configure o loop do agente orientado a objetivo (`Loop -> Goal`) e, se envolver burocracia externa via `Computer Use`, mantenha **regras de liberação com confirmação manual por ação** até o fluxo ser validado.

- **Critério de conclusão:** Escopo MVP (ou lista de requisitos funcionais/não funcionais) aprovado + linha de chegada fora do código definida + política de liberação de Computer Use estabelecida.

---

### Passo 2 — Iterar no Design via MCP Antes de Tocar no Código
Consulte `references/paper-design-mcp-workflow.md` para a estrutura completa de páginas, documentação "fonte da verdade" e histórico.

1. Conecte a ferramenta de design (Paper / Figma) via MCP ao agente.
2. **Não prototipe UI escrevendo código do app** (economize tokens, tempo de build e janela de contexto; evite conflitos entre sessões paralelas de código).
3. Peça ao agente **3 direções visuais distintas** (ex.: *catálogo*, *imersivo*, *clássico*) respeitando o design system do projeto.
4. Escolha/ajuste a direção e, para toda alteração em telas existentes, exija um quadro comparativo **Antes e Depois** (em rolagem completa / `full scroll`) preservando versões antigas em uma área de **`Histórico`**.
5. Mantenha consistência de padrões nativos/modais (ex.: bottom sheets padronizados para ajustes) e mantenha uma página inicial de guia (`00 · Comece aqui`) registrando qual versão/build/commit do app é a **fonte da verdade** (lembrando que não há sincronização automática entre app e canvas).
6. Se você não souber o nome exato de um componente na stack alvo, use o termo técnico da stack que você domina (ex.: pedir um `bottom sheet` do Android para um app iOS) — o agente traduzirá o conceito.

- **Critério de conclusão:** Telas, fluxos e modais da feature aprovados visualmente no canvas MCP com comparativo Antes/Depois registrado; só então libere a implementação em código.

---

### Passo 3 — Estabelecer Arquitetura Modular (`mod:api` / `mod:impl`) e Enforcement em PR
Consulte `references/modularizacao-e-enforcement.md` para as regras completas de dependência e governança.

1. Estruture o projeto separando responsabilidades em módulos de **abstração (`mod:api`)** e **implementação (`mod:impl`)**.
2. Aplique as regras de dependência:
   - `mod:impl` importa `mod:api` (implementa ou consome contratos).
   - `mod:impl` **NUNCA** importa outro `mod:impl`.
   - `mod:api` **NUNCA** importa outro `mod:api` (integrar dois módulos é responsabilidade da implementação, não da abstração).
3. Crie um arquivo declarativo de exceções (`.toml`, `.json` ou `.xml`) verificado automaticamente no pipeline de **Pull Request (`PR`)** para bloquear qualquer importação fora da regra (permitindo apenas exceções raras e explicitamente registradas). `[LACUNA NO VÍDEO: o schema exato do arquivo de exceções e o script de CI não são mostrados no vídeo; adapte ao ecossistema/build tool do projeto.]`

- **Critério de conclusão:** Estrutura `mod:api` / `mod:impl` estabelecida sem dependências cíclicas + checagem automatizada de fronteiras configurada no PR.

---

### Passo 4 — Pré-Revisão de Contexto Antes de Editar Código (Architecture Review)
Antes de implementar qualquer nova tela, alteração arquitetural ou nova estrutura de dados:

1. Exija que o agente **não edite arquivos ainda**, mas entregue primeiro o diagnóstico de contexto usando este prompt-base:
   > *"Me mostra como é hoje, todos os arquivos em que essa estrutura é utilizada, e como ficaria."*
2. Revise o mapa de arquivos impactados (Antes vs. Depois) garantindo que o agente vai modificar **apenas onde é estritamente necessário**.
3. Somente após aprovar esse pré-code review, autorize a execução.
4. Ao trabalhar em paralelo com múltiplas sessões de código (o método suporta várias sessões simultâneas no mesmo harness), garanta que cada sessão receba apenas escopos já aprovados no design e no pré-review para minimizar conflitos.

- **Critério de conclusão:** Mapa de arquivos atuais + proposta de alteração aprovados pelo usuário antes das edições em código.

---

### Passo 5 — Executar Build, Distribuição Iterativa e Validação com Client Agent
Consulte `references/client-agent-e-validacao.md` para o protocolo detalhado do *Client Agent* e acompanhamento assíncrono.

1. Gere o build e distribua imediatamente pelo pipeline contínuo configurado no Passo 1 (TestFlight / App Center / staging-dogfooding).
2. Execute o app no **simulador** e exija do agente **vídeos e screenshots** reais do comportamento construído para inspeção visual (inclusive via app móvel do agente para manter velocidade assíncrona fora da mesa).
3. Em vez de depender apenas de testes instrumentados no mesmo repositório (onde o próprio agente valida o que codou), instancie um **Client Agent** em **ambiente separado / sandbox** simulando um usuário real nos builds distribuídos. `[LACUNA NO VÍDEO: a implementação/script do sandbox do Client Agent não é exibida no vídeo; isole em processo/ambiente sem acesso ao código-fonte do construtor.]`
4. Feche o loop: todo bug encontrado pelo *Client Agent* ou no **feedback de uso real** deve retornar imediatamente **para a mesma sessão de desenvolvimento**, gerando nova correção e novo build distribuído.

- **Critério de conclusão:** Build distribuído no ambiente-alvo + vídeos/screenshots validados + rodada de uso do *Client Agent* isolado sem bugs bloqueantes.

---

### Passo 6 — Versionamento Disciplinado (`main`, Tags e `git blame`)
1. Verifique constantemente se a branch **`main`** está limpa e atualizada com o estado validado (`work to build`).
2. Crie **tags de versão** (ex.: patch/semver conforme padrão do projeto) para cada build/marco relevante distribuído.
3. Em caso de regressão ou bug posterior, instrua o agente a comparar tags/versões e executar **`git blame`** para isolar rapidamente os commits causadores.

- **Critério de conclusão:** `main` atualizada, build tagueado no Git e histórico rastreável para `git blame`.

---

## Regras de Decisão e Ramificações

| Situação | Decisão / Ação |
|---|---|
| **Projeto novo (sem produto anterior)** | Escreva requisitos funcionais e não funcionais primeiro → Design MCP (3 direções) → Linha de chegada fora do código. |
| **Porte de produto existente (ex.: Web → iOS nativo)** | Use o produto existente como spec de MVP; isole a integração com backend legado/Replit em **thread separada via MCP**. |
| **Tarefa pequena vs. complexa** | Ajuste o nível de `effort` do modelo proporcionalmente à tarefa; não fixe sempre no esforço máximo sem necessidade. |
| **UI precisa mudar ou está com "cara de IA"** | Volte ao canvas MCP (Paper/Figma), gere 3 direções visuais e comparativo Antes/Depois antes de reescrever código. |
| **Você não conhece a terminologia da stack alvo** | Use o vocabulário técnico de uma stack que domina (ex.: `bottom sheet` do Android no iOS); o agente faz a tradução. |
| **Exceção arquitetural entre módulos** | Bloqueie por padrão no PR; só permita mediante declaração explícita no arquivo de exceções (`.toml`/`.json`/`.xml`). |
| **Uso de Computer Use em contas sensíveis** | Comece **sempre** com aprovação humana por ação; só crie regras de liberação automática após validar o fluxo (por conta e risco). |
| **Plataforma de distribuição** | iOS → TestFlight; Android → App Center ou distribuidor de builds terceiro; Web/API → staging/dogfooding em VPS/Vercel. |

---

## Armadilhas, Erros Comuns e Soluções

| Armadilha / Erro | Causa Raiz | Solução Exata do Método |
|---|---|---|
| **Prototipar UI direto no código** | Consome excesso de tokens, exige builds constantes, incha o contexto e gera conflitos entre sessões paralelas. | Iterar telas e componentes via **MCP de Design** (Paper/Figma) e só enviar ao agente de código após aprovação visual. |
| **App com "cara de vibe codado"** | Aceitar o primeiro layout gerado sem direção de arte ou comparação. | Pedir **3 direções visuais** distintas, refinar e exigir comparativo **Antes e Depois** com design system consistente. |
| **Viés de auto-validação ("dev sendo QA de si mesmo")** | Concentrar testes (Playwright, Selenium, BDD) apenas no mesmo projeto/agente que escreveu o código. | Criar um **Client Agent** em **sandbox separado** que usa os builds distribuídos como cliente real em loop. |
| **Agente altera arquivos indevidos / quebra partes não relacionadas** | Pedir implementação direta sem mapear impacto antes. | Exigir **pré-code review** (*"como é hoje, todos os arquivos usados e como ficaria"*) antes de autorizar edições. |
| **Código vira espaguete em stack desconhecida** | Tentar ensinar SOLID/Design Patterns apenas via prompts textuais sem barreira estrutural. | Impor **`mod:api` / `mod:impl`** + validação automática em **PR** com lista explícita de exceções (`.toml`/`.json`/`.xml`). |
| **Feedback lento / ciclo travado no computador** | Só testar no final do projeto ou só quando sentado na frente do PC. | Configurar pipeline de distribuição desde o Dia 1 + receber **vídeos/screenshots do simulador** e iterar pelo celular. |
| **Bugs difíceis de rastrear entre builds** | `main` desatualizada e ausência de tags por versão entregue. | Manter `main` atualizada, **taguear cada versão/patch** e usar **`git blame`** entre tags. |
| **Risco de segurança no Computer Use** | Liberar controle autônomo do computador sem supervisão inicial. | Exigir confirmação ação a ação no início; customizar regras de liberação somente após validar o fluxo. |
| **Canvas de design dessincronizado do app** | Assumir sincronização automática entre ferramenta de design e código. | Documentar explicitamente na página inicial do design que **o app é a fonte da verdade**, com versão, build e hash do commit. |

---

## Comandos, Prompts e Snippets Fiéis

### 1. Meta de linha de chegada fora do código (Dia 1)
```text
Coloca na Loja e distribui pro meu TestFlight.
```
*(Adapte o alvo final para App Center ou ambiente de staging/dogfooding conforme a plataforma.)*

### 2. Prompt de exploração de design (via MCP Paper/Figma)
```text
Crie 3 direções visuais distintas para esta tela (ex.: catálogo, imersivo, clássico) seguindo o design system do projeto.
Após eu escolher a direção, gere um quadro comparativo "Antes e Depois" em rolagem completa (full scroll) preservando a tela anterior na área de Histórico.
```

### 3. Prompt obrigatório de pré-revisão de contexto (Princípio 3)
```text
Antes de alterar qualquer código, me mostra como é hoje, todos os arquivos em que essa estrutura é utilizada e como ficaria após a mudança.
```

### 4. Prompt de governança de arquitetura modular (Princípio 4)
```text
Separe cada domínio em mod:api (abstração/contratos) e mod:impl (implementação).
Regras obrigatórias:
- mod:impl importa mod:api;
- mod:impl NÃO importa mod:impl;
- mod:api NÃO importa mod:api (integrar dois módulos é responsabilidade de impl);
- Qualquer exceção rara precisa estar declarada no arquivo de exceções (.toml/.json/.xml) validado no PR.
```

### 5. Comandos Git do Princípio 5 (Versionamento e Rastreio)
```bash
# 1. Confirmar main atualizada antes/depois do build
git status
git pull origin main

# 2. Taguear versão/patch correspondente ao build distribuído
git tag -a vX.Y.Z -m "Build distribuído para validação"
git push origin vX.Y.Z

# 3. Rastrear commits causadores de regressão entre tags/versões
git blame <caminho-do-arquivo>
```
*(Nota: no vídeo, o autor cita verbalmente verificar se `main` está atualizada, taguear patch/versões e usar `git blame`; os comandos exatos acima refletem diretamente essas operações padrão do Git.)*

---

## Verificação Final

Antes de considerar a entrega concluída, confirme todos os itens:
- [ ] **Design aprovado antes do código:** todas as telas/modais passaram pelo canvas MCP com 3 direções iniciais e comparativo Antes/Depois, e a página-guia registra versão/build/commit do app como fonte da verdade.
- [ ] **Linha de chegada atingida fora do código:** existe um build real distribuído no ambiente-alvo (TestFlight / distribuidor Android / staging) — não apenas código compilando localmente.
- [ ] **Pré-revisão cumprida:** nenhuma alteração estrutural foi aplicada sem mapear previamente "como é hoje, arquivos impactados e como ficaria".
- [ ] **Modularização intacta:** fronteiras `mod:api` e `mod:impl` respeitadas, zero dependências cíclicas e checagem de PR verde (exceções apenas no arquivo declarativo `.toml`/`.json`/`.xml`).
- [ ] **Evidências visuais e Client Agent aprovados:** vídeos/screenshots do simulador revisados e validação independente em sandbox concluída sem regressões críticas.
- [ ] **Rastreabilidade no Git:** branch `main` atualizada e tag correspondente ao build criada para permitir `git blame` e comparação entre versões.
