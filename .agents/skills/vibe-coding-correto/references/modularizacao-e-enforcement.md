# Referência — Modularização (`mod:api` / `mod:impl`), Enforcement em PR e Versionamento

Baseado nos blocos `17:40–20:29` do vídeo.

## 1. Princípio de Modularização na Raiz

Divida cada domínio funcional do sistema em dois módulos distintos:
- **`mod:api`:** contém apenas abstrações, interfaces, contratos e modelos públicos necessários para expor o módulo.
- **`mod:impl`:** contém a implementação concreta e a cola de integração entre módulos.

### Regras de Dependência (Anti-Dependência Cíclica)

| Origem | Destino | Permitido? | Justificativa técnica |
|---|---|---|---|
| `mod:impl` | `mod:api` (próprio ou de outro módulo) | **Sim** | A implementação concretiza sua própria API e consome contratos de outros módulos. |
| `mod:impl` | `mod:impl` (outro módulo) | **Não** | Impede acoplamento concreto e dependências cíclicas. |
| `mod:api` | `mod:api` (outro módulo) | **Não (padrão)** | Integrar dois módulos é responsabilidade de implementação, não da camada de abstração. Exceções raras exigem aprovação explícita. |
| `mod:api` | `mod:impl` | **Não** | Inverte a abstração e quebra a modularidade. |

### Por que isso substitui longos prompts de Design Patterns / SOLID
Quando a separação `api` vs. `impl` é imposta na raiz do projeto, padrões como **injeção de dependência**, **decorators**, **delegates** e **factories** surgem naturalmente da estrutura de módulos. Isso permite ao desenvolvedor manter alta qualidade arquitetural mesmo em linguagens ou stacks com as quais nunca trabalhou.

## 2. Enforcement Automatizado no Pull Request (`PR`)

- Não confie apenas em instruções de prompt para manter os limites entre módulos.
- Adicione uma regra automática no pipeline de **CI/CD / Pull Request (`PR`)** que verifica o grafo de imports/dependências.
- Mantenha um arquivo declarativo de exceções em formato **`.toml`**, **`.json`** ou **`.xml`** listando explicitamente quais módulos têm permissão excepcional de importação. Qualquer importação fora das regras gerais e fora da lista de exceções deve falhar o PR.
- `[LACUNA NO VÍDEO: o vídeo apresenta os formatos (.toml, .json, .xml) e o mecanismo de bloqueio em PR, mas não mostra o conteúdo literal do arquivo nem o script de verificação no CI.]`

## 3. Versionamento Contínuo (`work to build` + `git blame`)

1. Verifique constantemente se a branch **`main`** está atualizada com o último build funcional.
2. Crie **tags de versão** (ex.: patch ou esquema semântico adotado pelo projeto) para cada marco/build distribuído.
3. Ao investigar bugs ou regressões, oriente o agente a comparar tags/versões e rodar **`git blame`** para localizar rapidamente os commits exatos envolvidos na falha.
