# Planejamento — Sprint de Correções

> **Sistema:** Veridit · **Stack:** Node.js 20 + TypeScript (backend), React 18 + Vite (frontend), PostgreSQL 15
> **Duração sugerida:** 5 dias · **Início:** ___/___ · **Fim:** ___/___
> **Requisitos:** `Docs/veridit-req.pdf` (documento de requisitos, arquivo local).
> **Antecede:** `PLANEJAMENTO_SPRINT_EVOLUCAO.md`. Vários itens daqui (migrações, testes, manifesto) são pré-requisitos da evolução.
> **Status:** ✅ **Concluído.** Todas as correções estruturais (migrações, validações Zod, SSRF, manifesto, campos do Apêndice A, testes e refatoração SOLID) foram integradas à `master`.

## 1. Objetivo

Consolidar o que já foi entregue na sprint de 30% (REQ 01, 03, 08, 11 e 13, além da listagem do REQ 12) antes de crescer o sistema. O foco está em quatro frentes:

1. **Segurança:** falhas que expõem a rede interna ou deixam entrar dados inválidos.
2. **Valor de prova:** a evidência não pode ser marcada como "Garantida" quando a página não carregou.
3. **Base técnica:** migrações de banco, testes automatizados e Docker funcionando de ponta a ponta.
4. **Aderência aos requisitos:** os REQ 08, 12 e 13 não têm todos os campos do Apêndice A do documento de requisitos.
5. **Qualidade:** pontos de SOLID, documentação e limpeza.

## 2. Ponto de partida

Já corrigido nos PRs anteriores:
- só o dono acessa o registro (PR #1);
- nomes alinhados à tabela SOLID (PR #2);
- imagem e download da evidência, sessão expirada e horário UTC (PR #4);
- rotas (PR #5);
- layout responsivo e referência interna (PR #6).

As decisões estão em `Docs/decisoes_de_implementacao.md`.

Ao comparar o que foi entregue com o documento de requisitos, a principal lacuna é o **título do registro**, exigido pelo Apêndice A e inexistente no sistema. Também faltam a data/hora de início e fim, o número de imagens e vídeos e o usuário responsável (item C-15).

## 3. Backlog

**Prioridade:** P0 = bloqueia o valor do sistema ou é falha de segurança · P1 = necessário para a próxima sprint · P2 = qualidade.
**Estimativa:** P = até meio dia · M = cerca de 1 dia · G = 2 dias ou mais.

| ID | Item | Prioridade | Estimativa | Referência | Responsável |
|---|---|---|---|---|---|
| C-01 | Bloquear capturas de endereços internos (SSRF) | **P0** | M | C11, ADR 3 | |
| C-02 | Não marcar página de erro como prova garantida | **P0** | M | ADR 7, D10 | |
| C-03 | Validar as entradas da API com `zod` | **P0** | M | ADR 3 | |
| C-04 | Exigir `JWT_SECRET` fora do ambiente de desenvolvimento | **P0** | P | ADR 3, ADR 5 | |
| C-05 | Sistema de migrações do banco | P1 | M | ADR 4 | |
| C-06 | Docker de ponta a ponta (Node 20, Chrome, lockfiles) | P1 | P–M | ADR 1 | |
| C-07 | Captura mais robusta (rolagem, espera, idioma) | P1 | M | C11 | |
| C-08 | Testes automatizados (unidade + ponta a ponta) | P1 | G | ADR 3 | |
| C-09 | Manifesto de metadados da evidência | P1 | M | C12, ADR 7 | |
| C-15 | Campos do Apêndice A nos registros (título, início/fim, imagens, responsável) | P1 | M | REQ 08, 12, 13 | |
| C-10 | Ajustes de SOLID no módulo de registros | P2 | M | SOLID (S, O) | |
| C-11 | Saldo "12 créditos" fixo na interface | P2 | P | — | |
| C-12 | Atualizar o README | P2 | P | ADR 9 | |
| C-13 | Editar o título e a referência interna depois da captura | P2 | P–M | D09, C-15 | |
| C-14 | Organização do repositório | P2 | P | D13 | |

## 4. Detalhamento

### C-01 — Bloquear capturas de endereços internos (SSRF) · P0

- **Problema:** o motor de captura acessa qualquer URL que comece com `http`. Dá para pedir a captura de `http://localhost:8000`, do Postgres ou de outros serviços da rede interna, e o servidor fotografa o resultado. O C11 da arquitetura exige *"bloquear endereços privados e aceitar só http e https"*.
- **Correção:**
  - validar a URL com `new URL()` e aceitar só `http:` e `https:`;
  - resolver o DNS e recusar IPs de loopback, privados, link-local (incluindo `169.254.169.254`) e reservados, em IPv4 e IPv6;
  - interceptar as requisições do Puppeteer, incluindo **redirecionamentos**, e bloquear as que forem para endereços internos.
- **Aceite:** `http://localhost`, `http://127.0.0.1`, `http://10.0.0.1`, `http://169.254.169.254`, `file:///etc/passwd` e um redirecionamento externo → interno são recusados com uma mensagem clara. Sites públicos continuam funcionando.

### C-02 — Não marcar página de erro como prova garantida · P0

- **Problema:** uma página de bloqueio (por exemplo, `x-cache: Error from cloudfront` no Mercado Livre) foi salva como **Concluída**, com o selo "AUTENTICADO" e "Validade Probatória: Garantida". O hash prova que o arquivo não mudou, mas não que mostra o conteúdo certo.
- **Correção:**
  - guardar o **código HTTP** e a **URL final**, depois dos redirecionamentos;
  - respostas 4xx e 5xx viram `FAILED`, com o motivo;
  - a tela de detalhes só mostra "AUTENTICADO" e "Garantida" quando a captura concluiu com resposta 2xx **e** a integridade confere. Nos outros casos, mostra um aviso.
- **Aceite:** uma URL que responde 404 ou 403 termina como "Falhou", com o motivo visível. Uma URL 200 continua "Concluída".

### C-03 — Validar as entradas da API com `zod` · P0

- **Problema:** o cadastro sem `role` devolve o erro cru do Postgres (`null value in column "role"…`). As outras rotas também não validam o formato dos dados. O `zod` já está nas dependências, mas não é usado.
- **Correção:** criar esquemas `zod` para cadastro, login e criação de registro, validados no controller. O retorno é 400 com mensagens em português, sem expor erros do banco.
- **Aceite:** campos ausentes ou inválidos dão 400 com mensagem clara, e nenhuma resposta contém texto de erro do Postgres.

### C-04 — Exigir `JWT_SECRET` fora do ambiente de desenvolvimento · P0

- **Problema:** o `env.ts` e o `docker-compose.yml` têm um segredo padrão fixo. Quem conhece o código consegue gerar tokens válidos.
- **Correção:** fora de `NODE_ENV=development`, o backend **não sobe** sem `JWT_SECRET` definido. O compose passa a ler o segredo do `.env`.
- **Aceite:** subir em produção sem a variável gera um erro explícito na inicialização.

### C-05 — Sistema de migrações do banco · P1

- **Problema:** o `init.sql` só roda na primeira subida do banco. Qualquer tabela ou coluna nova não chega a quem já tem o banco criado. Isso **bloqueia a sprint de evolução**, que cria organizações, carteira e compartilhamentos.
- **Correção:**
  - adotar uma ferramenta de migrações para Node, por exemplo `node-pg-migrate`;
  - converter o `init.sql` atual na migração inicial;
  - criar um script `npm run migrate` e rodá-lo na subida do container.
- **Aceite:** num banco já existente e num banco vazio, `npm run migrate` deixa os dois no mesmo esquema, sem perder dados.

### C-06 — Docker de ponta a ponta · P1

- **Problema:**
  - as correções do `backend/Dockerfile` (Node 20 e instalação do Chrome) nunca foram commitadas;
  - o `backend/package-lock.json` não está no repositório;
  - o `frontend/Dockerfile` ainda usa Node 18.
- **Correção:** commitar essas mudanças, passar o frontend para Node 20 e validar `docker compose up --build` com o fluxo completo: cadastro, login, captura de `https://github.com`, detalhes e download.
- **Aceite:** um clone novo do repositório roda o fluxo completo só com Docker.

### C-07 — Captura mais robusta · P1

- **Problema:**
  - imagens carregadas sob demanda saem em branco;
  - sites que nunca param de fazer requisições estouram o tempo de `networkidle2` (30 s);
  - o navegador se apresenta em `en-US`.
- **Correção:**
  - rolar a página até o fim antes do print;
  - esperar o `load` e, se a rede não silenciar em alguns segundos, capturar assim mesmo;
  - usar `Accept-Language: pt-BR`.
  - **Não** usar técnicas para esconder a automação (D10).
- **Aceite:** páginas longas com *lazy loading* (por exemplo, `github.com/features`) saem completas.

### C-08 — Testes automatizados · P1

- **Problema:** o projeto não tem nenhum teste automatizado. Os testes desta fase foram feitos com scripts avulsos.
- **Correção:**
  - **Unidade (Vitest, backend):** casos de uso com repositórios em memória cobrindo dono do registro, referência interna, cálculo e conferência do hash, validação de URL e SSRF (C-01) e status HTTP (C-02).
  - **Ponta a ponta (Puppeteer):** versionar os roteiros já usados (19 cenários de rotas e sessão, captura com referência, ausência de rolagem lateral).
  - Criar os scripts `npm test` e `npm run test:e2e`.
- **Aceite:** `npm test` passa sem banco nem rede. Os testes de ponta a ponta passam com o app rodando.

### C-09 — Manifesto de metadados da evidência · P1

- **Problema:** a ADR 7 e o C12 preveem um **manifesto** da coleta, mas os metadados ficam só em colunas do banco, e o User-Agent nem é registrado.
- **Correção:**
  - gerar, junto com o PNG, um `manifest.json` com URL pedida, URL final, código HTTP, data e hora em UTC, IP do servidor, User-Agent, cabeçalhos e o SHA-256 do PNG;
  - calcular o hash do próprio manifesto;
  - permitir baixar o manifesto na tela de detalhes.
- **Aceite:** o hash do PNG que está no manifesto bate com o do banco, e o manifesto baixado bate com o hash dele registrado. É a base do ZIP do REQ 15.

### C-10 — Ajustes de SOLID no módulo de registros · P2

- **S:** criar `ListRecordsUseCase` e `GetEvidenceFileUseCase`. Hoje o `RecordsController` acessa o repositório direto, e a regra de dono do download está no controller.
- **O:** criar uma fábrica ou mapa de estratégias por `captureType`, preparando a `VideoCaptureStrategy` sem alterar o `CaptureEvidenceUseCase`.
- **Aceite:** o controller não acessa mais repositório nem armazenamento direto, e os testes do C-08 continuam passando.

### C-11 — Saldo "12 créditos" fixo · P2

O valor está escrito direto no `Navbar.tsx` e engana na demonstração. A correção é esconder o saldo até a carteira existir, o que acontece na sprint de evolução.

### C-12 — Atualizar o README · P2

- Node 20, no lugar de "v18+".
- Registrar que a stack é **Node.js + TypeScript nos dois serviços**, substituindo o Laravel previsto na arquitetura de referência (ADR 9).
- Nota sobre o `example.com`, que não resolve em algumas redes; usar outro site para testar.
- Atualizar a tabela SOLID com os nomes reais das classes.

### C-13 — Editar o título e a referência interna depois da captura · P2

Criar `PATCH /api/records/:id`, só para o dono, alterando **apenas** o título (C-15) e a referência interna. Nenhum dos dois entra no hash, então a prova não muda. Isso resolve:
- os registros criados antes do PR #6, em que a referência digitada foi descartada;
- os registros criados antes do C-15, que ficaram sem título.

### C-14 — Organização do repositório · P2

- Apagar as branches já mergeadas (`fix/verificar-dono-registro`, `refactor/nomes-solid`, `feat/visualizar-evidencia`, `feat/rotas-frontend`, `feat/novos-requisitos`).
- Ligar a opção "apagar branch após o merge" no GitHub.
- Adicionar um favicon, que hoje dá 404 no console.

### C-15 — Campos do Apêndice A nos registros · P1

- **Problema:** o Apêndice A do documento de requisitos define os campos de três telas, e o sistema não atende todos:

  | Requisito | Campos do Apêndice A | Faltando hoje |
  |---|---|---|
  | REQ 08 (registro de conteúdo) | Endereço do site, **título** | Título |
  | REQ 12 (registros realizados) | **Título**, data/hora início, **data/hora fim**, detalhes, status | Título e data/hora de fim |
  | REQ 13 (detalhes) | Id, **título**, **data/hora início**, **data/hora fim**, tipos de dados registrados, **número de imagens e vídeos**, **usuário responsável** | Título, início e fim da captura, contagem de imagens e vídeos, usuário responsável |

- **Correção:**
  - criar, por migração (C-05), os campos `title`, `started_at` (quando a captura começa) e `finished_at` (quando termina, com sucesso ou falha);
  - o **título é obrigatório** no formulário de captura; a referência interna continua opcional;
  - a listagem mostra título, início, fim e status;
  - os detalhes mostram título, início, fim, tipo de dado, quantidade de imagens e vídeos (hoje sempre "1 imagem") e o nome do usuário responsável;
  - **o título não entra no hash**, assim como a referência interna.
- **Aceite:** as três telas mostram todos os campos do Apêndice A. Os registros antigos aparecem com "Sem título" até serem editados (C-13).
- **Depende de:** C-05.

## 5. Cronograma sugerido

| Dia | Itens | Observação |
|---|---|---|
| 1 | C-14, C-06, C-04, C-11 | Itens rápidos que destravam o ambiente |
| 2 | C-05, C-03 | Migrações primeiro: a evolução depende delas |
| 3 | C-01, C-02 | Os dois P0 de segurança e de valor de prova |
| 4 | C-09, C-15 | Manifesto e campos do Apêndice A, que mexem nos mesmos dados do registro |
| 5 | C-07, C-08, C-10, C-12, C-13 | Captura, testes cobrindo tudo acima, revisão e demonstração |

**Dependências:**
- C-05 → C-15 e toda a sprint de evolução;
- C-15 → C-13 (editar o título);
- C-02 e C-09 → relatório e ZIP (REQ 14 e 15);
- C-08 deve acompanhar C-01, C-02 e C-03, e não ficar só para o fim.

## 6. Critério de pronto da sprint

- [ ] Todos os itens P0 e P1 com os critérios de aceite atendidos.
- [ ] REQ 08, 12 e 13 mostrando todos os campos do Apêndice A.
- [ ] `npm test` e `npm run test:e2e` passando.
- [ ] `docker compose up --build` num clone novo roda o fluxo completo.
- [ ] Cada item com PR revisado e mergeado, e as decisões novas registradas em `Docs/decisoes_de_implementacao.md`.
