# Planejamento — Recuperar senha (REQ 02)

> **Sistema:** Veridit · **Stack:** Node.js 20 + TypeScript, React 18 + Vite, PostgreSQL 15
> **Sprint:** Evolução (item **E-12** de `PLANEJAMENTO_SPRINT_EVOLUCAO.md`) · **Duração sugerida:** 3 dias · **Início:** ___/___ · **Fim:** ___/___
> **Requisito:** REQ 02 — *"O sistema deve permitir que o usuário possa recuperar a senha de acesso ao sistema."* Prioridade **média** (`Docs/veridit-req.pdf`).
> **Arquitetura:** componentes **C04** (Recuperação de Senha) e **C05** (Notificações por E-mail), **ADR 8** (e-mails assíncronos, centralizados na Identidade, sem anexos).

## 1. Onde estamos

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

## 6. Itens

| ID | Item | Estimativa | Depende de |
|---|---|---|---|
| RS-01 | Migração: tabelas de tokens e da caixa de saída | P | — |
| RS-02 | C05: fila de e-mails, worker, SMTP, templates e Mailpit | M | RS-01 |
| RS-03 | C04: casos de uso, rotas, validação e limite de pedidos | M | RS-01 (usa a interface de RS-02) |
| RS-04 | Frontend: link no login e as duas telas | P | contrato da seção 3 |
| RS-05 | Configuração e documentação | P | RS-02, RS-03 |
| RS-06 | Testes e validação de ponta a ponta | M | todos |

### RS-01 — Migração

Nova migração SQL em `backend/migrations/` (C-05):

| Tabela | Campos |
|---|---|
| `identidade.password_reset_tokens` | `id`, `user_id` (FK para `users`, `ON DELETE CASCADE`), `token_hash` CHAR(64) **único**, `expires_at`, `used_at` (nulo enquanto válido), `requested_ip`, `created_at` · índice em (`user_id`, `created_at`) |
| `identidade.email_outbox` | `id`, `recipient`, `template`, `payload` JSONB, `status` (`PENDING`, `SENDING`, `SENT`, `FAILED`), `attempts`, `next_attempt_at`, `last_error`, `created_at`, `sent_at` · índice em (`status`, `next_attempt_at`) |

### RS-02 — Notificações por e-mail (C05)

No módulo `identity`, onde a ADR 8 centraliza os e-mails:

| Camada | Arquivo | Papel |
|---|---|---|
| `domain` | `IEmailQueue` | `enqueue(mensagem)`: o que os casos de uso conhecem |
| `domain` | `IEmailSender` | `send(e-mail renderizado)`: o que o worker conhece |
| `infra/email` | `PostgresEmailOutbox` | Implementa `IEmailQueue` gravando na `email_outbox` |
| `infra/email` | `EmailOutboxWorker` | Lê os pendentes, renderiza, envia, tenta de novo (até 5 vezes, com espera crescente), marca `SENT` ou `FAILED` e apaga o link do `payload` |
| `infra/email` | `SmtpEmailSender` (nodemailer) e `ConsoleEmailSender` | Implementações de `IEmailSender` (princípio L) |
| `infra/email/templates` | `passwordReset`, `passwordChanged` | Assunto, texto e HTML |

- O worker sobe junto com o servidor (`server.ts`) e para junto com ele.
- `docker-compose.yml` ganha o serviço `mailpit`.

### RS-03 — Recuperação de senha (C04)

| Camada | Arquivo | Papel |
|---|---|---|
| `domain` | `IPasswordResetTokenRepository` | Criar, contar pedidos recentes, consumir (S5) e invalidar os tokens do usuário |
| `domain` | `IResetTokenService` | Gerar o token e o hash dele (S2, S3) |
| `domain` | `IUserRepository` | + `findByEmailIgnoringCase` (S13) e `updatePassword(userId, hash)` |
| `usecases` | `RequestPasswordResetUseCase` | Busca o usuário; se existir e estiver dentro do limite, invalida os tokens antigos, cria o novo e coloca o e-mail na fila. Sempre termina igual para quem chamou (S1) |
| `usecases` | `ResetPasswordUseCase` | Consome o token, grava o novo hash (bcrypt), invalida os outros tokens e enfileira o aviso (S12) |
| `infra` | `PostgresPasswordResetTokenRepository`, `CryptoResetTokenService` | Implementações |
| `infra` | `identitySchemas.ts` | `forgotPasswordSchema`, `resetPasswordSchema` e o esquema de senha compartilhado com o cadastro (S11) |
| `infra` | `identityRoutes.ts` | As duas rotas, com o limitador por IP (`express-rate-limit`) |

Os erros seguem o padrão do C-03: nenhum erro do Postgres chega ao cliente.

### RS-04 — Frontend

- Link **"Esqueci minha senha"** na `LoginPage`.
- Rotas novas em `routes.ts`: `/recuperar-senha` e `/redefinir-senha`, as duas públicas.
- **Recuperar senha:** campo de e-mail. Ao enviar, mostra a mensagem genérica do backend e o botão "Voltar ao login".
- **Redefinir senha:** lê o token, tira-o da URL (S9), pede a senha nova e a confirmação, e valida 8 a 72 caracteres antes de enviar. Se der certo, vai para `/login` com a mensagem de sucesso; com o link inválido, mostra o erro e um atalho para pedir outro link.
- Mesmo visual das telas de login e cadastro.

### RS-05 — Configuração e documentação

| Variável | Exemplo | Observação |
|---|---|---|
| `FRONTEND_URL` | `http://localhost:3000` | Base do link (S8). Obrigatória fora de `development` |
| `SMTP_HOST`, `SMTP_PORT` | `mailpit`, `1025` | Sem `SMTP_HOST` em `development`, usa o `ConsoleEmailSender`; fora dele, o backend não sobe (como o `JWT_SECRET`, D34) |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | vazios | Para provedores reais |
| `MAIL_FROM` | `Veridit <nao-responda@veridit.local>` | Remetente |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | Validade do link (Q-RS1) |

- Atualizar `.env.example`, `docker-compose.yml`, `backend/src/config/env.ts` e o README (como abrir o Mailpit).
- Registrar as decisões em `Docs/decisoes_de_implementacao.md` (a partir da D39).
- Atualizar a situação da ADR 8 para "implementada em parte".

### RS-06 — Testes e validação

Se o C-08 (testes automatizados) ainda não tiver entrado, este item cria só a base mínima no backend (Vitest) para os testes abaixo.

**Unidade (casos de uso com repositórios falsos):**
- e-mail cadastrado e não cadastrado devolvem a mesma resposta, e só o primeiro enfileira e-mail;
- acima de 3 pedidos por hora, nada é enfileirado;
- token expirado, já usado ou inexistente → "link inválido ou expirado";
- depois da redefinição, o token antigo não funciona mais, e um pedido novo invalida o anterior;
- o banco nunca recebe o token puro, só o hash.

**Ponta a ponta (backend + Postgres + Mailpit):**
1. pedir o link → o e-mail chega no Mailpit;
2. abrir o link e trocar a senha → o login com a senha antiga falha e com a nova funciona;
3. usar o mesmo link de novo → 400;
4. o aviso "sua senha foi alterada" chega;
5. com o Mailpit parado, o pedido continua respondendo 202 e o e-mail sai quando o Mailpit volta (novas tentativas).

## 7. Decisões da equipe antes de começar

| # | Pergunta | Sugestão |
|---|---|---|
| Q-RS1 | Quanto tempo o link vale? | **30 minutos** |
| Q-RS2 | Como enviar e-mails de forma assíncrona antes do R1? | **Opção A**, caixa de saída no Postgres (seção 5) |
| Q-RS3 | Derrubar as sessões abertas ao redefinir a senha? | **Não agora**: aceitar a janela de até 15 min do JWT e revisar junto com o E-10 |
| Q-RS4 | Enviar o aviso "sua senha foi alterada"? | **Sim** (S12) |
| Q-RS5 | Entrar automaticamente depois de redefinir? | **Não**: volta para o login. Assim, entrar sempre passa pela senha |
| Q-RS6 | Qual provedor de e-mail em produção? | Fora do piloto. O código aceita qualquer SMTP; na demonstração, Mailpit |
| Q-RS7 | Normalizar o e-mail para minúsculas também no cadastro e no login? | **Sim, num item à parte**: antes, verificar se já existem e-mails que só diferem por maiúsculas no banco |

## 8. Cronograma (3 dias)

| Dia | Itens |
|---|---|
| 1 | Decisões Q-RS1 a Q-RS7 · RS-01 (migração) · RS-02 (caixa de saída, worker, Mailpit) |
| 2 | RS-03 (casos de uso e rotas) · RS-04 (telas), em paralelo a partir do contrato da seção 3 |
| 3 | RS-05 (configuração e documentação) · RS-06 (testes e validação de ponta a ponta) |

**Em paralelo:** RS-02 e RS-03 podem ser feitos por pessoas (ou worktrees) diferentes depois do RS-01, desde que a interface `IEmailQueue` seja combinada antes. O RS-04 só depende do contrato da API.

**Entrega:** um PR por item ou dois PRs (backend e frontend), sempre a partir da `master`.

## 9. Critério de pronto

- [ ] Fluxo completo funcionando no `docker compose`, com o e-mail chegando no Mailpit.
- [ ] Nenhuma diferença na resposta entre e-mail cadastrado e não cadastrado.
- [ ] Link de uso único, com validade, e só o hash no banco.
- [ ] Limite de pedidos por e-mail e por IP funcionando.
- [ ] E-mail enviado de forma assíncrona e com novas tentativas (ADR 8).
- [ ] Testes de unidade dos dois casos de uso passando.
- [ ] Decisões registradas em `decisoes_de_implementacao.md`, e README e `.env.example` atualizados.

## 10. Fora deste plano

- E-mails dos REQ 07, 10 e 11: vão usar a mesma caixa de saída, nos itens deles.
- Fila Redis + BullMQ (R1): quando entrar, substitui a `PostgresEmailOutbox` sem mudar os casos de uso.
- Revogação imediata das sessões (depende do E-10).
- Limite de tentativas no **login** (C03): é parecido com o S7, mas é outro requisito (REQ 03).
