# Planejamento — Recuperar senha (REQ 02)

> **Sistema:** Veridit · **Stack:** Node.js 20 + TypeScript, React 18 + Vite, PostgreSQL 15
> **Sprint:** Evolução (item **E-12** de `PLANEJAMENTO_SPRINT_EVOLUCAO.md`) · **Duração sugerida:** 3 dias · **Início:** 04/12/2026 · **Fim:** 04/12/2026
> **Requisito:** REQ 02 — *"O sistema deve permitir que o usuário possa recuperar a senha de acesso ao sistema."* Prioridade **média** (`Docs/veridit-req.pdf`).
> **Arquitetura:** componentes **C04** (Recuperação de Senha) e **C05** (Notificações por E-mail), **ADR 8** (e-mails assíncronos, centralizados na Identidade, sem anexos).

## Situação: ✅ concluída em 04/12/2026

| Entrega | PR |
|---|---|
| Base de e-mails do C05 (RS-00, RS-01.1, RS-02) | #23 |
| API de recuperação de senha do C04 (RS-01.2, RS-03) | #24, levado à `master` pelo #25 (ver D52) |
| Telas (RS-04) | #22, e o ajuste do `code` pelo #27 (ver D52) |
| Decisões D39 a D52 e este registro (RS-05.3, RS-06) | PR de documentação |

As decisões tomadas durante a sprint estão em `Docs/decisoes_de_implementacao.md` (D39 a D52). As seções abaixo mantêm o plano como foi feito; onde a implementação mudou o plano, há uma nota.

## 1. Onde estamos (no início da sprint)

| Ponto | Situação na `master` |
|---|---|
| Tela de login | Não tem o link "Esqueci minha senha" |
| Backend (`modules/identity`) | Só `register` e `login`. Não há rota, caso de uso nem tabela de recuperação |
| Envio de e-mails (C05, ADR 8) | **Não existe**: sem SMTP, sem fila, sem templates |
| Fila (C18, Redis + BullMQ) | Não existe; está no roteiro R1 |
| Busca por e-mail | `PostgresUserRepository.findByEmail` compara **com diferença entre maiúsculas e minúsculas** e o cadastro não normaliza o e-mail |
| Testes automatizados (C-08) | Ainda não existem |

O C04 da arquitetura define o essencial: **token de redefinição de uso único e definição de nova senha**. O C05 define como o e-mail sai: **fila, template sem anexos e só com um link, envio por SMTP e histórico dos envios**, com novas tentativas se o provedor falhar.

No roteiro da sprint de evolução, o REQ 02 estava no **R2** (e-mails por fila, depois do R1). Este plano **antecipa o REQ 02** e cria a base de e-mails que os REQ 07, 10 e 11 vão reaproveitar.

## 2. Objetivo

O usuário que esqueceu a senha pede um link pelo e-mail, abre o link e define uma senha nova. O fluxo não pode revelar quais e-mails estão cadastrados, e o link vale **uma vez** e por **pouco tempo**.

## 3. Fluxo

```
Login ──"Esqueci minha senha"──▶ /recuperar-senha (informa o e-mail)
   POST /api/identity/password/forgot  ──▶ 202, sempre com a mesma mensagem
        └─ se o e-mail existe: gera o token, guarda só o hash, coloca o e-mail na fila
E-mail ──link──▶ /redefinir-senha?token=… (nova senha + confirmação)
   POST /api/identity/password/reset   ──▶ 200 ou 400 "link inválido ou expirado"
        └─ consome o token, troca o hash da senha, invalida os outros tokens,
           coloca na fila o aviso "sua senha foi alterada"
/login com a mensagem "Senha alterada. Entre com a nova senha."
```

### Contrato da API

| Rota | Corpo | Respostas |
|---|---|---|
| `POST /api/identity/password/forgot` | `{ email }` | **202** `{ message: "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha." }` · 400 e-mail inválido · 429 excesso de pedidos |
| `POST /api/identity/password/reset` | `{ token, password }` | **200** `{ message }` · **400** `{ error: "Link inválido ou expirado. Peça um novo." }` · 400 senha fora da regra · 429 |

As duas rotas são públicas (sem JWT).

## 4. Regras de segurança

| # | Regra | Por quê |
|---|---|---|
| S1 | A resposta do pedido é **a mesma** com o e-mail cadastrado ou não | Não revelar quem é cliente do Veridit (o sistema guarda CPF, OAB e provas) |
| S2 | Token de **32 bytes aleatórios** (`crypto.randomBytes`), em base64url | Impossível de adivinhar |
| S3 | O banco guarda só o **SHA-256 do token**, nunca o token | Quem lê o banco não consegue redefinir senhas |
| S4 | Validade de **30 minutos** (Q-RS1) | Reduz a janela de uso de um e-mail vazado |
| S5 | **Uso único**: consumido num único `UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING user_id` | Dois envios simultâneos do mesmo link não trocam a senha duas vezes |
| S6 | Pedir um novo link **invalida os anteriores**; redefinir a senha invalida todos | Só o link mais recente funciona |
| S7 | Limite de pedidos: **3 por e-mail por hora** (contados na tabela) e **10 por IP a cada 15 min** nas duas rotas | Evita usar o Veridit para inundar a caixa de alguém. Acima do limite por e-mail, a resposta continua 202, mas nada é enviado (S1) |
| S8 | O link é montado com `FRONTEND_URL` da configuração, **nunca com o cabeçalho `Host`** | Impede que um atacante faça o e-mail apontar para o site dele |
| S9 | O frontend tira o token da barra de endereço assim que abre a página (`history.replaceState`) e a página usa `Referrer-Policy: no-referrer` | O token não fica no histórico nem vaza para outros sites |
| S10 | O token não aparece em logs, nem nas respostas de erro | — |
| S11 | Nova senha com a **mesma regra do cadastro** (8 a 72 caracteres), num esquema zod compartilhado | Contas antigas com senha curta passam a seguir a regra ao redefinir |
| S12 | Aviso por e-mail **"sua senha foi alterada"**, sem link de redefinição | O dono da conta percebe se foi outra pessoa |
| S13 | A busca do usuário no pedido compara o e-mail **sem diferenciar maiúsculas** (`LOWER(email)`) | Quem cadastrou `Fulano@…` e digita `fulano@…` recebe o link |

**Sessões abertas (Q-RS3):** o JWT vale 15 minutos e é validado sem consultar o banco (ADR 5). Depois de redefinir a senha, um token emitido antes continua válido até expirar. Derrubar as sessões na hora exigiria consultar o banco a cada requisição ou ter a lista de bloqueio do E-10. A sugestão é **aceitar essa janela de até 15 minutos** e registrar a decisão.

## 5. Envio de e-mails (C05)

### Opções para o envio assíncrono (Q-RS2)

| Opção | Como funciona | Prós | Contras |
|---|---|---|---|
| **A. Caixa de saída no Postgres** (recomendada) | O caso de uso grava o e-mail na tabela `identidade.email_outbox`. Um *worker* no mesmo processo lê a tabela a cada poucos segundos (`FOR UPDATE SKIP LOCKED`), envia e marca como enviado, com novas tentativas e espera crescente | Cumpre a ADR 8 (assíncrono, novas tentativas e histórico) sem infraestrutura nova. O e-mail não se perde se o processo cair. Reaproveitável nos REQ 07, 10 e 11 | Consulta periódica ao banco. Vira BullMQ quando o R1 chegar |
| B. Redis + BullMQ agora | Antecipa o C18 só para e-mails | É o que a arquitetura prevê | Novo container e nova dependência só para um requisito de prioridade média. Mistura este item com o R1 |
| C. Envio direto, sem fila | Envia dentro da requisição ou num `setImmediate` | Mais simples | Fere a ADR 8: o e-mail se perde se o provedor falhar ou o processo cair, e a resposta fica lenta |

A troca de A para B não muda os casos de uso: eles dependem só da interface `IEmailQueue` (princípio D).

**Cuidado com a opção A:** enquanto o e-mail de redefinição está pendente, o link com o token fica na tabela. Para reduzir isso: o worker **apaga o link do `payload`** assim que envia, e o token expira em 30 minutos de qualquer forma.

### Provedor

| Ambiente | Provedor |
|---|---|
| Desenvolvimento e demonstração | **Mailpit** no `docker-compose` (SMTP na porta 1025, caixa de entrada web em `http://localhost:8025`). Nenhum e-mail sai para a internet |
| Desenvolvimento sem Docker | `ConsoleEmailSender`: escreve o e-mail no terminal. **Só** com `NODE_ENV=development` |
| Produção | Qualquer SMTP configurado por variáveis de ambiente (Q-RS6) |

### Templates

`passwordReset` (link e validade) e `passwordChanged` (aviso, data e hora). Texto e HTML simples, **sem anexos** (ADR 8), com remetente `MAIL_FROM`.

### Variáveis de ambiente

| Variável | Exemplo | Observação |
|---|---|---|
| `FRONTEND_URL` | `http://localhost:3000` | Base do link (S8). Obrigatória fora de `development` |
| `SMTP_HOST`, `SMTP_PORT` | `mailpit`, `1025` | Sem `SMTP_HOST` em `development`, usa o `ConsoleEmailSender`; fora dele, o backend não sobe (como o `JWT_SECRET`, D34) |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | vazios | Para provedores reais |
| `MAIL_FROM` | `Veridit <nao-responda@veridit.local>` | Remetente |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | Validade do link (Q-RS1) |
| `EMAIL_WORKER_INTERVAL_MS` | `5000` | De quanto em quanto tempo o worker lê a caixa de saída |

## 6. Itens e subtarefas

Visão geral (estimativa: **P** até 2 h · **M** de 2 a 4 h · **G** mais de 4 h):

| ID | Item | Subtarefas | Estimativa | PR |
|---|---|---|---|---|
| RS-00 | Preparação: ambiente, base de testes e Mailpit | 3 | M | PR 1 → **#23 ✅** |
| RS-01 | Migrações | 3 | P | PR 1 e PR 2 → **#23, #24/#25 ✅** |
| RS-02 | C05: notificações por e-mail | 7 | G | PR 1 → **#23 ✅** |
| RS-03 | C04: recuperação de senha no backend | 8 | G | PR 2 → **#24/#25 ✅** |
| RS-04 | Frontend | 5 | M | PR 3 → **#22 e #27 ✅** |
| RS-05 | Configuração e documentação | 3 | P | PR 1, 2 e 4 → **#23, #25 e o PR de documentação ✅** |
| RS-06 | Validação de ponta a ponta e revisão de segurança | 3 | M | PR 4 → **✅ (ver seção 9)** |

Cada subtarefa diz **onde mexe** e **quando está pronta**.

### RS-00 — Preparação

| # | Subtarefa | Onde | Pronta quando |
|---|---|---|---|
| RS-00.1 | Atualizar o ambiente local: `npm install` e `npm run migrate` no banco `veridit` (pendente desde os PRs #16 e #17) | `backend/` | `npm run migrate` diz "nenhuma migração pendente" e o app sobe |
| RS-00.2 | Base de testes do backend com **Vitest 3.2** (o Vitest 5 exige Node 22; o projeto usa Node 20), script `npm test` e um primeiro teste dos esquemas zod de identidade | `backend/package.json`, `backend/vitest.config.ts`, `backend/tests/` | `npm test` passa. Vira a base do C-08 |
| RS-00.3 | Serviço `mailpit` (`axllent/mailpit:v1.21`) no `docker-compose.yml`: SMTP na porta 1025 e caixa web na 8025 | `docker-compose.yml` | `http://localhost:8025` abre a caixa de entrada vazia |

### RS-01 — Migrações

| # | Subtarefa | Onde | Pronta quando |
|---|---|---|---|
| RS-01.1 | Migração da `identidade.email_outbox` (seção 5), com índice em (`status`, `next_attempt_at`) | `backend/migrations/` | Aplicada e desfeita (*down*) sem erro |
| RS-01.2 | Migração da `identidade.password_reset_tokens`: FK para `users` com `ON DELETE CASCADE`, `token_hash` único, índice em (`user_id`, `created_at`) | `backend/migrations/` | Idem |
| RS-01.3 | Conferir as duas migrações num banco criado só pelo `init.sql` e no banco atual | — | As duas tabelas existem nos dois bancos, sem perda de dados |

As duas migrações ficam separadas para que o PR 1 (e-mails) não dependa do PR 2 (recuperação de senha).

### RS-02 — C05: notificações por e-mail

| # | Subtarefa | Onde | Pronta quando |
|---|---|---|---|
| RS-02.1 | **Contratos**: `EmailMessage` (destinatário, template e dados), `RenderedEmail` (assunto, texto e HTML), `IEmailQueue.enqueue()` e `IEmailSender.send()` | `identity/domain/` | Compila. É o contrato que o RS-03 usa, por isso vem primeiro |
| RS-02.2 | Templates `passwordReset` e `passwordChanged` (texto e HTML, **dados escapados no HTML**, sem anexos) e um registro de templates: um template novo não exige mudar o worker (princípio O) | `identity/infra/email/templates/` | Testes conferem o assunto, o link e o escape de `<script>` no nome |
| RS-02.3 | `PostgresEmailOutbox`: implementa `IEmailQueue` com um `INSERT` na caixa de saída | `identity/infra/email/` | O e-mail fica `PENDING` na tabela |
| RS-02.4 | `SmtpEmailSender` (nodemailer) e `ConsoleEmailSender` (só em `development` sem `SMTP_HOST`) | `identity/infra/email/` | Um e-mail de teste chega no Mailpit |
| RS-02.5 | `EmailOutboxWorker`: pega um lote com `FOR UPDATE SKIP LOCKED` e marca `SENDING`. Envia e marca `SENT`; se falhar, tenta de novo em 1, 2, 4 e 8 min e, na 5ª falha, marca `FAILED`. Libera os `SENDING` presos há mais de 5 min (processo que caiu no meio). Ao enviar, **apaga o link do `payload`**. Logs sem token | `identity/infra/email/` | Os testes do RS-02.7 passam |
| RS-02.6 | Ligar o worker: começa com o servidor (`server.ts`) e para no `SIGTERM`. Variáveis `SMTP_*`, `MAIL_FROM` e `EMAIL_WORKER_INTERVAL_MS` validadas no `env.ts` | `server.ts`, `app.ts`, `config/env.ts` | O backend sobe com e sem Mailpit e encerra sem deixar o worker rodando |
| RS-02.7 | Testes de unidade do worker com um `IEmailSender` falso: sucesso, falha seguida de nova tentativa, desistência na 5ª e o link apagado depois do envio | `backend/tests/` | `npm test` passa |

### RS-03 — C04: recuperação de senha no backend

| # | Subtarefa | Onde | Pronta quando |
|---|---|---|---|
| RS-03.1 | `IUserRepository` + `findByEmailIgnoringCase` (S13) e `updatePassword(userId, hash)`, que também atualiza `updated_at` | `identity/domain/`, `PostgresUserRepository` | Compila e a consulta usa `LOWER(email)` |
| RS-03.2 | `IResetTokenService` e `CryptoResetTokenService`: 32 bytes aleatórios em base64url e o hash SHA-256 em hexadecimal (S2, S3) | `identity/domain/`, `identity/infra/` | Testes: tokens diferentes a cada chamada, e o hash é determinístico |
| RS-03.3 | `IPasswordResetTokenRepository` e a implementação Postgres: `create`, `countRecentByUser`, `consume` (o `UPDATE … RETURNING` do S5) e `invalidateAllForUser` | `identity/domain/`, `identity/infra/` | Dois `consume` simultâneos do mesmo token: só um devolve o usuário |

> **Nota da implementação (D45):** na revisão do PR #24, `create` e `countRecentByUser` viraram um único `issue`, que conta, invalida e cria o link numa transação travada por usuário. Separados, pedidos simultâneos furavam o limite.
| RS-03.4 | `RequestPasswordResetUseCase`: busca o usuário; se existir e estiver dentro do limite (S7), invalida os tokens antigos (S6), cria o novo com validade (S4), monta o link com `FRONTEND_URL` (S8) e coloca o e-mail na fila. Termina igual nos dois casos (S1) | `identity/usecases/` | Testes do RS-03.8 |
| RS-03.5 | `ResetPasswordUseCase`: consome o token (S5), grava o novo hash com bcrypt, invalida os outros tokens (S6) e enfileira o aviso (S12) | `identity/usecases/` | Testes do RS-03.8 |
| RS-03.6 | Esquemas zod: extrair o `passwordSchema` do cadastro e usá-lo também na redefinição (S11); criar `forgotPasswordSchema` e `resetPasswordSchema` | `identitySchemas.ts` | O cadastro continua com as mesmas mensagens |
| RS-03.7 | Controller e rotas `POST /password/forgot` e `/password/reset`, limitador por IP (`express-rate-limit`, 10 a cada 15 min, resposta 429 em português), injeção no `app.ts` e erros do Postgres escondidos (C-03) | `IdentityController`, `identityRoutes.ts`, `app.ts` | Respostas iguais às da tabela da seção 3, testadas com `curl` |
| RS-03.8 | Testes de unidade dos dois casos de uso (lista do RS-06 abaixo) com repositórios e fila falsos | `backend/tests/` | `npm test` passa |

**Sobre a atomicidade do RS-03.5:** o token é consumido antes de a senha ser gravada. Se a gravação falhar, o link fica gasto e o usuário pede outro. É mais simples que uma transação entre os dois repositórios e nunca deixa o mesmo link funcionar duas vezes.

### RS-04 — Frontend

| # | Subtarefa | Onde | Pronta quando |
|---|---|---|---|
| RS-04.1 | Rotas públicas `/recuperar-senha` e `/redefinir-senha` | `routes.ts`, `App.tsx` | As duas abrem sem login |
| RS-04.2 | Link "Esqueci minha senha" na tela de login e a mensagem "Senha alterada. Entre com a nova senha." vinda da navegação | `LoginPage.tsx` | O link aparece e a mensagem some ao recarregar |
| RS-04.3 | `ForgotPasswordPage`: campo de e-mail, botão desabilitado durante o envio, a mensagem genérica do backend e "Voltar ao login"; trata o 429 | `pages/` | Mesma mensagem para e-mail cadastrado ou não |
| RS-04.4 | `ResetPasswordPage`: lê o token e tira-o da URL (S9), `Referrer-Policy: no-referrer`, nova senha e confirmação (8 a 72 caracteres, iguais), vai para o login quando dá certo e, com link inválido, oferece pedir outro | `pages/` | A barra de endereço fica sem o token depois de abrir a página |
| RS-04.5 | Conferir no celular e no computador, com o mesmo visual do login e do cadastro | — | Sem quebra de layout em 360 px |

### RS-05 — Configuração e documentação

| # | Subtarefa | Onde | PR |
|---|---|---|---|
| RS-05.1 | Variáveis da seção 5 em `.env.example` e `docker-compose.yml` (`SMTP_HOST=mailpit` e `FRONTEND_URL` no backend) e validação no `env.ts` | raiz, `config/env.ts` | PR 1 (SMTP) e PR 2 (`FRONTEND_URL`, `PASSWORD_RESET_TTL_MINUTES`) |
| RS-05.2 | README: fluxo de recuperação, como abrir o Mailpit e as variáveis novas | `README.md` | PR 1 e PR 2 |
| RS-05.3 | Decisões D39 em diante em `decisoes_de_implementacao.md`, a situação da ADR 8 e do REQ 02 nos planejamentos | `Docs/` | PR 4 |

### RS-06 — Validação e revisão de segurança

| # | Subtarefa | Pronta quando |
|---|---|---|
| RS-06.1 | Roteiro de ponta a ponta local (backend, Postgres e Mailpit) com os 5 passos abaixo | Os 5 passos funcionam |
| RS-06.2 | O mesmo roteiro no `docker compose`, com outro nome de projeto, para não mexer nos containers que já estão rodando | Idem |
| RS-06.3 | Revisão das regras S1 a S13, uma a uma, com evidência (teste ou `curl`) | Todas conferidas |

**Testes de unidade (RS-02.7 e RS-03.8):**
- e-mail cadastrado e não cadastrado devolvem a mesma resposta, e só o primeiro enfileira e-mail;
- acima de 3 pedidos por hora, nada é enfileirado;
- token expirado, já usado ou inexistente → "link inválido ou expirado";
- depois da redefinição, o token antigo não funciona mais, e um pedido novo invalida o anterior;
- o banco nunca recebe o token puro, só o hash.

**Roteiro de ponta a ponta:**
1. pedir o link → o e-mail chega no Mailpit;
2. abrir o link e trocar a senha → o login com a senha antiga falha e com a nova funciona;
3. usar o mesmo link de novo → 400;
4. o aviso "sua senha foi alterada" chega;
5. com o Mailpit parado, o pedido continua respondendo 202 e o e-mail sai quando o Mailpit volta.

### Dependências novas

| Pacote | Versão | Uso |
|---|---|---|
| `nodemailer` e `@types/nodemailer` | 10.x / 8.x | Envio por SMTP (exige Node ≥ 20) |
| `express-rate-limit` | 8.x | Limite por IP |
| `vitest` (dev) | 3.2.x | Testes de unidade, compatível com Node 20 |

## 7. Decisões da equipe

As sugestões abaixo foram **adotadas para começar**. Se a equipe decidir diferente, o ajuste é localizado (o item afetado está na última coluna).

| # | Pergunta | Adotado | Afeta |
|---|---|---|---|
| Q-RS1 | Quanto tempo o link vale? | **30 minutos**, configurável em `PASSWORD_RESET_TTL_MINUTES` | RS-03.4 |
| Q-RS2 | Como enviar e-mails de forma assíncrona antes do R1? | **Opção A**, caixa de saída no Postgres (seção 5) | RS-01.1, RS-02 |
| Q-RS3 | Derrubar as sessões abertas ao redefinir a senha? | **Não agora**: janela de até 15 min do JWT, revisar com o E-10 | — |
| Q-RS4 | Enviar o aviso "sua senha foi alterada"? | **Sim** (S12) | RS-02.2, RS-03.5 |
| Q-RS5 | Entrar automaticamente depois de redefinir? | **Não**: volta para o login | RS-04.4 |
| Q-RS6 | Qual provedor de e-mail em produção? | Fora do piloto. Qualquer SMTP; na demonstração, Mailpit | RS-05.1 |
| Q-RS7 | Normalizar o e-mail para minúsculas no cadastro e no login? | **Item à parte**, depois de conferir se há e-mails que só diferem por maiúsculas. Aqui, só a busca do pedido ignora maiúsculas (S13) | RS-03.1 |

## 8. Ordem de execução e PRs

```
PR 1  feat/rs-base-emails            RS-00 → RS-01.1 → RS-02.1 … RS-02.7 → RS-05 (SMTP)
PR 2  feat/rs-recuperar-senha-api    RS-01.2 → RS-03.1 … RS-03.8 → RS-05 (FRONTEND_URL)   ← depende do PR 1
PR 3  feat/rs-recuperar-senha-telas  RS-04.1 … RS-04.5                                     ← só depende do contrato
PR 4  docs/rs-decisoes               RS-06 → RS-05.3                                       ← depois dos três
```

- **Começo pelo PR 1**, nesta ordem: RS-00.1 → RS-00.2 → RS-00.3 → RS-01.1 → **RS-02.1 (contratos)**. Os contratos do RS-02.1 são o que destrava o PR 2.
- O **PR 2** sai da branch do PR 1 (PR empilhado). Quando o PR 1 for mergeado, o PR 2 é atualizado com a `master` por merge, sem *force push*.
- O **PR 3** pode correr em paralelo numa worktree desde o Dia 1, porque só depende do contrato da seção 3.
- Todos com "Create a merge commit".

| Dia | Backend | Frontend |
|---|---|---|
| 1 | PR 1: RS-00, RS-01.1, RS-02 | PR 3: RS-04.1 a RS-04.3 (em paralelo, opcional) |
| 2 | PR 2: RS-01.2, RS-03 | PR 3: RS-04.4 e RS-04.5 |
| 3 | PR 4: RS-06 (ponta a ponta e revisão) e RS-05.3 | — |

## 9. Critério de pronto

- [x] Fluxo completo funcionando, com o e-mail chegando no Mailpit: validado no navegador (cadastro, pedido, e-mail, troca de senha, login com a nova senha, link reutilizado recusado) com o backend e o frontend locais. O `docker compose up --build` completo não foi refeito, porque o download do Chrome do build trava nesta rede.
- [x] Nenhuma diferença na resposta entre e-mail cadastrado e não cadastrado, nem no tempo (D44).
- [x] Link de uso único, com validade, e só o hash no banco (D43): conferido no banco e com 15 usos simultâneos do mesmo link.
- [x] Limite de pedidos por e-mail e por IP funcionando, também com pedidos simultâneos (D45, D46).
- [x] E-mail enviado de forma assíncrona e com novas tentativas (ADR 8): conferido com o Mailpit parado e religado.
- [x] `npm test` passando: 48 testes, incluindo os de integração com o PostgreSQL (`TEST_POSTGRES_DB`).
- [x] Decisões registradas em `decisoes_de_implementacao.md` (D39 a D52), e README e `.env.example` atualizados.

**Revisão de segurança (RS-06.3):** uma revisão independente do PR #24 encontrou seis pontos. Quatro foram corrigidos no próprio PR (D45, D46, validade máxima do link, `FRONTEND_URL` sem `?` nem `#`), um ficou como risco aceito (D45) e um foi documentado (D49).

### Pendências que ficaram registradas (todas resolvidas no PR #29)
- [x] Cabeçalho `Referrer-Policy: no-referrer` no nginx para `/redefinir-senha` (D50): em todas as rotas, e também na `index.html` (D60).
- [x] Apagar periodicamente os links antigos e os IPs guardados (LGPD): job a cada hora, com `DATA_RETENTION_DAYS` (D56).
- [x] Regra de senha em bytes, por causa do limite de 72 bytes do bcrypt (D43): D59.
- [x] Normalizar o e-mail no cadastro e no login (Q-RS7, D49): D58.
- [x] Login e cadastro com a mesma mensagem de falha de rede das telas novas (D51).
- [x] Derrubar as sessões abertas ao redefinir a senha, junto com o E-10 (D48): versão das sessões no usuário, D57.

## 10. Fora deste plano

- E-mails dos REQ 07, 10 e 11: vão usar a mesma caixa de saída, nos itens deles.
- Fila Redis + BullMQ (R1): quando entrar, substitui a `PostgresEmailOutbox` sem mudar os casos de uso.
- Limite de tentativas no **login** (C03): é parecido com o S7, mas é outro requisito (REQ 03).
