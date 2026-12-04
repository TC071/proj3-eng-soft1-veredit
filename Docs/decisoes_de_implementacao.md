# Registro de Decisões — Veridit

> Última atualização: 04/12/2026
>
> Este documento reúne as decisões técnicas tomadas durante a implementação, com o contexto, as alternativas avaliadas e as consequências de cada uma. Ele **complementa** as ADRs da arquitetura de referência (`Referência_Arquitetura_Veredit.pdf`) e a lista atualizada (`ADRs Atualizadas.md`), sem substituí-las. Decisões que alteram ou criam ADRs precisam ser **aprovadas presencialmente em sala**.

## Índice

| # | Decisão | Tipo | Status | Onde |
|---|---|---|---|---|
| [D01](#d01--captura-com-a-sessão-do-usuário-navegador-remoto-controlado-pelo-usuário) | Captura com a sessão do usuário: navegador remoto controlado pelo usuário | Captura (detalha o C10 da arquitetura) | **Adotada pela equipe — implementação futura** (roteiro R6) | — |
| [D02](#d02--só-o-dono-acessa-o-registro-404-para-registros-de-terceiros) | Só o dono acessa o registro (404 para registros de terceiros) | Segurança | Implementada | PR #1 |
| [D03](#d03--nomes-de-classes-alinhados-à-tabela-solid) | Nomes de classes alinhados à tabela SOLID | Código | Implementada | PR #2 |
| [D04](#d04--interface-de-token-dividida-isp) | Interface de token dividida (ISP) | Código | Implementada | PR #2 |
| [D05](#d05--imagem-da-evidência-carregada-com-o-token-no-cabeçalho) | Imagem da evidência carregada com o token no cabeçalho | Segurança / Frontend | Implementada | PR #4 |
| [D06](#d06--sessão-expirada-detectada-validade-do-jwt-mantida-em-15-min) | Sessão expirada detectada; validade do JWT mantida em 15 min | Segurança / Frontend | Implementada | PR #4 |
| [D07](#d07--horários-de-coleta-exibidos-em-utc) | Horários de coleta exibidos em UTC | Frontend | Implementada | PR #4 |
| [D08](#d08--rotas-com-react-router) | Rotas com React Router | Frontend | Implementada | PR #5 |
| [D09](#d09--referência-interna-guardada-em-metadata-fora-do-hash) | Referência interna guardada em `metadata`, fora do hash | Dados | Implementada | PR #6 |
| [D10](#d10--falhas-de-captura-detectar-e-avisar-sem-burlar-proteções-anti-robô) | Falhas de captura: detectar e avisar, sem burlar proteções anti-robô | Captura | Diretriz adotada — implementação pendente | — |
| [D11](#d11--escopo-da-sprint-de-novos-requisitos) | Escopo da sprint de novos requisitos | Escopo | Adotada (registrada pela equipe) | PR #3 |
| [D12](#d12--ambiente-de-desenvolvimento-local) | Ambiente de desenvolvimento local | Ambiente | Adotada | — |
| [D13](#d13--fluxo-de-trabalho-no-git) | Fluxo de trabalho no Git | Processo | Adotada | — |
| [D14](#d14--migrações-com-node-pg-migrate-em-sql) | Migrações com node-pg-migrate, em SQL | Dados | Em revisão | PR #9 (C-05) |
| [D15](#d15--migração-inicial-idempotente-convivendo-com-o-initsql) | Migração inicial idempotente, convivendo com o `init.sql` | Dados | Em revisão | PR #9 (C-05) |
| [D16](#d16--título-início-e-fim-em-colunas-próprias) | Título, início e fim em colunas próprias | Dados | Em revisão | PR #11 (C-15) |
| [D17](#d17--início-e-fim-definidos-pela-captura-registros-antigos-sem-valor) | Início e fim definidos pela captura; registros antigos sem valor | Dados | Em revisão | PR #11 (C-15) |
| [D18](#d18--usuário-responsável-por-uma-porta-do-módulo-de-registros) | Usuário responsável por uma porta do módulo de registros | Código / Arquitetura | Em revisão | PR #11 (C-15) |
| [D19](#d19--contagem-de-imagens-e-vídeos-calculada-sem-coluna) | Contagem de imagens e vídeos calculada, sem coluna | Dados | Em revisão | PR #11 (C-15) |
| [D20](#d20--edição-só-de-título-e-referência-só-pelo-dono-sem-tocar-na-prova) | Edição só de título e referência, só pelo dono, sem tocar na prova | Segurança / Dados | Em revisão | PR #13 (C-13) |
| [D21](#d21--formato-dos-erros-de-validação-com-zod) | Formato dos erros de validação com zod | API | Em revisão | PR #14 (C-03) |

---

## D01 — Captura com a sessão do usuário: navegador remoto controlado pelo usuário

**Status:** adotada pela equipe em 03/12/2026. Implementação futura: item R6 do roteiro em `sprints/PLANEJAMENTO_SPRINT_EVOLUCAO.md`. Não faz parte do escopo da sprint atual (ver D11).

**Não é uma decisão arquitetural nova.** A arquitetura de referência já prevê o navegador remoto. No componente **C10 (Gerenciador de Registros)**: *"O componente repassa a tela do navegador remoto e os cliques do usuário"*. No **C01 (Portal Web)**: *"acompanha capturas em tempo real"*. Esta decisão só **detalha como implementar** algo já previsto, e por isso não cria uma ADR.

### Contexto

A captura roda **no servidor** (Puppeteer), em um navegador sem cookies nem logins. Conteúdo que exige autenticação (Instagram, Facebook, grupos, conteúdo pago) é registrado como tela de login. Era preciso definir como capturar páginas **com a sessão do usuário** sem perder o que dá valor à prova: o Veridit atuar como **terceiro neutro**, com IP, cabeçalhos e data/hora coletados por ele (ADR 7).

### Decisão

Adotar um **navegador remoto controlado pelo usuário**:

1. O Veridit abre um navegador **no servidor**, isolado e temporário, para aquela sessão de captura.
2. A tela desse navegador é transmitida ao vivo para o Portal Web (screencast do Chrome via WebSocket); cliques e teclado do usuário são repassados a ele.
3. O usuário faz login no site, navega até o conteúdo e aciona **"Capturar"**.
4. O print, o hash SHA-256, o IP e os cabeçalhos HTTP são produzidos **pelo servidor**, como na captura atual.
5. Ao final, ou após um tempo limite, o navegador e todos os seus dados (cookies, sessão, cache) são **destruídos**. Nada da sessão do usuário é persistido.

### Por que esta opção mantém a coerência dos prints

- **Quem captura continua sendo o Veridit.** O usuário navega, mas não tem acesso ao ambiente onde a página é renderizada, então não consegue editar o conteúdo (por exemplo, via DevTools) antes do print.
- **Metadados de terceiro neutro.** IP de origem, cabeçalhos e horário são os do servidor, iguais aos da captura sem login. Todas as evidências seguem o mesmo padrão, com ou sem sessão.
- **A cadeia de custódia pode ser reforçada:** é possível registrar a navegação (URLs visitadas, horários) e anexá-la ao manifesto da evidência (ADR 7).

### Trade-offs aceitos

| Custo / risco | Consequência | Mitigação prevista |
|---|---|---|
| **Complexidade de implementação** | É a opção mais trabalhosa: streaming de tela, repasse de entrada, ciclo de vida de sessões | Começar por um protótipo com tela ao vivo e botão "Capturar" para medir a viabilidade |
| **Custo de servidor** | Um Chrome por usuário com sessão ativa (memória e CPU), bem acima da captura atual, que dura segundos | Limite de sessões simultâneas por organização, tempo máximo de sessão e fila |
| **Latência da interação** | A navegação remota é menos fluida que a local | Qualidade e taxa de quadros ajustáveis; uso pontual (só para chegar ao conteúdo e capturar) |
| **Credenciais trafegam pelo servidor** | A senha digitada passa pelo navegador remoto | Navegador efêmero, sem persistência de cookies, sem logs de teclado, conexão só por HTTPS/WSS |
| **Sites podem bloquear o acesso a partir do servidor** | Logins vindos de IP de datacenter podem disparar verificações extras | O usuário resolve a verificação ele mesmo, na tela remota; o Veridit não burla proteções (ver D10) |

### Alternativas rejeitadas

**2. Extensão do navegador (captura no computador do usuário)** — rejeitada.
- **Por quê:** quem captura passa a ser a máquina do usuário. Ele pode alterar a página antes do print (F12 → editar um texto), e o Veridit registraria a versão adulterada como autêntica. IP e cabeçalhos deixam de vir de um terceiro neutro. Os prints feitos por extensão teriam um valor probatório **diferente** dos feitos pelo servidor, o que quebra a coerência entre evidências.
- **Também:** fica fora da ADR 6 (a interface é uma SPA web) e exige um segundo cliente para manter e publicar na loja do Chrome.
- **Ponto a favor reconhecido:** é a mais simples para o usuário e funciona com qualquer login, inclusive com verificação em duas etapas.

**3. Importar os cookies da sessão do usuário para o servidor** — rejeitada.
- **Por quê:** o Veridit passaria a guardar credenciais que permitem **agir como o usuário** no site. Um vazamento daria acesso às contas dos usuários. Contraria a prioridade de segurança da ADR 3 e cria riscos de LGPD e de violação dos termos de uso dos sites.

**4. O usuário informa a senha e o robô faz o login** — rejeitada.
- **Por quê:** expõe a senha ao Veridit, não funciona com verificação em duas etapas nem com CAPTCHA, e muitos sites bloqueiam login automatizado. Tem todos os riscos da opção 3, com menos chance de funcionar.

---

## D02 — Só o dono acessa o registro (404 para registros de terceiros)

- **Contexto:** as rotas `POST /api/records/:id/capture`, `GET /api/records/:id` e `GET /api/records/:id/file` aceitavam qualquer `recordId`. Qualquer usuário com token válido podia ver ou capturar evidências de outra pessoa.
- **Decisão:** comparar o `userId` do JWT (ADR 5) com o dono do registro, **nos casos de uso** (regra de negócio), não só no controller. Registro de outro usuário responde **404**, igual a registro inexistente (`RecordNotFoundError`), para não revelar que ele existe.
- **Alternativa rejeitada:** responder 403. Confirmaria a existência do ID para quem não é dono.
- **Consequência:** sem consulta extra ao Serviço de Identidade. Com os requisitos novos (organizações e compartilhamento, D11), a regra vai passar a considerar a **organização e o papel** do usuário (ADR 5 alterada).

## D03 — Nomes de classes alinhados à tabela SOLID

- **Contexto:** a tabela SOLID do README citava classes com nomes diferentes dos do código.
- **Decisão:**
  - `PuppeteerCaptureStrategy` → **`ScreenshotCaptureStrategy`**: combina com `CaptureType = 'SCREENSHOT'` e com o exemplo do princípio O (`VideoCaptureStrategy`).
  - **`Sha256IntegrityHasher` mantém o nome.** Ele deixa explícito o algoritmo da ADR 7. Um comentário na classe explica que no README ela aparece como `HashIntegrityService`.
  - `CaptureService`, `EvidenceStorageService`, `CloudStorageProvider` e `IEvidenceRepository` **continuam no README**: são classes que ainda serão implementadas.
- **Também:** o link do README para o planejamento apontava para um caminho local (`file:///c:/...`) e passou a usar o caminho relativo do repositório (hoje `Docs/sprints/PLANEJAMENTO_SPRINT_30.md`).

## D04 — Interface de token dividida (ISP)

- **Contexto:** o `authMiddleware` (C17) dependia de `ITokenService`, que também expunha `generateToken`, nunca usado por ele. Isso contrariava o princípio I que o README descreve.
- **Decisão:** dividir em **`ITokenGenerator`** (`generateToken`, usado pelo `LoginUseCase`) e **`IAuthTokenVerifier`** (`verifyToken`, usado pelo middleware). O `JwtTokenService` implementa as duas, e a mesma instância segue injetada no `app.ts`. O `TokenPayload` foi para um arquivo próprio.

## D05 — Imagem da evidência carregada com o token no cabeçalho

- **Contexto:** a tela de detalhes usava `<img src=".../records/:id/file">`. A tag `<img>` não envia o JWT, a rota protegida respondia 401 e a imagem aparecia quebrada.
- **Decisão:** o frontend baixa o PNG com `fetch` e o cabeçalho `Authorization` (ADR 5) e exibe uma URL local `blob:`. O mesmo arquivo alimenta o botão **"Baixar evidência (PNG)"**, cujo SHA-256 é igual ao registrado (ADR 7).
- **Alternativas rejeitadas:**
  - Token na URL (`/file?token=...`): o JWT ficaria exposto no histórico do navegador e em logs (ADR 3).
  - Link temporário assinado: é mais robusto, mas dá mais trabalho e não era necessário agora. Pode ser reavaliado para o compartilhamento de evidências.

## D06 — Sessão expirada detectada; validade do JWT mantida em 15 min

- **Contexto:** depois dos 15 minutos de validade do JWT, a API respondia 401, mas o frontend continuava "logado" e escondia o erro. A tela mostrava "Nenhum registro encontrado", como se as capturas tivessem sumido.
- **Decisão:**
  - Um 401 em rota protegida desloga e leva ao login com o aviso "Sua sessão expirou". As rotas `/identity` ficam de fora, porque lá 401 significa credencial inválida.
  - Ao abrir o app, o token salvo só é aceito se o `exp` ainda for válido. Também há logout automático no instante em que o token vence.
  - Falhas ao carregar a lista são mostradas na tela, com "Tentar novamente".
- **Alternativa rejeitada:** aumentar a validade do JWT (por exemplo, para 8 h). Resolveria o sintoma, mas aumenta a janela de uso de um token vazado (ADRs 2 e 3).

## D07 — Horários de coleta exibidos em UTC

- A tela rotulava como "UTC" um horário exibido no fuso local. Data e hora da coleta passaram a ser formatadas com `timeZone: 'UTC'`, coerentes com o metadado de auditoria (ADR 7).

## D08 — Rotas com React Router

- **Contexto:** a navegação era feita só com estado do React, e o endereço ficava sempre em `/`. F5 voltava à tela inicial, o botão Voltar saía do app e não havia link para uma evidência.
- **A ADR 6 não impede rotas:** SPA significa não recarregar a página, e rotas no cliente são compatíveis com isso. Usar só estado tinha sido um atalho de implementação.
- **Decisão:** React Router 6, com as rotas `/login`, `/cadastro`, `/capturar`, `/registros` e `/registros/:recordId`.
  - Rotas protegidas mandam para `/login` e, depois do login, voltam à tela de origem. O botão **Sair** não lembra a tela anterior, para que outro usuário não caia no registro do anterior.
  - A sessão é lida de forma síncrona e pura na primeira renderização. Isso é compatível com o `StrictMode`, que chama o inicializador duas vezes em desenvolvimento.
  - O `nginx.conf` faz fallback para `index.html`. Sem isso, F5 ou um link direto numa rota interna daria 404 no container.
- **Consequência:** cada evidência tem um endereço próprio, o que prepara o compartilhamento (requisito novo 2).

## D09 — Referência interna guardada em `metadata`, fora do hash

- **Contexto:** o campo "Referência interna" do formulário nunca era enviado ao backend.
- **Decisão:** novo campo `EvidenceRecord.internalReference`.
  - É opcional, sem espaços nas pontas e com no máximo 120 caracteres.
  - Fica guardado na coluna JSONB **`metadata`**, que já existe no schema.
  - Aparece nos detalhes e no livro de registros.
- **Por que `metadata` e não uma coluna nova:** o `init.sql` só roda na primeira subida do banco e o projeto não tem sistema de migrações. Uma coluna nova quebraria o backend de quem já tem o banco criado.
- **Por que fora do hash:** é uma anotação do usuário, não faz parte do conteúdo capturado (ADR 7).
- **Consequência:** registros feitos antes da mudança não têm referência; o texto digitado naquela época foi descartado pelo formulário antigo. Ficou em aberto permitir **editar a referência depois da captura**, o que não afeta a integridade, já que ela não entra no hash.

## D10 — Falhas de captura: detectar e avisar, sem burlar proteções anti-robô

- **Contexto:** algumas páginas são capturadas com erro. No caso analisado (link do Mercado Livre), a CDN respondeu `x-cache: Error from cloudfront`. O navegador do Veridit se identifica como automatizado (`HeadlessChrome`, `navigator.webdriver = true`).
  - Outras causas: tempo esgotado esperando a rede silenciar (`networkidle2`, 30 s), conteúdo carregado sob demanda que sai em branco, telas de login ou de cookies, limite de altura do Chrome.
  - **Problema central:** a página de erro foi registrada como **Concluída**, com selo "AUTENTICADO" e "Validade Probatória: Garantida". O hash prova que o arquivo não mudou, **não** que ele mostra o conteúdo certo.
- **Diretriz adotada:** **não** usar técnicas para esconder a automação (*stealth*, resolver CAPTCHA). Podem violar os termos de uso dos sites e prejudicam a transparência que a prova exige (ADR 7). O caminho é **detectar e avisar**.
- **Pendente de implementação:**
  1. guardar o código HTTP da resposta e marcar respostas 4xx/5xx como falha ou como "concluída com alerta";
  2. trocar o "Garantida" por um aviso quando a página respondeu com erro;
  3. rolar a página antes do print, para carregar o conteúdo sob demanda;
  4. não depender só de a rede silenciar;
  5. usar idioma pt-BR.

## D11 — Escopo da sprint de novos requisitos

Decisão registrada pela equipe em `ADRs Atualizadas.md` (PR #3), resumida aqui para referência:

| Requisito novo | Decisão |
|---|---|
| 1. Organizações com papéis fixos | Fazer |
| 2. Compartilhar créditos e evidências | Fazer |
| 3. Banco dedicado por organização | Adiar a entrega completa; no piloto, isolamento lógico obrigatório |
| 4. Instalação na infraestrutura da instituição | Adiar |

ADRs alteradas: 2, 4, 5 e 7. ADRs novas: 9, 10 e 11. A D01 (navegador remoto) fica **fora** desta sprint.

## D12 — Ambiente de desenvolvimento local

- **Decisão:** Postgres no Docker (`docker compose up -d postgres`), backend e frontend direto no WSL com **Node 20** (mesma versão do `backend/Dockerfile`).
- **Motivos:**
  - O `bcrypt` 5.1.1 pode não ter binário pronto para o Node 24.
  - O download automático do Chrome pelo Puppeteer travava; o Chrome foi baixado com `curl` e retomada do download.
- **Correção de um diagnóstico anterior:** o `RESUMO_SESSAO.md` (seção 4) atribuiu a falha de captura ao DNS do container. A causa era o próprio `example.com`, que não resolve nesta rede; `github.com` e `google.com` funcionam. Para testar a captura, use outro site.

## D13 — Fluxo de trabalho no Git

- Uma branch por mudança (`fix/`, `feat/`, `refactor/`, `docs/`) e um PR para a `master`, com descrição em português explicando o problema, a solução e como foi testado.
- Mensagens de commit no padrão *conventional commits*, em português.
- **Sem a linha `Co-Authored-By: Claude`** nas mensagens de commit nem o rodapé "Generated with Claude Code" nos PRs. Em 01/12/2026, o histórico da `master` foi reescrito (force push) para remover essa linha de 4 commits. O código não mudou, só as mensagens e os hashes.
- Quando um PR depende de outro ainda aberto, a branch nova parte da branch do PR anterior, para evitar conflitos.

---

## D14 — Migrações com node-pg-migrate, em SQL

**Status:** em revisão (PR #9, item C-05 da sprint de correções).

- **Contexto:** o `init.sql` só roda na primeira subida do banco; colunas e tabelas novas não chegavam a quem já tinha o banco criado. Isso bloqueava a sprint de evolução.
- **Decisão:**
  - `node-pg-migrate` 7.x, com migrações em arquivos **SQL** (`-- Up Migration` / `-- Down Migration`) em `backend/migrations/`;
  - script `npm run migrate` (`src/database/migrate.ts`), que usa as mesmas variáveis `POSTGRES_*` do backend;
  - o controle das migrações aplicadas fica na tabela `public.pgmigrations`, e cada migração roda numa transação.
- **Alternativas rejeitadas:**
  - node-pg-migrate 9.x: só ESM e exige Node ≥ 20.11, enquanto a `master` ainda tinha Dockerfile com Node 18;
  - Knex, Prisma ou TypeORM: trariam um query builder ou ORM que o projeto não usa (ele usa `pg` direto);
  - migrações em JS/TS: SQL puro é mais legível e reaproveita o `init.sql` sem tradução.
- **Consequências:**
  - depois de cada merge com migração nova, é preciso rodar `npm run migrate`;
  - **falta** rodar as migrações na subida do container. O `backend/Dockerfile` também precisa passar a copiar `migrations/`.

## D15 — Migração inicial idempotente, convivendo com o `init.sql`

**Status:** em revisão (PR #9, C-05).

- **Contexto:** já existem bancos criados pelo `init.sql`, com dados, e o `docker-compose.yml` ainda monta esse arquivo.
- **Decisão:**
  - a migração inicial é o `init.sql` com `IF NOT EXISTS` em tudo. Num banco vazio ela cria o esquema; num banco existente não muda nada e só fica registrada como aplicada;
  - o `init.sql` continua no compose, com um aviso de que não deve mais receber mudanças, até o container rodar as migrações sozinho;
  - desfazer a migração inicial é **recusado**, porque apagaria usuários e provas.
- **Alternativas rejeitadas:**
  - apagar o `init.sql` agora: o compose montaria um caminho inexistente e um banco novo ficaria sem tabelas;
  - marcar a migração como aplicada à mão (`--fake`) nos bancos existentes: exigiria um passo manual diferente para cada caso;
  - desfazer com `DROP SCHEMA … CASCADE`: arrisca perder dados.
- **Consequências:** a migração inicial e o `init.sql` repetem o mesmo conteúdo por um tempo. Se alguém alterou o esquema à mão, o `IF NOT EXISTS` não corrige.
- **Como foi verificado:** num banco vazio e numa cópia do banco de desenvolvimento, o esquema final ficou idêntico, e os dados da cópia ficaram iguais antes e depois.

## D16 — Título, início e fim em colunas próprias

**Status:** em revisão (PR #11, C-15).

- **Contexto:** o Apêndice A do documento de requisitos exige título e data/hora de início e fim nos REQ 08, 12 e 13. A D09 guardou a referência interna em `metadata` porque ainda não havia migrações; a D14 resolveu isso.
- **Decisão:** colunas `title VARCHAR(200)`, `started_at` e `finished_at` (`TIMESTAMPTZ`), criadas por migração. A referência interna continua em `metadata`. O título é **obrigatório** na criação e **não entra no hash**.
- **Alternativa rejeitada:** guardar tudo em `metadata`. São campos obrigatórios, exibidos e ordenáveis na listagem, e o banco não garantiria tipo nem tamanho.
- **Consequência:** colunas próprias e `metadata` convivem. A referência interna pode migrar para uma coluna depois.

## D17 — Início e fim definidos pela captura; registros antigos sem valor

**Status:** em revisão (PR #11, C-15).

- **Contexto:** já existiam `created_at` (criação do registro) e `captured_at` (momento do print), mas o Apêndice A pede o início e o fim do registro.
- **Decisão:**
  - `started_at` é preenchido quando a captura **começa** (status `CAPTURING`);
  - `finished_at` é preenchido quando ela **termina**, com sucesso ou falha;
  - recapturar zera o fim;
  - os horários aparecem em UTC (D07);
  - registros antigos ficam sem valor e aparecem como "—".
- **Alternativas rejeitadas:**
  - usar `created_at` como início: é a criação do registro, não a captura, e os dois momentos podem ficar distantes;
  - preencher os registros antigos com `created_at`/`updated_at`: o início seria aproximado, e numa prova não se apresenta horário estimado como se fosse auditado.
- **Consequência:** os registros anteriores ao C-15 ficam permanentemente sem início e fim.

## D18 — Usuário responsável por uma porta do módulo de registros

**Status:** em revisão (PR #11, C-15).

- **Contexto:** os detalhes precisam do nome do usuário responsável (Apêndice A), que está em `identidade.users`. A ADR 4 isola os esquemas por serviço.
- **Decisão:**
  - o domínio de registros define a interface `IUserDirectory` (`findUserName`);
  - o adaptador `IdentityUserDirectory` usa o `IUserRepository` do módulo de identidade, ligado no `app.ts`;
  - a resposta traz `responsibleUser: { id, name }`; se o usuário não existir mais, a tela mostra "Usuário removido".
- **Alternativas rejeitadas:**
  - JOIN com `identidade.users` no repositório de registros: quebra o isolamento por esquema da ADR 4;
  - pegar o nome do JWT: o token não tem o nome e, com o compartilhamento previsto (D11), quem vê o registro pode não ser o dono.
- **Consequências:** uma consulta a mais nos detalhes. Se os serviços forem separados (ADR 1), só o adaptador muda. Também segue o princípio D do SOLID.

## D19 — Contagem de imagens e vídeos calculada, sem coluna

**Status:** em revisão (PR #11, C-15).

- **Decisão:** a contagem exibida nos detalhes ("informações dos dados" do Apêndice A) é **calculada** no caso de uso:
  - 1 imagem quando a captura concluiu, tem arquivo e é do tipo `SCREENSHOT`;
  - 1 vídeo quando o tipo é `VIDEO`;
  - 0 nos outros casos.
- **Alternativa rejeitada:** guardar a contagem numa coluna. Hoje cada registro gera no máximo um arquivo, então a coluna seria redundante.
- **Consequência:** quando um registro puder ter vários arquivos (vídeo, ZIP), o cálculo muda.

## D20 — Edição só de título e referência, só pelo dono, sem tocar na prova

**Status:** em revisão (PR #13, C-13).

- **Contexto:** registros antigos ficaram sem título (C-15) ou sem referência (antes do PR #6). Os dois campos estão fora do hash.
- **Decisão:**
  - `PATCH /api/records/:id`, só para o dono, com a regra no caso de uso. Registro de outro usuário responde **404**, como na D02;
  - campo ausente mantém o valor; o título não pode ficar vazio; referência vazia ou nula remove a referência;
  - o repositório tem um método próprio, `updateAnnotations`, que altera **só** o título e a chave `internalReference` da `metadata`, preservando as demais chaves;
  - registro em captura (`CAPTURING`) responde **409**.
- **Alternativas rejeitadas:**
  - reaproveitar o `update()` completo: regravaria status, arquivo e hash a partir de uma cópia antiga e poderia desfazer a ligação com a evidência se a captura terminasse no meio. Também apagaria outras chaves da `metadata`, como o código HTTP e o manifesto (C-02 e C-09);
  - responder 403 a terceiros: revelaria que o registro existe;
  - permitir edição durante a captura: o fim da captura desfaria a edição.
- **Consequências:** `updated_at` passa a mudar também na edição; o horário de fim da captura é o `finished_at` (D17). Ainda não há histórico das edições, o que pode virar uma trilha de auditoria no futuro.

## D21 — Formato dos erros de validação com zod

**Status:** em revisão (PR #14, C-03).

- **Contexto:** a API não validava as entradas. O cadastro sem `role` devolvia o erro cru do Postgres. O `zod` já era dependência, mas não era usado, e gera mensagens em inglês.
- **Decisão:**
  - um middleware `validateBody(schema)` nas rotas, que substitui o corpo da requisição pelos dados validados e normalizados (com `trim`);
  - resposta **400** no formato `{ error, fields }`: `error` junta as mensagens (o frontend já mostra esse campo) e `fields` traz a primeira mensagem de cada campo;
  - mensagens em português nos esquemas, mais um mapa de erros global em português para os demais casos;
  - o `PATCH` do C-13 recusa campos extras;
  - erros do Postgres viram uma mensagem genérica (500) e vão para o log. Violação de unicidade no cadastro vira 400. JSON malformado vira 400, por um tratador de erros no `app.ts`.
  - os casos de uso continuam validando as regras de domínio, com os mesmos limites.
- **Alternativas rejeitadas:**
  - validar dentro de cada controller: duplicaria código, e o `RecordsController` está sendo alterado por outros PRs;
  - devolver só um texto em `error`: o frontend não conseguiria marcar o campo com problema;
  - passar o mapa de erros em cada validação: no zod 3.25, isso anula as mensagens definidas nos esquemas.
- **Consequências:**
  - o mapa de erros global vale para qualquer uso do zod no processo;
  - os limites ficam definidos em dois lugares (zod e domínio), com os mesmos valores;
  - cadastro sem `role` passa a dar 400 em vez de usar um padrão, porque o tipo de conta tem consequências (OAB);
  - senha de 8 a 72 caracteres só no cadastro: contas antigas com senha curta continuam conseguindo entrar;
  - CPF validado só no formato (11 dígitos, com ou sem pontuação), sem dígito verificador, porque as contas de teste usam CPFs fictícios;
  - `captureType` aceita só `SCREENSHOT` até existir a captura de vídeo.
- **Pendência:** a rota de captura ainda devolve a mensagem crua da falha de captura; fica com o C-02.

