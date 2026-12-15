# Planejamento — E-mails do sistema (REQ 07, 10 e 11 · roteiro R2)

> **Sistema:** Veridit · **Stack:** Node.js 20 + TypeScript (ADR 9), PostgreSQL 15
> **Status:** ✅ **Concluído.** EM-01, EM-02 e EM-03 entregues (D110, D115, D121 e D122); o EM-04 (opcionais) fica fora, como planejado.
> **Arquitetura:** C05 (envio de e-mails) no Serviço de Identidade, assíncrono e sem anexos (ADR 8).
> **Relação com outros planos:** o EM-02 é pré-requisito do `PLANEJAMENTO_SPRINT_PAGAMENTO.md` (P6).
> **Decisões:** os números são conferidos no log na hora de criar (`grep -n '^## D' Docs/decisoes_de_implementacao.md | tail -1`).

## 1. Objetivo

Fechar o último requisito de e-mail do documento (REQ 11, confirmação da captura de tela por e-mail), deixar cada e-mail dizer a verdade sobre o que aconteceu e preparar o e-mail de compra para a sprint de pagamento.

## 2. Como estava antes do plano

Infraestrutura (pronta, não muda):
- caixa de saída no banco (`identidade.email_outbox`) e `EmailOutboxWorker` que envia em segundo plano com novas tentativas (ADR 8);
- templates registrados em `backend/src/modules/identity/infra/email/templates/index.ts`, com os dados de cada um tipados em `identity/domain/EmailMessage.ts`. Template novo entra por registro, sem mudar a fila nem o worker (princípio O);
- os outros módulos enfileiram por portas próprias e adaptadores (`IRecordingNotifier` + `IdentityRecordingNotifier` em `records`; `IPaymentConfirmationNotifier` + `IdentityPaymentConfirmationNotifier` em `credits`);
- retenção: os e-mails enviados são apagados depois de `DATA_RETENTION_DAYS` (D56);
- no `docker compose`, os e-mails vão para o Mailpit (http://localhost:8025).

Templates e requisitos:

| Requisito | Template | Situação |
|---|---|---|
| REQ 02 (recuperar senha) | `passwordReset`, `passwordChanged` | ✅ |
| REQ 07 (confirmar pagamento) | `paymentConfirmed` | 🟡 disparado pela **concessão manual**, para quem concedeu, com o assunto "Pagamento confirmado" e o motivo da concessão como referência. Não há pagamento, então o texto engana |
| REQ 10 (confirmar gravação) | `recordingConfirmed` | 🟡 disparado no envio do vídeo gravado no navegador (D98). O texto ainda diz que "a gravação da página solicitada foi concluída", como se o servidor tivesse gravado; no modo cliente, data e duração são declaradas pelo usuário |
| REQ 11 (confirmar captura de tela) | — | ⬜ não existe. O `CaptureEvidenceUseCase` só notifica quando o tipo é `VIDEO`, caminho que hoje responde 400 (D98) |

*Depois do plano:* os três ficaram ✅: REQ 07 pelo EM-02, REQ 10 pelo EM-03 e REQ 11 pelo EM-01 (seção 4).

## 3. Decisões tomadas para este plano

| # | Assunto | Decisão |
|---|---|---|
| E1 | Quem recebe o e-mail de concessão | Quem concedeu, como hoje |
| E2 | Texto do e-mail de vídeo gravado no navegador | Diz que o vídeo **enviado pelo usuário** foi recebido e registrado, que o hash garante a integridade do arquivo e que data e duração são as declaradas por ele (D98) |
| E3 | E-mails fora do documento de requisitos ("você foi adicionado à organização", "um registro foi compartilhado com você") | Ficam como opcionais (EM-04), fora da primeira entrega |
| E4 | E-mail de captura que falhou | Não entra; o requisito só pede a conclusão |

## 4. Itens

### EM-01 — ✅ Confirmação da captura de tela por e-mail (REQ 11)

**Concluído (D121).** Como ficou, depois dos níveis de integridade (D116 a D119): o disparo saiu do `CaptureEvidenceUseCase` para o `EvidenceCaptureCycle.settle()`, que atende os dois níveis da captura de tela (alta, pelo servidor; baixa, quadro enviado pelo navegador). O texto muda com a origem: na alta, "O Veridit capturou a página", com o código HTTP; na baixa, "A captura que você fez foi recebida e registrada", com o endereço declarado. O e-mail também mostra o nível de integridade.

- **Template novo `screenCaptureConfirmed`** em `identity/infra/email/templates/` e no `EmailTemplateData`. Conteúdo, sem anexos (ADR 8): título do registro, id, endereço capturado, data e hora da coleta (UTC do servidor, exibida no horário de Brasília), código HTTP da página, SHA-256 da evidência e o link autenticado para os detalhes no Portal Web. Mesmo layout dos outros (`emailLayout`, `escapeHtml`).
- **Porta nova em `records/domain/`:** `IScreenCaptureNotifier` com `notifyScreenCaptureCompleted(...)`. Separada da `IRecordingNotifier` (princípio I: dados e momentos diferentes).
- **Adaptador em `records/infra/`:** `IdentityScreenCaptureNotifier`, igual ao `IdentityRecordingNotifier` (busca nome e e-mail do usuário no módulo de identidade e enfileira).
- **Disparo:** no `CaptureEvidenceUseCase`, depois que o registro `SCREENSHOT` fica `COMPLETED` e a cobrança é confirmada, para o usuário que capturou. Falha ao enfileirar vai para o log e não desfaz nada (mesmo padrão do `safeNotifyRecording`). A dependência entra opcional no construtor, montada no `app.ts`.
- **Não muda:** a captura em si, a cobrança, o manifesto e o envio de vídeo.

### EM-02 — ✅ Separar concessão de pagamento (pré-requisito da sprint de pagamento)

**Concluído (PR #46, D110 e D115):** a concessão manda `creditsGranted`, e o `paymentConfirmed` vai para quem comprou, quando a compra é aprovada.

- **Template novo `creditsGranted`** ("Créditos concedidos"): organização, quantidade, saldo novo, motivo, quem concedeu, data e link para a carteira.
- **Porta nova em `credits/domain/`:** `ICreditGrantNotifier`, com adaptador `IdentityCreditGrantNotifier`. O `GrantCreditsUseCase` passa a usar essa porta no lugar da `IPaymentConfirmationNotifier`.
- **`paymentConfirmed`** fica reservado para a compra. Seus dados passam a ser os da compra (número, pacote, créditos, valor em reais, saldo novo, forma de confirmação) e o template é ajustado na sprint de pagamento. Até lá, nenhum fluxo o dispara.
- O teste atual de e-mail da concessão passa a conferir o `creditsGranted`.

### EM-03 — ✅ Texto do e-mail de gravação conforme a origem (REQ 10)

**Concluído (D122).** Como ficou: o `recordingConfirmed` recebe a origem (`REMOTE_BROWSER`, `CLIENT_UPLOAD` ou `SERVER_CAPTURE` do fallback oculto) e o nível de integridade, tirados do registro pelo ciclo de cobrança, sem campo novo no banco. `CLIENT_UPLOAD`: "O vídeo que você gravou foi recebido e registrado"; `REMOTE_BROWSER` (gravação em alta, D117, que não existia quando o plano foi escrito): "A gravação feita no navegador do Veridit foi concluída". A duração declarada e a data do recebimento não entraram no e-mail: estão nos detalhes do registro e no PDF.

- `recordingConfirmed` ganha o campo `source` (`SERVER_CAPTURE` ou `CLIENT_UPLOAD`) e muda o texto conforme a origem (E2). No `CLIENT_UPLOAD`: "O vídeo que você gravou foi recebido e registrado", com a data e a duração declaradas e a data do recebimento pelo servidor.
- `IngestUploadedVideoUseCase` passa a origem e a duração ao notificador; o caminho do servidor (`VideoCaptureStrategy`, fallback oculto) passa `SERVER_CAPTURE` e continua como está.

### EM-04 — ⬜ Opcionais (fora da primeira entrega)

- "Você foi adicionado à organização X como Y": reduz o risco aceito na D67 (entrada sem aceite).
- "Um registro foi compartilhado com você" (E-08).
- Cada um seria um template, uma porta e um disparo, no mesmo padrão do EM-01.

## 5. Contrato SOLID

- **S:** um template por e-mail; os casos de uso só chamam a porta.
- **O:** templates entram por registro; o worker e a fila não mudam.
- **I:** uma porta por tipo de aviso (`IScreenCaptureNotifier`, `ICreditGrantNotifier`), em vez de uma interface genérica com tudo.
- **D:** `records` e `credits` não conhecem a fila de e-mails; o adaptador na infra faz a ponte com o módulo de identidade (ADR 4).

## 6. Casos de borda

- Usuário apagado entre a captura e o envio: o adaptador não enfileira e não falha.
- Falha ao enfileirar: log com o id do registro, sem dados pessoais, e a captura continua concluída.
- Captura repetida depois de uma falha: só a que conclui manda e-mail (um por registro concluído).
- Títulos e endereços com HTML: escapados (`escapeHtml`).
- Endereços muito longos: quebra de linha no HTML, como no `recordingConfirmed`.

## 7. Testes

- Templates (padrão de `backend/tests/identity/email/*Template.test.ts`): assunto, texto e HTML com os dados, escape de HTML e ausência de anexos e links públicos.
- Disparo (padrão de `backend/tests/records/recordingConfirmationEmail.test.ts`): captura de tela concluída enfileira um e-mail; captura que falha não enfileira; falha da fila não quebra a captura; concessão enfileira `creditsGranted` e não `paymentConfirmed`; vídeo do cliente usa o texto do modo cliente.
- Manual: capturar uma página e conferir o e-mail no Mailpit.
- Linha de base: anotar as contagens de `npm test` no início da branch; elas não podem cair.

## 8. Fases e commits

Uma branch e um PR (`feat/r2-emails`). *Como ficou: o EM-02 já tinha sido entregue na sprint de pagamento (PR #46), então os commits 3 e 5 não trataram da concessão; os da branch foram template da captura de tela, disparo no ciclo, texto do vídeo por origem, testes, decisões (D121 e D122) e documentação.*

1. `feat(identity): template de confirmacao da captura de tela (REQ 11)`
2. `feat(records): aviso por e-mail ao concluir a captura de tela`
3. `feat(credits): e-mail proprio de concessao de creditos`
4. `fix(identity): texto do e-mail de video gravado no navegador`
5. `test(records): e-mails da captura de tela, da concessao e do video`
6. `docs(decisoes): e-mails do REQ 11, concessao e gravacao no modo cliente`
7. `docs: REQUISITOS_IMPLEMENTADOS com o REQ 11 concluido`

## 9. Critério de pronto

- [x] Uma captura de tela concluída gera o e-mail, com o hash certo e o link do registro (testado até a fila do C05 e o template renderizado; a conferência no Mailpit fica no roteiro de teste manual).
- [x] A concessão manual não manda mais "Pagamento confirmado" (D110).
- [x] O e-mail do vídeo gravado no navegador não diz que o servidor gravou (D122).
- [x] Suítes verdes, decisões registradas e `REQUISITOS_IMPLEMENTADOS.md` atualizado (15 de 15 requisitos, com a compra e o pagamento simulados do PR #46).
