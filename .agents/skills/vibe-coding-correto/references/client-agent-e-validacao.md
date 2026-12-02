# Referência — Validação com Client Agent, Simulador e Feedback Rápido

Baseado nos blocos `14:26–16:58` do vídeo.

## 1. Problema dos Testes Apenas no Mesmo Repositório

- Escrever testes instrumentados (Playwright, Selenium, BDD) dentro do mesmo projeto e rodá-los pelo mesmo agente que codou cria viés de validação ("colocar um dev para ser QA do próprio projeto").

## 2. Arquitetura do Client Agent (Validação Independente)

1. **Isolamento:** crie um agente separado do repositório/sessão construtora, rodando em um **ambiente sandbox apartado**.
2. **Papel:** o *Client Agent* deve simular um **usuário real** interagindo com os **builds efetivamente distribuídos** (não lendo a implementação interna para adivinhar caminhos felizes).
3. **Loop de correção:**
   ```text
   [Linha de Chegada / Build Distribuído]
        │                          ▲
        ▼                          │
   [Client Agent (Sandbox)] ──> [Relato de Bugs / Correção na Sessão]
   ```
   `[LACUNA NO VÍDEO: o vídeo não exibe código, prompts literais nem ferramentas específicas usadas para provisionar o sandbox do Client Agent.]`

## 3. Evidências via Simulador e Iteração Assíncrona (Celular)

- Configure o agente construtor para executar o aplicativo no **simulador local** e anexar **vídeos e screenshots** diretamente na conversa após cada mudança relevante.
- Utilize o aplicativo móvel do seu agente (ex.: ChatGPT no celular) para revisar screenshots/vídeos enviados pelo simulador do computador remoto e aprovar ou solicitar correções mesmo longe da mesa.

## 4. Pipeline de Distribuição para Feedback de Uso (Princípio 2)

Defina desde o início do projeto o canal de entrega contínua conforme a plataforma:
- **iOS:** TestFlight (com automação de assets/submissão via agente após login no App Store Connect).
- **Android:** App Center ou serviço equivalente de distribuição de builds.
- **Web / API:** ambiente de staging / dogfooding em VPS, Vercel ou servidor próprio com acesso direto.

**Regra de ouro:** devolva o feedback de uso real **para a mesma sessão** em que a feature está sendo construída, mantendo o deploy iterativo junto com o modelo.
