# Planejamento — Sprint de Evolução (além dos 30%)

> **Sistema:** Veridit · **Stack:** Node.js 20 + TypeScript em **todos** os serviços (ADR 9), React 18, PostgreSQL 15
> **Duração:** 9 dias, conforme a decisão da equipe em `Docs/ADRs Atualizadas.md` · **Início:** ___/___ · **Fim:** ___/___
> **Pré-requisito:** `PLANEJAMENTO_SPRINT_CORRECOES.md`, principalmente C-05 (migrações), C-15 (campos do Apêndice A), C-08 (testes) e C-03 (validação).
> **Requisitos:** `Docs/veridit-req.pdf` (documento de requisitos, arquivo local) e `Docs/novos_requisitos.md`.

## 1. Onde estamos

### 1.1 Requisitos originais (`Docs/veridit-req.pdf`)

Situação conferida com o **documento de requisitos**, incluindo os campos do **Apêndice A**:

| REQ | Descrição | Prioridade | Situação | Componentes |
|---|---|---|---|---|
| 01 | Cadastrar usuário (advogado e usuário comum; empresas depois, D1) | Alta | ✅ Campos do Apêndice A atendidos | C02 |
| 02 | Recuperar senha | **Média** | ✅ E-12, PRs #22, #23, #25 e #27 (`PLANEJAMENTO_RECUPERAR_SENHA.md`) | C04, C05 |
| 03 | Logar no sistema | Alta | ✅ | C03 |
| 04 | Sair do sistema | Alta | ✅ Com revogação do token (E-10, decisões D53 a D55) | C03 |
| 05 | Comprar créditos (pacotes básico, médio e premium, D2) | Alta | ✅ Compra simulada com PIX: pacotes no banco, faturamento do Apêndice A, compra pelo administrador (PR #46, D110 a D115) | C06, C07, C09 |
| 06 | Efetuar pagamento (Mercado Pago, ou PIX pela plataforma Veridit, com QR Code ou código) | Alta | ✅ PIX pela plataforma (QR Code e código), com confirmação declarada pelo comprador, sem gateway (PR #46, D112 e D113). Mercado Pago fica no roteiro | C08 |
| 07 | Confirmar pagamento por e-mail | Alta | ✅ Template `paymentConfirmed` + disparo assíncrono na entrada de créditos (`feat/req07-email-confirmacao-pagamento`) | C05, C09 |
| 08 | Iniciar registro de conteúdo (tela ou vídeo) | Alta | ✅ Tela e vídeo suportados, com título e referência interna do Apêndice A (C-15 + REQ 09). Pós-sprint: o vídeo é gravado no navegador e concluído por `/upload` (D98, D103) | C10 |
| 09 | Concluir gravação de conteúdo (vídeo) | Alta | ✅ `VideoCaptureStrategy` (WebM) + hash SHA-256 por partes (`feat/req09-gravacao-video`). **Pós-sprint:** em 13/12/2026, o REQ 09 migrou para modo cliente (D98): gravação da tela no navegador do usuário e envio para `POST /records/:id/upload`, com backend e interface prontos (D99 a D105). Cronograma original não mudou | C11, C12 |
| 10 | Confirmar gravação por e-mail | Alta | ✅ Template `recordingConfirmed` + disparo assíncrono ao concluir vídeo (`feat/req10-email-confirmacao-gravacao`) | C05, C10 |
| 11 | Concluir captura de tela | Alta | ✅ Em alta (servidor) e baixa integridade (quadro da tela do usuário) (PR #47, D116 e D118) | C11, C12 |
| 11 | Confirmar captura de tela por e-mail (o documento repete o número 11) | Alta | ✅ Template `screenCaptureConfirmed`, nos dois níveis, com o texto conforme a origem (D121) | C05 |
| 12 | Listar registros realizados | Alta | ✅ Inclui título, início, fim e filtro por compartilhamento (C-15 + E-08) | C14 |
| 13 | Visualizar detalhes do registro | Alta | ✅ Inclui título, início/fim, nº de imagens/vídeos, usuário responsável e verificação de integridade (C-15 + E-05) | C14, C12 |
| 14 | Gerar relatório do registro (PDF) | Alta | ✅ Módulo `reports` com PDF 1.4, Apêndice A e validação SHA-256 (`feat/req14-relatorio-pdf`) | C15 |
| 15 | Gerar arquivo zip do registro | Alta | ✅ `NodeZipPackager` com evidência, manifesto e PDF (`feat/req15-arquivo-zip`) | C16 |

**Resumo:** **15 de 15 requisitos funcionais originais (100%)** estão implementados e validados, além de **N1, N2 e N3 (isolamento lógico)**. A compra e o pagamento (**REQ 05 e 06**) funcionam com PIX simulado, sem gateway; o pagamento pelo Mercado Pago continua no roteiro (R4). Os três e-mails de confirmação (REQ 07, 10 e 11) estão concluídos (R2).

### 1.2 Requisitos novos (`Docs/novos_requisitos.md`) e decisão da equipe

| Novo | Descrição | Decisão da equipe |
|---|---|---|
| N1 | Organizações com papéis (administrador, quem registra, quem só consulta) | **Fazer nesta sprint** |
| N2 | Compartilhar créditos e evidências na organização | **Fazer nesta sprint** |
| N3 | Dados isolados por organização | **Só o isolamento lógico nesta sprint**; banco dedicado adiado |
| N4 | Instalação na infraestrutura da instituição | Adiado |

### 1.3 Troca de stack: Laravel → Node.js

A arquitetura de referência previa **Laravel** nos serviços de **Identidade** (C02–C05) e de **Créditos e Pagamentos** (C06–C09), e **Laravel Queues** nas filas (C18). A equipe adotou **Node.js + TypeScript nos dois módulos** (ADR 9). Para o que vem pela frente, isso significa:

| Previsto na arquitetura | Como fica |
|---|---|
| Identidade em Laravel (C02–C05) | Módulo `backend/src/modules/identity` em Node/TS (**já existe**) |
| Créditos e Pagamentos em Laravel (C06–C09) | Módulo **`backend/src/modules/credits`** em Node/TS (**já existe**, no padrão `domain` / `usecases` / `infra`) |
| Consultas e Relatórios em Node (C14–C16) | Consultas em `modules/records`; relatório PDF e ZIP em **`backend/src/modules/reports`** (**já existe**) |
| Laravel Queues + BullMQ (C18) | **Só BullMQ** (Redis), para captura, e-mail e relatórios |
| Serviços em processos separados (ADR 1) | Continuam como módulos num processo; a separação física fica para o roteiro (R8) |

## 2. Objetivo da sprint

Entregar **N1, N2 e o isolamento lógico de N3**: um escritório cria a organização, convida membros com papéis, usa uma **carteira de créditos comum** e **compartilha evidências** entre os membros, sem que uma organização veja os dados de outra.

## 3. Decisões que a equipe precisa tomar antes do Dia 1

| # | Pergunta | Sugestão |
|---|---|---|
| Q1 | Quantos créditos cada captura consome? (Nem a arquitetura nem o documento de requisitos definem; o Apêndice A só traz a quantidade e o valor de cada pacote) | 1 crédito por captura de tela, até existirem os pacotes |
| Q2 | Nomes dos papéis | Administrador, Membro registrador, Membro consulta |
| Q3 | O que acontece com os usuários atuais? | Cada um ganha uma **organização pessoal** e vira administrador dela |
| Q4 | Sem pagamento (REQ 05 e 06 ficam no roteiro), como os créditos entram na carteira no piloto? | O administrador concede créditos manualmente, e cada concessão vira um lançamento |
| Q5 | Compartilhar evidência com um **membro** ou com a **organização inteira**? | Com membros específicos; "toda a organização" como opção |
| Q6 | O registro pertence ao usuário ou à organização? | À organização, guardando também quem capturou (é o "usuário responsável pelo registro" do Apêndice A) |
| Q7 | A organização (N1) é o mesmo que o cadastro de **empresas** previsto em D1 ("empresas depois")? | Não: organização é um grupo de usuários; o cadastro de empresa como tipo de usuário continua para uma versão futura |

## 4. Backlog da sprint

| ID | Item | Estimativa | Depende de | Referência |
|---|---|---|---|---|
| E-01 | ✅ Modelo de dados e migrações. **Concluído**, sem migração de dados e com as regras de integridade no banco (decisões D61 a D65) | M | C-05 | ADR 4 |
| E-02 | ✅ Organizações, membros e papéis. **Concluído**: rotas em `/api/identity/organizations` (decisões D66 a D70) | M | E-01 | N1 |
| E-03 | ✅ JWT com organização ativa. **Concluído**: o token leva a organização ativa e o papel é lido do banco a cada pedido (decisões D71 a D74) | M | E-02 | ADR 2 |
| E-04 | ✅ Autorização por papel e operação. **Concluído**: matriz única e middleware `authorize` por rota; registros nascem na organização ativa e só são acessíveis por ela (decisões D75 a D79) | M | E-03 | ADR 5 |
| E-05 | ✅ Isolamento lógico dos registros. **Concluído**: a regra de acesso fica na consulta ao banco; dentro da organização, vê quem capturou e quem recebeu o compartilhamento, como na ADR 11 (decisões D80 a D83) | M | E-04 | N3, ADR 4 |
| E-06 | ✅ Carteira de créditos por organização. **Concluído**: módulo `credits` com saldo, extrato e concessão pelo administrador; reserva, confirmação e estorno prontos para o E-07 (decisões D84 a D91) | M | E-01 | C09, N2 |
| E-07 | ✅ Captura integrada à carteira (reserva → confirmação ou estorno). **Concluído**: porta `ICreditWallet` + `CreditsWalletAdapter`, reserva antes da captura, 402 `INSUFFICIENT_CREDITS` sem saldo, confirmação em `COMPLETED` e estorno automático em qualquer falha (decisão D94) | M | E-05, E-06 | C10, ADR 3 |
| E-08 | ✅ Compartilhamento explícito de evidências. **Concluído**: rotas `/api/records/:recordId/shares`, validação de membro ativo, filtro `?scope=all\|mine\|shared` e revogação automática ao sair/ser removido da organização (decisão D95) | M | E-05 | N2, ADR 7 |
| E-09 | ✅ Frontend: organização, membros, papéis, saldo e compartilhamento. **Concluído**: seletor de organização, tela Membros, carteira/extrato, painel `RecordSharingPanel`, aba "Compartilhadas comigo", atualização de saldo e aviso de saldo insuficiente na captura (decisões D92, D93 e D96) | G | E-02 a E-08 | ADR 6 |
| E-10 | ✅ Sair do sistema com revogação do token (REQ 04). **Concluído**, antes do E-03: a lista de bloqueio usa só o `jti`, que não depende da organização (D53 a D55) | P | E-03 | C03 |
| E-11 | ✅ Testes, documentação e demonstração. **Concluído**: 27 suítes unitárias (219 testes) + integração PostgreSQL + `npm run test:e2e`, `Docs/REQUISITOS_IMPLEMENTADOS.md`, `README.md` e refatoração SOLID (`C-10`, D97) | M | todos | — |
| E-12 | ✅ Recuperar senha (REQ 02), com a base de e-mails do C05. **Concluído** (PRs #22, #23, #25 e #27; decisões D39 a D52) | M (3 dias) | C-05 | C04, C05, ADR 8 · plano em `PLANEJAMENTO_RECUPERAR_SENHA.md` |

### E-01 — Modelo de dados e migrações

Migrações novas, que dependem do C-05:

| Esquema | Tabela | Campos principais |
|---|---|---|
| `identidade` | `organizations` | id, nome, criada_em |
| `identidade` | `memberships` | user_id, organization_id, papel, criado_em (único por usuário + organização) |
| `creditos` | `wallets` | organization_id |
| `creditos` | `ledger_entries` | id, wallet_id, tipo (`GRANT`, `RESERVE`, `CONFIRM`, `REFUND`), quantidade, record_id, autor, criado_em — **imutável** |
| `registros` | `evidence_records` | + `organization_id`, + `created_by` |
| `registros` | `evidence_shares` | record_id, compartilhado_com (usuário ou organização), por, criado_em |

~~Inclui a **migração de dados**: cada usuário atual ganha uma organização pessoal (Q3), e os registros atuais passam para ela.~~

**Como ficou (D61 a D65):** não há migração de dados, porque não havia usuários reais: o banco de desenvolvimento é recriado. Todo cadastro novo cria a organização pessoal com o usuário como `ADMIN`. Em vez de `created_by`, o registro mantém o `user_id` (quem capturou) e ganha `organization_id`. `users.role` passou a se chamar `account_type`. As regras de integridade (CPF, OAB, transições de status, prova imutável, saldo e extrato, administrador obrigatório) ficam no próprio banco.

### E-02 — Organizações, membros e papéis

Rotas no módulo `identity`:
- criar organização;
- listar as minhas organizações;
- adicionar um membro por e-mail (usuário já cadastrado);
- mudar o papel de um membro;
- remover um membro.

Regras:
- só o **administrador** gerencia membros;
- a organização nunca fica sem administrador;
- um usuário não pode rebaixar a si mesmo se for o último administrador.

### E-03 — JWT com organização ativa e papel

- O token passa a levar `organizationId` e `organizationRole`.
- O login devolve a lista de organizações. Quem tem mais de uma escolhe; quem tem só uma entra direto.
- Uma rota de troca de organização emite um token novo.

### E-04 — Autorização por papel e operação

- O middleware recebe a operação exigida (por exemplo, `records:create`, `records:read`, `members:manage`, `records:share`) e confere com o papel da requisição (`req.user.organizationRole`). ~~Papel do token, sem consultar o banco~~: desde o E-03 (D71), o papel é o **atual**, lido na mesma consulta da sessão que já acontece a cada pedido. Papel nulo (a pessoa saiu da organização ativa) responde 403 com o código `ORGANIZATION_ACCESS_ENDED` (D72).
- Matriz inicial:

  | Operação | Administrador | Registrador | Consulta |
  |---|---|---|---|
  | Gerenciar membros | ✅ | ❌ | ❌ |
  | Capturar | ✅ | ✅ | ❌ |
  | Consultar | ✅ | ✅ | ✅ |
  | Compartilhar | ✅ | ✅ | ❌ |
  | Conceder créditos | ✅ | ❌ | ❌ |

### E-05 — Isolamento lógico dos registros

- **Todas** as consultas de registros filtram por `organization_id` do token. *Desde o E-04 (D79), elas já filtram pela organização ativa, mas ainda só para o dono: falta trocar "dono" por "membro".*
- ~~A regra "só o dono" (D02) passa a ser "**membro da organização dona, ou alguém com quem o registro foi compartilhado**".~~ **Como ficou (D80):** pela ADR 11 e pela Q5, o registro da organização ativa é visto por **quem o capturou e por quem recebeu o compartilhamento** (uma pessoa ou a organização inteira). Quem recebeu só lê e baixa (D82).
- Um registro de outra organização continua respondendo 404.
- Os detalhes passam a mostrar o **usuário responsável pelo registro** (Apêndice A), ou seja, quem capturou, já que outros membros também veem o registro.
- **Aceite:** testes automatizados com duas organizações provam que uma nunca vê, lista ou baixa os dados da outra.

### E-06 — Carteira de créditos por organização

Novo módulo `credits`, seguindo o C09 da arquitetura:
- o saldo é a **soma de lançamentos imutáveis**, não um campo editável;
- a transação **bloqueia a carteira** (`SELECT … FOR UPDATE`), verifica o saldo e grava o lançamento;
- o administrador concede créditos (Q4);
- há rotas para consultar o saldo e o extrato.

*Como ficou (D84 a D90): o saldo é mantido pelo banco a partir dos lançamentos (D64), e a carteira nasce no primeiro lançamento. Todos os membros veem o saldo; só o administrador vê o extrato e concede. Ressalva: como todo usuário é administrador da organização pessoal, qualquer um pode se dar créditos até o pagamento (R4).*

### E-07 — Captura integrada à carteira

Segue o C10 e a ADR 3 (*"uma captura que falha não pode consumir créditos"*):
1. ao iniciar a captura, **reserva** os créditos. ~~O `record_id` é chave única da reserva~~: desde o PR #31 (D64), a reserva é **por tentativa de captura**. Só uma reserva aberta por registro, e a confirmação ou o estorno apontam a reserva que concluem (`reservation_id`);
2. sem saldo, a captura não começa e a mensagem é clara;
3. captura concluída → **confirmação** da reserva;
4. captura com falha, incluindo as de C-02 (resposta 4xx/5xx), → **estorno**.

*Do E-06 (D86): a reserva, a confirmação e o estorno já existem no módulo `credits`. Antes de reservar, conferir que o registro é da organização ativa: a trava do banco por registro vale para todas as carteiras.*

**Aceite:** saldo antes − saldo depois = 1 numa captura concluída, e 0 numa falha.

### E-08 — Compartilhamento explícito de evidências

- Compartilhar e descompartilhar um registro com membros da mesma organização (Q5).
- Cada ação é registrada: quem, com quem e quando.
- Uma lista de evidências **compartilhadas comigo**.
- Compartilhar **não copia** o arquivo nem altera o hash: é o mesmo registro (ADR 7).
- Quem só consulta vê, mas não recompartilha.
- *Concluído (D95): rotas `/api/records/:recordId/shares` (criar, listar e revogar), validação de vínculo ativo na organização, filtro `?scope=all|mine|shared` e revogação automática ao sair/ser removido da organização.*

### E-09 — Frontend

- Seletor da organização ativa na navbar e troca de organização.
- Tela **Membros**, só para o administrador: listar, adicionar, mudar papel e remover.
- Ações escondidas ou bloqueadas conforme o papel. Por exemplo, "Nova captura" não aparece para quem só consulta.
- **Saldo real** da carteira no lugar do "12" fixo, e o extrato.
- Botão **Compartilhar** nos detalhes, e uma aba "Compartilhadas comigo" no livro de registros.
- Mensagem clara quando falta saldo.

*Concluído (D92, D93 e D96): seletor de organização, tela Membros, ações conforme o papel, saldo real, tela Carteira, painel `RecordSharingPanel`, aba "Compartilhadas comigo", aviso de saldo insuficiente na captura, seleção/reprodução de vídeo WebM e botões de download de PDF e ZIP.*

### E-10 — Sair do sistema com revogação do token (REQ 04)

Hoje o "Sair" só apaga o token no navegador. A correção é criar uma **lista de bloqueio** de tokens, como prevê o C03:
- o logout registra o `jti` do token até ele expirar;
- o middleware recusa tokens que estejam na lista.

A arquitetura prevê o Redis para isso. Se ele ainda não estiver no compose, uma tabela no Postgres resolve no piloto.

### E-11 — Testes, documentação e demonstração

- Testes de unidade das regras de papel, carteira (concorrência e estorno) e isolamento.
- Testes de ponta a ponta do fluxo do escritório: o administrador cria a organização, convida um registrador e alguém de consulta, concede créditos; o registrador captura e compartilha; quem consulta vê e não captura.
- Registrar as decisões em `Docs/decisoes_de_implementacao.md` e preparar o roteiro de demonstração.

## 5. Cronograma (9 dias)

| Dia | Itens |
|---|---|
| 1 | Decisões Q1–Q6 · E-01 (modelo de dados e migração dos usuários atuais) |
| 2 | E-02 (organizações e membros) |
| 3 | E-03 (JWT com organização) · E-04 (autorização por papel) |
| 4 | E-05 (isolamento lógico) e os testes de isolamento |
| 5 | E-06 (carteira) |
| 6 | E-07 (reserva, confirmação e estorno na captura) |
| 7 | E-08 (compartilhamento) · E-10 (logout com revogação) |
| 8 | E-09 (frontend) |
| 9 | E-11 (testes de ponta a ponta, documentação, demonstração) |

**Caminho crítico:** C-05 → E-01 → E-02 → E-03 → E-04 → E-05 → E-07. O frontend (E-09) pode começar no Dia 5, em paralelo, usando as rotas que já estiverem prontas.

## 6. Critério de pronto da sprint

- [x] Duas organizações no mesmo banco, sem nenhum vazamento de dados entre elas (teste automatizado).
- [x] Os três papéis respeitados no backend, e não só escondidos no frontend.
- [x] Captura que falha não consome crédito; captura concluída consome exatamente o combinado em Q1.
- [x] Evidência compartilhada com o mesmo hash da original.
- [x] Banco de desenvolvimento recriado com modelo organizacional limpo (D61) e migrações idempotentes.
- [ ] Fluxo completo do escritório validado no `docker compose up --build` em rede sem bloqueio no download do Chrome (validado integralmente em PostgreSQL 15 + API + frontend build).

## 7. Roteiro das próximas sprints (fora desta)

Em ordem de dependência:

| # | Entrega | Requisitos | Componentes | Observação |
|---|---|---|---|---|
| R1 | Filas e captura assíncrona (Redis + BullMQ), com status em tempo real no Portal | — | C10, C11, C18, C01 | Hoje a requisição fica presa até 30 s. É pré-requisito de R2, R3, R5 e R6 |
| R2 | ✅ E-mails de confirmação | 07, 10, 11 (e-mail) | C05 | **Concluído** (`PLANEJAMENTO_EMAILS.md`): `paymentConfirmed` na compra e `creditsGranted` na concessão (D110, D115); `recordingConfirmed` com o texto conforme quem gravou (D122); `screenCaptureConfirmed` na captura de tela, em alta e baixa integridade (D121). Todos via C05, ADR 8, sem anexos. Os e-mails opcionais (EM-04) ficam fora |
| R3 | ✅ Relatório PDF e arquivo ZIP | 14, 15 | C15, C16 | **Concluído** (`modules/reports`: `SimplePdfReportGenerator` com Apêndice A + validação SHA-256 e `NodeZipPackager` empacotando evidência, manifesto e PDF, com botões no frontend) |
| R4 | ✅ Pacotes de créditos e pagamento (simulado) | 05, 06 | C06, C07, C08 | **Concluído como simulado** (PR #46, D110 a D115, `PLANEJAMENTO_SPRINT_PAGAMENTO.md`): pacotes com nome, quantidade, valor por crédito e benefícios; compra com o faturamento do Apêndice A; PIX pela plataforma (QR Code e código) e confirmação declarada pelo comprador, creditada uma única vez. A concessão manual fica atrás de `CREDITS_MANUAL_GRANT_ENABLED` (D114). Fica para depois o gateway (Mercado Pago sandbox), com webhook idempotente e reconciliador (ADR 3) |
| R5 | ✅ Gravação de vídeo | 09, 10 | C11, C12 | **Concluído.** Hoje em dois níveis (D116): **baixa**, gravada no navegador do usuário e enviada ao servidor (D98); **alta**, gravada pelo servidor no navegador remoto (D117, R6). Hash SHA-256 por partes (ADR 7), player `<video>` no frontend e e-mail do REQ 10 com o texto conforme quem gravou (D122). A `VideoCaptureStrategy` do servidor ficou como fallback oculto, fora do `CaptureStrategyRegistry` |
| R6 | ✅ Navegador remoto controlado pelo usuário | 09 | C10, C11 | **Entregue no PR #47** (D117, a partir do spike da D01): o usuário controla um Chromium do servidor pela tela e o servidor grava o vídeo em alta integridade. Ficam para depois a captura de tela pelo navegador remoto e a fila de sessões (R1) |
| R7 | Armazenamento em nuvem e URLs temporárias | 08–11, 15 | C13 | `CloudStorageProvider` via `IStorageProvider` (princípio L) |
| R8 | Separar os serviços em processos e usar um usuário de banco por esquema | — | — | ADR 1 e ADR 4 |
| — | Banco dedicado por organização (N3 completo) e instalação própria (N4) | N3, N4 | — | **Adiados** por decisão da equipe |
