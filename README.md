# Veridit — Sistema de Prova Digital na Web

> **Engenharia de Software I — 2026.2**  
> **Universidade Federal da Bahia (UFBA) — Instituto de Computação**  
> **Docente:** Prof. Dr. Eduardo Almeida  
> **Trabalho III:** Implementação de 30% dos Requisitos do Sistema Baseado em Arquitetura de Serviços  

---

## 📌 Sumário

1. [Sobre o Projeto](#-sobre-o-projeto)
2. [Escopo Implementado (Requisitos Originais + Evolução)](#-escopo-implementado-requisitos-originais--evolução)
3. [Níveis de Integridade da Coleta](#-níveis-de-integridade-da-coleta)
4. [Arquitetura de Referência e Componentes](#-arquitetura-de-referência-e-componentes)
5. [Aplicação dos Princípios SOLID](#-aplicação-dos-princípios-solid)
6. [Decisões Arquiteturais (ADRs)](#-decisões-arquiteturais-adrs)
7. [Instruções para Execução do Sistema](#-instruções-para-execução-do-sistema)
   - [Pré-requisitos](#pré-requisitos)
   - [Execução com Docker Compose (Recomendado)](#execução-com-docker-compose-recomendado)
   - [Execução Local](#execução-local)
8. [Documentos de Planejamento](#-documentos-de-planejamento)
9. [Mapeamento e Rastreabilidade](#-mapeamento-e-rastreabilidade)
10. [Contribuição](#-contribuição)
11. [Equipe](#-equipe)

---

## 📖 Sobre o Projeto

O **Veridit** é uma plataforma web voltada para a coleta, validação e custódia de conteúdos publicados na internet para servir como **prova documental digital** com validade probatória em processos judiciais ou extrajudiciais.

O usuário (advogados ou cidadãos comuns) indica uma URL de interesse e escolhe o **nível de integridade** da coleta. Na **alta integridade**, quem coleta é o servidor do Veridit: a captura de tela roda num navegador automatizado (*headless*) isolado, e a gravação de vídeo usa um **navegador remoto** que roda no servidor e que o usuário controla pela própria tela. Na **baixa integridade**, a coleta é feita pela janela do navegador do usuário, o que funciona em qualquer site, inclusive com o login dele. Em todos os casos, a plataforma gera um manifesto com metadados (data/hora em UTC, endereço IP, User-Agent, cabeçalhos de rede quando o servidor coleta) e calcula o **hash criptográfico (SHA-256)** para assegurar a inviolabilidade e a cadeia de custódia da evidência.

---

## 🎯 Escopo Implementado (Requisitos Originais + Evolução)

Conforme estabelecido nas instruções do **Trabalho III** (`Docs/Instruções_Trabalho3.pdf`), a equipe entregou a fatia inicial de **30% dos requisitos funcionais (5 requisitos)** e evoluiu a solução para cobrir os requisitos originais e os novos requisitos organizacionais definidos em [`Docs/novos_requisitos.md`](Docs/novos_requisitos.md) e [`Docs/ADRs Atualizadas.md`](Docs/ADRs%20Atualizadas.md). A compra de créditos (REQ 05 e 06) está implementada com **pagamento simulado** por PIX, sem gateway. Os e-mails de confirmação (REQ 07, 10 e 11) estão concluídos, inclusive o da captura de tela (ver [`PLANEJAMENTO_EMAILS.md`](Docs/sprints/PLANEJAMENTO_EMAILS.md)). Fica pendente a opção de pagar pelo Mercado Pago (REQ 06). A tabela abaixo resume os principais; a lista completa e rastreável está em [`Docs/REQUISITOS_IMPLEMENTADOS.md`](Docs/REQUISITOS_IMPLEMENTADOS.md).

| ID | Requisito | Descrição | Componentes Envolvidos |
|---|---|---|---|
| **REQ 01** | **Cadastrar usuário** | Cadastro de usuário comum e advogado com validação de CPF (dígito verificador), e-mail único, OAB e criação automática da organização pessoal. | `C02`, `C19` |
| **REQ 02** | **Recuperar senha** | Fluxo completo com token de uso único (hash SHA-256), validade de 30 min, envio assíncrono via caixa de saída (`email_outbox` + Mailpit) e corte de sessões abertas. | `C04`, `C05` |
| **REQ 03** | **Logar no sistema** | Autenticação com bcrypt e JWT assinado contendo `jti`, versão de sessão (`sv`) e organização ativa (`org`). | `C03`, `C17` |
| **REQ 04** | **Sair do sistema** | Revogação imediata do token na API via lista de bloqueio (`identidade.revoked_tokens`). | `C03`, `C17` |
| **REQ 05 e 06** | **Comprar e pagar créditos** | Pacotes básico (10 créditos), médio (50) e premium (200); faturamento do Apêndice A; PIX estático (BR Code e QR Code) gerado pelo backend; o comprador confirma ("Já paguei", credita uma única vez) ou cancela. Pagamento **simulado**, sem conferência por gateway (D110 a D115). | `C06`, `C07`, `C08`, `C09` |
| **REQ 08** | **Iniciar registro de conteúdo** | Submissão de URL (com proteção SSRF), título (Apêndice A), referência interna e **nível de integridade** (alta ou baixa) na organização ativa. | `C10`, `C01` |
| **REQ 09** | **Concluir gravação de conteúdo (vídeo)** | **Alta:** navegador remoto no servidor, controlado pelo usuário e gravado pelo servidor (WebM, até 2 min), com URLs visitadas, cabeçalhos e horários no manifesto (D117). **Baixa:** gravação no navegador do usuário (`getDisplayMedia` + `MediaRecorder`) e envio por `POST /api/records/:recordId/upload` (D98). Ao concluir, e-mail de confirmação (REQ 10) que diz quem gravou (D122). | `C01`, `C05`, `C11`, `C12` |
| **REQ 11** | **Concluir captura de tela** | **Alta:** captura em navegador headless isolado, validação HTTP 2xx, hash SHA-256 e `manifest.json`. **Baixa:** um quadro da aba escolhida pelo usuário, enviado em PNG (`POST /api/records/:recordId/upload-screenshot`, D118). Em ambos, cobrança na carteira (reserva → confirmação ou estorno) e e-mail de confirmação, com o texto conforme a origem (D121). | `C05`, `C09`, `C11`, `C12`, `C13` |
| **REQ 12** | **Listar registros realizados** | Livro de registros da organização ativa com filtros (`Todos`, `Meus registros`, `Compartilhadas comigo`) e campos do Apêndice A. | `C14`, `C01` |
| **REQ 13** | **Visualizar detalhes do registro** | Exibição da prova, verificação em tempo real dos hashes SHA-256 (PNG e manifesto), download protegido e edição de anotações fora do hash. | `C14`, `C12`, `C01` |
| **N1** | **Organizações e papéis fixos** | Criação de organizações de equipe, gestão de membros e matriz de permissões (`ADMIN`, `RECORDER`, `VIEWER`) aplicada no backend e espelhada no frontend. | `C02`, `C03`, `C17` |
| **N2** | **Créditos e evidências compartilhados** | Carteira de créditos por organização com extrato imutável e compartilhamento explícito de evidências (membro ou organização inteira) sem copiar arquivos nem alterar o hash. | `C09`, `C10`, `C12`, `C14` |
| **N3** | **Isolamento lógico por organização** | Todas as consultas de registros e carteiras isoladas por `organization_id` no banco (banco dedicado para instituições públicas adiado conforme `Docs/ADRs Atualizadas.md`). | `C19`, `C10`, `C14` |

---

## 🔐 Níveis de Integridade da Coleta

Ao criar um registro, o usuário escolhe o tipo (captura de tela ou vídeo) e o nível de integridade (D116). O nível aparece como selo na listagem, nos detalhes, no relatório PDF e no ZIP.

| | **Alta integridade** (o Veridit coleta) | **Baixa integridade** (o navegador do usuário coleta) |
|---|---|---|
| **Captura de tela** | Navegador headless no servidor (`ScreenshotCaptureStrategy`) | Quadro da aba ou janela escolhida pelo usuário (`getDisplayMedia`), em PNG |
| **Vídeo** | Navegador remoto no servidor, controlado pelo usuário por WebSocket e gravado pelo servidor | Gravação no navegador do usuário (`MediaRecorder`, WebM) |
| **Manifesto (`source`)** | `SERVER_CAPTURE` ou `REMOTE_BROWSER` | `CLIENT_UPLOAD` |
| **O que garante** | Integridade do arquivo (SHA-256) e neutralidade: IP, cabeçalhos e horário são do servidor, e o usuário não tem acesso ao ambiente que renderiza a página | Integridade do arquivo (SHA-256); data, endereço e conteúdo são declarados pelo usuário |
| **Limitações** | Alguns sites bloqueiam navegadores automatizados ou pedem verificação extra a partir do IP do servidor | Não funciona em celular (sem `getDisplayMedia`) |

Cada combinação custa 1 crédito. No navegador remoto, o que o usuário digita (inclusive senhas) passa pelo servidor sem ser registrado em log, e a sessão é destruída ao terminar (D01, D117). A proposta de texto para a ADR 7 em dois níveis está na D120 e será levada à equipe.

---

## 🏛 Arquitetura de Referência e Componentes

O projeto segue a **Arquitetura Baseada em Serviços** (*Service-Based Architecture*, Richards & Ford, Cap. 13), integrando serviços desacoplados em torno de seus respectivos subdomínios:

- **Frontend:** Portal Web SPA em **React 18 + Vite + TypeScript** (`C01`), com seletor de organização ativa, painel lateral de navegação e telas de Captura (com escolha do nível de integridade, navegador remoto e captura pelo navegador), Livro de Registros, Detalhes/Compartilhamento, Organização, Carteira, Compra de Créditos e Recuperação de Senha.
- **Serviço de Identidade (`modules/identity`):** Cadastro, autenticação JWT com organização ativa, revogação de tokens, recuperação de senha, envio assíncrono de e-mails (`email_outbox`) e gestão de organizações/membros/papéis (`C02`, `C03`, `C04`, `C05`, `C17`).
- **Serviço de Créditos (`modules/credits`):** Catálogo de pacotes, compras com faturamento e PIX simulado, carteira por organização, extrato imutável (`GRANT`, `PURCHASE`, `RESERVE`, `CONFIRM`, `REFUND`), bloqueio transacional e regras de saldo no banco (`C06`, `C07`, `C08`, `C09`).
- **Serviço de Registros & Captura (`modules/records`):** Ciclo de vida da prova, níveis de integridade, proteção SSRF, navegador automatizado (Puppeteer), navegador remoto com canal WebSocket (`/api/remote-sessions`), recebimento de capturas feitas no navegador do usuário, cálculo SHA-256, `manifest.json` e compartilhamento explícito (`C10`, `C11`, `C12`, `C13`, `C14`).
- **Banco de Dados:** **PostgreSQL 15** com isolamento por *schemas* (`identidade`, `creditos`, `registros`) e 14 migrações SQL idempotentes (`node-pg-migrate`) conforme **ADR 4**.

> **Stack dos serviços (ADR 9):** todos os módulos de serviço (`identity`, `credits` e `records`) são escritos em **Node.js 20 + TypeScript** (Express), substituindo o Laravel previsto na arquitetura original para Identidade e Créditos. O isolamento estrito de subdomínios, os *schemas* separados no PostgreSQL e a comunicação entre módulos apenas por portas/adaptadores de domínio foram preservados.

---

## 💎 Aplicação dos Princípios SOLID

A implementação orienta-se estritamente pelos princípios de design orientado a objetos **SOLID**. A tabela abaixo detalha onde cada princípio foi empregado e sua fundamentação:

| Princípio | Onde foi aplicado no código | Justificativa de Engenharia |
|---|---|---|
| **S** — *Single Responsibility Principle* (Responsabilidade Única) | Cada operação tem um caso de uso dedicado (`RegisterUserUseCase`, `CaptureEvidenceUseCase`, `IngestUploadedVideoUseCase`, `IngestUploadedScreenshotUseCase`, `CompleteRemoteRecordingUseCase`, `ListRecordsUseCase`, `ShareRecordUseCase`, `GrantCreditsUseCase`, `CreatePurchaseUseCase`, `ConfirmPurchaseUseCase`). O ciclo comum de trava, reserva, conclusão ou estorno e aviso fica num colaborador único (`EvidenceCaptureCycle`, D119). Os controllers só traduzem HTTP, sem acessar repositórios nem storage diretamente (`C-10`). | Cada classe possui um único motivo para mudar; alterações de captura, hash, armazenamento ou cobrança não se contaminam. |
| **O** — *Open/Closed Principle* (Aberto/Fechado) | `ICaptureStrategy` + `CaptureStrategyRegistry` (`ScreenshotCaptureStrategy` registrada para `'SCREENSHOT'`); `CaptureModeCatalog` com as combinações de tipo e nível de integridade (D116); `IPaymentMethodGateway` (`StaticPixGateway`); registro de templates de e-mail em `identity/infra/email/templates/`. | Novos formatos de captura, níveis, meios de pagamento e templates de e-mail entram por extensão. Cada modo de coleta (servidor, navegador remoto, vídeo e quadro enviados pelo usuário) é um caso de uso irmão, sem modificar os existentes; a `VideoCaptureStrategy` fica no código como fallback oculto, fora do registry. |
| **L** — *Liskov Substitution Principle* (Substituição de Liskov) | Implementações intercambiáveis de `IStorageProvider` (`LocalStorageProvider`; extensível para `CloudStorageProvider`), `IEmailQueue` (`PostgresEmailOutbox`; substituível por BullMQ/Redis), `IEmailSender` (`SmtpEmailSender` e `ConsoleEmailSender`) e repositórios. | Os casos de uso e workers operam sobre contratos sem checagens de tipo concreto, permitindo trocar infraestrutura ou usar dublês em memória nos testes. |
| **I** — *Interface Segregation Principle* (Segregação de Interfaces) | `ITokenGenerator` (`LoginUseCase`/`SessionIssuer`) separado de `IAuthTokenVerifier` (`authMiddleware` e canal do navegador remoto); `IUserDirectory` separado de `IOrganizationDirectory`; no navegador remoto, a tela ao vivo (`IRemoteScreen`) separada da gravação (`IRemoteRecorder`); `ICreditPurchaseLedger` separado de `IWalletRepository`; `ICreditGrantNotifier` separado de `IPaymentConfirmationNotifier`; `ICreditWallet`, `IPasswordHasher`, `IIntegrityHasher`, `ITokenRevocationList`. | Nenhum componente cliente depende de métodos que não utiliza, reduzindo acoplamento entre subdomínios. |
| **D** — *Dependency Inversion Principle* (Inversão de Dependência) | Todos os casos de uso dependem exclusivamente de interfaces do `domain`. A comunicação entre módulos respeita a ADR 4 por adaptadores (`IdentityUserDirectory`, `IdentityOrganizationDirectory`, `IdentityMemberDirectory`, `CreditsWalletAdapter`), todos montados por injeção de dependência em `backend/src/app.ts`. | O núcleo de negócio não conhece Express, `pg`, Puppeteer, WebSocket, `ffmpeg`, bcrypt ou nodemailer, e pode ser migrado para serviços físicos separados trocando apenas os adaptadores. |

---

## ⚖️ Decisões Arquiteturais (ADRs)

As decisões arquiteturais originais constam em [`Docs/Referência_Arquitetura_Veredit.pdf`](Docs/Referência_Arquitetura_Veredit.pdf), e a lista atualizada para a sprint de evolução consta em [`Docs/ADRs Atualizadas.md`](Docs/ADRs%20Atualizadas.md):

- **ADR 1:** Estilo arquitetural baseado em serviços.
- **ADR 2 (alterada):** Autenticação JWT com contexto organizacional (`org`, `jti`, `sv`).
- **ADR 3:** Características prioritárias: Segurança, Integridade dos Dados, Confiabilidade em Transações e Escalabilidade.
- **ADR 4 (alterada):** PostgreSQL compartilhado com isolamento lógico por organização no piloto (esquemas `identidade`, `creditos`, `registros`).
- **ADR 5 (alterada):** Autorização por vínculo organizacional e operação (`Permissions.ts` + `authorize` + lista de bloqueio).
- **ADR 6:** Interface Web SPA em React.
- **ADR 7 (alterada):** Integridade de evidências compartilhadas e exportadas com SHA-256 e `manifest.json`.
- **ADR 8:** Envio assíncrono de e-mails centralizado no serviço de Identidade.
- **ADR 9 (nova):** Node.js + TypeScript nos módulos de Identidade, Créditos e Registros.
- **ADR 10 (nova):** Organizações, vínculos e papéis fixos (`ADMIN`, `RECORDER`, `VIEWER`).
- **ADR 11 (nova):** Carteira de créditos por organização e compartilhamento explícito de evidências.

> ⚠️ **Atenção quanto a desvios arquiteturais:** Conforme as regras da disciplina (`Docs/Instruções_Trabalho3.pdf`), a criação, edição ou alteração formal de status das ADRs ocorre **presencialmente em sala de aula nas sessões supervisionadas**, com o "de acordo" da equipe. As decisões técnicas complementares de implementação estão registradas em [`Docs/decisoes_de_implementacao.md`](Docs/decisoes_de_implementacao.md) (D01 a D120).

---

## 🚀 Instruções para Execução do Sistema

### Pré-requisitos
- [Git](https://git-scm.com/)
- [Docker](https://www.docker.com/) e [Docker Compose](https://docs.docker.com/compose/) (versão 2.x ou superior)
- *Ou para execução local:* [Node.js](https://nodejs.org/) **20** (mesma versão das imagens Docker; o `bcrypt` 5.1.1 pode não ter binário pronto para versões mais novas) e [PostgreSQL](https://www.postgresql.org/) (v14+), ou só o Postgres pelo Docker

---

### Execução com Docker Compose (Recomendado)

1. Clone o repositório:
   ```bash
   git clone <URL_DO_REPOSITORIO>
   cd <NOME_DO_DIRETORIO>
   ```

2. Configure as variáveis de ambiente a partir do arquivo de exemplo e **defina o `JWT_SECRET`**:
   ```bash
   cp .env.example .env
   # gere um segredo e coloque em JWT_SECRET= no .env
   openssl rand -hex 32
   ```
   No Docker o backend roda com `NODE_ENV=production` e **não sobe** se o `JWT_SECRET` estiver vazio, tiver menos de 32 caracteres ou for o valor de exemplo antigo (`super_secret_jwt_key_...`): o log do container `veridit-backend` mostra o motivo.

3. Construa as imagens e inicie os serviços:
   ```bash
   docker compose up --build
   ```

4. Acesse as aplicações:
   - **Frontend (Web App):** `http://localhost:3000`
   - **API / Gateway:** `http://localhost:8000`
   - **E-mails enviados (Mailpit):** `http://localhost:8025`

> Ao subir, o container do backend aplica as **migrações do banco** pendentes (`backend/migrations/`) antes de iniciar o servidor. Se alguma migração falhar, o backend não sobe e o motivo aparece no log do container.

> **E-mails (C05, ADR 8):** no compose, todos os e-mails do sistema vão para o **Mailpit**, um servidor de e-mail de desenvolvimento que não entrega nada para a internet. Para ver o que foi enviado, abra `http://localhost:8025`. Para usar um provedor real, defina `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` e `MAIL_FROM` no `.env`. Fora de `NODE_ENV=development`, o backend não sobe sem `SMTP_HOST`.

> **Recuperação de senha (REQ 02):** na tela de login, "Esqueci minha senha" pede o e-mail e envia um link de redefinição, que vale por 30 minutos (`PASSWORD_RESET_TTL_MINUTES`) e só pode ser usado uma vez. No compose, o e-mail chega no Mailpit. O link é montado com `FRONTEND_URL` (padrão `http://localhost:3000`), que é obrigatório fora de `NODE_ENV=development`. Se houver um proxy reverso na frente do backend, defina `TRUST_PROXY` com o número de proxies, para o limite de pedidos por IP enxergar o IP real de cada cliente. Ao redefinir a senha, as sessões abertas do usuário em qualquer dispositivo são encerradas. Os links antigos (com o IP de quem pediu) e os e-mails já enviados são apagados depois de 30 dias (`DATA_RETENTION_DAYS`).

> **Sair do sistema (REQ 04):** o "Sair" revoga o token na API (`POST /api/identity/logout`). A partir daí, qualquer requisição com aquele token recebe 401, mesmo antes de ele expirar. A lista de tokens revogados fica na tabela `identidade.revoked_tokens`.

> **Compra de créditos (REQ 05 e 06):** em "Comprar créditos", o administrador da organização escolhe um pacote, informa o faturamento e recebe um PIX (QR Code e código copia e cola) para a chave configurada em `PIX_RECEIVER_KEY`. O pagamento é **simulado**: "Já paguei" credita a organização e manda o e-mail; "Cancelar" encerra a compra. A compra pendente expira em `PURCHASE_EXPIRATION_MINUTES` (padrão 30). A concessão manual de créditos pode ser desligada com `CREDITS_MANUAL_GRANT_ENABLED=false`; sem valor, ela fica ligada fora de `NODE_ENV=production` e desligada em produção (D114).

> **Navegador remoto (vídeo em alta integridade):** controlado por `REMOTE_BROWSER_ENABLED` (ligado por padrão no `docker compose` e em `development`). Os limites são configuráveis: `REMOTE_BROWSER_MAX_SESSIONS` (sessões simultâneas, padrão 3, uma por usuário) e `REMOTE_BROWSER_MAX_RECORDING_SECONDS` (padrão 120). A gravação usa o `ffmpeg`, já instalado na imagem do backend. Desligado, a opção de vídeo em alta integridade aparece desabilitada.

> O build do backend baixa o Chrome usado pelo Puppeteer. Em algumas redes esse download trava ou cai (`ECONNRESET`); se acontecer, rode o build de novo ou use outra rede.

---

### Execução Local

Caso prefira rodar diretamente no seu ambiente de desenvolvimento:

1. **Suba o banco de dados PostgreSQL e o Mailpit (isolados via Docker):**
   ```bash
   docker compose up -d postgres mailpit
   ```

2. **Inicie o Backend:**
   ```bash
   cd backend
   npm install
   npm run migrate
   npm run dev
   ```
   *O backend estará acessível em `http://localhost:8000`.*

   Para o vídeo em alta integridade (navegador remoto) fora do Docker, o `ffmpeg` precisa estar instalado e no `PATH`.

   O `npm run migrate` aplica as migrações pendentes do banco. Rode-o na primeira vez e sempre que baixar uma versão com migração nova (arquivos em `backend/migrations/`); sem isso, telas como o livro de registros falham por falta de colunas.

   Sem `NODE_ENV` definido, o backend roda como `development` e aceita subir sem `JWT_SECRET`, usando um segredo de desenvolvimento (com um aviso no console). Com qualquer outro `NODE_ENV` (`production`, `test`...), o `JWT_SECRET` é obrigatório. As variáveis são lidas de um `.env` na pasta `backend/` ou do ambiente.

   **E-mails:** para mandá-los ao Mailpit, defina `SMTP_HOST=localhost` (e `SMTP_PORT=1025`) no `.env` do backend; a caixa de entrada fica em `http://localhost:8025`. Sem `SMTP_HOST`, em `development` os e-mails são só escritos no terminal do backend.

   **Testes:**
   - `npm test` roda os testes unitários do backend (Vitest, sem banco nem rede).
   - `TEST_POSTGRES_DB=veridit_teste npm test` roda a suíte completa (unitários + 15 suítes de integração no PostgreSQL: regras do banco, organizações, sessões, autorização, isolamento lógico, carteira, compra de créditos, captura com créditos, níveis de integridade, envio de vídeo, compartilhamento e recuperação de senha).
   - `TEST_POSTGRES_DB=veridit_teste npm run test:e2e` executa o fluxo ponta a ponta do escritório (`fluxoEscritorio.e2e.pg.test.ts`).

3. **Inicie o Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   *O frontend estará acessível em `http://localhost:3000`.* Para apontar para outro backend, defina `VITE_API_URL` (padrão `http://localhost:8000/api`).

> **Testando a captura:** o domínio `example.com` não resolve em algumas redes, e a captura dele falha por isso, não por defeito do sistema. Para testar, use outro site, como `https://github.com`.

---

## 📑 Documentos de Planejamento

Para mais detalhes sobre as justificativas de engenharia, cronograma e estratégia de defesa na aula supervisionada, consulte os documentos em [`Docs/sprints/`](Docs/sprints/):
* [Planejamento de Implementação — Sprint 30% dos Requisitos](Docs/sprints/PLANEJAMENTO_SPRINT_30.md) (concluído)
* [Planejamento — Sprint de Correções](Docs/sprints/PLANEJAMENTO_SPRINT_CORRECOES.md)
* [Planejamento — Sprint de Evolução (além dos 30%)](Docs/sprints/PLANEJAMENTO_SPRINT_EVOLUCAO.md)
* [Planejamento — Recuperar Senha](Docs/sprints/PLANEJAMENTO_RECUPERAR_SENHA.md)
* [Planejamento — Sprint de Pagamento (compra de créditos simulada)](Docs/sprints/PLANEJAMENTO_SPRINT_PAGAMENTO.md)
* [Planejamento — E-mails do sistema](Docs/sprints/PLANEJAMENTO_EMAILS.md)

As decisões de implementação estão em [`Docs/decisoes_de_implementacao.md`](Docs/decisoes_de_implementacao.md).

---

## 📊 Mapeamento e Rastreabilidade

```mermaid
flowchart LR
    subgraph Frontend [Portal Web - React]
        C01[C01 - Portal Web SPA]
    end

    subgraph ServiceIdentity [Serviço de Identidade]
        C02[C02 - Cadastro de Usuários]
        C03[C03 - Autenticação e Sessão]
        C04[C04 - Recuperação de Senha]
        C05[C05 - Notificações por E-mail]
        C17[C17 - Validador JWT]
    end

    MAIL[Servidor SMTP - Mailpit em desenvolvimento]

    subgraph ServiceCredits [Serviço de Créditos]
        C06[C06 - Catálogo de Pacotes]
        C07[C07 - Compras e Faturamento]
        C08[C08 - PIX Simulado]
        C09[C09 - Carteira e Extrato Imutável]
    end

    subgraph ServiceRecords [Serviço de Registros]
        C10[C10 - Gerenciador de Registros e Compartilhamentos]
        C11[C11 - Captura Headless e Navegador Remoto]
        C12[C12 - Integridade SHA-256 e Manifesto]
        C13[C13 - Armazenamento de Provas]
        C14[C14 - Consulta de Registros]
    end

    subgraph Database [PostgreSQL]
        DB_ID[(schema identidade)]
        DB_CR[(schema creditos)]
        DB_REG[(schema registros)]
    end

    C01 -->|Cadastro e Login| C02
    C01 -->|Emissão de Token e Organizações| C03
    C01 -->|Saldo, Extrato e Concessão| C09
    C01 -->|Pacotes e Compra| C07
    C07 --> C06
    C07 -->|QR Code PIX| C08
    C07 -->|Crédito da compra| C09
    C01 -->|Tela remota e entradas - WebSocket| C11
    C01 -->|Captura pelo navegador - upload| C10
    C01 -->|JWT + Solicitação de Captura e Compartilhamento| C10
    C01 -->|Consulta e Detalhes| C14
    C10 --> C17
    C10 -->|Reserva / Confirma / Estorna| C09
    C10 --> C11
    C11 --> C12
    C12 --> C13
    C01 -->|Esqueci minha senha| C04
    C04 -->|Link de redefinição| C05
    C05 -->|SMTP| MAIL
    C02 --> DB_ID
    C03 --> DB_ID
    C04 --> DB_ID
    C05 -->|caixa de saída| DB_ID
    C07 --> DB_CR
    C09 --> DB_CR
    C10 --> DB_REG
    C14 --> DB_REG
```

---

## 🤝 Contribuição

Os padrões do projeto (SOLID, registro de decisões, documentos que não se alteram, mensagens de commit e testes) estão em [`AGENTS.md`](AGENTS.md), que vale para pessoas e para agentes de código.

---

## 👥 Equipe


- Arthur 
- Gabriel
- Gustavo
- Thales

