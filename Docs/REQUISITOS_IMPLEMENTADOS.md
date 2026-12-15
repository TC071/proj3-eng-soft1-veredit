# Requisitos Implementados — Veridit (Trabalho III)

> **Disciplina:** Engenharia de Software I (2026.2) — UFBA  
> **Docente:** Prof. Dr. Eduardo Almeida  
> **Arquitetura de Referência:** `Docs/Referência_Arquitetura_Veredit.pdf`  
> **Novos Requisitos:** `Docs/novos_requisitos.md`  
> **ADRs:** `Docs/ADRs Atualizadas.md`

---

## 1. Resumo Quantitativo

- **Requisitos funcionais originais (`REQ 01` a `REQ 15`):** **15 de 15 implementados (100%)** — superando amplamente o mínimo obrigatório de **30% (5 requisitos)** definido em `Docs/Instruções_Trabalho3.pdf`. A compra e o pagamento (REQ 05 e 06) funcionam com **pagamento simulado** por PIX, sem gateway; a opção de pagar pelo Mercado Pago continua no roteiro.
- **Requisitos novos (`Docs/novos_requisitos.md`):** **N1 e N2 implementados integralmente**; **N3 implementado no piloto com isolamento lógico obrigatório** (banco dedicado adiado conforme `Docs/ADRs Atualizadas.md`); **N4 adiado**.

---

## 2. Requisitos Funcionais Originais (`REQ 01` a `REQ 15`)

| ID | Requisito | Status | Componentes | Principais Rotas / Telas |
|---|---|---|---|---|
| **REQ 01** | Cadastrar usuário (advogado e usuário comum) | ✅ Implementado | `C01`, `C02`, `C19` | `POST /api/identity/register` · `/cadastro` (cria organização pessoal na mesma transação) |
| **REQ 02** | Recuperar senha | ✅ Implementado | `C01`, `C04`, `C05` | `POST /api/identity/password/forgot`, `/reset` · `/recuperar-senha`, `/redefinir-senha` (outbox assíncrona + Mailpit) |
| **REQ 03** | Logar no sistema | ✅ Implementado | `C01`, `C03`, `C17` | `POST /api/identity/login`, `GET /api/identity/session` · `/login` |
| **REQ 04** | Sair do sistema | ✅ Implementado | `C01`, `C03`, `C17` | `POST /api/identity/logout` (revogação imediata via `identidade.revoked_tokens`) |
| **REQ 05** | Comprar créditos (pacotes básico, médio, premium) | ✅ Implementado (pagamento simulado, PR #46) | `C06`, `C07`, `C09` | Pacotes básico (10), médio (50) e premium (200) no banco; compra pelo administrador da organização com o faturamento do Apêndice A · `/creditos/comprar` (D110 a D115). A concessão manual (`POST /api/credits/wallet/grants`) continua, atrás de `CREDITS_MANUAL_GRANT_ENABLED` (D114) |
| **REQ 06** | Efetuar pagamento (Mercado Pago / PIX) | ✅ Implementado (PIX simulado, PR #46) | `C08` | PIX estático (BR Code e QR Code) gerado pelo backend; o comprador declara o pagamento ("Já paguei", credita uma única vez) ou cancela; a compra pendente expira (D112, D113). Sem conferência por gateway; Mercado Pago no roteiro |
| **REQ 07** | Confirmar pagamento por e-mail | ✅ Implementado | `C05`, `C09` | Template `paymentConfirmed` (ADR 8) enviado ao comprador quando a compra é aprovada (D115). A concessão manual usa o template próprio `creditsGranted` (D110) |
| **REQ 08** | Iniciar registro de conteúdo (tela ou vídeo) | ✅ Implementado | `C01`, `C10` | `POST /api/records` · `/capturar` (título e referência interna do Apêndice A). `SCREENSHOT` segue para a captura no servidor (`POST /records/:id/capture`); `VIDEO` abre o painel de gravação no navegador e conclui por `POST /records/:id/upload` (D98, D103), nunca por `/capture` |
| **REQ 09** | Concluir gravação de conteúdo (vídeo) | ✅ Implementado (alta e baixa integridade, PR #47) | `C01`, `C11`, `C12` | O usuário grava a própria tela no navegador (`getDisplayMedia` + `MediaRecorder`, WebM, até 2 min, sem áudio) pelo painel de gravação da tela `/capturar` (ou dos detalhes de um registro de vídeo pendente, D105) e envia por `POST /api/records/:recordId/upload` (multipart, até 50 MB). O `IngestUploadedVideoUseCase` valida o arquivo e a data (D99), calcula o SHA-256 por partes, gera o manifesto `CLIENT_UPLOAD` e cobra 1 crédito; detalhes e PDF mostram IP do envio e início/fim/duração da gravação (D100). Coleta **não neutra**: data, duração e URL são declaradas pelo usuário. O modo servidor (`VideoCaptureStrategy`, Puppeteer, com `ffmpeg` no Dockerfile) continua no código como fallback oculto, fora do `CaptureStrategyRegistry` e da interface. **Níveis de integridade (PR #47, D116 a D118):** o descrito acima é a **baixa** integridade; na **alta**, o usuário navega num navegador remoto do servidor, que grava o vídeo e gera o manifesto `REMOTE_BROWSER` (`/api/remote-sessions`, D117) |
| **REQ 10** | Confirmar gravação por e-mail | ✅ Implementado | `C05`, `C10` | Template `recordingConfirmed` (ADR 8, sem anexos) + `IdentityRecordingNotifier` disparado ao concluir gravação `VIDEO`. O texto diz quem gravou: o navegador do Veridit (alta) ou o vídeo enviado pelo usuário (baixa) (D122) |
| **REQ 11** | Concluir captura de tela (e aviso por e-mail) | ✅ Implementado (captura e e-mail) | `C05`, `C11`, `C12`, `C13`, `C09` | **Alta** (PR #47, D116): `POST /api/records/:recordId/capture` (SSRF, HTTP 2xx, SHA-256, `manifest.json`, reserva/confirmação/estorno de créditos). **Baixa** (D118): quadro da tela do usuário em PNG, `POST /api/records/:recordId/upload-screenshot`. Nos dois níveis, e-mail `screenCaptureConfirmed` (ADR 8, sem anexos) ao concluir, com o texto conforme a origem (D121) |
| **REQ 12** | Listar registros realizados | ✅ Implementado | `C01`, `C14` | `GET /api/records?scope=all\|mine\|shared` · `/registros` (título, início, fim, status e aba "Compartilhadas comigo") |
| **REQ 13** | Visualizar detalhes do registro | ✅ Implementado | `C01`, `C12`, `C14` | `GET /api/records/:recordId`, `/file`, `/manifest`, `PATCH /api/records/:recordId` · `/registros/:recordId` |
| **REQ 14** | Gerar relatório do registro (PDF) | ✅ Implementado | `C01`, `C12`, `C15` | `GET /api/records/:recordId/report` (`modules/reports`, PDF 1.4 com Apêndice A e verificação SHA-256) · botão "↓ Relatório (PDF)" |
| **REQ 15** | Gerar arquivo ZIP do registro | ✅ Implementado | `C01`, `C12`, `C16` | `GET /api/records/:recordId/zip` (`NodeZipPackager` com evidência + `manifest.json` + relatório PDF) · botão "↓ Baixar .ZIP" |

---

## 3. Novos Requisitos (`Docs/novos_requisitos.md`)

| ID | Requisito | Decisão (`ADRs Atualizadas.md`) | Status | Onde está implementado |
|---|---|---|---|---|
| **N1** | Múltiplos usuários por organização com papéis fixos (`ADMIN`, `RECORDER`, `VIEWER`) | Fazer | ✅ Implementado | `modules/identity` (`/api/identity/organizations`, `Permissions.ts`, `authorize`), `OrganizationSwitcher.tsx`, `MembersPage.tsx` |
| **N2** | Compartilhamento de créditos e evidências na mesma organização | Fazer | ✅ Implementado | `modules/credits` (`/api/credits/wallet`), `CaptureEvidenceUseCase` + `CreditsWalletAdapter` (reserva/confirmação/estorno), `modules/records` (`/api/records/:id/shares`), `WalletPage.tsx`, `RecordSharingPanel.tsx` |
| **N3** | Isolamento de dados por organização (banco dedicado para órgãos públicos; baixo custo para pequenos clientes) | Isolamento lógico obrigatório no piloto; banco dedicado adiado | ✅ Isolamento lógico implementado | `organization_id` imutável em `evidence_records`, filtro obrigatório no `WHERE` (`PostgresRecordRepository`), validação de isolamento em `tests/integration/isolamento.pg.test.ts` |
| **N4** | Execução na infraestrutura própria da instituição (on-premise) com equivalência probatória | Adiar | ⏳ Adiado | Justificado em `Docs/ADRs Atualizadas.md` |
