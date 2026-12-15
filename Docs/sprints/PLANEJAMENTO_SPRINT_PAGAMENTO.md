# Planejamento — Sprint de Pagamento (REQ 05, 06 e 07 · roteiro R4)

> **Sistema:** Veridit · **Stack:** Node.js 20 + TypeScript (ADR 9), React 18, PostgreSQL 15
> **Status:** planejado, não iniciado.
> **Escopo decidido:** compra de créditos **simulada**. Não há integração com gateway de pagamento. O Veridit gera um PIX (QR Code e código copia e cola) para a chave da plataforma, e o próprio comprador confirma se pagou. Confirmado, o sistema faz tudo o que faria com um pagamento real; não confirmado, a compra é cancelada.
> **Pré-requisito:** item EM-02 de `PLANEJAMENTO_EMAILS.md` (separar o e-mail de concessão do e-mail de pagamento).
> **Requisitos:** `Docs/veridit-req.pdf` (REQ 05, 06, 07, D2 e Apêndice A) e a arquitetura de referência (C06 a C09, ADR 3).
> **Decisões:** os números são conferidos no log na hora de criar (`grep -n '^## D' Docs/decisoes_de_implementacao.md | tail -1`).

## 1. Objetivo

O usuário escolhe um pacote, informa os dados de faturamento, recebe um PIX para pagar e, ao confirmar que pagou, recebe os créditos na carteira da organização **exatamente uma vez**, com o e-mail de confirmação.

Requisitos cobertos:
- **REQ 05:** comprar créditos por pacotes (Apêndice A: nome, quantidade de créditos, valor por crédito, descrição dos benefícios), nos passos selecionar pacote, informar faturamento e pagar. **D2:** básico, médio e premium.
- **REQ 06:** a opção "pela plataforma do Veridit", que gera o QR Code e o código PIX. A opção pelo Mercado Pago **não** entra (seção 9).
- **REQ 07:** e-mail da compra realizada.
- **Apêndice A, dados da compra:** nome completo, e-mail, telefone, CPF, CEP, endereço, número, complemento, bairro, cidade, estado.

## 2. Como está hoje

- **Carteira por organização** (D64, D86 a D90): lançamentos imutáveis `GRANT`, `RESERVE`, `CONFIRM` e `REFUND`; saldo mantido por trigger; `FOR UPDATE` na carteira; todos os membros gastam do mesmo saldo.
- **Concessão manual** `POST /api/credits/wallet/grants` (`credits:grant`, só ADMIN da organização ativa, 1 a 10.000, motivo obrigatório).
- **Brecha (D84):** todo usuário é ADMIN da própria organização pessoal e se autoconcede créditos.
- **E-mail do REQ 07:** a concessão dispara `paymentConfirmed` ("Pagamento confirmado") para quem concedeu, com o motivo como referência. O EM-02 do plano de e-mails troca isso.
- O banco **não aceita** um lançamento de compra: `ck_ledger_type` só permite os quatro tipos acima, e `ck_ledger_record_only_for_captures` exige `record_id` nulo apenas para `GRANT`.
- Não existe catálogo de pacotes nem tabela de compras.

## 3. Decisões tomadas

| # | Assunto | Decisão |
|---|---|---|
| P1 | Pacotes | Básico: 10 créditos a R$ 5,00 por crédito (R$ 50,00). Médio: 50 a R$ 4,50 (R$ 225,00). Premium: 200 a R$ 4,00 (R$ 800,00). Ficam numa migração de dados |
| P2 | Quem compra | O **ADMIN da organização ativa** (permissão nova `credits:purchase`). Os créditos vão para a carteira da organização e servem a todos os membros |
| P3 | Concessão manual | Fica atrás de `CREDITS_MANUAL_GRANT_ENABLED`: ligada por padrão em `development` e desligada em produção (403 com mensagem clara). A compra passa a ser o caminho normal dos créditos |
| P4 | Pagamento | **Simulado**: PIX estático (padrão BR Code do Banco Central) gerado pelo próprio backend, sem chamar API externa, para a chave `gabrielmarcosgmms@outlook.com`. O comprador clica em **"Já paguei"** (a compra é aprovada e creditada) ou **"Cancelar"** (a compra é cancelada). Não há conferência do pagamento |
| P5 | Dados de faturamento (LGPD) | A compra aprovada guarda os dados (comprovante). Nas compras canceladas ou expiradas, telefone e endereço são apagados depois de `DATA_RETENTION_DAYS` (prazo da D56) |
| P6 | E-mail do REQ 07 | `paymentConfirmed` passa a ser só da compra: vai para quem comprou, com o número da compra, o pacote, o valor e a indicação de que o pagamento foi **declarado pelo comprador** |
| P7 | Formulário | Nome e e-mail preenchidos da conta e editáveis; CPF digitado |

Por que o PIX é gerado localmente: a chave escolhida é uma chave PIX comum. A API do Mercado Pago só gera QR Codes que pagam a conta do próprio Mercado Pago, e exigiria conta de desenvolvedor e credenciais. O BR Code estático é um texto padronizado com a chave, o valor e o nome do recebedor, mais um código de verificação (CRC16), e qualquer aplicativo de banco lê.

Consequência aceita, que vai registrada na decisão: como ninguém confere o pagamento, quem clicar em "Já paguei" recebe os créditos. É uma simulação para o piloto, no mesmo espírito da concessão manual. O extrato, a compra e o e-mail marcam a confirmação como **declarada pelo comprador**. Um gateway real entra depois pela mesma porta (seção 5), sem mudar os casos de uso.

## 4. Configuração

Variáveis no `.env` (nunca versionado; os padrões ficam em `config/env.ts` e no `.env.example`):
- `PIX_RECEIVER_KEY` (padrão `gabrielmarcosgmms@outlook.com`);
- `PIX_RECEIVER_NAME` (até 25 caracteres, padrão `VERIDIT`) e `PIX_RECEIVER_CITY` (até 15 caracteres, padrão `SALVADOR`), exigidos pelo padrão BR Code;
- `PURCHASE_EXPIRATION_MINUTES` (padrão 30);
- `CREDITS_MANUAL_GRANT_ENABLED` (P3).

## 5. Arquitetura (contrato SOLID)

Tudo dentro do módulo `credits` (ADR 4: só o esquema `creditos`), separado em domain, usecases e infra.

### 5.1 Domínio (`backend/src/modules/credits/domain/`)

- `CreditPackage` (id, código `BASIC|MEDIUM|PREMIUM`, nome, créditos, preço por crédito em centavos, benefícios, ativo) e `ICreditPackageCatalog` (listar ativos, buscar por id). **S**.
- `BillingDetails`: objeto de valor do Apêndice A com validação (CPF com dígitos verificadores, CEP com 8 dígitos, UF válida, telefone com 10 ou 11 dígitos, tamanhos máximos). A função pura de CPF sai de `identity/domain/Cpf.ts` para `backend/src/shared/domain/cpf.ts`, e o arquivo de `identity` passa a reexportar, sem mudar comportamento.
- `Purchase`: id, organização, comprador, **cópia do pacote no momento da compra** (nome, créditos, preço por crédito, total em centavos), faturamento, meio (`PIX`), status (`PENDING|APPROVED|CANCELLED|EXPIRED`), forma de confirmação (`SELF_DECLARED`), dados do PIX (código copia e cola e identificador da transação), validade e datas. Transições só a partir de `PENDING`.
- `IPurchaseRepository`: criar, buscar por id da organização, transição condicional (`UPDATE ... WHERE status = 'PENDING'`), listar pendentes vencidas.
- `IPaymentMethodGateway`: `start(purchase) → PaymentInstructions` (para o PIX: código copia e cola e QR Code). **O e L**: um gateway real (Mercado Pago, por exemplo) entra depois como outra implementação.
- `IPixPayloadBuilder`: monta o BR Code a partir da chave, do nome, da cidade, do valor e do identificador. Função pura, testável sem nada externo. **S**.
- `ICreditPurchaseLedger`: `creditPurchase(organizationId, purchaseId, credits, buyerId)`, idempotente. Porta nova; o `IWalletRepository` não muda. **I**.
- `IPaymentConfirmationNotifier`: já existe; passa a receber os dados da compra (EM-02).
- Erros: `PackageNotFoundError`, `PurchaseNotFoundError`, `BillingValidationError`, `PurchaseNotPendingError` (já aprovada, cancelada ou expirada), `BalanceCeilingError` (teto da D89).

### 5.2 Casos de uso (`backend/src/modules/credits/usecases/`), um por operação

- `ListCreditPackagesUseCase`.
- `CreatePurchaseUseCase`: valida pacote e faturamento, confere o teto do saldo (D89), cria a compra `PENDING` com a cópia do pacote e a validade, e pede ao gateway as instruções de pagamento.
- `GetPurchaseUseCase`: o comprador ou um ADMIN da organização consulta a compra. Compra de outra organização: 404 (padrão D02). Compra pendente vencida aparece como `EXPIRED`.
- `ConfirmPurchaseUseCase` ("Já paguei"): numa **única transação**, faz a transição `PENDING → APPROVED` e grava o lançamento `PURCHASE`; depois do commit, enfileira o e-mail (falha no e-mail não desfaz nada). Duplo clique ou dois pedidos ao mesmo tempo: o segundo recebe 409 e nada é creditado de novo. Compra vencida: 409 com mensagem clara.
- `CancelPurchaseUseCase` ("Cancelar"): `PENDING → CANCELLED`. Nada é creditado.
- `ExpirePurchasesUseCase`: marca como `EXPIRED` as pendentes vencidas e apaga telefone e endereço das canceladas e expiradas antigas (P5). Roda no timer que já existe para a retenção de dados (D56) no `server.ts`.
- `GrantCreditsUseCase` **não muda**; a trava da P3 fica na rota.

### 5.3 Infra (`backend/src/modules/credits/infra/`)

- `PostgresCreditPackageCatalog` e `PostgresPurchaseRepository`.
- `PostgresWalletRepository` passa a implementar também `ICreditPurchaseLedger` (método novo, métodos antigos intactos), com a trava `FOR UPDATE` da D88.
- `BrCodePixPayloadBuilder`: monta o payload EMV do PIX estático (campos 00, 26 com `br.gov.bcb.pix` e a chave, 52, 53 = 986, 54 = valor, 58 = BR, 59 = nome, 60 = cidade, 62 com o identificador da transação de até 25 caracteres, e 63 com o CRC16-CCITT).
- `StaticPixGateway` (implementa `IPaymentMethodGateway`): usa o builder e gera a imagem do QR Code em `data:image/png;base64` com a biblioteca `qrcode` (dependência nova do backend; o frontend só mostra a imagem).
- Rotas e controller (`PurchasesController`, que só traduz HTTP), schemas zod em `creditsSchemas.ts`, middleware da P3 na rota de concessão.
- Montagem por injeção no `app.ts`; configuração nova em `config/env.ts`.

### 5.4 Banco (migração nova em `backend/migrations/`, esquema `creditos`)

- `creditos.credit_packages`, com os três pacotes da P1. Valores em **centavos** (`INTEGER`).
- `creditos.purchases`: campos acima, `CHECK` de status, total igual a créditos × preço por crédito.
- `creditos.ledger_entries`:
  - coluna `purchase_id` (nula fora de compra);
  - `ck_ledger_type` passa a aceitar `PURCHASE`, sempre com `amount > 0`;
  - `record_id` nulo se e somente se o tipo for `GRANT` ou `PURCHASE`; `purchase_id` preenchido se e somente se o tipo for `PURCHASE`;
  - **índice único** em `purchase_id` para `PURCHASE`: a barreira final contra crédito em dobro.
- Migração idempotente, testada contra o banco com dados (padrão C-05). A permissão `credits:purchase` entra na matriz de `Permissions.ts` (ADMIN).

### 5.5 Rotas

| Método e rota | Permissão | Respostas |
|---|---|---|
| `GET /api/credits/packages` | `credits:read` | 200 com os pacotes ativos |
| `POST /api/credits/purchases` `{ packageId, billing }` | `credits:purchase` | 201 com a compra, o código copia e cola, o QR Code e a validade; 400 validação; 404 pacote |
| `GET /api/credits/purchases/:id` | comprador ou ADMIN da organização ativa | 200; 404 se de outra organização |
| `POST /api/credits/purchases/:id/confirm` | o comprador ou ADMIN | 200 com o saldo novo; 409 se não estiver pendente ou se venceu |
| `POST /api/credits/purchases/:id/cancel` | o comprador ou ADMIN | 200; 409 se não estiver pendente |
| `GET /api/credits/purchases` | `credits:statement` | compras da organização (opcional) |
| `POST /api/credits/wallet/grants` | `credits:grant` + P3 | 403 quando a concessão manual está desligada |

O extrato (`GET /wallet/entries`) passa a mostrar `PURCHASE` com o número da compra e a marca "pagamento declarado pelo comprador".

## 6. Casos de borda (cada um com código e teste)

- Duplo clique em "Já paguei" ou dois pedidos simultâneos: credita uma vez (transição condicional e índice único).
- "Já paguei" depois de "Cancelar", ou o contrário: 409, nada muda.
- Confirmar uma compra vencida: 409 "A compra expirou; faça uma nova".
- Compra que levaria o saldo acima do teto (D89): recusada na criação.
- Comprador removido da organização antes de confirmar: um ADMIN atual ainda pode confirmar ou cancelar; o comprador removido recebe 404.
- Organização sem carteira: o crédito cria a carteira (D87).
- Faturamento inválido (CPF, CEP com letras, UF inexistente, campos enormes): 400 com a mensagem do campo.
- Pacote desativado entre a tela e o envio: 404 com mensagem clara.
- O BR Code tem de passar na validação de um aplicativo de banco real (teste manual com a leitura do QR, sem pagar) e no teste do CRC.
- Nada de CPF, endereço ou telefone nos logs.
- Concessão manual desligada: a tela da carteira esconde o formulário (o backend é quem garante).

## 7. Testes

- **Unitários** (padrão de `backend/tests/credits/`): BR Code com vetor conhecido e CRC; validação de faturamento e CPF; `ConfirmPurchaseUseCase` e `CancelPurchaseUseCase` com dublês (pendente, já aprovada, cancelada, vencida, outra organização); expiração com relógio falso; trava da P3.
- **Integração PostgreSQL** (`TEST_POSTGRES_DB=veridit_teste`): migração; crédito exatamente uma vez com confirmações concorrentes; índice único; transições condicionais.
- **Ponta a ponta do escritório:** continua passando, e ganha o caminho comprar → confirmar → capturar com o crédito comprado.
- **Frontend** (sem jsdom, D104): service da compra e regras de estado da tela de pagamento.
- Linha de base: anotar as contagens de `npm test` do backend e do frontend no início da branch; elas não podem cair.

## 8. Frontend

- `/creditos/comprar` (Tela 9): cards dos pacotes com créditos, preço por crédito, total e benefícios.
- Formulário de faturamento (Apêndice A) com máscara de CPF, CEP e telefone.
- `/creditos/compras/:id` (Tela 10): QR Code, botão de copiar o código PIX, valor, validade restante e os botões **"Já paguei"** e **"Cancelar"**, com confirmação antes de cada um. Um aviso explica que o pagamento é confirmado pelo próprio comprador.
- Tela 11 (confirmado): créditos recebidos e saldo atualizado (`refreshBalance`).
- Item "Comprar créditos" na sidebar (D106) e botão na tela Carteira, só para quem tem `credits:purchase`.

## 9. Fora do escopo

- Integração com o Mercado Pago ou outro gateway (Checkout Pro, webhook, reconciliador). A porta `IPaymentMethodGateway` deixa o caminho aberto.
- Conferir se o PIX foi pago de fato (exigiria um PSP ou banco com API).
- Estorno, nota fiscal, boleto, parcelamento, cupons, assinatura.
- Cota de créditos por membro.
- Mudança em ADR.

## 10. Fases e commits

Uma branch e um PR (`feat/r4-compra-creditos`), porque a funcionalidade cruza backend e frontend.

1. `refactor(shared): validacao de CPF compartilhada entre modulos`
2. `feat(credits): pacotes, compras e lancamento PURCHASE no banco`
3. `feat(credits): PIX estatico (BR Code) e QR Code da compra`
4. `feat(credits): casos de uso de compra, confirmacao, cancelamento e expiracao`
5. `feat(credits): rotas de compra e trava da concessao manual`
6. `test(credits): compra exatamente uma vez, BR Code e expiracao`
7. `feat(frontend): pacotes e faturamento da compra de creditos`
8. `feat(frontend): tela de pagamento PIX com confirmacao e cancelamento`
9. `test(frontend): service e estado da compra`
10. `docs(decisoes): compra de creditos simulada com PIX`

Decisões a abrir: pacotes e compra (P1, P2, P7); pagamento simulado com PIX estático e confirmação declarada (P4); crédito exatamente uma vez e expiração; concessão manual atrás de variável (P3), fechando a D84; retenção dos dados de faturamento (P5) e e-mail para o comprador (P6).

## 11. Critério de pronto

- Comprar um pacote mostra um QR Code que um aplicativo de banco reconhece, com a chave e o valor certos.
- "Já paguei" credita a organização uma vez, manda o e-mail e aparece no extrato como compra declarada; "Cancelar" não credita.
- Confirmações concorrentes não duplicam créditos (teste de integração).
- Compras vencidas não podem ser confirmadas.
- Concessão manual desligada em produção e ligada em development.
- Suítes verdes (unitário, PostgreSQL, ponta a ponta, frontend e build) e decisões registradas.
