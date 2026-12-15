# AGENTS.md — padrões do Veridit para agentes de código

Este arquivo vale para qualquer agente de código que trabalhe neste repositório (e serve de referência para quem revisa o trabalho deles). Em caso de conflito, a instrução explícita de quem pediu a tarefa vence.

## Projeto

- Veridit: registro de provas digitais na web (Engenharia de Software I, UFBA).
- Node.js 20 + TypeScript em todos os módulos (ADR 9).
- Backend: Express, arquitetura hexagonal por módulo em `backend/src/modules/<identity|credits|records|reports>/{domain,usecases,infra}`. Montagem por injeção de dependência em `backend/src/app.ts`.
- Banco: PostgreSQL 15, esquemas `identidade`, `creditos` e `registros` (ADR 4). Cada módulo só lê e escreve no próprio esquema; entre módulos, adaptadores. Migrações em `backend/migrations/` (`node-pg-migrate`).
- Frontend: React 18 + Vite + TypeScript em `frontend/`.

## Comandos

- Backend, unitários: `cd backend && npm test`.
- Backend, integração PostgreSQL: `TEST_POSTGRES_DB=veridit_teste npm test`.
- Backend, ponta a ponta do escritório: `TEST_POSTGRES_DB=veridit_teste npm run test:e2e`.
- Frontend: `cd frontend && npm test` e `npm run build`.
- Para instalar dependências do backend sem baixar o Chrome de novo: `PUPPETEER_SKIP_DOWNLOAD=true npm ci`.

## Arquitetura: SOLID é contrato

A tabela SOLID do `README.md` e as decisões D97 e D98 são o padrão. Em toda mudança:

- **S:** um caso de uso por operação; controllers só traduzem HTTP, sem acessar repositório ou storage.
- **O:** comportamento novo entra por extensão (nova estratégia, registry, caso de uso irmão), sem editar o caso de uso que já existe. Modelos: `ICaptureStrategy` + `CaptureStrategyRegistry`; `IngestUploadedVideoUseCase` ao lado do `CaptureEvidenceUseCase`.
- **L:** implementações trocáveis atrás da interface, sem checar tipo concreto; dublês em memória nos testes.
- **I:** interfaces pequenas, por cliente. Não reaproveitar uma interface cuja assinatura não serve.
- **D:** casos de uso dependem só de interfaces em `domain/`. Puppeteer, `pg`, Express, clientes HTTP e afins ficam em `infra/`.
- Nomes: `I<Coisa>` no domínio, `<Tecnologia><Coisa>` na infra. Toda classe nova diz, num comentário curto, qual princípio atende.

## Decisões de implementação

- Toda escolha não óbvia vira uma decisão numerada em `Docs/decisoes_de_implementacao.md`, acrescentada **ao final** do arquivo, no formato das últimas (título `## Dnnn — ...`, **Status**, **Contexto**, **Decisão**, alternativas rejeitadas quando houver, **Consequência**).
- Antes de criar, conferir o último número: `grep -n '^## D' Docs/decisoes_de_implementacao.md | tail -1`. O arquivo é grande: leia só as decisões recentes e as citadas pela tarefa.
- Se a revisão mostrar que uma decisão estava errada, corrija o texto dela no lugar e diga o que mudou; abra decisão nova para o que for novo.
- O que fica pendente ou fora do escopo vai listado na própria decisão.

## Documentos que o agente não altera

- **ADRs:** `Docs/ADRs Atualizadas.md`, `Docs/Referência_Arquitetura_Veredit.pdf` e `Docs/novos_requisitos.md`. Mudança de ADR é decidida pela equipe em sala; impacto arquitetural vira decisão nova no log, com a proposta de texto para levar à equipe.
- `Docs/veridit-req.pdf` (documento de requisitos).
- `Docs/REQUISITOS_IMPLEMENTADOS.md`, `README.md` e os planos em `Docs/sprints/` só quando a tarefa pedir explicitamente.

## Commits e PRs

- Mensagens em português, no padrão do repositório: `tipo(escopo): descrição` (`feat`, `fix`, `test`, `docs`, `refactor`), sem acentos na mensagem, como no `git log`.
- Commits pequenos, um por etapa lógica, com os testes passando em cada um.
- **Sem marca d'água nem atribuição de IA**, em nenhum lugar: nada de `Co-Authored-By`, "Generated with ...", emojis de robô, links de sessão ou menção a ferramentas de IA em commits, descrições de PR, comentários de código ou documentos. Antes de entregar, conferir:
  `git log --format=%B origin/master..HEAD | grep -iE 'co-authored|generated with|claude|anthropic|openai|copilot|codex' || echo clean`
- Não fazer `push`, `merge`, `rebase`, `reset`, nem criar ou trocar de branch, sem pedido explícito. Trabalhar na branch que já está ativa.
- PR: descrição em português com o que muda, o que não muda, como foi testado (com as contagens) e as decisões criadas.

## Segurança e dados

- Não ler nem copiar `.env`; nenhum segredo em código, testes ou logs.
- Nada de dados pessoais (CPF, senha, endereço, o que o usuário digita) em logs.
- Erros internos chegam ao cliente com mensagem genérica; o detalhe vai para o log (padrão C-03).

## Testes

- Rodar as suítes afetadas antes de cada commit. A contagem de testes não pode cair em relação à linha de base da branch.
- Backend: seguir o padrão de `backend/tests/<módulo>/` (dublês em `fakes.ts`; integração PostgreSQL pulada sem `TEST_POSTGRES_DB`).
- Frontend: sem jsdom (D104). A lógica fica em funções e classes testáveis no Node; componentes puramente visuais ficam no build e no teste manual.
- Integrações externas têm teste real opcional, pulado quando a credencial de teste não está no ambiente.

## Regras de domínio que não se quebram

- Integridade da evidência: hash SHA-256 e `manifest.json` (ADR 7).
- Créditos: lançamentos imutáveis, saldo mantido pelo banco, captura que falha não consome crédito (ADR 3, D64, D88).
- A captura `SCREENSHOT` e a `VideoCaptureStrategy` (fallback oculto, D98) não mudam sem pedido explícito.
- Registros pertencem à organização ativa e só são vistos por quem capturou e por quem recebeu o compartilhamento (D79, D80).

## Ao terminar uma tarefa

Entregar um relatório com: commits (hash curto e mensagem), arquivos tocados, testes antes e depois, resultado do build, decisões criadas, desvios do pedido, pendências e qualquer processo ou servidor deixado rodando.
