# Veridit — Sistema de Prova Digital na Web

> **Engenharia de Software I — 2026.2**  
> **Universidade Federal da Bahia (UFBA) — Instituto de Computação**  
> **Docente:** Prof. Dr. Eduardo Almeida  
> **Trabalho III:** Implementação de 30% dos Requisitos do Sistema Baseado em Arquitetura de Serviços  

---

## 📌 Sumário

1. [Sobre o Projeto](#-sobre-o-projeto)
2. [Escopo da Sprint (30% dos Requisitos)](#-escopo-da-sprint-30-dos-requisitos)
3. [Arquitetura de Referência e Componentes](#-arquitetura-de-referência-e-componentes)
4. [Aplicação dos Princípios SOLID](#-aplicação-dos-princípios-solid)
5. [Decisões Arquiteturais (ADRs)](#-decisões-arquiteturais-adrs)
6. [Instruções para Execução do Sistema](#-instruções-para-execução-do-sistema)
   - [Pré-requisitos](#pré-requisitos)
   - [Execução com Docker Compose (Recomendado)](#execução-com-docker-compose-recomendado)
   - [Execução Local](#execução-local)
7. [Mapeamento e Rastreabilidade](#-mapeamento-e-rastreabilidade)
8. [Equipe](#-equipe)

---

## 📖 Sobre o Projeto

O **Veridit** é uma plataforma web voltada para a coleta, validação e custódia de conteúdos publicados na internet para servir como **prova documental digital** com validade probatória em processos judiciais ou extrajudiciais.

O usuário (advogados ou cidadãos comuns) indica uma URL de interesse, e a plataforma efetua a navegação isolada através de um navegador automatizado (*headless*), capturando telas ou registrando a navegação, gerando um manifesto com metadados (data/hora em UTC, endereço IP, User-Agent, cabeçalhos de rede) e calculando o **hash criptográfico (SHA-256)** para assegurar a inviolabilidade e a cadeia de custódia da evidência.

---

## 🎯 Escopo da Sprint (30% dos Requisitos)

Conforme estabelecido nas instruções do **Trabalho III**, a equipe deve selecionar e implementar **30% dos requisitos funcionais** especificados no documento arquitetural recebido. O sistema totaliza 15 requisitos funcionais principais (REQ 01 ao REQ 15). Portanto, a sprint abrange **5 requisitos funcionais**, cobrindo uma jornada de valor fim a fim (*Vertical Slice*):

| ID | Requisito Funcional | Descrição | Componentes Envolvidos |
|---|---|---|---|
| **REQ 01** | **Cadastrar usuário** | Cadastro de usuário comum e advogado com validação de dados únicos (CPF/e-mail/OAB). | `C02` (Cadastro de Usuários), `C19` (Banco de Dados) |
| **REQ 03** | **Logar no sistema** | Autenticação com credenciais seguras, geração de token JWT assinado e controle de sessão. | `C03` (Autenticação e Sessão), `C17` (Validador JWT) |
| **REQ 08** | **Iniciar registro de conteúdo** | Solicitação de captura de prova digital a partir de uma URL informada pelo usuário. | `C10` (Gerenciador de Registros), `C01` (Portal Web) |
| **REQ 11** | **Concluir captura de tela** | Execução de captura automatizada em navegador headless isolado, registro de metadados e cálculo de hash SHA-256. | `C11` (Motor de Captura), `C12` (Integridade de Evidências) |
| **REQ 13** | **Visualizar detalhes do registro** | Exibição das evidências coletadas, metadados de auditoria e validação de integridade por conferência de hash. | `C14` (Consulta de Registros), `C12` (Integridade de Evidências) |

> 💡 *Nota: A seleção desses requisitos prioriza entregar o **diferencial central de negócio do Veridit** (coleta com garantia criptográfica de integridade de provas) associado à garantia do atributo explícito de **Segurança** (controle de acesso por autenticação).*

---

## 🏛 Arquitetura de Referência e Componentes

O projeto segue a **Arquitetura Baseada em Serviços** (*Service-Based Architecture*, Richards & Ford, Cap. 13), integrando serviços desacoplados em torno de seus respectivos subdomínios:

- **Frontend:** Portal Web SPA em **React 18 + Vite + TypeScript** (`C01`).
- **Serviço de Identidade:** Gerenciamento de credenciais, usuários e emissão de JWTs (`C02`, `C03`, `C17`).
- **Serviço de Registros & Captura:** Gerenciador do ciclo de vida da prova, orquestrador de navegador automatizado (Puppeteer) e cálculo de hashes (`C10`, `C11`, `C12`, `C13`).
- **Banco de Dados:** **PostgreSQL 15** com isolamento por *schemas* (`identidade`, `registros`, `creditos`) conforme **ADR 4**.

> **Stack dos serviços (ADR 9):** os dois serviços, Identidade e Registros, são escritos em **Node.js 20 + TypeScript** (Express). A arquitetura de referência previa **Laravel** na Identidade; a equipe usa Node.js + TypeScript nos dois para ter um só runtime e um só build, evitar dependências como PHP e suas extensões e contar com tipagem estática na aplicação do SOLID. O isolamento de subdomínios e os *schemas* separados no PostgreSQL continuam. No código, cada serviço é um módulo do backend (`backend/src/modules/identity` e `backend/src/modules/records`), no padrão `domain` / `usecases` / `infra`.

---

## 💎 Aplicação dos Princípios SOLID

A implementação orienta-se estritamente pelos princípios de design orientado a objetos **SOLID**. A tabela abaixo detalha onde cada princípio foi empregado e sua fundamentação:

| Princípio | Onde foi aplicado no código | Justificativa de Engenharia |
|---|---|---|
| **S** — *Single Responsibility Principle* (Responsabilidade Única) | O `CaptureEvidenceUseCase` só orquestra a captura. Cada etapa fica numa classe própria: `ScreenshotCaptureStrategy` (navegador headless), `Sha256IntegrityHasher` (cálculo/verificação SHA-256), `LocalStorageProvider` (custódia dos arquivos) e `PostgresRecordRepository` (persistência). | Cada classe possui apenas um único motivo para mudar, evitando que alterações na biblioteca de headless browser interfiram no algoritmo de hash ou no mecanismo de armazenamento. |
| **O** — *Open/Closed Principle* (Aberto/Fechado) | Interface `ICaptureStrategy`, implementada por `ScreenshotCaptureStrategy`. Uma futura `VideoCaptureStrategy` entra sem modificar o `CaptureEvidenceUseCase`. | O sistema permite adicionar novos tipos de captura e extração de evidências estendendo a arquitetura, sem necessidade de editar classes existentes de orquestração. |
| **L** — *Liskov Substitution Principle* (Substituição de Liskov) | Implementações de `IStorageProvider` (`LocalStorageProvider`; `CloudStorageProvider` é futura), de `ICaptureStrategy` (`ScreenshotCaptureStrategy`) e dos repositórios (`IUserRepository` → `PostgresUserRepository`, `IRecordRepository` → `PostgresRecordRepository`). | Os casos de uso aceitam qualquer implementação dessas interfaces sem quebras de comportamento ou necessidade de checagens de tipo em tempo de execução. |
| **I** — *Interface Segregation Principle* (Segregação de Interfaces) | Interfaces pequenas e específicas: `ITokenGenerator` (usada pelo `LoginUseCase`) e `IAuthTokenVerifier` (usada pelo `authMiddleware`), ambas implementadas pelo `JwtTokenService`; `IPasswordHasher`, `IIntegrityHasher` e `IRecordRepository`. | Componentes clientes não são forçados a depender de contratos inflados com métodos que não utilizam; o validador de token, por exemplo, não enxerga a geração de tokens nem a lógica de cadastro de usuário. |
| **D** — *Dependency Inversion Principle* (Inversão de Dependência) | Os casos de uso (`RegisterUserUseCase`, `LoginUseCase`, `CreateRecordUseCase`, `CaptureEvidenceUseCase`, `GetRecordDetailsUseCase`) dependem só de interfaces do `domain`. As implementações concretas (`BcryptPasswordHasher`, `JwtTokenService`, `PostgresUserRepository`, `PostgresRecordRepository`, `ScreenshotCaptureStrategy`, `Sha256IntegrityHasher`, `LocalStorageProvider`) são criadas e injetadas pelo construtor em `backend/src/app.ts`. | Módulos de alto nível de negócio não conhecem bibliotecas de infraestrutura (como Puppeteer, bcrypt ou drivers de banco). |

> Classes citadas como futuras (`VideoCaptureStrategy`, `CloudStorageProvider`) ainda não existem no código; as interfaces que elas implementarão já existem.

---

## ⚖️ Decisões Arquiteturais (ADRs)

As decisões de arquitetura de software seguem as ADRs homologadas na documentação do sistema:

- **ADR 1:** Estilo arquitetural baseado em serviços.
- **ADR 2:** Autenticação baseada em JSON Web Token (JWT).
- **ADR 3:** Características prioritárias: Segurança, Integridade dos Dados, Confiabilidade em Transações e Escalabilidade.
- **ADR 4:** Banco de dados relacional compartilhado com isolamento por schemas (`identidade`, `creditos`, `registros`).
- **ADR 5:** Distribuição de autorização por tokens JWT sem dependência de estado compartilhado síncrono.
- **ADR 6:** Interface Web do usuário construída com React (SPA).
- **ADR 7:** Garantia de integridade das evidências digitais através de HASH SHA-256 e manifesto de metadados.
- **ADR 8:** Notificações e e-mails centralizados de forma assíncrona.
- **ADR 9:** Node.js + TypeScript nos serviços de Identidade e de Registros, no lugar do Laravel previsto na arquitetura de referência para a Identidade.

> ⚠️ **Atenção quanto a desvios arquiteturais:** Conforme as regras da disciplina, quaisquer alterações, adições ou desvios em relação às ADRs homologadas só podem ser propostos, discutidos e validados **presencialmente em sala de aula nas sessões supervisionadas**, devendo conter o "de acordo" da equipe que as formulou.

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

   O `npm run migrate` aplica as migrações pendentes do banco. Rode-o na primeira vez e sempre que baixar uma versão com migração nova (arquivos em `backend/migrations/`); sem isso, telas como o livro de registros falham por falta de colunas.

   Sem `NODE_ENV` definido, o backend roda como `development` e aceita subir sem `JWT_SECRET`, usando um segredo de desenvolvimento (com um aviso no console). Com qualquer outro `NODE_ENV` (`production`, `test`...), o `JWT_SECRET` é obrigatório. As variáveis são lidas de um `.env` na pasta `backend/` ou do ambiente.

   **E-mails:** para mandá-los ao Mailpit, defina `SMTP_HOST=localhost` (e `SMTP_PORT=1025`) no `.env` do backend; a caixa de entrada fica em `http://localhost:8025`. Sem `SMTP_HOST`, em `development` os e-mails são só escritos no terminal do backend.

   **Testes:** `npm test` roda os testes automatizados do backend (Vitest). Os testes de integração com o PostgreSQL (concorrência da recuperação de senha) só rodam com `TEST_POSTGRES_DB` apontando para um banco **de teste** já migrado, por exemplo `TEST_POSTGRES_DB=veridit_teste npm test`; eles criam e apagam um usuário próprio.

3. **Inicie o Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   *O frontend estará acessível em `http://localhost:3000`.*

> **Testando a captura:** o domínio `example.com` não resolve em algumas redes, e a captura dele falha por isso, não por defeito do sistema. Para testar, use outro site, como `https://github.com`.

---

## 📑 Documento de Planejamento da Sprint

Para mais detalhes sobre as justificativas de engenharia, cronograma e estratégia de defesa na aula supervisionada, consulte os documentos em [`Docs/sprints/`](Docs/sprints/):
* [Planejamento de Implementação — Sprint 30% dos Requisitos](Docs/sprints/PLANEJAMENTO_SPRINT_30.md) (concluído)
* [Planejamento — Sprint de Correções](Docs/sprints/PLANEJAMENTO_SPRINT_CORRECOES.md)
* [Planejamento — Sprint de Evolução (além dos 30%)](Docs/sprints/PLANEJAMENTO_SPRINT_EVOLUCAO.md)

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

    subgraph ServiceRecords [Serviço de Registros]
        C10[C10 - Gerenciador de Registros]
        C11[C11 - Motor de Captura Headless]
        C12[C12 - Integridade SHA-256]
        C13[C13 - Armazenamento de Provas]
    end

    subgraph Database [PostgreSQL]
        DB_ID[(schema identidade)]
        DB_REG[(schema registros)]
    end

    C01 -->|Cadastro e Login| C02
    C01 -->|Emissão de Token| C03
    C01 -->|JWT + Solicitação de Captura| C10
    C10 --> C17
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
    C10 --> DB_REG
```

---

## 👥 Equipe


- Athur 
- Gabriel
- Gustavo
- Thales

