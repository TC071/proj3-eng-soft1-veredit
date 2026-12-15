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
| [D10](#d10--falhas-de-captura-detectar-e-avisar-sem-burlar-proteções-anti-robô) | Falhas de captura: detectar e avisar, sem burlar proteções anti-robô | Captura | Diretriz adotada — implementada em parte (D25–D30) | PRs #12, #15 |
| [D11](#d11--escopo-da-sprint-de-novos-requisitos) | Escopo da sprint de novos requisitos | Escopo | Adotada (registrada pela equipe) | PR #3 |
| [D12](#d12--ambiente-de-desenvolvimento-local) | Ambiente de desenvolvimento local | Ambiente | Adotada | — |
| [D13](#d13--fluxo-de-trabalho-no-git) | Fluxo de trabalho no Git | Processo | Adotada | — |
| [D14](#d14--migrações-com-node-pg-migrate-em-sql) | Migrações com node-pg-migrate, em SQL | Dados | Implementada | PR #9 (C-05) |
| [D15](#d15--migração-inicial-idempotente-convivendo-com-o-initsql) | Migração inicial idempotente, convivendo com o `init.sql` | Dados | Implementada | PR #9 (C-05) |
| [D16](#d16--título-início-e-fim-em-colunas-próprias) | Título, início e fim em colunas próprias | Dados | Implementada | PR #11 (C-15) |
| [D17](#d17--início-e-fim-definidos-pela-captura-registros-antigos-sem-valor) | Início e fim definidos pela captura; registros antigos sem valor | Dados | Implementada | PR #11 (C-15) |
| [D18](#d18--usuário-responsável-por-uma-porta-do-módulo-de-registros) | Usuário responsável por uma porta do módulo de registros | Código / Arquitetura | Implementada | PR #11 (C-15) |
| [D19](#d19--contagem-de-imagens-e-vídeos-calculada-sem-coluna) | Contagem de imagens e vídeos calculada, sem coluna | Dados | Implementada | PR #11 (C-15) |
| [D20](#d20--edição-só-de-título-e-referência-só-pelo-dono-sem-tocar-na-prova) | Edição só de título e referência, só pelo dono, sem tocar na prova | Segurança / Dados | Implementada | PR #13 (C-13) |
| [D21](#d21--formato-dos-erros-de-validação-com-zod) | Formato dos erros de validação com zod | API | Implementada | PR #14 (C-03) |
| [D22](#d22--ssrf-como-detectar-endereço-interno) | SSRF: como detectar endereço interno | Segurança | Implementada | PR #10 (C-01) |
| [D23](#d23--ssrf-defesa-em-camadas) | SSRF: defesa em camadas | Segurança | Implementada | PR #10 (C-01) |
| [D24](#d24--código-http-url-final-e-motivo-em-metadatacapture) | Código HTTP, URL final e motivo em `metadata.capture` | Dados | Implementada | PR #12 (C-02) |
| [D25](#d25--só-resposta-2xx-é-captura-válida) | Só resposta 2xx é captura válida | Captura / Integridade | Implementada | PR #12 (C-02) |
| [D26](#d26--captura-com-erro-não-gera-png-nem-hash) | Captura com erro não gera PNG nem hash | Integridade | Implementada | PR #12 (C-02) |
| [D27](#d27--prova-garantida-calculada-no-backend) | "Prova garantida" calculada no backend | Integridade | Implementada | PR #12 (C-02) |
| [D28](#d28--códigos-de-resposta-para-falhas-de-captura) | Códigos de resposta para falhas de captura | API | Implementada | PR #12 (C-02) |
| [D29](#d29--esperas-e-rolagem-da-captura) | Esperas e rolagem da captura | Captura | Implementada | PR #15 (C-07) |
| [D30](#d30--idioma-pt-br-sem-esconder-a-automação) | Idioma pt-BR sem esconder a automação | Captura | Implementada | PR #15 (C-07) |
| [D31](#d31--formato-e-guarda-do-manifesto) | Formato e guarda do manifesto | Integridade | Implementada | PR #16 (C-09) |
| [D32](#d32--o-que-entra-e-o-que-fica-fora-do-manifesto) | O que entra e o que fica fora do manifesto | Integridade / Segurança | Implementada | PR #16 (C-09) |
| [D33](#d33--modo-de-desenvolvimento-definido-pelo-node_env) | Modo de desenvolvimento definido pelo `NODE_ENV` | Segurança | Implementada | PR #8 (C-04) |
| [D34](#d34--jwt_secret-lido-do-env-validado-pelo-backend) | `JWT_SECRET` lido do `.env`, validado pelo backend | Segurança | Implementada | PR #8 (C-04) |
| [D35](#d35--chrome-baixado-numa-camada-própria-do-docker) | Chrome baixado numa camada própria do Docker | Infraestrutura | Implementada | PR #17 (C-06) |
| [D36](#d36--validação-do-docker-sem-mexer-nos-containers-existentes) | Validação do Docker sem mexer nos containers existentes | Processo | Adotada | PR #17 (C-06) |
| [D37](#d37--saldo-escondido-até-existir-a-carteira) | Saldo escondido até existir a carteira | Frontend | Implementada | PR #18 (C-11) |
| [D38](#d38--favicon-em-svg-e-ico) | Favicon em SVG e ICO | Frontend | Implementada | PR #19 (C-14) |
| [D39](#d39--fila-de-e-mails-na-caixa-de-saída-do-postgres-antes-do-redis) | Fila de e-mails na caixa de saída do Postgres, antes do Redis | E-mail / Arquitetura | Implementada | PR #23 (E-12) |
| [D40](#d40--worker-de-e-mails-novas-tentativas-retomada-e-histórico-sem-dados-sensíveis) | Worker de e-mails: novas tentativas, retomada e histórico sem dados sensíveis | E-mail / Segurança | Implementada | PR #23 (E-12) |
| [D41](#d41--mailpit-em-desenvolvimento-smtp-obrigatório-fora-dele) | Mailpit em desenvolvimento; SMTP obrigatório fora dele | Infraestrutura | Implementada | PR #23 (E-12) |
| [D42](#d42--testes-com-vitest-32-e-tipos-do-node-20) | Testes com Vitest 3.2 e tipos do Node 20 | Testes / Infraestrutura | Implementada | PR #23 (E-12) |
| [D43](#d43--token-de-redefinição-256-bits-só-o-hash-no-banco-uso-único) | Token de redefinição: 256 bits, só o hash no banco, uso único | Segurança | Implementada | PRs #24, #25 (E-12) |
| [D44](#d44--mesma-resposta-para-qualquer-e-mail-enviada-antes-do-processamento) | Mesma resposta para qualquer e-mail, enviada antes do processamento | Segurança / API | Implementada | PRs #24, #25 (E-12) |
| [D45](#d45--emissão-do-link-travada-por-usuário) | Emissão do link travada por usuário | Segurança / Dados | Implementada | PR #25 (E-12) |
| [D46](#d46--limites-de-pedidos-e-trust_proxy) | Limites de pedidos e `TRUST_PROXY` | Segurança | Implementada | PRs #24, #25 (E-12) |
| [D47](#d47--código-estável-nos-erros-da-recuperação-de-senha) | Código estável nos erros da recuperação de senha | API / Frontend | Implementada | PRs #25, #27 (E-12) |
| [D48](#d48--sessões-abertas-não-são-derrubadas-ao-redefinir-a-senha) | Sessões abertas não são derrubadas ao redefinir a senha | Segurança | Substituída pela D57 | — |
| [D49](#d49--busca-do-e-mail-sem-diferenciar-maiúsculas-só-no-pedido-do-link) | Busca do e-mail sem diferenciar maiúsculas só no pedido do link | Dados | Implementada | PRs #24, #25 (E-12) |
| [D50](#d50--token-fora-da-barra-de-endereço-antes-de-a-página-aparecer) | Token fora da barra de endereço antes de a página aparecer | Segurança / Frontend | Implementada | PR #22 (E-12) |
| [D51](#d51--comportamento-das-telas-de-recuperação) | Comportamento das telas de recuperação | Frontend | Implementada | PR #22 (E-12) |
| [D52](#d52--prs-empilhados-trocar-a-base-antes-do-merge) | PRs empilhados: trocar a base antes do merge | Processo | Adotada | PRs #25, #27 |
| [D53](#d53--lista-de-bloqueio-de-tokens-no-postgres) | Lista de bloqueio de tokens no Postgres | Segurança / Arquitetura | Implementada | PR #28 (E-10) |
| [D54](#d54--tokens-sem-jti-são-recusados) | Tokens sem `jti` são recusados | Segurança | Implementada | PR #28 (E-10) |
| [D55](#d55--sair-revoga-na-api-e-limpa-o-navegador-mesmo-se-a-api-falhar) | "Sair" revoga na API e limpa o navegador mesmo se a API falhar | Frontend | Implementada | PR #28 (E-10) |
| [D56](#d56--retenção-dos-dados-pessoais-da-identidade-lgpd) | Retenção dos dados pessoais da identidade (LGPD) | Dados / Segurança | Implementada | PR #29 |
| [D57](#d57--redefinir-a-senha-derruba-as-sessões-abertas) | Redefinir a senha derruba as sessões abertas | Segurança | Implementada | PR #29 |
| [D58](#d58--e-mail-em-minúsculas-no-cadastro-e-único-sem-diferenciar-maiúsculas) | E-mail em minúsculas no cadastro e único sem diferenciar maiúsculas | Dados | Implementada | PR #29 |
| [D59](#d59--senha-limitada-a-72-bytes) | Senha limitada a 72 bytes | Segurança | Implementada | PR #29 |
| [D60](#d60--referrer-policy-no-nginx-e-na-página) | `Referrer-Policy` no nginx e na página | Segurança / Frontend | Implementada | PR #29 |

---

## D01 — Captura com a sessão do usuário: navegador remoto controlado pelo usuário

**Status:** adotada pela equipe em 03/12/2026. ~~Implementação futura: item R6 do roteiro em `sprints/PLANEJAMENTO_SPRINT_EVOLUCAO.md`. Não faz parte do escopo da sprint atual (ver D11).~~ **Atualizado na fase de integridade da captura:** o spike validou a abordagem (`Docs/sprints/spike-navegador-remoto/RELATORIO_SPIKE.md`) e a parte de **vídeo** foi implementada como a gravação em alta integridade (D116, D117): o usuário navega no navegador remoto e aciona **Gravar** e **Parar** (no lugar do "Capturar" do item 3 abaixo), e o servidor grava, calcula o hash e registra IP, cabeçalhos e URLs visitadas. A **captura de tela** com a sessão do usuário pelo navegador remoto continua pendente (fora do escopo da D117). Os limites ficaram em sessões simultâneas no total (padrão 3) e uma por usuário, sem fila nem limite por organização (a fila é o R1).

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

**Status:** implementada (PR #9, item C-05 da sprint de correções).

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

**Status:** implementada (PR #9, C-05).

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

**Status:** implementada (PR #11, C-15).

- **Contexto:** o Apêndice A do documento de requisitos exige título e data/hora de início e fim nos REQ 08, 12 e 13. A D09 guardou a referência interna em `metadata` porque ainda não havia migrações; a D14 resolveu isso.
- **Decisão:** colunas `title VARCHAR(200)`, `started_at` e `finished_at` (`TIMESTAMPTZ`), criadas por migração. A referência interna continua em `metadata`. O título é **obrigatório** na criação e **não entra no hash**.
- **Alternativa rejeitada:** guardar tudo em `metadata`. São campos obrigatórios, exibidos e ordenáveis na listagem, e o banco não garantiria tipo nem tamanho.
- **Consequência:** colunas próprias e `metadata` convivem. A referência interna pode migrar para uma coluna depois.

## D17 — Início e fim definidos pela captura; registros antigos sem valor

**Status:** implementada (PR #11, C-15).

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

**Status:** implementada (PR #11, C-15).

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

**Status:** implementada (PR #11, C-15).

- **Decisão:** a contagem exibida nos detalhes ("informações dos dados" do Apêndice A) é **calculada** no caso de uso:
  - 1 imagem quando a captura concluiu, tem arquivo e é do tipo `SCREENSHOT`;
  - 1 vídeo quando o tipo é `VIDEO`;
  - 0 nos outros casos.
- **Alternativa rejeitada:** guardar a contagem numa coluna. Hoje cada registro gera no máximo um arquivo, então a coluna seria redundante.
- **Consequência:** quando um registro puder ter vários arquivos (vídeo, ZIP), o cálculo muda.

## D20 — Edição só de título e referência, só pelo dono, sem tocar na prova

**Status:** implementada (PR #13, C-13).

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

**Status:** implementada (PR #14, C-03).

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

---

## D22 — SSRF: como detectar endereço interno

**Status:** implementada (PR #10, item C-01).

- **Contexto:** o componente C11 da arquitetura e a ADR 3 exigem que a captura não alcance a rede interna. Checar só o texto da URL não pega nomes que resolvem para um IP interno (por exemplo, `localtest.me`) nem formas alternativas de escrever um IP.
- **Decisão:**
  - aceitar só `http` e `https`, interpretando a URL com `new URL()`, que já normaliza formas como `2130706433` e `0x7f.1`;
  - resolver o DNS de **todos** os endereços do nome; se **qualquer** um for interno, a URL é recusada;
  - IPv4: recusar as faixas especiais da IANA (privadas, loopback, link-local como `169.254.169.254`, CGNAT, documentação, multicast e reservadas);
  - IPv6: aceitar só o unicast global (`2000::/3`), menos as faixas de documentação e de transição; IPv4 escrito como IPv6 segue a regra do IPv4;
  - tudo com o `net.BlockList` do próprio Node, sem dependência nova.
- **Alternativas rejeitadas:**
  - lista de nomes proibidos (`localhost`…): não pega nomes públicos que apontam para IPs internos;
  - um pacote npm de SSRF: dependência a mais, e o Node já resolve;
  - proxy de saída ou rede isolada para o Chrome: é a solução mais robusta, mas é infraestrutura e fica como evolução.
- **Consequências:** nomes que não resolvem são recusados já na criação (400). Um IP que não dá para interpretar é bloqueado por segurança.

## D23 — SSRF: defesa em camadas

**Status:** implementada (PR #10, C-01).

- **Contexto:** uma URL pública pode redirecionar para um endereço interno, e o DNS pode mudar entre a checagem e o acesso (*DNS rebinding*).
- **Decisão:** a política de endereços (`ITargetUrlPolicy`, interface do domínio injetada no `app.ts`) é aplicada em quatro pontos:
  1. na criação do registro;
  2. antes de iniciar a captura;
  3. em **toda** requisição feita pelo navegador (redirecionamentos, navegação por JavaScript, iframes, imagens). Se a página principal for bloqueada, a captura falha; um recurso bloqueado só deixa de carregar;
  4. no IP que de fato respondeu cada requisição: se for interno, a captura falha.
- **Alternativas rejeitadas:**
  - checar só na criação: não cobre redirecionamentos;
  - falhar a captura inteira por qualquer recurso interno: páginas legítimas com um recurso mal configurado falhariam;
  - fixar no Chrome o IP resolvido: complexo, e a checagem do IP que respondeu cobre o mesmo caso.
- **Consequências:**
  - **limitação conhecida:** conexões WebSocket (`ws://`) não passam pela interceptação do Puppeteer. A mitigação é isolar a rede do Chrome;
  - futuras estratégias de captura (vídeo, navegador remoto da D01) reaproveitam a mesma política.
- **Como foi verificado:**
  - `localhost`, `127.0.0.1`, `10.0.0.1`, `169.254.169.254`, `[::1]`, `file://` e `localtest.me` são recusados;
  - um redirecionamento público → `169.254.169.254` é recusado;
  - num cenário simulado com um serviço interno que registrava acessos, ele recebeu **zero** acessos.

## D24 — Código HTTP, URL final e motivo em `metadata.capture`

**Status:** implementada (PR #12, C-02).

- **Contexto:** o C-02 precisava guardar dados novos enquanto o sistema de migrações (D14) estava sendo feito em paralelo, e o `EvidenceRecord` e o repositório estavam sendo alterados pelo C-15.
- **Decisão:** chave `capture` na coluna JSONB `metadata`, com `httpStatus`, `httpStatusText`, `finalUrl` e `failureReason`, lida e escrita por funções do domínio (`CaptureInfo.ts`), no mesmo padrão da D09.
- **Alternativas rejeitadas:** colunas novas, que exigiriam migração; campos novos no `EvidenceRecord`, que dariam conflito certo com o C-15.
- **Consequências:** não dá para filtrar por esses campos via SQL de forma simples. Com as migrações já existentes, podem virar colunas se for preciso. A D20 garante que a edição de título e referência preserva essa chave.

## D25 — Só resposta 2xx é captura válida

**Status:** implementada (PR #12, C-02).

- **Contexto:** pela D10, uma página de erro não pode virar prova.
- **Decisão:**
  - respostas 4xx e 5xx, um redirecionamento não seguido (3xx final) e a ausência de resposta HTTP viram `FAILED`, com o motivo;
  - vale o código da **última** resposta da página principal, o que cobre redirecionamentos HTTP e por JavaScript.
- **Alternativas rejeitadas:**
  - "concluída com alerta" para 4xx e 5xx: a página de erro continuaria com aparência de prova;
  - usar só a primeira resposta: ignoraria redirecionamentos por JavaScript.
- **Consequência:** bloqueios servidos com código 200 (como uma tela de CAPTCHA) continuam passando. Detectá-los exigiria analisar o conteúdo da página.

## D26 — Captura com erro não gera PNG nem hash

**Status:** implementada (PR #12, C-02).

- **Decisão:** quando a captura termina em `FAILED`, não se grava imagem nem hash; o usuário vê o motivo em texto.
- **Alternativa rejeitada:** guardar o print da página de erro, para ajudar o usuário a entender a falha. A tela mostraria imagem e hash de algo que não é prova, que é justamente a confusão que a D10 quer evitar.
- **Consequência:** o print da página de erro não fica disponível.

## D27 — "Prova garantida" calculada no backend

**Status:** implementada (PR #12, C-02).

- **Contexto:** a tela de detalhes mostrava o selo "AUTENTICADO" e "Garantida" em qualquer registro.
- **Decisão:**
  - o `GetRecordDetailsUseCase` devolve `isEvidenceGuaranteed` e `evidenceWarning`;
  - a prova só é garantida com status `COMPLETED`, resposta HTTP 2xx registrada, PNG com hash conferido e, quando existe, manifesto com hash conferido (D31);
  - nos outros casos, a tela mostra "FALHOU" ou "NÃO GARANTIDO", com o aviso, o código HTTP e a URL final.
- **Alternativas rejeitadas:**
  - regra no frontend: duplicaria a regra de negócio e não valeria para o relatório e o ZIP (REQ 14 e 15);
  - tratar como 2xx os registros antigos sem código HTTP: afirmaria algo que não foi verificado.
- **Consequência:** as capturas anteriores ao C-02 aparecem como "NÃO GARANTIDO" até serem recapturadas.

## D28 — Códigos de resposta para falhas de captura

**Status:** implementada (PR #12, C-02).

- **Contexto:** toda falha respondia 500 com o erro cru do Puppeteer.
- **Decisão:**
  - endereço bloqueado (SSRF) → **400**;
  - captura sem prova válida → **422**, com o motivo em português;
  - os erros mais comuns são traduzidos (DNS, conexão, certificado, tempo esgotado, ciclo de redirecionamentos, HTTP 4xx/5xx).
- **Alternativa rejeitada:** responder 200 com status `FAILED` no corpo: o frontend trata erros pelo código da resposta.
- **Pendência:** erros **desconhecidos** do Puppeteer ainda chegam com o texto original, e uma falha do banco dentro do fluxo de falha ainda cai num 500 com a mensagem crua (também apontado na D21).

## D29 — Esperas e rolagem da captura

**Status:** implementada (PR #15, C-07).

- **Contexto:** a espera por `networkidle2` estourava os 30 s em sites que nunca param de fazer requisições, e o conteúdo carregado sob demanda saía em branco.
- **Decisão:** a captura segue etapas com limite de tempo, e uma etapa que estoura é ignorada, em vez de derrubar a captura:
  1. carregar o HTML (`domcontentloaded`, até 30 s);
  2. esperar o `load` (até 15 s);
  3. rolar a página até o fim, uma tela por vez (até 30.000 px ou 15 s);
  4. esperar a rede silenciar (até 5 s) e as imagens (até 5 s);
  5. voltar ao topo e tirar o print.
- **Alternativas rejeitadas:**
  - aumentar o tempo do `networkidle2`: continuaria falhando nesses sites;
  - esperar um tempo fixo: lento e sem garantia;
  - rolar sem limite: não termina em páginas de rolagem infinita.
- **Consequências:**
  - páginas simples ficaram cerca de 5 s mais lentas, e o pior caso passou de cerca de 30 s para cerca de 70 s;
  - áreas com rolagem própria, dentro da página, não são capturadas inteiras.
- **Como foi verificado:**

  | Cenário | Antes | Depois |
  |---|---|---|
  | Página com 30 imagens sob demanda | 2 de 30 imagens | 30 de 30 |
  | Página que nunca para de fazer requisições | falha em 30 s | captura em 5,7 s |

## D30 — Idioma pt-BR sem esconder a automação

**Status:** implementada (PR #15, C-07).

- **Contexto:** o C-07 pede o idioma pt-BR, mas a D10 proíbe esconder que é um robô.
- **Decisão:**
  - o cabeçalho `Accept-Language` e o idioma do navegador (`navigator.language`, `Intl`) passam a ser pt-BR, configurados pelo protocolo do Chrome;
  - o User-Agent continua sendo o mesmo, com `HeadlessChrome`, e `navigator.webdriver` continua `true`.
- **Alternativas rejeitadas:**
  - mudar só o cabeçalho: o idioma do navegador continuaria `en-US`;
  - trocar o User-Agent por um de navegador comum: esconderia a automação (D10).
- **Consequência:** alguns sites redirecionam para a versão em português; o GitHub, por exemplo, acrescenta `?locale=pt-br`, que aparece como URL final.

## D31 — Formato e guarda do manifesto

**Status:** implementada (PR #16, C-09).

- **Contexto:** a ADR 7 e o componente C12 preveem um manifesto da coleta, que também é a base do ZIP do REQ 15.
- **Decisão:**
  - um `manifest.json` gerado junto com o PNG, na versão 1, com chaves em inglês (como a API) e **ordem fixa**: versão, gerador, id do registro, tipo, URL pedida, URL final, código HTTP, data e hora em UTC, IP do servidor, navegador (User-Agent e tamanho da janela), cabeçalhos da requisição e da resposta (em ordem alfabética) e a evidência (nome, tipo, tamanho e SHA-256 do PNG);
  - o arquivo é salvo pelo `IStorageProvider`, e o caminho e o SHA-256 dele ficam em `metadata.manifest`;
  - nova rota `GET /api/records/:id/manifest`, só para o dono, que devolve os bytes exatos do arquivo;
  - nos detalhes, o hash do manifesto é conferido; se ele foi alterado, a prova deixa de ser "Garantida" (D27). A tela ganhou o botão **"Baixar manifesto (JSON)"**.
- **Alternativas rejeitadas:**
  - guardar o hash do manifesto dentro dele mesmo: é circular;
  - montar o manifesto na hora do download: não seria um registro imutável, e o hash mudaria;
  - chaves em português: fugiria do padrão do código e da API;
  - gerar manifesto para capturas `FAILED`: não há evidência para descrever (D26).
- **Consequências:** registros antigos não têm manifesto, e o botão não aparece para eles. Mudanças futuras de formato devem aumentar a versão.

## D32 — O que entra e o que fica fora do manifesto

**Status:** implementada (PR #16, C-09).

- **Contexto:** o manifesto não pode mudar depois de gerado e não deve expor credenciais.
- **Decisão:**
  - **ficam fora:**
    - título e referência interna, que são editáveis (D20) e não fazem parte da coleta;
    - os cabeçalhos `cookie`, `authorization` e `proxy-authorization` da requisição, que na captura com sessão do usuário (D01) seriam credenciais;
  - **ficam dentro:**
    - os cabeçalhos realmente enviados, como `accept-language` e `user-agent`;
    - os cabeçalhos da resposta completos, como a coluna `http_headers` já guardava;
  - o IP registrado é o do **site capturado**. O valor inventado `127.0.0.1`, usado quando o IP não era conhecido, saiu da captura.
- **Alternativa rejeitada:** incluir a referência interna: o hash do manifesto mudaria a cada edição.
- **Consequência:** o IP público do próprio servidor do Veridit não é registrado, porque exigiria uma consulta a um serviço externo.

---

## D33 — Modo de desenvolvimento definido pelo `NODE_ENV`

**Status:** implementada (PR #8, item C-04).

- **Contexto:** o backend usava um `JWT_SECRET` padrão, escrito no código. Qualquer pessoa com acesso ao repositório podia gerar tokens válidos. O `npm run dev` local não define `NODE_ENV`.
- **Decisão:**
  - o modo é `NODE_ENV`, e a ausência dele vale como `development`;
  - em `development`, o backend aceita subir sem segredo, usando o de desenvolvimento, e mostra um aviso;
  - em qualquer outro modo (`production`, `test`…), exige um `JWT_SECRET` com **pelo menos 32 caracteres** e **diferente do valor antigo publicado**; senão, não sobe e mostra um erro explícito;
  - o Dockerfile e o compose definem `NODE_ENV=production`.
- **Alternativas rejeitadas:**
  - tratar a ausência de `NODE_ENV` como produção: quebraria o `npm run dev`, ou exigiria mudar o script, com o problema de sintaxe de variáveis no Windows;
  - gerar um segredo aleatório a cada início em desenvolvimento: a sessão cairia a cada reinício automático do `tsx watch`.
- **Consequências:**
  - **quem já tem um `.env` copiado do exemplo antigo precisa gerar um segredo novo** (`openssl rand -hex 32`), senão o backend no Docker não sobe;
  - os testes automatizados (C-08) vão precisar definir `JWT_SECRET`.

## D34 — `JWT_SECRET` lido do `.env`, validado pelo backend

**Status:** implementada (PR #8, C-04).

- **Decisão:** o compose lê `JWT_SECRET: ${JWT_SECRET:-}` do `.env`, sem valor padrão. A validação fica no backend (D33). O `.env.example` traz o campo vazio, com a instrução de como gerar o segredo.
- **Alternativa rejeitada:** a sintaxe `${JWT_SECRET:?…}` do Compose. Ela faz **qualquer** comando do Compose falhar sem a variável, até `docker compose up -d postgres`, o que quebraria o fluxo de desenvolvimento local (D12).
- **Consequência:** sem o segredo, o container do backend reinicia em loop, com o erro no log.

## D35 — Chrome baixado numa camada própria do Docker

**Status:** implementada (PR #17, C-06).

- **Contexto:**
  - as correções do `backend/Dockerfile` (Node 20 e instalação do Chrome) nunca tinham sido commitadas;
  - o `backend/package-lock.json` não estava no repositório;
  - o frontend usava Node 18.
- **Decisão:**
  - aplicar as correções do `backend/Dockerfile` e passar o frontend para Node 20;
  - versionar o `backend/package-lock.json` e usar `npm ci` nos dois serviços;
  - instalar as dependências sem o Chrome (`PUPPETEER_SKIP_DOWNLOAD=true`) e baixá-lo numa **camada separada**, com até 3 tentativas;
  - criar um `.dockerignore` nos dois serviços (o frontend copiava o `node_modules` do computador para dentro da imagem).
- **Alternativas rejeitadas:**
  - Chromium do Debian via `apt`: versão diferente da fixada pelo Puppeteer, sem garantia de compatibilidade;
  - copiar o Chrome do computador para a imagem: não funciona num clone novo (foi usado só no teste local);
  - manter o download dentro do `npm install`: qualquer falha refaria a instalação inteira.
- **Consequências:**
  - **o download do Chrome dentro do Docker não foi validado nesta rede**: falhou nas 3 tentativas, com o download parado e `ECONNRESET`. A rede desta máquina trava em downloads grandes do `storage.googleapis.com`. Precisa ser confirmado em outra rede;
  - **atenção ao merge com o C-05 (PR #9):** ele muda o `backend/package.json` sem trazer o lock. Depois de mergear os dois, é preciso rodar `npm install` em `backend/` e commitar o lock atualizado, senão o `npm ci` do Docker falha.
- **Como foi verificado:**
  - o frontend foi construído e serve `/` e as rotas internas (fallback do nginx);
  - o backend foi testado numa imagem igual à oficial, mas com o Chrome copiado do computador: `/health`, cadastro, login, captura do `github.com` e download do PNG com o hash conferido.

## D36 — Validação do Docker sem mexer nos containers existentes

**Status:** adotada como prática (PR #17, C-06).

- **Contexto:** o `docker-compose.yml` usa nomes fixos de container, e o `veridit-postgres` estava em uso pelo desenvolvimento e pelos outros agentes.
- **Decisão:** testar o Docker sem `docker compose up` nem `down` do projeto inteiro:
  - construir as imagens com `docker compose build`;
  - rodar as imagens com `docker run`, em nomes e portas próprios, ligadas à rede do compose e ao `veridit-postgres`;
  - remover os containers e as imagens de teste no fim.
- **Alternativa rejeitada:** `docker compose up`/`down`, que recriaria ou derrubaria o banco compartilhado.
- **Consequência:** o fluxo completo do `docker compose up --build` (ordem de subida, *healthcheck*, volume das evidências) ainda não foi exercitado.

## D37 — Saldo escondido até existir a carteira

**Status:** implementada (PR #18, C-11).

- **Contexto:** "Saldo: 12 créditos" estava escrito direto no `Navbar.tsx`, e a carteira só chega na sprint de evolução (E-06).
- **Decisão:** remover o saldo da barra, com um comentário apontando para o E-06.
- **Alternativas rejeitadas:**
  - rotular como "em breve" ou "demonstração": ainda sugere uma funcionalidade que não existe;
  - esconder com uma opção de configuração: deixaria código morto.
- **Consequência:** no E-06, o bloco do saldo volta, ligado à carteira real.

## D38 — Favicon em SVG e ICO

**Status:** implementada (PR #19, C-14).

- **Contexto:** `/favicon.ico` dava 404 no servidor de desenvolvimento e, no nginx, caía no fallback da SPA e devolvia HTML.
- **Decisão:** `favicon.svg` e `favicon.ico` (16, 32 e 48 px), um "V" branco sobre fundo preto, na pasta `frontend/public`, com os dois links no `index.html`.
- **Alternativa rejeitada:** só o SVG: quem pede `/favicon.ico` direto continuaria recebendo HTML no nginx.
- **Consequência:** para mudar o ícone, é preciso gerar os dois arquivos de novo.

## D39 — Fila de e-mails na caixa de saída do Postgres, antes do Redis

**Status:** implementada (PR #23, E-12 / RS-02). Era a pergunta Q-RS2 do plano `sprints/PLANEJAMENTO_RECUPERAR_SENHA.md`.

- **Contexto:** a ADR 8 pede envio de e-mails **assíncrono**, com **novas tentativas** e **histórico**. A arquitetura faz isso com a fila do C18 (Redis + BullMQ), que só entra no roteiro R1. A recuperação de senha (REQ 02) precisava de e-mail antes disso.
- **Decisão:**
  - os casos de uso gravam o pedido de e-mail na tabela `identidade.email_outbox` e seguem em frente;
  - um *worker* no mesmo processo lê a tabela a cada 5 s (`EMAIL_WORKER_INTERVAL_MS`), envia e registra o resultado;
  - a tabela é a fila e o histórico ao mesmo tempo;
  - os casos de uso conhecem só a interface `IEmailQueue`, e o worker só `IEmailSender`.
- **Alternativas rejeitadas:**
  - **antecipar o Redis + BullMQ:** um container e uma dependência novos só para um requisito de prioridade média, misturando este item com o R1;
  - **enviar dentro da requisição** ou num `setImmediate`: fere a ADR 8, porque o e-mail se perde se o provedor falhar ou o processo cair, e a resposta fica lenta.
- **Consequências:**
  - quando o R1 chegar, troca-se só a implementação de `IEmailQueue` (princípio D), sem mexer nos casos de uso;
  - os e-mails dos REQ 07, 10 e 11 vão usar a mesma caixa de saída;
  - o banco recebe uma consulta a cada 5 s, mesmo sem e-mails.

## D40 — Worker de e-mails: novas tentativas, retomada e histórico sem dados sensíveis

**Status:** implementada (PR #23, RS-02.5).

- **Decisão:**
  - o lote é pego com `FOR UPDATE SKIP LOCKED`: dois workers (ou réplicas) nunca pegam o mesmo e-mail;
  - falhou: nova tentativa em 1, 2, 4 e 8 min; na **5ª falha**, o e-mail vira `FAILED`;
  - um e-mail em `SENDING` há mais de 5 min é de um worker que caiu, e volta para a fila;
  - o SMTP tem tempo limite de 30 s por etapa, bem abaixo desses 5 min, para o mesmo e-mail não ser enviado duas vezes por lentidão;
  - depois do envio ou da desistência, **os dados sensíveis saem do histórico**. Cada template declara os seus; no de redefinição, é o link;
  - os logs trazem só o id e o template, sem destinatário nem dados;
  - quando a conexão falha, o erro guardado traz o código e as mensagens internas. Antes, o `AggregateError` do Node chegava sem mensagem.
- **Consequências:**
  - a entrega é **"pelo menos uma vez"**: se o banco cair entre o envio e o registro de `SENT`, o e-mail pode sair de novo depois de 5 min. Para avisos e links de senha, isso é aceitável;
  - enquanto o e-mail de redefinição está pendente, o link fica na tabela. Ele sai no envio e expira em 30 min.

## D41 — Mailpit em desenvolvimento; SMTP obrigatório fora dele

**Status:** implementada (PR #23, RS-00.3 e RS-02.6).

- **Decisão:**
  - o compose ganhou o **Mailpit** (`axllent/mailpit:v1.21`): SMTP na porta 1025 e caixa de entrada web em `http://localhost:8025`. Ele recebe todos os e-mails e não entrega nada para a internet;
  - o backend do compose aponta para ele por padrão;
  - em `NODE_ENV=development` **sem** `SMTP_HOST`, os e-mails são escritos no terminal (`ConsoleEmailSender`);
  - fora de `development`, o backend **não sobe** sem `SMTP_HOST`, assim como acontece com o `JWT_SECRET` (D34). Assim, um e-mail de redefinição não se perde em silêncio.
- **Alternativas rejeitadas:**
  - um provedor real em desenvolvimento: exige conta e credenciais e pode mandar e-mail para pessoas de verdade;
  - escrever no terminal também fora de `development`: o link de redefinição apareceria nos logs.
- **Consequências:**
  - o Mailpit guarda os e-mails só na memória e perde tudo ao reiniciar;
  - o provedor de produção fica para depois do piloto (Q-RS6).

## D42 — Testes com Vitest 3.2 e tipos do Node 20

**Status:** implementada (PR #23, RS-00.2).

- **Decisão:**
  - **Vitest 3.2**, com os testes em `backend/tests/`, fora do build. É a base do C-08;
  - **`@types/node` 20**, alinhado ao Node 20 do projeto;
  - o lockfile é gerado com o **npm 10**, o mesmo da imagem `node:20`.
- **Por quê:**
  - o Vitest 5 exige Node 22;
  - o Vitest 3.2 usa o vite 7, que pede `@types/node` ≥ 20.19 como dependência opcional. Com `@types/node` 18, o lockfile gerado pelo npm 11 (o desta máquina) **quebrava o `npm ci` da imagem Docker**.
- **Consequências:**
  - dependências novas devem ser instaladas pelo npm 10 (por exemplo, `docker run node:20-bookworm-slim npm install --package-lock-only …`) ou conferidas com `npm ci` na imagem;
  - testes de integração com o PostgreSQL só rodam com `TEST_POSTGRES_DB` apontando para um banco de teste.

## D43 — Token de redefinição: 256 bits, só o hash no banco, uso único

**Status:** implementada (PRs #24 e #25, RS-03).

- **Decisão:**
  - o token tem **32 bytes aleatórios** (`crypto.randomBytes`), em base64url; o banco guarda só o **SHA-256** dele;
  - o link vale **30 min** (`PASSWORD_RESET_TTL_MINUTES`, no máximo 24 h), contados pelo relógio do banco;
  - o uso é único, com um só `UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING user_id`. Com pedidos simultâneos, só um recebe o usuário;
  - o token é usado **antes** de a senha ser gravada: se a gravação falhar, o link fica gasto e o usuário pede outro;
  - a nova senha segue a **mesma regra do cadastro** (8 a 72 caracteres), com um esquema zod compartilhado;
  - depois da troca, os outros links do usuário são invalidados e sai o aviso "sua senha foi alterada".
- **Alternativas rejeitadas:**
  - **guardar o token puro:** quem lesse o banco poderia redefinir senhas;
  - **JWT como token de redefinição:** não dá para garantir o uso único sem guardar estado, e o link ficaria longo.
- **Consequência:** a regra de 72 conta caracteres, mas o bcrypt trunca em 72 **bytes**: senhas com muitos acentos ou emojis são truncadas. A limitação vem do cadastro e foi resolvida na [D59](#d59--senha-limitada-a-72-bytes).

## D44 — Mesma resposta para qualquer e-mail, enviada antes do processamento

**Status:** implementada (PRs #24 e #25).

- **Contexto:** a recuperação de senha não pode revelar quais e-mails estão cadastrados, porque o Veridit guarda CPF, OAB e provas.
- **Decisão:**
  - `POST /password/forgot` responde sempre **202** com a mesma mensagem;
  - o 202 sai **antes** de o pedido ser processado. Assim, o tempo de resposta também não denuncia se a conta existe;
  - o e-mail vai para o endereço **cadastrado**, nunca para o que foi digitado;
  - erros do processamento ficam só no log, sem o e-mail.
- **Alternativa rejeitada:** processar e depois responder: com conta, a resposta demoraria mais (mais consultas), e a diferença revelaria a conta.
- **Consequência:** se o processamento falhar (por exemplo, com o banco fora do ar), o usuário não fica sabendo e precisa pedir de novo.

## D45 — Emissão do link travada por usuário

**Status:** implementada (PR #25). Defeito encontrado na revisão independente do PR #24.

- **Contexto:** contar os pedidos, invalidar os links antigos e criar o novo eram consultas separadas. **10 pedidos simultâneos** do mesmo e-mail geravam **10 links (8 válidos) e 10 e-mails**, furando o limite de 3 por hora e a regra de um link válido. Os testes de unidade não pegavam isso, porque os falsos processam um pedido por vez.
- **Decisão:**
  - a emissão roda numa transação com trava por usuário (`pg_advisory_xact_lock`);
  - um índice único parcial (`user_id WHERE used_at IS NULL`) garante, **no próprio banco**, no máximo um link não usado por usuário;
  - entraram testes de integração com o PostgreSQL de verdade: 10 pedidos simultâneos geram 3 links, com 1 válido; 15 usos simultâneos do mesmo token dão 1 sucesso.
- **Alternativa rejeitada:** travar a linha do usuário (`SELECT … FOR UPDATE` em `users`): também funciona, mas bloquearia outras operações sobre o usuário. A trava *advisory* afeta só a emissão de links.
- **Consequência:** criar o link e enfileirar o e-mail ainda são passos separados. Se a fila falhar logo depois, o link conta no limite sem e-mail. É raro, basta pedir de novo, e fica como risco aceito.

## D46 — Limites de pedidos e `TRUST_PROXY`

**Status:** implementada (PRs #24 e #25).

- **Decisão:**
  - **por e-mail:** 3 links por hora, contados na tabela. Acima disso, a resposta continua 202 e nada é enviado (D44);
  - **por IP:** 10 requisições a cada 15 min, somando as duas rotas (`express-rate-limit`), com 429, `RateLimit` e `Retry-After`. O login não entra nessa conta;
  - **`TRUST_PROXY`:** número de proxies reversos na frente do backend, desligado por padrão.
- **Por quê do `TRUST_PROXY`:**
  - atrás de um proxy, todos os clientes teriam o IP dele, e 10 pedidos bloqueariam a recuperação de senha **de todo mundo**;
  - `true` não é aceito: com ele, qualquer cliente escolheria o próprio IP pelo `X-Forwarded-For`.
- **Consequência:** o limite por IP fica na memória do processo. Zera ao reiniciar e não é dividido entre réplicas; passa para o Redis quando os serviços forem separados (R1/R8).

## D47 — Código estável nos erros da recuperação de senha

**Status:** implementada (PRs #25 e #27). Sugestão do agente das telas.

- **Contexto:** "link inválido" e "senha fora da regra" chegavam os dois como 400, e a tela precisaria comparar textos para oferecer "Pedir um novo link".
- **Decisão:**
  - os erros ganharam um campo `code`: `INVALID_OR_EXPIRED_TOKEN` (400) e `TOO_MANY_REQUESTS` (429);
  - a tela reconhece o link inválido **só pelo `code`**, sem usar o texto como reserva;
  - no 429, a tela mostra a mensagem da API só quando vem esse `code`. Um 429 de fora da nossa API (de um proxy, por exemplo) pode não ter um `error` legível.
- **Alternativa rejeitada:** comparar a frase do erro, o que prenderia a tela a um texto que pode mudar.
- **Consequência:** o `code` faz parte do contrato da API. Mudá-lo exige mudar o frontend junto.

## D48 — Sessões abertas não são derrubadas ao redefinir a senha

**Status:** substituída pela [D57](#d57--redefinir-a-senha-derruba-as-sessões-abertas), depois do E-10. Era a decisão Q-RS3 do plano.

- **Contexto:** o JWT vale 15 min e é validado sem consultar o banco (ADR 5).
- **Decisão:** depois de redefinir a senha, um token emitido antes continua válido **até expirar**, no máximo 15 min.
- **Alternativas rejeitadas, por enquanto:**
  - consultar a data da troca de senha a cada requisição: contraria a ADR 5;
  - lista de bloqueio: vem com o logout com revogação (E-10).
- **Consequência:** é para ser revista junto com o E-10.

## D49 — Busca do e-mail sem diferenciar maiúsculas só no pedido do link

**Status:** implementada (PRs #24 e #25). Q-RS7 do plano.

- **Contexto:** o cadastro e o login comparam o e-mail exatamente como foi digitado.
- **Decisão:**
  - só o pedido do link ignora maiúsculas (`LOWER(email)`, com índice);
  - se houver duas contas que só diferem por maiúsculas, vale a grafia exata e, depois, a conta mais antiga. Hoje não há casos no banco.
- **Consequência:** normalizar o e-mail no cadastro e no login é um item à parte, que deve começar conferindo se existem duplicatas. Feito na [D58](#d58--e-mail-em-minúsculas-no-cadastro-e-único-sem-diferenciar-maiúsculas).

## D50 — Token fora da barra de endereço antes de a página aparecer

**Status:** implementada (PR #22, RS-04.4). Decisão do agente das telas.

- **Decisão:**
  - a tela `/redefinir-senha` lê o token uma vez e o remove da URL com `navigate(…, { replace: true })` num `useLayoutEffect`, antes da primeira pintura;
  - depois disso, o token fica só em memória (`useRef`) e nunca vai para o console;
  - uma meta `referrer` com `no-referrer` é aplicada enquanto a tela está aberta e removida ao sair.
- **Alternativa rejeitada:** `window.history.replaceState` direto: deixaria o React Router com a URL antiga e mexeria no estado do histórico dele.
- **Consequência:** a meta só vale depois de o JavaScript rodar. Um cabeçalho `Referrer-Policy` no nginx para essa rota fica pendente; hoje o único pedido anterior é o das fontes do Google, que pela política padrão recebe só a origem, sem o token. Feito na [D60](#d60--referrer-policy-no-nginx-e-na-página).

## D51 — Comportamento das telas de recuperação

**Status:** implementada (PR #22). Decisões do agente das telas.

- **Decisão:**
  - quem já está logado e abre `/recuperar-senha` ou `/redefinir-senha` vai para `/capturar`, como no login e no cadastro;
  - o aviso "Senha alterada. Entre com a nova senha." vai para o login pelo *state* do React Router, que é apagado em seguida para o aviso não voltar ao recarregar;
  - a senha é validada no cliente **sem `maxLength`**, porque ele cortaria sem aviso uma senha colada com mais de 72 caracteres. O formulário usa `noValidate`, para as mensagens saírem sempre em português;
  - depois do 202, o formulário dá lugar à mensagem, a uma dica sobre a caixa de spam e ao "Voltar ao login";
  - as duas telas compartilham estilos em `components/authFormStyles.ts`, sem refatorar o login e o cadastro.
- **Consequência:** o login e o cadastro ainda mostravam "Failed to fetch" em falha de rede, porque não usavam o `describeRequestError` das telas novas. Resolvido no PR #29: as duas telas passaram a usá-lo.

## D52 — PRs empilhados: trocar a base antes do merge

**Status:** adotada como prática (04/12/2026).

- **Contexto:**
  - o PR #24 era empilhado sobre o #23, com a base `feat/rs-base-emails`;
  - depois do merge do #23, a base não foi trocada para `master`, e o merge do #24 entrou na branch do #23;
  - o GitHub só troca a base sozinho quando a branch de base é apagada. O conteúdo foi levado para a `master` pelo PR #25;
  - no mesmo dia, um ajuste das telas foi enviado para a branch do #22 **depois** do merge dele, e também ficou fora da `master`. Foi levado pelo PR #27.
- **Decisão:**
  - todo PR empilhado avisa no topo da descrição que a base precisa ser trocada;
  - depois do merge do PR de baixo, a troca de base é conferida antes do merge do de cima;
  - quando o merge cair na base errada, abre-se um PR novo da mesma branch para a `master`, sem reverter nada;
  - não se faz push numa branch cujo PR já foi mergeado: o ajuste vai num PR novo, e quem está trabalhando nela confere o estado do PR antes do push;
  - frentes que dependem uma da outra são integradas **por merge**, nunca por *rebase* com *force push*, para não reescrever o que já foi revisado.
- **Alternativa:** apagar a branch do PR de baixo logo após o merge (o GitHub passa a trocar a base sozinho) ou evitar PRs empilhados quando a espera for curta.

## D53 — Lista de bloqueio de tokens no Postgres

**Status:** implementada (E-10, REQ 04, componente C03).

- **Contexto:** o "Sair" só apagava o token no navegador. Quem tivesse uma cópia do token continuava usando a API por até 15 min.
- **Decisão:**
  - todo JWT ganha um identificador único (`jti`);
  - `POST /api/identity/logout` coloca o `jti` do token da própria requisição na tabela `identidade.revoked_tokens` até ele expirar, e responde 204;
  - o validador (C17) passa a conferir, além da assinatura, se o token não está na lista. É uma consulta por chave primária a cada requisição autenticada;
  - se a lista não puder ser consultada, a requisição é **recusada com 503**: na dúvida, um token revogado não passa;
  - a cada revogação, as entradas de tokens expirados há mais de 5 min são apagadas. A folga cobre a diferença entre o relógio do banco e o do Node, e uma falha na limpeza não desfaz a revogação;
  - a tabela **não tem chave estrangeira para `users`**. Com `ON DELETE CASCADE`, apagar o usuário apagaria as revogações e reativaria os tokens dele; sem cascata, o logout de um usuário já apagado daria erro (achado da revisão do PR #28).
- **Alternativas rejeitadas:**
  - **Redis**, como prevê a arquitetura: ainda não está no compose (R1). A interface `ITokenRevocationList` permite trocar depois, sem mudar o middleware;
  - **lista em memória:** zeraria ao reiniciar e não seria dividida entre réplicas;
  - **revogar todas as sessões do usuário** no logout: o REQ 04 pede para encerrar a sessão atual, e as outras sessões continuam valendo.
- **Consequências:**
  - a ADR 5 pedia validação sem estado compartilhado. Agora há uma consulta ao banco por requisição; é o preço da revogação imediata, previsto no C03 da arquitetura;
  - com a mesma tabela dá para, no futuro, derrubar as sessões ao redefinir a senha (D48).

## D54 — Tokens sem `jti` são recusados

**Status:** implementada (E-10).

- **Decisão:** um token sem `jti` (emitido antes desta mudança) é tratado como inválido.
- **Por quê:** ele não poderia ser revogado. Como os tokens valem 15 min, o efeito é, no máximo, pedir um novo login uma vez depois da atualização.

## D55 — "Sair" revoga na API e limpa o navegador mesmo se a API falhar

**Status:** implementada (E-10).

- **Decisão:**
  - o botão "Sair" chama `POST /identity/logout`, **espera a resposta** e só então apaga a sessão local e vai para o login;
  - se a chamada falhar ou demorar mais de **3 s** (API fora do ar, travada ou token já inválido), a sessão local é apagada assim mesmo, porque o usuário pediu para sair;
  - quando a sessão expira sozinha (a API recusou o token), só o navegador é limpo, porque não há o que revogar.
- **Por que esperar:** indo para `/login` antes de apagar a sessão, a tela de login ainda veria o usuário logado e o mandaria de volta para `/capturar`.

## D56 — Retenção dos dados pessoais da identidade (LGPD)

**Status:** implementada (PR #29). Pendência do plano da recuperação de senha.

- **Contexto:** os links de redefinição guardam o IP de quem pediu, e a caixa de saída guarda o destinatário de cada e-mail. Nada era apagado.
- **Decisão:** um job no backend (`PostgresIdentityDataRetention`) roda ao iniciar e depois **a cada hora**, e apaga:
  - links de redefinição criados há mais de `DATA_RETENTION_DAYS` dias (padrão **30**, no máximo 3650), com o IP junto;
  - e-mails **SENT** ou **FAILED** parados há mais desse prazo. PENDING e SENDING nunca são apagados;
  - tokens revogados que já expiraram (5 min de folga, como na D53).
- **Por quê 30 dias:** o limite de 3 links por hora só olha a última hora, e 30 dias deixam tempo para investigar um abuso.
- **Alternativas rejeitadas:**
  - **apagar só na hora de criar um link novo:** quem nunca mais pede um link ficaria com o IP guardado para sempre;
  - **`pg_cron`:** exigiria uma extensão no Postgres do compose.
- **Consequências:**
  - com mais de uma réplica do backend, cada uma roda o job. Os `DELETE` são idempotentes, então isso só repete trabalho;
  - ao encerrar, o backend espera a limpeza em andamento antes de fechar o banco (achado da revisão do PR #29).

## D57 — Redefinir a senha derruba as sessões abertas

**Status:** implementada (PR #29). Substitui a D48.

- **Contexto:** a D48 deixava uma sessão antiga valer até 15 min depois da troca de senha, à espera do E-10. Com a lista de bloqueio do E-10 (D53), o validador já consulta o banco a cada requisição.
- **Decisão:**
  - nova coluna `identidade.users.session_version`, que começa em 0;
  - o **mesmo `UPDATE`** que grava o novo hash da senha sobe a versão em 1;
  - o login põe a versão lida junto com o hash no JWT (claim `sv`). O validador (C17) recusa, com 401 "Sessão encerrada", o token cuja versão não é mais a atual, em qualquer dispositivo;
  - a conferência vai **na mesma consulta** da lista de bloqueio, as duas por chave primária. Um token de usuário que não existe mais também é recusado;
  - tokens sem `sv` (emitidos antes desta mudança) são recusados, como os sem `jti` (D54): quem estava logado entra de novo uma vez.
- **Por que versão e não horário:** a primeira versão deste PR gravava o horário da troca e recusava tokens com `iat` até ele. A revisão do PR #29 achou dois problemas:
  - **corrida:** um login com a senha antiga que leu o usuário antes da troca, mas assinou o token depois do horário gravado, sobreviveria à troca;
  - **precisão:** o `iat` tem precisão de segundos, então um login válido no mesmo segundo da troca era recusado.
  Com a versão, o login lê o hash e a versão na mesma consulta: ou vê os dois antigos (e o token nasce já recusado), ou os dois novos (e precisou da senha nova). Não sobra corrida nem horário para comparar, e não há tabela para limpar.
- **Consequência:** "sair de todos os dispositivos" pode subir a mesma versão no futuro.

## D58 — E-mail em minúsculas no cadastro e único sem diferenciar maiúsculas

**Status:** implementada (PR #29). Completa a D49 (Q-RS7).

- **Contexto:** o cadastro aceitava `Maria@x.com` e `maria@x.com` como contas diferentes, e o login exigia a grafia exata do cadastro.
- **Decisão:**
  - o cadastro grava o e-mail **em minúsculas**;
  - o cadastro (conferência de duplicado), o login e o pedido do link buscam **sem diferenciar maiúsculas** (`findByEmailIgnoringCase`). A busca que diferenciava (`findByEmail`) saiu do repositório;
  - um índice **único** em `LOWER(email)` substitui o índice simples da D49. Dois cadastros simultâneos com grafias diferentes param no banco, com a mesma mensagem de "já cadastrado";
  - contas antigas gravadas com maiúsculas continuam funcionando, porque toda busca ignora maiúsculas. Por isso a migration não reescreve os e-mails.
- **Consequência:** a migration falha se o banco já tiver duas contas que só diferem por maiúsculas. Elas precisam ser unificadas à mão antes. No banco de desenvolvimento não havia nenhuma.

## D59 — Senha limitada a 72 bytes

**Status:** implementada (PR #29). Resolve a consequência da D43.

- **Contexto:** o bcrypt só considera os primeiros 72 **bytes**. A regra contava 72 **caracteres**, então uma senha longa com acentos ou emojis tinha o final ignorado sem aviso.
- **Decisão:**
  - o limite passa a ser de **72 bytes em UTF-8**: no backend (zod, `Buffer.byteLength`) e nas telas de cadastro e redefinição (`TextEncoder`, em `services/passwordRule.ts`), com a mesma mensagem. O campo do cadastro perdeu o `maxLength={72}`, que contava caracteres e cortaria sem aviso uma senha colada (como já fazia a tela de redefinição, D51);
  - a mensagem explica em linguagem simples: "use no máximo 72 caracteres sem acento (letras acentuadas e emojis contam como mais de um)".
- **Alternativa rejeitada:** aplicar SHA-256 antes do bcrypt para aceitar qualquer tamanho: mudaria o hash das senhas existentes e exigiria migrar todas.
- **Consequência:** as senhas que já existem não mudam. Quem tiver uma senha antiga acima do limite continua entrando com ela; a regra vale no próximo cadastro ou troca.

## D60 — `Referrer-Policy` no nginx e na página

**Status:** implementada (PR #29). Completa a D50.

- **Decisão:**
  - o nginx do Portal Web envia `Referrer-Policy: no-referrer` em **todas** as respostas (`always`), repetido no bloco `/assets/`, porque um `add_header` dentro de um `location` anula os do `server`;
  - o `index.html` ganha a meta `referrer` com `no-referrer`, que vale também no servidor do Vite e antes de o JavaScript rodar. A meta da D50 continua na tela de redefinição, sem conflito;
  - vale para todas as rotas, porque o SPA não depende do Referer em lugar nenhum.
- **Alternativa rejeitada:** o cabeçalho só em `/redefinir-senha`: o SPA troca de rota no navegador, então a primeira página carregada pode ser outra.

## D61 — E-01 sem migração de dados: o banco de desenvolvimento é recriado

**Status:** implementada (E-01).

- **Contexto:** o plano da sprint previa migrar os usuários e registros atuais para organizações pessoais. Não há usuários reais: só contas de teste.
- **Decisão:**
  - as migrations do E-01 **recusam** um banco que já tenha usuários ou registros, com uma mensagem que manda recriar o banco;
  - para aplicar: `DROP DATABASE veridit WITH (FORCE)`, `CREATE DATABASE veridit` e `npm run migrate`. Os bancos de teste também são recriados;
  - sem migração de dados, as colunas novas nascem `NOT NULL` direto, sem fase intermediária com valores nulos.
- **Consequência:** quem já tinha o banco de desenvolvimento perde as contas e registros de teste e se cadastra de novo. Tokens antigos são recusados (não têm `accountType`), então quem estava logado entra de novo.

## D62 — Regras de integridade no próprio banco; CPF só com dígitos; `role` vira `account_type`

**Status:** implementada (E-01).

- **Contexto:** as regras só existiam na aplicação. Um bug ou um `INSERT` manual podia gravar um advogado sem OAB, um CPF inválido ou alterar uma prova concluída. O CPF era guardado como digitado, então `123.456.789-09` e `12345678909` passavam como CPFs diferentes no `UNIQUE`.
- **Decisão:** a aplicação continua validando, para responder com mensagens claras; o banco passa a ser a última barreira:
  - **usuários:** `account_type` só `lawyer` ou `common`, sem valor padrão; advogado exige OAB; OAB no formato `NÚMERO/UF` (`^[0-9]{1,6}/[A-Z]{2}$`); CPF com 11 dígitos e dígito verificador conferido pela função `identidade.cpf_valido`; e-mail em minúsculas e sem espaços (completa a D58); nome não vazio; `updated_at` mantido por trigger;
  - **CPF:** a API aceita com ou sem pontuação e guarda só os dígitos (`normalizeCpf`); confere o dígito verificador antes do banco (`isValidCpf`), com a mensagem "CPF inválido: confira os dígitos.";
  - **OAB:** o cadastro aceita a UF em minúsculas e grava em maiúsculas. A tela de cadastro só aceita dígitos no número;
  - **`role` → `account_type`:** a coluna, o campo da API (`accountType`), o domínio e o token (claim `accountType`). O nome "papel" (`role`) fica só para o papel do usuário **na organização** (D63), para não confundir advogado/comum com administrador/membro;
  - **registros:** `status` e `capture_type` só com os valores conhecidos; todo registro **nasce `PENDING`** (nenhuma prova é inserida pronta); transições permitidas `PENDING → CAPTURING → COMPLETED | FAILED`, `FAILED → CAPTURING` e `CAPTURING → CAPTURING` (retomar captura abandonada, D65); o `id` nunca muda; registro concluído exige arquivo, hash (64 hexadecimais minúsculos) e data; a prova concluída **não muda nem é apagada**, nem por `TRUNCATE` (ADR 7). Só o título e a referência interna (`metadata.internalReference`, C-13) continuam editáveis;
  - os erros dos triggers usam o código `23000` (`integrity_constraint_violation`).
- **Consequência:** cada regra tem um teste de integração (`tests/integration/regrasDoBanco.pg.test.ts`), com o banco recusando o caso proibido e aceitando o permitido.

## D63 — Organizações e membros; organização pessoal criada no cadastro

**Status:** implementada (E-01). Base do E-02 (N1).

- **Decisão:**
  - `identidade.organizations` (`personal`, `created_by`) e `identidade.memberships` (chave `organization_id` + `user_id`, papel `ADMIN`, `RECORDER` ou `VIEWER`);
  - **todo cadastro cria uma organização pessoal**, com o nome do usuário e ele como `ADMIN`, na **mesma transação** do usuário (`saveWithPersonalOrganization`). Se o cadastro falha, nada fica para trás;
  - regras no banco:
    - uma organização pessoal por usuário (índice único parcial); organização pessoal só tem o criador, como `ADMIN`;
    - `personal` e `created_by` não mudam depois de criada (senão bastaria desmarcar `personal`, adicionar alguém e marcar de novo);
    - a organização pessoal só é apagada **junto com o usuário**, na mesma transação. Por isso a chave estrangeira de `created_by` é adiada para o fim da transação;
    - **nunca uma organização sem administrador**, conferido por triggers **adiados** (no fim da transação), para permitir trocar o administrador numa transação só. A conferência trava a linha da organização (`FOR UPDATE`): duas transações que removem administradores diferentes ao mesmo tempo rodam uma depois da outra, e a segunda vê a remoção da primeira.
- **Alternativa rejeitada:** criar a organização pessoal só quando o usuário fosse capturar: deixaria usuários sem organização e cada módulo teria de tratar esse caso.

## D64 — Carteira e extrato de créditos com as regras no banco; carteira criada pelo E-06

**Status:** tabelas implementadas (E-01); uso no E-06.

- **Decisão:**
  - `creditos.wallets` (uma por organização, saldo nunca negativo) e `creditos.ledger_entries` (extrato **imutável**, C09). O valor tem sinal: `GRANT` +, `RESERVE` −, `CONFIRM` 0, `REFUND` + igual ao reservado;
  - o **saldo é mantido pelo banco**: um trigger soma cada lançamento novo na carteira, e o saldo não pode ser alterado por fora dos lançamentos. Uma reserva sem saldo falha no próprio `INSERT`;
  - **uma reserva por tentativa de captura**: `CONFIRM` e `REFUND` apontam a reserva que concluem (`reservation_id`), na mesma carteira e no mesmo registro, e cada reserva é concluída uma vez só. Só pode haver uma reserva **aberta** por registro, e nenhuma depois de o registro ser cobrado (`CONFIRM`, uma vez por registro). Assim, uma captura que falhou é estornada e pode ser tentada de novo com uma reserva nova (ADR 3: captura que falha não consome créditos). Uma trava por registro (`pg_advisory_xact_lock`) faz reservas e conclusões do mesmo registro rodarem uma de cada vez;
  - **alternativa rejeitada:** uma reserva por registro para sempre (primeira versão do PR #30): a revisão mostrou que impedia cobrar a nova tentativa depois de uma falha;
  - **a carteira não é criada no cadastro**: o cadastro é do serviço de identidade, e a ADR 4 diz que cada serviço só escreve no seu esquema. O módulo de créditos (E-06) cria a carteira da organização no primeiro uso, com saldo 0. Pelo mesmo motivo, não há chave estrangeira entre esquemas.

## D65 — Registros pertencem à organização; compartilhamento; captura reserva o registro de forma atômica

**Status:** implementada (E-01). Base do E-05 e do E-08 (N2, N3).

- **Decisão:**
  - `evidence_records.organization_id` obrigatório e imutável. Até o E-03 (organização ativa no token), o registro vai para a **organização pessoal** de quem cria, que o módulo de registros consulta pelo adaptador `IdentityUserDirectory` (ADR 4). `user_id` continua sendo quem capturou;
  - `registros.evidence_shares`: compartilhamento com um usuário ou com a organização inteira (`shared_with_user_id` nulo). Só pode ser **revogado** (`revoked_at`), uma vez, e nunca apagado, para guardar o histórico. Sem compartilhamento ativo repetido;
  - **bug corrigido na captura:** o caso de uso não conferia o status, então um registro já concluído podia ser capturado de novo, trocando a prova. Agora a captura pega o registro com um `UPDATE ... WHERE status IN ('PENDING', 'FAILED') RETURNING` (atômico): registro concluído responde **409** ("a prova não pode ser refeita"), e registro em captura por outro pedido também responde **409** (`RecordBusyError`). Duas capturas simultâneas do mesmo registro não rodam mais;
  - `started_at` (no claim) e `finished_at` vêm do **mesmo relógio**, o da aplicação, e o fim nunca fica antes do início. A primeira versão gravava o início com o relógio do banco e o fim com o da aplicação: uma falha rápida violava o CHECK `finished_at >= started_at` e deixava o registro preso em `CAPTURING`;
  - **captura abandonada:** se o processo cair no meio, o registro fica `CAPTURING`. Depois de 10 minutos do início, uma nova captura pode retomá-lo (`CAPTURING → CAPTURING`);
  - um erro inesperado na captura responde 500 com uma mensagem genérica, sem a mensagem interna do banco;
  - as anotações (C-13) não mudam enquanto o registro está em captura, conferido no próprio `UPDATE` (a captura regravaria o título e a referência com a cópia lida ao começar). Responde 409.

**Correções da revisão do PR #30:** o PR #30 foi mergeado antes de as correções da revisão subirem. Por isso elas vêm numa migration nova, `correcoes-revisao-e01`, em vez de alterar as migrations já mergeadas, que podem ter sido aplicadas por alguém. As regras descritas na D62 a D65 já incluem essas correções (marcadas como "primeira versão" onde mudaram). Quem já rodou as migrations do PR #30 só precisa rodar `npm run migrate` de novo.

## D66 — Gestão de organizações: papel conferido no banco a cada pedido; 404 para quem não é membro

**Status:** implementada (E-02).

- **Contexto:** o token ainda não tem organização (isso vem no E-03), e as rotas de membros recebem a organização na URL.
- **Decisão:**
  - as rotas de organizações e membros (`/api/identity/organizations`) conferem o papel de quem chama **no banco, a cada pedido** (`memberships`, por chave primária). Um papel rebaixado ou um membro removido vale já no pedido seguinte, sem esperar o token vencer;
  - organização inexistente, ou de que o usuário não é membro, responde **404** com a mesma mensagem: não revela que a organização existe (mesmo padrão dos registros, D02);
  - um membro que não é administrador recebe **403** ao gerenciar membros;
  - ids fora do formato UUID respondem 404 sem ir ao banco;
  - nas alterações (adicionar, mudar papel, remover outra pessoa), quem pede é conferido como administrador **de novo, na mesma transação da alteração**, com a linha dele travada (`FOR SHARE`) até o fim. Um administrador rebaixado enquanto o pedido dele está em andamento não consegue concluí-lo (revisão do PR #32). Se dois pedidos travarem um ao outro, o banco desfaz um deles e a resposta é 409 "tente de novo".
- **Para o E-03 e o E-04:** as operações comuns (capturar, consultar) podem usar o papel do token, mas **gerenciar membros continua conferindo no banco**.

## D67 — Adicionar membro por e-mail de uma conta já cadastrada

**Status:** implementada (E-02).

- **Decisão:**
  - o administrador adiciona uma conta **já cadastrada**, pelo e-mail (sem diferenciar maiúsculas, D58), escolhendo o papel. O padrão é registrador (`RECORDER`);
  - e-mail sem conta responde **404** "Nenhuma conta com este e-mail". Isso revela se o e-mail tem conta, mas só para um administrador logado. Para limitar varreduras: no máximo **30 adições por usuário a cada 15 minutos** (contadas pelo usuário do token, não pelo IP), com 429;
  - quem já é membro responde 409. Dois pedidos simultâneos para a mesma pessoa param na chave da tabela e recebem o mesmo 409;
  - **sem aceite:** a pessoa adicionada não é consultada. Quem adiciona também vê o nome dela, na resposta e na lista de membros. Para ninguém ficar preso numa organização em que foi posto sem querer (inclusive como administrador), qualquer membro pode sair, e o último membro também (D69). Risco aceito até existir o convite com aceite.
- **Alternativa rejeitada:** convite por e-mail, com a mesma resposta havendo conta ou não. Exige tabela de convites, e-mail e telas novas. Fica para uma versão futura.

## D68 — A organização pessoal não é gerenciada

**Status:** implementada (E-02). Completa a D63.

- **Decisão:** a organização pessoal não recebe membros, não muda papéis e não se sai dela. A aplicação responde **409** "A organização pessoal é só sua. Crie uma organização para trabalhar em equipe." antes de chegar ao banco (que também recusa, D63).

## D69 — Nunca sem administrador: mensagem clara e pedidos simultâneos

**Status:** implementada (E-02). Usa a regra do banco da D63.

- **Decisão:**
  - o último administrador não se rebaixa, não sai e não é removido: **409** "A organização precisa de pelo menos um administrador. Promova outro membro antes.";
  - o caso de uso confere antes (contando os administradores), para dar a mensagem. Para dois pedidos simultâneos (dois administradores se rebaixando ao mesmo tempo), vale a conferência do banco: o repositório roda a alteração numa transação explícita, o trigger adiado roda no `COMMIT`, e o erro dele (identificado pela função `ensure_organization_has_admin`) vira a mesma mensagem;
  - **sair da organização:** qualquer membro remove a si mesmo (`DELETE .../members/{próprio id}`), com qualquer papel. Remover outra pessoa exige ser administrador;
  - **o último membro pode sair:** a organização fica **vazia**, sem acesso de ninguém, e os registros e a carteira dela continuam guardados (provas são permanentes, ADR 7). A regra do banco passou de "nunca sem administrador" para "**nunca com membros e sem administrador**" (migration `organizacao-vazia`). O último administrador só é barrado enquanto houver outros membros: ele promove alguém ou remove os demais antes. A organização pessoal continua nunca ficando vazia;
  - **por quê:** a revisão do PR #32 mostrou que, sem aceite (D67), alguém podia criar uma organização, adicionar outra pessoa como administradora e sair. A pessoa ficava presa: não podia sair (último administrador) nem apagar a organização.
- **Consequência:** um teste de integração força a sobreposição das duas transações: as duas conferem a regra antes de qualquer uma terminar. Ele prova que a segunda espera a trava da primeira e é recusada. Sem a trava `FOR UPDATE` no trigger, o teste falha (conferido).

## D70 — Quem vê os membros; o que acontece com quem sai

**Status:** implementada (E-02).

- **Decisão:**
  - **qualquer membro** vê a lista de membros (nome, e-mail, papel e desde quando), para saber com quem compartilhar (E-08). Sem CPF nem OAB;
  - os registros de quem sai **ficam na organização** (ela é a dona, D65), e `user_id` continua mostrando quem capturou. A partir do E-05, quem saiu perde o acesso;
  - apagar e renomear organização ficam fora do E-02: apagar envolve registros permanentes e créditos.
- **Alerta para o E-03 e o E-04:** se o papel das operações comuns vier só do token, um membro removido ou rebaixado mantém o acesso até o token vencer (15 minutos). Proposta para lá: a remoção e a troca de papel invalidam os tokens daquela organização, como a D57 faz com a troca de senha.

## D71 — O token leva a organização ativa; o papel é lido do banco a cada pedido

**Status:** implementada (E-03). Muda o texto do plano da sprint para o E-03 e o E-04.

- **Contexto:** o plano previa o token com `organizationId` e `organizationRole`, e o E-04 conferindo o papel "do token, sem consultar o banco". Com o papel no token, um membro removido ou rebaixado manteria o acesso até o token vencer, em até 15 minutos (alerta da D70).
- **Decisão:**
  - o token leva só a **organização ativa** (claim `org`), sem o papel;
  - o papel **atual** é lido do banco a cada pedido, **na mesma consulta** que já confere a lista de bloqueio e a versão das sessões (D54, D57), com mais uma busca por chave primária em `memberships`. O pedido continua com uma consulta de sessão só;
  - o `authMiddleware` põe o papel em `req.user.organizationRole`. Remover ou rebaixar um membro vale **no pedido seguinte**, com o mesmo token;
  - tokens sem `org` (de antes do E-03) são recusados, como na D62: quem estava logado entra de novo uma vez.
- **Alternativa rejeitada:** papel no token e uma versão por membership, subida a cada mudança, para invalidar os tokens. Seria mais código e mais um campo conferido, com o mesmo custo de consulta.

## D72 — Quem sai da organização ativa continua logado, com papel nulo

**Status:** implementada (E-03). O E-04 usa.

- **Decisão:** se a pessoa não é mais membro da organização ativa (saiu ou foi removida), o token **continua válido** para o que não depende da organização: ver a sessão, listar as organizações, trocar de organização e sair. O papel fica **nulo**. As rotas da organização (E-04) recusam com 403 e o código `ORGANIZATION_ACCESS_ENDED`, e o frontend troca para a organização pessoal.
- **Por que não 401:** obrigaria a entrar de novo só para trocar de organização.

## D73 — Login na organização pessoal; troca de organização com token novo

**Status:** implementada (E-03).

- **Decisão:**
  - o login entra **sempre na organização pessoal**. A resposta mantém `token` e `user`, e ganha `activeOrganization` (id, nome, pessoal, papel) e `organizations` (a lista de `GET /organizations`). O frontend atual ignora os campos novos e continua funcionando;
  - `POST /api/identity/session/organization { organizationId }` troca a organização ativa e responde como o login, com um **token novo**. Não sendo membro, ou com id fora do formato: 404, sem revogar nada;
  - **o token do pedido é consumido antes de o novo ser emitido**, de forma atômica: ele vai para a lista de bloqueio com um `INSERT ... ON CONFLICT DO NOTHING RETURNING`, e só segue o pedido que de fato o inseriu. Os outros recebem 401 "Sessão encerrada". Assim, pedidos simultâneos com o mesmo token geram **no máximo um** token novo, e um logout ao mesmo tempo também consome o token: só um dos dois vence;
  - **o token novo herda a expiração e a versão de sessões do antigo.** Trocar de organização não estende nem renova a sessão, e uma troca de senha no meio do pedido não gera um token válido na versão nova (D57): nesse caso, a resposta também é 401;
  - **por quê:** a revisão do PR #33 mostrou que a primeira versão (emitir e só depois revogar) transformava um token em vários, cada um com 15 minutos novos. Isso dava para renovar sem fim, inclusive depois do logout;
  - lembrar a última organização usada fica para depois (seria uma coluna nova em `users`).
- **Correção junto:** o login respondia 401 com a mensagem de **qualquer** erro que não fosse do banco. Um bug virava "credenciais inválidas" e expunha a mensagem interna. Agora só `InvalidCredentialsError` (e-mail ou senha errados) responde 401; o resto responde 500 genérico, com log.

## D74 — A sessão atual pode ser consultada

**Status:** implementada (E-03).

- **Decisão:** `GET /api/identity/session` devolve o usuário, a organização ativa com o **papel atual** (nulo se a pessoa saiu, D72) e a lista de organizações. O frontend usa isso para se atualizar depois de uma mudança de papel ou de uma remoção, sem novo login.
- **Registros no E-03:** nada mudou. Criar registro na organização ativa exige conferir o papel (quem só consulta não cria), e isso é do E-04. Mudar a criação no E-03 abriria uma janela, entre os dois PRs, em que um membro de consulta poderia criar registros.

## D75 — Uma matriz de permissões e um middleware por rota

**Status:** implementada (E-04).

- **Decisão:**
  - a matriz do plano da sprint fica num arquivo só, `identity/domain/Permissions.ts`:
    - as operações: `members:manage`, `records:create`, `records:capture`, `records:annotate`, `records:read`, `records:share`, `credits:grant`;
    - a função `can(role, operation)`. Papel nulo nunca pode;
  - as rotas pedem a operação com o middleware `authorize(operation)` (`shared/infra/authorize.ts`), posto depois do `auth`;
  - o middleware lê só `req.user.organizationRole`, o papel **atual** na organização ativa que a consulta da sessão já trouxe (D71). Não há consulta nova por pedido;
  - `credits:grant` e `records:share` já estão na matriz, com teste; o E-06 e o E-08 só põem o `authorize` nas rotas novas.
- **Corrida aceita:** o papel é lido no início do pedido. Se a pessoa for rebaixada durante uma captura que já começou, essa captura termina; o pedido seguinte já é recusado. O mesmo vale para a criação: removida entre a conferência e o INSERT, a pessoa cria o registro na organização de onde saiu, e ele fica com a organização (como os registros de quem sai, D70). Uma trava no banco ligaria o esquema `registros` ao `identidade`, contra a ADR 4.

## D76 — Recusas com 403 e um código

**Status:** implementada (E-04).

- **Decisão:**
  - quem saiu da organização ativa (papel nulo, D72): **403** com `code: 'ORGANIZATION_ACCESS_ENDED'`, inclusive para consultar;
  - papel sem a permissão: **403** com `code: 'FORBIDDEN_OPERATION'` e uma mensagem que diz o que falta (por exemplo, "Seu papel nesta organização não permite capturar registros");
  - os códigos deixam o frontend (E-09) reagir sem ler o texto: com `ORGANIZATION_ACCESS_ENDED`, troca para a organização pessoal.

## D77 — Editar título e referência segue a captura

**Status:** implementada (E-04).

- **Contexto:** a matriz da sprint não tem uma linha para as anotações do registro (título e referência interna, C-13).
- **Decisão:** `records:annotate` vale para **administrador e registrador**, como a captura. O perfil de consulta só lê e baixa.
- **Rotas de registros:** criar → `records:create`; capturar → `records:capture`; editar → `records:annotate`; listar, detalhes, arquivo e manifesto → `records:read`.

## D78 — Gerenciar membros continua pela organização da URL

**Status:** implementada (E-04).

- **Decisão:** as rotas de membros (E-02) **não** usam o `authorize`, porque a organização delas vem na URL, e não da sessão. O middleware conferiria o papel na organização ativa, que pode ser outra. Elas continuam conferindo o papel no banco, também dentro da transação (D69). Muda só a origem da regra: o `OrganizationAccess`, a remoção de membros e a conferência dentro da transação (`PostgresOrganizationRepository`) usam `can(role, 'members:manage')`, da mesma matriz. As respostas não mudam (404 para não-membro, 403 para quem não é administrador).

## D79 — Registros nascem na organização ativa e só são acessíveis por ela

**Status:** implementada (E-04). O E-05 amplia.

- **Decisão:**
  - o registro é criado na **organização ativa** da sessão, e não mais na pessoal (D65). O `findPersonalOrganizationId` saiu do `IUserDirectory`;
  - toda ação num registro (detalhes, captura, edição, arquivo e manifesto) exige **ser o dono e a organização do registro estar ativa**. Fora disso, a resposta é **404**, como para um registro alheio. A listagem traz os registros do usuário na organização ativa.
- **Por quê:** sem a segunda condição, quem foi rebaixado a consulta numa organização trocaria para a organização pessoal (onde é administrador) e continuaria capturando e editando os registros da outra, porque o papel conferido seria o da pessoal. Exigindo a organização do registro ativa, o papel conferido é sempre o da organização dona.
- **Para o E-05:** trocar "ser o dono" por "ser **membro** da organização ativa" (todos veem; capturar e editar seguem o papel), somar os compartilhados (E-08), e fazer os testes de isolamento com duas organizações. (O índice `idx_records_organization_created` já existia desde o E-01; não precisou ser criado.) *O E-05 seguiu a ADR 11 em vez de "ser membro": ver D80.*

## D80 — Quem vê um registro: quem capturou e quem recebeu o compartilhamento

**Status:** implementada (E-05). Muda o texto do E-05 no plano da sprint.

- **Contexto:** os documentos discordavam. O E-05 da sprint dizia "membro da organização dona, ou alguém com quem o registro foi compartilhado". A ADR 11 diz que "uma evidência só fica visível para outros membros quando alguém a compartilha de forma explícita". E a Q5 (compartilhar com membros específicos, com "toda a organização" como opção) só faz sentido se, por padrão, os outros membros não veem o registro.
- **Decisão (opção A do planejamento):** o registro é acessível se **for da organização ativa** e (**foi o usuário que o capturou**, ou há um **compartilhamento ativo** com ele, ou com a organização inteira). O papel continua vindo do `authorize` (D75).
- **Alternativas rejeitadas:**
  - B: o mesmo, mais o administrador vendo todos os registros da organização. Comum num escritório, mas a ADR 11 não abre exceção;
  - C: todos os membros veem tudo. Tornaria inútil o compartilhamento dentro da organização (E-08).
- **Consequência conhecida:** quem sai da organização deixa os registros nela (D70), mas, sem compartilhamento, ninguém mais os vê. Resolver isso (transferir, ou abrir ao administrador) fica para uma decisão futura.

## D81 — A regra de acesso fica na consulta ao banco

**Status:** implementada (E-05).

- **Decisão:** `IRecordRepository.findAccessible(recordId, actor)` e `listAccessible(actor)` levam a regra da D80 no próprio `WHERE`: `organization_id` da organização ativa, mais "capturado pelo usuário ou compartilhado com ele ou com a organização, sem revogação". Devolvem também o **tipo de acesso**: `OWNER` (capturou) ou `SHARED`.
- **Por quê:** nenhuma consulta de registros deixa de filtrar pela organização (texto da sprint), e um registro de outra organização nunca sai do banco. A verificação em código depois de buscar o registro (`canActOnRecord`, D79) saiu.
- **Desempenho:** a listagem usa o índice `idx_records_organization_created`; o compartilhamento é buscado pelos índices únicos parciais de `evidence_shares`. Sem migração nova.
- **Compartilhamento revogado** deixa de valer no pedido seguinte. Compartilhamento com quem saiu da organização não dá acesso: o papel é nulo (403) ou a pessoa está com outra organização ativa (404).
- **Para o E-08 (apontado na revisão do PR #37):**
  - o compartilhamento com uma pessoa não é revogado quando ela sai da organização. Se ela voltar, o compartilhamento antigo volta a valer. O E-08 decide entre revogar os compartilhamentos ao remover o membro ou só aceitar os criados depois do último ingresso;
  - o banco não garante que `shared_with_user_id` seja membro da organização do registro. Hoje isso não vaza nada (a consulta exige a organização ativa igual à do registro, e o `authorize` exige o vínculo), mas o E-08 deve conferir o vínculo ao criar o compartilhamento.

## D82 — Quem recebeu um registro só lê e baixa

**Status:** implementada (E-05).

- **Decisão:** com acesso `SHARED`, a pessoa vê os detalhes e baixa o arquivo e o manifesto. Capturar e editar o título e a referência continuam sendo de quem capturou (com papel ADMIN ou RECORDER). A tentativa responde **403** com `code: 'FORBIDDEN_OPERATION'` (`NotRecordOwnerError`), e não 404, porque a pessoa já vê o registro.
- Os detalhes passam a devolver `access`.

## D83 — A listagem traz os meus e os compartilhados comigo

**Status:** implementada (E-05).

- **Decisão:** `GET /records` devolve os registros acessíveis na organização ativa, do mais novo para o mais antigo, cada um com `access` (`OWNER` ou `SHARED`). A lista "compartilhados comigo" do E-08 pode ser um filtro sobre esta. Sem compartilhamentos, a lista é a mesma de antes, e o frontend atual continua funcionando.
- **Testes de isolamento (aceite):** pela API, com duas organizações, quatro usuários (um deles membro das duas) e compartilhamentos inseridos no banco de teste. O administrador de uma organização não lista, vê, baixa, captura nem edita os registros da outra, nem com o id certo, nem com o registro compartilhado com a organização inteira. Mutações na consulta (sem o filtro de organização, sem a revogação, com qualquer compartilhamento, com todos os membros vendo tudo) fazem os testes falharem.

## D84 — O administrador da organização concede créditos (com a ressalva da autoconcessão)

**Status:** implementada (E-06).

- **Decisão:** como na Q4 e na matriz do E-04, quem concede é o **administrador da organização ativa** (`credits:grant`). Cada concessão vira um lançamento `GRANT` com quem concedeu e o motivo.
- **Ressalva:** todo usuário é ADMIN da própria organização pessoal (D63), então **qualquer um pode se dar créditos**. No piloto, a carteira registra e controla o consumo, mas não limita quem quer capturar. No R4 a compra substituiu a concessão manual em produção (D114), mas, com o pagamento simulado e declarado pelo comprador (D112), isso só se fecha de vez com um gateway que confira o pagamento. (Texto ajustado pela D114: antes dizia que o R4 fecharia a brecha.)
- **Alternativa adiada:** um operador da plataforma (lista de e-mails no `.env` ou script) concederia os créditos. Fecharia a autoconcessão, mas foge da matriz e cria um papel fora das organizações. Fica para o R4, se a equipe preferir antes.

## D85 — Saldo para todos os membros; extrato só para o administrador

**Status:** implementada (E-06).

- **Decisão:**
  - `credits:read` (ADMIN, RECORDER e VIEWER): o registrador precisa saber se pode capturar;
  - `credits:statement` (só ADMIN): o extrato mostra o registro e o autor de cada captura. Mostrá-lo a todos revelaria registros que a pessoa não pode ver (D80, ADR 11).

## D86 — Módulo `credits` com a interface completa da carteira

**Status:** implementada (E-06). O E-07 usa.

- **Decisão:** o módulo novo (`backend/src/modules/credits`) só lê e escreve o esquema `creditos` (ADR 4). Os nomes dos autores vêm do módulo de identidade por um adaptador (`IdentityMemberDirectory`).
- `IWalletRepository` já sai com saldo, extrato, concessão, **reserva, confirmação e estorno**. Os três últimos ficam testados no PostgreSQL (concorrência, saldo insuficiente, estorno, nova tentativa, conclusão dupla), mas **sem rota e sem uso na captura**: ligar à captura é o E-07. `CAPTURE_COST = 1` (Q1).
- **Para o E-07 (revisão do PR #38):** a trava do banco por registro (reserva aberta, já cobrado) vale para todas as carteiras. Quem chama a reserva precisa garantir que o registro é da organização, senão uma reserva de outra organização bloquearia a captura dele. O E-07 confere isso antes de reservar.

## D87 — A carteira nasce no primeiro lançamento

**Status:** implementada (E-06).

- **Decisão:** a concessão cria a carteira na mesma transação (`INSERT ... ON CONFLICT (organization_id) DO NOTHING`), e concessões simultâneas na primeira vez criam uma carteira só. Consultar o saldo ou o extrato de uma organização sem carteira devolve 0 e uma lista vazia, **sem escrever nada**. Uma reserva sem carteira é saldo insuficiente e também não cria a carteira.

## D88 — A carteira é bloqueada em cada lançamento; saldo insuficiente com mensagem clara

**Status:** implementada (E-06).

- **Decisão:** concessão, reserva, confirmação e estorno abrem uma transação e fazem `SELECT ... FOR UPDATE` na carteira, como pede o plano da sprint. A reserva confere o saldo antes de gravar. Sem saldo: `InsufficientCreditsError` ("Saldo insuficiente: a captura custa 1 crédito e a organização tem 0. Peça créditos ao administrador da organização.").
- **Defesa em camadas:** o `CHECK` do saldo no banco (E-01) continua sendo a última barreira. Se ele disparar, também vira `InsufficientCreditsError`. Por isso, mesmo sem o `FOR UPDATE`, duas reservas simultâneas não passariam sem saldo. O bloqueio garante a mensagem certa e o saldo devolvido certo em cada concessão, e é isso que o teste de concessões simultâneas prova (os saldos devolvidos são 1 a 10).
- **O que os testes provam:** o bloqueio é provado pelo teste de concessões simultâneas. Nas reservas simultâneas e na conclusão dupla, o banco também segura sozinho (o `CHECK`, o índice único por reserva e o trigger), então esses testes provam o resultado, e não qual camada recusou. É intencional (revisão do PR #38).
- **Erros do banco viram erros do domínio:** reserva aberta ou captura já cobrada → `CaptureAlreadyReservedError`; reserva inexistente, de outra carteira ou já concluída (inclusive por outro pedido ao mesmo tempo) → `ReservationNotOpenError`.

## D89 — Limites da concessão

**Status:** implementada (E-06).

- **Decisão:** `amount` inteiro de **1 a 10.000** por concessão, contra erro de digitação e abuso (D84). `note` (motivo) obrigatório, de 3 a 500 caracteres, porque o lançamento é a auditoria. Validado no schema da rota e de novo no caso de uso.
- **Teto do saldo:** 1.000.000.000 por carteira. A coluna é `INTEGER`, e, com a autoconcessão (D84), sem teto o saldo estouraria com um erro 500 sem explicação. Acima do teto, a concessão responde 400 com o saldo atual. A reserva também recusa um valor que não seja inteiro positivo (`CreditValidationError`), em vez de deixar o banco recusar.

## D90 — Rotas da carteira, sempre da organização ativa

**Status:** implementada (E-06).

- **Decisão:**
  - `GET /api/credits/wallet` → `{ organizationId, balance }` (`credits:read`);
  - `GET /api/credits/wallet/entries?limit=&before=` → extrato do mais novo para o mais antigo, com o autor (`{ id, name }`) e `nextCursor`. `limit` padrão 50, máximo 200; `before` é o id do último lançamento visto. Um cursor de outra carteira não devolve nada (`credits:statement`);
  - `POST /api/credits/wallet/grants { amount, note }` → 201 com o lançamento e o saldo novo (`credits:grant`).
- A organização **não vem na URL**: é sempre a ativa da sessão. Não há como pedir a carteira de outra.
- **Índice:** o extrato filtra pela carteira com `idx_ledger_wallet_created` e ordena os lançamentos dela em memória. No volume do piloto, isso não pede migração. Se o extrato crescer, um índice `(wallet_id, created_at DESC, id DESC)` evita a ordenação.

## D91 — A data do lançamento é o momento do INSERT, e não o início da transação

**Status:** implementada (E-06, correção da revisão do PR #38).

- **Contexto:** `created_at` tinha `DEFAULT CURRENT_TIMESTAMP`, que no PostgreSQL é o horário do **início da transação**. Cada lançamento espera o bloqueio da carteira depois de começar. Por isso, uma transação que começou antes podia gravar depois, com um horário mais antigo que lançamentos já gravados. A revisão reproduziu isso com 15 concessões simultâneas: o extrato saía fora da ordem em que o saldo mudou. Quem paginasse enquanto alguém gravava podia **pular** um lançamento.
- **Decisão:** o lançamento grava `created_at = clock_timestamp()`, o momento do `INSERT`, já com a carteira bloqueada. Dentro de uma carteira, a ordem do extrato passa a ser a ordem em que o saldo mudou. O cursor `(created_at, id)` continua desempatando pelo id.
- **Testes:** ordem do extrato nas concessões simultâneas; paginação com lançamentos de mesmo horário; cursor de outra carteira mais novo. As três mutações que a revisão fez agora fazem algum teste falhar.
- **Também na revisão:** os nomes dos autores do extrato vêm numa consulta só (`findByIds`), e não uma por autor.

## D92 — E-09 adiantado: telas só do que já existe no backend

**Status:** implementada (E-09, parcial).

- **Contexto:** a pedido do usuário, o frontend do E-09 veio antes do E-07 e do E-08.
- **Decisão:** entram as telas de E-02 a E-06: seletor da organização ativa, tela **Membros**, ações conforme o papel, **saldo real** na Navbar e tela **Carteira** (extrato e concessão para o administrador). O que depende do backend do E-07 (mensagem de saldo insuficiente na captura) e do E-08 (botão Compartilhar, aba "Compartilhadas comigo") fica para depois. Os registros compartilhados já aparecem com a etiqueta "Compartilhado comigo" (o dado vem da API desde a D83).
- **Base visual:** o próprio frontend atual. As telas dos PDFs de `Docs/` não puderam ser abertas neste ambiente.

## D93 — O frontend espelha a matriz de papéis, e a API continua decidindo

**Status:** implementada (E-09).

- **Decisão:** `frontend/src/services/permissions.ts` copia a matriz do `Permissions.ts` (D75) só para **esconder** o que o papel não permite: quem só consulta não vê "Nova captura", e um registro compartilhado não mostra capturar nem editar. A API continua conferindo cada pedido (403).
- **Sessão:** o `AuthContext` guarda a organização ativa e a lista de organizações (login e `GET /identity/session`, D73 e D74) e relê a sessão ao abrir o app. Um 403 `FORBIDDEN_OPERATION` relê a sessão (o papel pode ter mudado); um 403 `ORGANIZATION_ACCESS_ENDED` volta para a organização pessoal com um aviso (D72).
- **Troca de organização:** grava o token novo (D73). Como o token antigo é revogado na troca, um pedido que saiu com ele e volta com 401 **não** encerra a sessão: os avisos de sessão só valem se o token do pedido ainda é o atual. Trocas simultâneas são feitas uma de cada vez.
- **Tela Membros:** aparece para qualquer membro de uma organização não pessoal (D68). *(Atualizado pelas D108 e D109: a tela virou **Organização**, em `/organizacao`, e o item aparece em qualquer organização, inclusive a pessoal, onde a tela só explica que ela não tem membros.)* O administrador gerencia; os demais papéis veem a lista só para leitura (D70) e podem **sair da organização** (D69). Um 403 ou 404 nessa tela relê a sessão.
- **Corrigido na revisão do PR #39:**
  - um pedido que sai com o token antigo e recebe 401 durante uma troca **não desloga**: espera a troca e compara os tokens. Só leituras (GET) são repetidas com o token novo; uma escrita não é repetida, porque cairia na outra organização;
  - "Sair" durante uma troca: um contador de geração da sessão descarta respostas atrasadas, e a troca que termina depois do logout revoga o próprio token novo;
  - várias abas: uma aba acompanha a troca de token ou o logout feitos em outra (evento `storage`), para não capturar na organização errada;
  - respostas atrasadas (registros, membros, saldo) são ignoradas quando já houve um pedido mais novo;
  - o seletor de organização fica bloqueado durante uma captura, e a captura para com uma mensagem clara se a organização mudar no meio;
  - trocas seguidas são feitas uma depois da outra.

## D94 — Captura integrada à carteira por porta de domínio (`ICreditWallet`) e reaproveitamento de reserva abandonada

**Status:** implementada (E-07).

- **Decisão:**
  - o módulo `records` define a porta `ICreditWallet` (DIP, ADR 4), implementada pelo adaptador `CreditsWalletAdapter` sobre `IWalletRepository`;
  - o `CaptureEvidenceUseCase` reivindica o registro (`claimForCapture`), reserva `CAPTURE_COST = 1` crédito na organização dona do registro antes de abrir o navegador, confirma após persistir `COMPLETED` e estorna (`refund`) em qualquer falha (HTTP não-2xx, SSRF ou exceção);
  - sem saldo: o registro vai para `FAILED` (não fica preso em `CAPTURING`, permitindo nova tentativa depois da concessão) e a API responde **402** com `code: 'INSUFFICIENT_CREDITS'`;
  - em retomada de captura abandonada (> 10 min), o adaptador consulta `findOpenReservationId(organizationId, recordId)` antes de reservar novamente, evitando erro de saldo insuficiente ou reserva duplicada quando a tentativa anterior caiu após reservar o último crédito.

## D95 — Compartilhamento explícito com validação de membro ativo e revogação na saída da organização

**Status:** implementada (E-08). Fecha as duas pendências da D81.

- **Decisão:**
  - rotas `/api/records/:recordId/shares` (`GET`, `POST`, `DELETE`) protegidas por `authorize('records:share')` e restritas ao responsável pelo registro (`OWNER`, D82);
  - compartilhamento individual valida que o destinatário é membro ativo da organização dona do registro via `IOrganizationDirectory` (ADR 4, ISP/DIP), bloqueia autocompartilhamento e bloqueia organização pessoal;
  - `GET /api/records?scope=all|mine|shared` permite filtrar "compartilhados comigo" diretamente na API;
  - ao remover ou sair de uma organização (`RemoveMemberUseCase`), o gancho `onMemberRemoved` revoga os compartilhamentos individuais ativos daquele usuário naquela organização (`revokeAllForUserInOrganization`), garantindo que um reingresso futuro não reative acessos antigos.

## D96 — Conclusão do E-09 no frontend (compartilhamento, abas e saldo na captura)

**Status:** implementada (E-09). Completa a D92.

- **Decisão:**
  - novo componente `RecordSharingPanel` na tela de detalhes (exibido só para `OWNER` com `records:share` em organizações de equipe), listando compartilhamentos ativos, permitindo compartilhar com membro específico ou toda a organização e revogar;
  - abas **Todos**, **Meus registros** e **Compartilhadas comigo** no Livro de Registros;
  - `DashboardPage` atualiza o saldo da barra (`refreshBalance`) após cada captura e exibe aviso com atalho direto para `/carteira` quando o saldo é 0 ou a API retorna `402 INSUFFICIENT_CREDITS`.

## D97 — Refatoração SOLID do módulo de registros (`C-10`)

**Status:** implementada (C-10).

- **Decisão:**
  - criados `ListRecordsUseCase`, `GetEvidenceFileUseCase` e `GetManifestFileUseCase`, removendo completamente `IRecordRepository` e `IStorageProvider` do `RecordsController` (princípios **S** e **D**);
  - criado `ICaptureStrategyRegistry` / `CaptureStrategyRegistry` mapeando `CaptureType → ICaptureStrategy`, permitindo registrar `VideoCaptureStrategy` futuramente sem modificar o `CaptureEvidenceUseCase` (princípio **O**).

## D98 — REQ 09 em modo cliente: o vídeo é gravado no navegador do usuário e enviado ao servidor

**Status:** implementada. Backend (Fase 1, com o ajuste do PDF) e interface de gravação no navegador (Fase 2, D103 a D105); a opção "Vídeo" voltou à tela de nova captura (D101, desfeita). Ajustada na revisão do PR #40 (D99 a D102). **Atualizado na fase de integridade da captura (D116 a D120):** este modo passou a ser o vídeo em **baixa integridade** (`VIDEO`/`LOW`); o vídeo em alta é gravado pelo servidor no navegador remoto (D117). O `/upload` agora recusa com 400 um registro `VIDEO`/`HIGH`, antes de travar e reservar. A trava e a cobrança descritas abaixo passaram para o `EvidenceCaptureCycle` (D119), com o mesmo comportamento. A proposta de texto para a ADR 7 foi refeita em dois **níveis** (D120), substituindo a de dois regimes por tipo que está mais abaixo.

- **Contexto:** a `VideoCaptureStrategy` (Puppeteer `page.screencast()`) depende de `ffmpeg` no runtime e grava em um navegador headless no servidor. Isso dificulta gravar interações do próprio usuário (sessão logada, cliques, navegação real) e aumenta o custo de infraestrutura. A equipe decidiu que o REQ 09 é gravar o que o usuário faz na tela dele.
- **Decisão:**
  - a gravação passa a rodar no navegador do usuário via `getDisplayMedia` + `MediaRecorder` (Fase 2, frontend); o backend recebe o WebM por `POST /api/records/:recordId/upload` (multipart, campo `file`, mais `declaredDurationMs` e `recordedAtUtc`), valida, hasheia (ADR 7), persiste e debita 1 crédito;
  - **cobrança (texto corrigido na revisão do PR #40):** reserva e confirmação **não** são atômicas. São duas chamadas separadas à carteira, com o trabalho no meio. O que acontece em cada ponto:
    1. todas as validações (mime, arquivo vazio, assinatura WebM, tamanho, duração, janela da data, D99) rodam antes de travar o registro: nada é travado nem reservado;
    2. a trava (`claimForCapture`, um `UPDATE` atômico, D65) deixa só um envio passar; o outro recebe **409** (`RecordBusyError`) sem reservar crédito;
    3. a reserva (`reserveForCapture`) debita o saldo numa transação própria. Sem saldo ou com conflito de reserva, o registro vai para `FAILED` e a API responde 402/409; numa falha interna da carteira, `FAILED` e 422 com mensagem genérica. Nos três casos nada fica reservado;
    4. hash, gravação do vídeo e do manifesto e o `update` que conclui o registro. Se qualquer um falhar, o crédito é **estornado primeiro** e só depois o registro é marcado `FAILED`. Se a marcação também falhar (banco fora do ar), o erro vai para o log e o registro fica `CAPTURING` até ser tratado como abandonado (10 min), quando aceita novo envio. Se o próprio estorno falhar, o erro vai para o log e a reserva fica aberta; o próximo envio do mesmo registro a reaproveita (`findOpenReservationId`, D94), sem cobrar de novo;
    5. a confirmação (`confirmReservation`) roda depois de o registro estar `COMPLETED`. Se falhar, o erro vai para o log e o registro continua `COMPLETED`: o saldo já foi debitado na reserva, mas o lançamento `CONFIRM` fica faltando, e a reserva aparece como aberta no extrato até uma conciliação manual;
  - **mensagens de erro (C-03):** numa falha interna (storage, banco, carteira) o cliente recebe só uma mensagem genérica, e o detalhe vai para o log com o id do registro. O `failureReason` gravado no registro, que a tela de detalhes mostra, também é o genérico. Erros de domínio (sem saldo, conflito, validações) continuam com a própria mensagem;
  - novo `IngestUploadedVideoUseCase`, separado do `CaptureEvidenceUseCase` (princípio **O**), sem reusar `ICaptureStrategy` (princípio **I**: a assinatura recebe uma URL, e aqui o cliente entrega os bytes). Depende só de interfaces do domínio (**D**); a leitura do multipart (busboy) fica na infra;
  - `VideoCaptureStrategy` continua no código como fallback oculto, desregistrada do `CaptureStrategyRegistry` público (`app.ts` registra só `SCREENSHOT`; `buildFallbackVideoStrategy` permite reativar); `ffmpeg` fica no Dockerfile (e agora é usado também pelo navegador remoto, D117). *Nota (D117):* o bloqueio de requisições dela passou a usar o guard compartilhado `PuppeteerRequestGuard`, sem mudar o comportamento; e, como fallback do servidor, ela grava registros `VIDEO`/`HIGH` (o `/capture` recusa `VIDEO`/`LOW`, D116);
  - `POST /api/records/:recordId/capture` num registro `VIDEO` responde **400** (`UnsupportedCaptureTypeError`); para isso o `CaptureEvidenceUseCase` passou a consultar o registry antes de travar o registro e reservar crédito, sem mudar o comportamento dos tipos suportados;
  - o manifesto segue como um único tipo `EvidenceManifest` com o campo `source` e os campos exclusivos de cada modo opcionais (em vez de um `IManifestBuilder` por modo): ele é só dado serializado, não há comportamento a variar;
  - `CaptureInfo.source = 'CLIENT_UPLOAD'` marca o registro para que a tela de detalhes não exija código HTTP (que não existe nesse modo) para considerar a evidência íntegra;
  - **IP de quem enviou (revisão do PR #40, D100):** fica em `CaptureInfo.uploadedFromIp` (coluna JSONB `metadata`) e no manifesto (`uploadedFromIp`), **não** na coluna `server_ip`, que fica `NULL` nos registros `CLIENT_UPLOAD`. A duração declarada fica em `CaptureInfo.durationMs` e no manifesto.
- **Consequências para a ADR 7:** o hash SHA-256 segue cobrindo a integridade do arquivo. A **neutralidade** da coleta (servidor como terceira testemunha, com IP, cabeçalhos e data carimbados por ele) **cai** no modo VIDEO. O `manifest.json` ganha a variante `source: 'CLIENT_UPLOAD'` sem `serverIp`, `httpStatus`, `httpHeaders` nem `finalUrl`, e com `declaredTargetUrl`, `capturedAtUtc` (data da gravação informada pelo cliente), `uploadedAtUtc` (carimbado pelo servidor), `uploadedFromIp`, `clientUserAgent` e `durationMs` (declarada). **A ADR 7 permanece inalterada**; a diferença de regime fica registrada aqui e deve ser apresentada na sessão supervisionada antes de qualquer alteração formal.
- **ADR 7 a revisar na próxima sessão supervisionada:** a proposta é que ela diga explicitamente que o regime de neutralidade vale só para a captura feita pelo servidor (`SCREENSHOT`). Texto para levar à sala:
  > A ADR 7 continua garantindo integridade bit a bit via SHA-256 em qualquer modo. A **neutralidade** da coleta (servidor como terceira testemunha, com IP, cabeçalhos e carimbo de tempo próprios) só se aplica à captura de tela feita pelo servidor. No vídeo gravado no navegador do usuário, o manifesto se distingue pelo campo `source: 'CLIENT_UPLOAD'` e troca os campos do servidor por campos declarados pelo usuário (`declaredTargetUrl`, `capturedAtUtc` com a data da gravação, `durationMs`, `clientUserAgent`), somados aos poucos que o backend ainda carimba no recebimento (`uploadedAtUtc`, `uploadedFromIp`). A equipe propõe que a ADR 7 passe a ser escrita em dois regimes.
- **Limites:** `video/webm` (parâmetros como `;codecs=vp9` são ignorados), 50 MiB (`52 428 800` bytes, recusado já na leitura do multipart) e 120 000 ms de duração declarada. As validações rodam antes de reservar crédito.
- **PDF do relatório (REQ 14) no `CLIENT_UPLOAD` (feito depois da revisão do PR #40):** o relatório ramifica pelo `captureInfo.source`. Para o vídeo enviado pelo cliente, ele mostra "Modo de Coleta: cliente (nao neutro), gravado no navegador do usuario", "URL Declarada (nao verificada)", "IP do Envio (cliente)" com `captureInfo.uploadedFromIp` (D100), início da gravação = data declarada (`capturedAt`), fim = início + `captureInfo.durationMs`, a duração declarada, e o "Recebimento do Envio (UTC, servidor)" com o `finishedAt` do registro. Não mostra mais "IP do Servidor de Coleta" nem a "duração" de milissegundos do processamento. Sem `durationMs` (envio anterior à D100), fim e duração saem "Nao informado(a)", e um IP que tenha ficado em `server_ip` não é exibido. A captura de tela sai como antes. Foi tratado como ajuste de rótulo dentro desta decisão, e não como decisão própria: os rótulos seguem os campos do manifesto e o selo "não neutro" só repete o que esta decisão já estabelece.
- **Interface de gravação (Fase 2):** feita; ver D103 (gravação e envio no frontend), D104 (testes do frontend) e D105 (registros de vídeo que ficam pendentes). O e-mail do REQ 10 é reaproveitado como está.
- **Pendências registradas na revisão do PR #40** (ficam para os próximos PRs):
  - ~~PDF do relatório para `CLIENT_UPLOAD`~~: feito (item "PDF do relatório" acima). ~~Mesmo ajuste na tela de detalhes~~: feito na Fase 2. Nos registros `CLIENT_UPLOAD`, a tela mostra "IP do envio (cliente)" com `captureInfo.uploadedFromIp`, início e fim da gravação declarada (`capturedAt` e `capturedAt + durationMs`), a duração declarada, o recebimento do envio (`finishedAt`), "Modo de coleta: navegador do usuário (não neutro)" e "Código HTTP: não se aplica". ~~Listagem~~: feito. O livro de registros usa a mesma regra nas colunas de início e fim (`collectionPeriod`, em `frontend/src/services/recordDisplay.ts`, compartilhada com os detalhes). O painel "Cadeia de custódia" da nova captura, com o formato Vídeo, descreve o fluxo do modo cliente: registro criado, gravação no navegador, envio com 1 crédito, SHA-256 e manifesto no recebimento, e o aviso de coleta não neutra. Com captura de tela, o painel continua como antes;
  - ~~registros `PENDING` órfãos de vídeo~~: decidido na D105 (sem rotina de limpeza; gravar de novo pelos detalhes);
  - ~~**colaborador comum de cobrança e trava (achado 7)**~~: feito na D119 (`EvidenceCaptureCycle`, usado pelos quatro casos de uso de captura). O `CaptureEvidenceUseCase` passou a estornar antes de marcar `FAILED`;
  - **arquivo inteiro em memória antes de conferir o registro (achado 9):** o middleware guarda até 50 MiB (pico de ~2 × 50 MiB no `Buffer.concat`) antes de saber se o registro existe, é do usuário, é `VIDEO` e tem saldo. Saídas: conferir o registro antes de ler o corpo, ou gravar a parte em arquivo temporário com o hash calculado durante a leitura;
  - **`Connection: close` durante o envio (achado 10):** num erro com corpo pequeno (400 de `filesLimit`, campo truncado), fechar a conexão com o cliente ainda enviando pode virar `EPIPE`/`ECONNRESET` no cliente em vez do 400. Drenar o resto com `req.resume()` nesses casos e fechar só no 413. O teste do 413 com 200 MiB confere o status no servidor por causa disso;
  - **limite de campos (`fieldsLimit`) no multipart:** campos além do 10º são descartados sem aviso; tratar como o campo truncado (400);
  - **mensagem genérica no `CaptureEvidenceUseCase` (C-03):** a captura de tela ainda devolve `Falha na captura: ${err.message}` ao cliente e grava a mensagem interna em `failureReason`. Aplicar o mesmo tratamento do envio de vídeo.

## D99 — Validação do conteúdo enviado e da data da gravação no envio de vídeo

**Status:** implementada (revisão do PR #40, achados 1 e 2). Completa a D98.

- **Contexto:** a validação do envio só olhava o mime declarado no cabeçalho da parte e o tamanho. Um arquivo vazio (o `MediaRecorder` falhou e gerou um blob de 0 bytes) ou um arquivo de outro tipo com mime `video/webm` virava evidência `COMPLETED` e consumia 1 crédito, e `COMPLETED` é estado final (`RecordAlreadyCompletedError`): o usuário não conseguia refazer a gravação. A data da gravação (`recordedAtUtc`) aceitava qualquer texto que `new Date()` lesse (`"2026"`, `"Dec 1 1990"`, `"9999-12-31"`) e vai para `captured_at`, a data exibida da evidência na listagem, na tela de detalhes e no e-mail do REQ 10.
- **Decisão:**
  - **arquivo vazio:** `EmptyVideoError` → **400**;
  - **assinatura do WebM:** os 4 primeiros bytes precisam ser a assinatura EBML (`0x1A 0x45 0xDF 0xA3`), comum a todo WebM/Matroska. Se não forem, `VideoContentNotWebmError` → **415**. É uma conferência barata (4 bytes), não uma validação completa do contêiner: um arquivo com a assinatura certa e o resto corrompido ainda passa, e o player do navegador é que vai recusar. Isso basta para o caso real (blob vazio, arquivo trocado) sem trazer um parser de Matroska para o backend;
  - **formato da data:** o schema exige ISO 8601 completo com fuso (`z.string().datetime({ offset: true })`): `2026-12-08T12:00:00.000Z` e `2026-12-08T09:00:00-03:00` passam; `2026-12-08`, `2026-12-08T12:00:00` (sem fuso), `"2026"` e `"Dec 1 1990"` dão 400;
  - **janela da data (regra de domínio, no caso de uso):** a gravação não pode estar no futuro, não pode ser anterior à criação do registro, e o fim dela (data + duração declarada) não pode passar do momento do envio. Tolerância de **5 min** para cada limite, para absorver a diferença entre o relógio do navegador e o do servidor. Fora da janela: `RecordedAtOutOfRangeError` → **400**;
  - ordem das validações: mime, vazio, assinatura, tamanho, duração, janela da data. Todas rodam **antes** de travar o registro e de reservar crédito, então uma recusa não deixa o registro `CAPTURING` nem mexe na carteira.
- **Onde divergiu da proposta da revisão:** o conteúdo que não é WebM usa um erro próprio (`VideoContentNotWebmError`, também 415) em vez de reaproveitar `UnsupportedVideoMimeTypeError`. Com o erro antigo, a mensagem diria "Formato de vídeo não suportado (video/webm)", citando justamente o formato aceito. A janela também recusa uma data inválida (`NaN`) por segurança, mesmo que o schema já impeça.
- **Consequências:** os dados de teste passaram a começar com a assinatura EBML. A data de gravação continua sendo **declarada** pelo cliente (D98): a janela só impede valores impossíveis, não prova a data.

## D100 — IP de quem enviou o vídeo fica no `CaptureInfo`, e `server_ip` fica nulo no `CLIENT_UPLOAD`

**Status:** implementada (revisão do PR #40, achado 3). Completa a D98.

- **Contexto:** o caso de uso gravava o IP do cliente (`req.ip`) na coluna `server_ip`. Essa coluna é o IP do servidor que respondeu a página capturada; a tela de detalhes a mostra como "IP do servidor" e o PDF como "IP do Servidor de Coleta". No modo cliente não existe servidor testemunha, então o valor era um IP de outra natureza com o rótulo errado, e cada registro gravado assim precisaria de correção depois.
- **Decisão:**
  - `server_ip` fica **`NULL`** nos registros `CLIENT_UPLOAD`. `EvidenceRecord.markAsCompleted` passou a aceitar `serverIp: string | undefined`; o envio de vídeo passa `undefined`, e o repositório já gravava `record.serverIp || null`;
  - o IP de onde o servidor viu o envio chegar vai para `CaptureInfo.uploadedFromIp` (coluna JSONB `metadata`, chave `capture`), junto com a duração declarada em `CaptureInfo.durationMs`. Os dois continuam também no manifesto (`uploadedFromIp`, `durationMs`), que é o documento com hash;
  - **sem migração:** a coluna `server_ip` (`VARCHAR(45)`, esquema inicial) aceita nulo, e nenhuma restrição a exige em registros `COMPLETED` (`ck_records_completed_has_proof` só pede `sha256_hash`, `file_path` e `captured_at`). O `CaptureInfo` já vive no JSONB `metadata` justamente para crescer sem migrar (D09, D10). Por isso foi escolhido este caminho, e não uma coluna nova `uploaded_from_ip`;
  - a captura de tela (`SCREENSHOT`) não muda: continua gravando o IP do servidor da página em `server_ip`.
- **Onde divergiu da proposta da revisão:** a revisão sugeria passar `''` ou tornar o parâmetro opcional. Foi usado `undefined` explícito no tipo (`string | undefined`): o resultado no banco é o mesmo (`NULL`), mas o tipo deixa claro que a ausência é intencional, e a chamada da captura de tela não muda.
- **Consequências:** o PDF mostra o IP do envio com o rótulo "IP do Envio (cliente)" (ajuste do PDF na D98). A tela de detalhes ainda mostra "IP do servidor: —" nesses registros, o que é honesto (não houve servidor de coleta), e o rótulo fica para o PR da interface.

## D101 — Opção "Vídeo" escondida na tela de nova captura até a interface de gravação

**Status:** **desfeita** no mesmo PR, com a interface de gravação (Fase 2, D103). Era temporária (revisão do PR #40, achado 5).

- **Contexto:** com a D98, `POST /api/records/:recordId/capture` num registro `VIDEO` responde 400, porque o servidor não grava mais vídeo sozinho. A tela de nova captura (`DashboardPage`) ainda oferecia "Vídeo de navegação", criava o registro com `POST /records` e chamava `/capture`: cada tentativa deixaria um registro `VIDEO` `PENDING` órfão e um erro para o usuário, até o PR da interface de gravação entrar.
- **Decisão:**
  - a opção fica atrás da constante `VIDEO_CAPTURE_ENABLED = false` no topo de `frontend/src/pages/DashboardPage.tsx`, com comentário apontando para esta decisão e para a D98. Com a constante falsa, o cartão "Vídeo de navegação" não é renderizado e a grade do formato passa a ter uma coluna;
  - nenhum código do vídeo foi apagado: o estado `captureType`, a exibição de registros `VIDEO` já existentes (player, rótulos, downloads) e o cartão em si continuam no arquivo;
  - para reativar, basta trocar a constante para `true` no mesmo PR que trouxer a gravação no navegador (`getDisplayMedia` + `MediaRecorder` + envio para `/upload`).
- **Alternativa descartada:** combinar que os dois PRs entrem juntos. Deixaria o `master` com o fluxo quebrado se a Fase 2 atrasasse.
- **Desfeita:** a Fase 2 acabou entrando na mesma branch do PR. A constante `VIDEO_CAPTURE_ENABLED` foi removida (em vez de virar `true`), e o cartão "Vídeo de navegação" volta a aparecer sempre. Agora o fluxo VIDEO cria o registro e abre o painel de gravação, sem nunca chamar `/capture` (D103).

## D102 — Manifesto `CLIENT_UPLOAD` só com `declaredTargetUrl`, e construtores com `source` obrigatório

**Status:** implementada (revisão do PR #40, achado 12). Completa a D98.

- **Contexto:** o manifesto `CLIENT_UPLOAD` repetia o endereço do registro em `requestedUrl` e em `declaredTargetUrl`. Além disso, `source` é opcional em `EvidenceManifest` (manifestos antigos não têm o campo), e nada impedia um construtor novo de esquecê-lo.
- **Decisão:**
  - no `CLIENT_UPLOAD` o endereço vai **só** em `declaredTargetUrl`. `requestedUrl` passa a significar o endereço que o servidor abriu e existe só no `SERVER_CAPTURE` (inclusive nos manifestos antigos, sem `source`, que sempre o têm). Por isso o campo ficou opcional no tipo base;
  - os construtores devolvem tipos próprios: `ServerCaptureManifest` (`source: 'SERVER_CAPTURE'` e `requestedUrl` obrigatórios, usado pelo `CaptureEvidenceUseCase`) e `ClientUploadManifest` (`source: 'CLIENT_UPLOAD'` e `declaredTargetUrl` obrigatórios, `requestedUrl` proibido, usado pelo `IngestUploadedVideoUseCase`). Um terceiro modo precisa declarar o próprio tipo;
  - nenhum código lê `requestedUrl` do JSON do manifesto: o PDF usa `record.targetUrl`, e o ZIP inclui os bytes do manifesto como foram gravados. Os manifestos já gravados não mudam (os bytes nunca são serializados de novo).
- **Outros ajustes menores do mesmo achado:** `organizationRole` saiu do DTO do envio de vídeo e do controller (não era usado; o controller ainda forçava `req.user!.organizationRole!`). No multipart, um campo de texto com nome ou valor cortado pelo limite de 1 KiB (`info.nameTruncated` / `info.valueTruncated`) agora dá **400**, em vez de seguir com o valor cortado sem aviso. O `fieldsLimit` ficou como pendência na D98.
- **Consequência:** a alteração de tipo no `CaptureEvidenceUseCase` é só a anotação do retorno de `buildManifest`; o manifesto da captura de tela sai idêntico.

## D103 — Gravação da tela no navegador e envio para `/upload` (frontend do REQ 09)

**Status:** implementada (Fase 2 do REQ 09 em modo cliente). Completa a D98.

- **Decisão (SOLID, uma responsabilidade por arquivo):**
  - **gravação:** `frontend/src/hooks/screenRecorder.ts` (classe `ScreenRecorder`, sem React) e `useScreenRecorder.ts` (liga a classe ao componente com `useSyncExternalStore` e chama `dispose` ao desmontar). A interface é pequena (`state`, `durationMs`, `blob`, `mimeType`, `recordedAt`, `stream`, `error`, `start`, `stop`, `discard`) e não depende do codec. A lógica fica numa classe para ser testada com dublês sem renderizar React (D104);
  - **envio:** `frontend/src/services/recordUpload.ts` (`uploadVideoEvidence`) recebe só `{ recordId, blob, declaredDurationMs, recordedAtUtc }`, monta o `FormData` (`declaredDurationMs`, `recordedAtUtc` e, por último, `file` com o nome `evidence.webm`) e usa o novo `apiMultipart` de `services/api.ts`, que põe o token e não define `Content-Type` (o navegador gera o boundary). Ele também avisa o AuthContext das recusas de sessão, como o `apiRequest`;
  - **exibição:** `frontend/src/components/VideoRecorderPanel.tsx` só exibe e consome o hook e o service. Os estados são: pronto, escolhendo a aba, gravando (prévia ao vivo, cronômetro `mm:ss / 02:00` e barra de progresso), pronto para enviar (player, tamanho, duração, **Enviar e concluir** / **Regravar** / **Descartar**) e erro;
  - **fluxo na nova captura:** VIDEO cria o registro (`POST /records`) e abre o painel no lugar do formulário. **Nunca** chama `/capture` para VIDEO. Concluído o envio, atualiza o saldo (`refreshBalance`) e o livro e abre os detalhes. A organização fica travada enquanto o painel grava ou envia; se ela mudar com o painel parado, o painel fecha e avisa que o registro ficou na organização anterior.
- **Regras da gravação:**
  - `getDisplayMedia({ video: true, audio: false })`, porque a prova é visual;
  - codec em ordem: `video/webm;codecs=vp9`, `video/webm;codecs=vp8`, `video/webm`. O blob sai sempre como `video/webm`;
  - `recordedAtUtc` é o instante em que o `MediaRecorder` começou, enviado com `toISOString()` (ISO 8601 com `Z`, como a D99 exige);
  - a gravação para sozinha em 2 min. A duração declarada é limitada a 120 000 ms, porque o cronômetro pode passar alguns milissegundos do limite e o backend recusaria.
- **Casos de borda:**
  - navegador sem `getDisplayMedia`, sem `MediaRecorder` ou sem WebM: o painel mostra o bloqueio sem os botões de gravação, e a nova captura nem cria o registro de vídeo. Quando o `getDisplayMedia` existe mas recusa com `NotSupportedError` (caso visto no navegador embutido do Pane), aparece a mesma mensagem;
  - cancelar o diálogo de escolha (`NotAllowedError`/`AbortError`) volta ao estado inicial, sem mensagem de erro e sem cobrança;
  - encerrar o compartilhamento pela barra do navegador (`track.onended`) equivale a "Parar";
  - gravação com 0 bytes ou duração 0: não vira blob para envio; aparece uma mensagem e o botão "Gravar de novo";
  - blob acima de 50 MB: aviso antes do envio e botão de envio desativado (o service também recusa sem chamar a API);
  - falha de rede, 422 e 5xx: mensagem com "a gravação continua aqui"; o blob segue na memória e o botão vira "Tentar enviar de novo";
  - 402: mensagem com atalho para `/carteira` (padrão da D96) e possibilidade de tentar de novo depois de receber crédito. 413/415: mensagens próprias (a do 415 cita o tipo que o navegador gerou). 400 mostra a mensagem do backend, que já é específica (arquivo vazio, data fora da janela, duração). 409 e 401/403/404 também têm mensagens próprias;
  - sair da tela ou fechar o painel durante a gravação para as tracks (`dispose`) e descarta a gravação. Eventos atrasados do `MediaRecorder` de uma gravação descartada são ignorados (contador de geração). Se o diálogo de escolha estiver aberto quando o painel fecha, a tela escolhida é liberada assim que o diálogo responde. A URL `blob:` da prévia é revogada quando a gravação muda ou o painel sai.
- **Também nesta fase:** nos detalhes, os rótulos de download e de arquivo passaram a dizer WebM/`gravacao.webm` para vídeo (antes diziam PNG para qualquer tipo).

## D104 — Vitest no frontend, só para a lógica de gravação e de envio

**Status:** implementada (Fase 2 do REQ 09).

- **Contexto:** o frontend não tinha runner de testes. A gravação e o envio têm muitos casos de borda (cancelamento, limite de tempo, gravação vazia, códigos HTTP) que não dá para cobrir só com o build.
- **Decisão:**
  - `vitest` (a mesma versão 3.2 do backend) entra como **devDependency** do frontend, com o script `npm test` (`vitest run`). Os testes ficam em `frontend/tests/`, fora do `include` do `tsconfig`, então o `npm run build` não os compila;
  - **sem jsdom nem Testing Library:** a lógica da gravação fica na classe `ScreenRecorder`, que recebe as dependências do navegador (`getDisplayMedia`, `MediaRecorder`, relógio) por injeção. Os testes rodam no ambiente Node com dublês de `MediaRecorder`, `MediaStream` e `getDisplayMedia`, mais relógio falso do Vitest. O service é testado com dublês de `fetch`, `localStorage` e `window`; `FormData`, `Blob` e `Response` já existem no Node 20;
  - o componente `VideoRecorderPanel` e o hook fino `useScreenRecorder` não têm teste automatizado (precisariam de DOM): ficam no build e no smoke manual.
- **Cobertura:**
  - gravador: iniciar, parar e gerar o blob; troca de codec; parada no limite de 2 min; parada pela barra do navegador; cancelamento do diálogo; `NotSupportedError`; outros erros; gravação vazia e com duração zero; descartar durante a gravação; fechar com o diálogo aberto; regravar;
  - service: multipart, token e ausência de `Content-Type`; vídeo acima de 50 MB; rede; 5xx, 422, 402, 413, 415, 400 (três mensagens do backend), 409, 401 (aviso de sessão) e 404.
- **Consequência:** o `npm ci` do frontend (inclusive no Dockerfile) instala o vitest como dependência de desenvolvimento; o bundle de produção não muda.

## D105 — Registro de vídeo que fica pendente: gravar de novo pelos detalhes, sem rotina de limpeza

**Status:** implementada (Fase 2 do REQ 09).

- **Contexto:** no fluxo VIDEO, o registro nasce `PENDING` antes da gravação. Se o usuário desiste (clica em "Gravar depois", cancela o diálogo e fecha a aba, ou sai da tela), o registro fica `PENDING`. O mesmo vale para quem fica sem crédito (o registro vai para `FAILED`). No código atual, esses registros aparecem no livro como "Em andamento" (`PENDING`) ou "Falhou", não consomem crédito e não bloqueiam nada. O backend já aceita o envio para um registro `PENDING` ou `FAILED`: a trava (`claimForCapture`) aceita os dois.
- **Decisão:**
  - **sem rotina de limpeza** (nem cron no backend nem filtro na listagem). O registro pendente é inofensivo e pode ser concluído depois. Apagar registros automaticamente também mexeria no livro de registros, que é o histórico do usuário;
  - nos detalhes de um registro `VIDEO` `PENDING` ou `FAILED`, quem o criou (`OWNER`, com `records:capture`) vê o botão **Gravar vídeo**, que abre o mesmo `VideoRecorderPanel`. Concluído o envio, os detalhes são recarregados e o saldo atualizado;
  - ao clicar em "Gravar depois" na nova captura, a tela avisa que o registro ficou pendente no livro, sem cobrança, e que dá para gravar pelos detalhes.
- **Fora do escopo:** um registro que ficou `CAPTURING` por queda no meio do envio só é liberado depois de 10 min (D65), e o botão não aparece para ele; nesse caso o usuário espera e tenta de novo (a reserva aberta é reaproveitada, D94). Na listagem, um registro `VIDEO` `PENDING` sem arquivo aparece como **"Aguardando gravação"** em vez de "Em andamento" (`isAwaitingRecording`).

## D106 — Painel lateral esquerdo para navegação nas telas autenticadas

**Status:** implementada.

- **Contexto:** a navegação principal fica sempre visível ao lado do conteúdo, o que diminui a fricção para trocar entre Capturar, Registros, Membros e Carteira. A Navbar superior não foi mexida: ela mantém a identidade visual, o seletor de organização, o saldo e o botão Sair. Tirar a navegação dela, ou decidir se os itens devem ficar em dois lugares para sempre, é uma decisão de produto que ainda não foi tomada.
- **Decisão:**
  - Novo componente `frontend/src/components/Sidebar.tsx`, renderizado **apenas** nas rotas autenticadas (`/capturar`, `/registros`, `/registros/:id`, `/organizacao`, `/carteira`; a D108 trocou `/membros` por `/organizacao`) por meio do wrapper `AuthenticatedLayout` no `App.tsx`;
  - Conteúdo da sidebar: Capturar (quando `canDo('records:capture')`), Registros, Organização (em qualquer organização ativa, D109; na primeira versão era "Membros", só em organização não pessoal), Carteira. Mesmas regras de visibilidade da Navbar; **não** duplica o botão Sair, que permanece só na Navbar;
  - Visual: fundo branco, borda direita cinza (`#e5e7eb`), largura 220px, item ativo com faixa esquerda preta + texto preto;
  - Em viewport `< 768px` a sidebar é omitida e a navegação continua sendo a que já existe na Navbar superior (que já tem `flex-wrap` e mostra os mesmos itens). Nenhum drawer/hambúrguer novo foi criado.
- **Consequência:** a Navbar não mudou; nenhum novo pacote entrou no `package.json`; nenhuma rota nova; o `App.tsx` ganhou um wrapper local `AuthenticatedLayout` que envolve apenas as 5 rotas protegidas de fato autenticadas. Sem teste automatizado novo (D104: o frontend não tem jsdom; componentes puramente apresentacionais seguem sem teste, igual à Navbar).

## D107 — Renomear a organização: só o administrador, nunca a pessoal, sem apagar

**Status:** implementada.

- **Contexto:** a tela "Organização" (D108) passa a ter opções de edição para o administrador. A primeira é mudar o nome, que até aqui só era definido na criação.
- **Decisão:**
  - rota `PATCH /api/identity/organizations/:organizationId` com `{ name }`. A organização vem da URL e o papel é conferido no banco a cada pedido (D66, D78), como nas rotas de membros. Responde **200** com a organização no formato de `GET /organizations` (`id, name, personal, role, memberCount`);
  - nova operação **`organizations:manage` = `['ADMIN']`** na matriz (`Permissions.ts`, mensagem em `authorize.ts` e espelho no frontend), separada de `members:manage` (princípio I: são ações diferentes e podem ganhar papéis diferentes depois);
  - caso de uso novo `RenameOrganizationUseCase` (S, O: os casos de uso de membros não mudaram). Depende de `IOrganizationRepository` (leitura) e de uma **interface nova e pequena, `IOrganizationRenamer`** (D, I). Não entrou um `rename` no `IOrganizationRepository` porque ele tem muitos clientes (login, sessão, membros, registros) e todos os dublês teriam de conhecê-lo. O `PostgresOrganizationRepository` implementa as duas e é injetado duas vezes no `app.ts`;
  - nome com `trim`, de 1 a 255 caracteres: o campo `name` saiu de `createOrganizationSchema` para `organizationNameSchema`, usado também em `renameOrganizationSchema` (a validação da criação não mudou);
  - recusas, nesta ordem: não-membro ou id inexistente **404** (D66); membro sem a permissão **403** com `code: 'FORBIDDEN_OPERATION'` (D76, `OrganizationManageForbiddenError`, que estende `NotOrganizationAdminError`); organização pessoal **400** (`PersonalOrganizationRenameError`: o nome dela é o do usuário, D63/D68). O mesmo nome atual responde 200 sem gravar;
  - o repositório grava numa transação que trava a linha de quem pediu (`FOR SHARE`) e confere de novo `organizations:manage`, como nas alterações de membros (D66, D69); o `UPDATE` tem `AND NOT personal`. Sem migração: a coluna `name` já existia e o trigger `guard_organization` (D63) só trava `id`, `personal` e `created_by`;
  - o frontend chama `refreshSession()` depois de renomear, porque o nome da organização ativa vem da sessão.
- **Consequência:** as recusas 403 das rotas de organizações e membros (todas, não só a nova) passam a levar `code: 'FORBIDDEN_OPERATION'` além da mensagem, como as rotas com `authorize`. O corpo só ganhou um campo; o frontend continua lendo `error`.
- **Fora do escopo:** apagar a organização (D70: registros permanentes e créditos), transferir propriedade, convite com aceite, foto, logo e descrição.

## D108 — Tela "Organização" no lugar de "Membros" e seletor de organização no estilo do portal

**Status:** implementada.

- **Contexto:** o item "Membros" mostrava só a lista e a gestão de membros, e o seletor da sub-barra era um `<select>` nativo sem o estilo do portal, ao lado do rótulo "ORGANIZAÇÃO".
- **Decisão:**
  - **rota:** `ROUTES.organization = '/organizacao'`; `ROUTES.members` saiu. `/membros` redireciona com `<Navigate replace>` para `/organizacao`, para não quebrar links antigos;
  - **menu:** item "Organização" na Navbar e na Sidebar, visível em qualquer organização ativa (ajustado pela D109: a primeira versão desta decisão mantinha a regra antiga e escondia o item na organização pessoal), numa função pura `showOrganizationItem` (`services/organizationNav.ts`) usada pelas duas barras;
  - **tela:** `MembersPage.tsx` virou `OrganizationPage.tsx`. Todo membro vê um cabeçalho com o nome da organização, o próprio papel e o número de membros, a lista de membros (como antes) e "Sair da organização" (D69). O administrador vê antes da lista a seção **"Configurações da organização"**: renomear (D107, com `canDo('organizations:manage')`) e a gestão de membros (adicionar por e-mail, com `members:manage`). Mudar papel e remover continuam nas linhas da tabela, sem mudança de lógica. Na organização pessoal, a tela mostra a mensagem que a `MembersPage` já mostrava, adaptada;
  - **seletor:** botão de menu próprio (disclosure com listbox) no lugar do `<select>`: botão com o nome da organização ativa, o papel e uma seta; a lista mostra as organizações (nome · papel, a ativa com a faixa esquerda preta da Sidebar, D106) e, no fim, "+ Nova organização", que abre o formulário de criação de antes. Acessível: `aria-haspopup="listbox"`, `aria-expanded`, itens `role="option"` com `aria-selected`, foco na lista com `aria-activedescendant`, ↑/↓ com volta, Home/End, Enter ou Espaço seleciona, Esc fecha, Tab e clique fora fecham, e o foco volta ao botão ao escolher ou fechar com Esc. Visual: bordas `1px solid #111827`, fundo branco, botão em caixa alta `0.7rem`/700/`0.08em`, itens `0.8rem`, hover `#f9fafb`, sombra `0 4px 12px rgba(0,0,0,0.08)`, `z-index` 50; desabilitado (troca ou captura em andamento, `organizationLocked`) com opacidade e o mesmo `title` de antes. A lógica (`switchOrganization`, `refreshSession` no 404, criação com "Entrar nela agora", mensagens) não mudou;
  - **rótulo:** "Mudar de organização", no estilo dos rótulos da sub-barra (`0.65rem`, 700, `0.1em`, caixa alta, `#6b7280`);
  - **teclado testável:** a navegação por teclado é a função pura `nextMenuState` (`components/organizationMenuKeyboard.ts`), testada com Vitest sem jsdom (D104), assim como `showOrganizationItem`.
- **Consequência:** nenhuma dependência nova (nem biblioteca de dropdown). O componente do seletor e a tela seguem sem teste de DOM (D104): ficam no build e no teste manual.

## D109 — O item "Organização" aparece em qualquer organização, inclusive a pessoal

**Status:** implementada. Ajusta a D108.

- **Contexto:** na D108 o item "Organização" seguiu a regra do antigo "Membros" e só aparecia numa organização de equipe. Como o login sempre entra na organização pessoal (D73), quem acabava de entrar não via o item e não encontrava a tela.
- **Decisão:**
  - `showOrganizationItem` passa a mostrar o item sempre que houver organização ativa, para todos os papéis (ADMIN, RECORDER e VIEWER). Só fica escondido enquanto a sessão carrega;
  - o que muda é o conteúdo da tela, que já se adaptava: todo membro de uma organização de equipe vê o cabeçalho, a lista de membros (D70) e "Sair da organização" (D69); só o administrador vê "Configurações da organização" (renomear, D107, e gestão de membros); na organização pessoal a tela explica que ela é só da pessoa, sem membros nem configurações (D68), e aponta para "Mudar de organização" para criar uma de equipe.
- **Consequência:** nenhuma mudança no backend nem nas permissões. O teste de `showOrganizationItem` foi ajustado ao comportamento novo. O texto das D93, D106 e D108 foi atualizado no lugar para refletir esta regra; a D68 continua valendo como está (no backend, a organização pessoal não recebe membros).

## D110 — E-mail próprio da concessão de créditos; "Pagamento confirmado" só para a compra

**Status:** implementada (EM-02 do `PLANEJAMENTO_EMAILS.md`, pré-requisito da sprint de pagamento).

- **Contexto:** a concessão manual (D84) disparava o template `paymentConfirmed` ("Pagamento confirmado"), com o motivo como "referência de pagamento". Não havia pagamento nenhum, e a sprint de pagamento (P6) precisava do template para a compra.
- **Decisão:**
  - template novo `creditsGranted` ("Créditos concedidos"): organização (na pessoal, "sua organização pessoal"), quantidade, saldo novo, motivo, quem concedeu, data e link da carteira. Não fala em pagamento;
  - porta nova `ICreditGrantNotifier` em `credits/domain/`, com o adaptador `IdentityCreditGrantNotifier` (busca usuário e organização no módulo de identidade, ADR 4). O `GrantCreditsUseCase` passa a usar essa porta no lugar da `IPaymentConfirmationNotifier` (princípio I: dados e momentos diferentes);
  - quem recebe continua sendo quem concedeu (E1 do plano de e-mails);
  - `paymentConfirmed` passa a ter os dados da compra (D115).
- **Consequência:** a concessão não manda mais "Pagamento confirmado". O teste de e-mail da concessão confere o `creditsGranted`. A falha ao enfileirar continua só no log (agora com o id do lançamento, sem dados pessoais).

## D111 — Pacotes de créditos no banco e compra pelo administrador da organização

**Status:** implementada (R4, P1, P2 e P7 do `PLANEJAMENTO_SPRINT_PAGAMENTO.md`).

- **Contexto:** REQ 05 e Apêndice A pedem a compra por pacotes (nome, créditos, valor por crédito, benefícios) com os dados de faturamento; a D2 fixa básico, médio e premium.
- **Decisão:**
  - **catálogo:** `creditos.credit_packages`, preenchido pela migração `compra-de-creditos` com ids fixos e `ON CONFLICT`: Básico (10 × R$ 5,00 = R$ 50,00), Médio (50 × R$ 4,50 = R$ 225,00) e Premium (200 × R$ 4,00 = R$ 800,00). Valores sempre em **centavos** (`INTEGER`). Pacote novo ou desativado é dado, não código (princípio O);
  - **compra:** `creditos.purchases` guarda uma **cópia** do pacote no momento da compra (nome, créditos, preço por crédito, total, com `CHECK` total = créditos × preço), o faturamento do Apêndice A, o PIX gerado, o estado e a validade. Um trigger impede mudar o que foi comprado e apagar a compra (comprovante);
  - **quem compra:** a permissão nova `credits:purchase`, só ADMIN da organização ativa. Os créditos vão para a carteira da organização. Consultar, confirmar e cancelar uma compra: o comprador ou qualquer ADMIN atual; os outros membros e outras organizações recebem 404 (padrão D02). O comprador removido da organização recebe 403 `ORGANIZATION_ACCESS_ENDED` enquanto ela for a ativa (D72) e 404 depois de trocar; um ADMIN atual ainda resolve a compra;
  - **faturamento:** objeto de valor `BillingDetails` (CPF com dígitos verificadores, CEP com 8 dígitos, UF válida, telefone com DDD, tamanhos máximos), com o erro apontando o campo (400, `fields["billing.<campo>"]`). O schema zod da rota só confere a forma (textos, sem campos extras). A validação de CPF saiu de `identity/domain/Cpf.ts` para `shared/domain/cpf.ts`; o arquivo de identidade só reexporta, sem mudar comportamento;
  - **formulário (P7):** nome e e-mail vêm da conta e são editáveis; CPF, telefone e CEP com máscara;
  - **API:** a compra é devolvida sem CPF, telefone e endereço (quem digitou já os tem).
- **Consequência:** a tela "Comprar créditos" (`/creditos/comprar`) e o item no menu (Sidebar e Navbar) aparecem só com `credits:purchase`. `GET /api/credits/purchases` lista as compras da organização para o ADMIN (sem tela por enquanto).

## D112 — Pagamento simulado: PIX estático gerado no backend e confirmação declarada pelo comprador

**Status:** implementada (R4, P4). Risco aceito.

- **Contexto:** a chave PIX da plataforma é uma chave comum (`gabrielmarcosgmms@outlook.com`). A API do Mercado Pago só gera QR Codes que pagam a conta do Mercado Pago e exigiria conta de desenvolvedor e credenciais. Conferir se um PIX foi pago exige um PSP ou banco com API.
- **Decisão:**
  - `BrCodePixPayloadBuilder` monta o BR Code estático (EMV do Banco Central): campos 00, 26 (`br.gov.bcb.pix` + chave), 52, 53 = 986, 54 = valor, 58 = BR, 59 = nome (até 25, sem acentos), 60 = cidade (até 15), 62 com o identificador da transação (25 letras e números aleatórios) e 63 com o CRC16-CCITT. Testado com o vetor padrão do CRC (`29B1`) e com o exemplo do manual do Banco Central (`1D3D`);
  - `StaticPixGateway` implementa a porta `IPaymentMethodGateway` (`start` guarda o código na compra; `instructions` devolve o copia e cola e o QR Code em `data:image/png;base64`, gerado com a biblioteca `qrcode`, dependência nova do backend);
  - o comprador clica em **"Já paguei"** (aprova e credita) ou **"Cancelar"**. A compra aprovada fica com `confirmation_method = 'SELF_DECLARED'`; o extrato (`PURCHASE`, "Compra (PIX declarado)"), a tela e o e-mail dizem que o pagamento foi **declarado pelo comprador**;
  - configuração: `PIX_RECEIVER_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`, `PURCHASE_EXPIRATION_MINUTES` (padrão 30), com os padrões em `config/env.ts` e no `.env.example`.
- **Alternativas rejeitadas:** Checkout Pro ou PIX do Mercado Pago (não paga a chave escolhida, precisa de credenciais e webhook); confirmação manual por um operador (papel fora das organizações, como na D84).
- **Consequência:** **quem clicar em "Já paguei" recebe os créditos sem pagar.** É uma simulação para o piloto, como a concessão manual. Um gateway real entra como outra implementação de `IPaymentMethodGateway` mais um caso de uso irmão para o aviso do gateway (webhook), sem mudar os casos de uso de hoje.
- **Pendente:** teste manual de leitura do QR Code num aplicativo de banco real (sem pagar), para conferir chave, valor e nome.

## D113 — Crédito da compra exatamente uma vez, com expiração

**Status:** implementada (R4).

- **Decisão:**
  - `ConfirmPurchaseUseCase` chama a porta `ICreditPurchaseLedger`, implementada pelo `PostgresWalletRepository` (os métodos antigos não mudaram). Numa **única transação**: trava a carteira (`FOR UPDATE`, criando-a se preciso, D87/D88), faz `UPDATE purchases SET status = 'APPROVED' ... WHERE status = 'PENDING' AND expires_at > agora` e grava o lançamento `PURCHASE` com os créditos guardados na compra. Só uma confirmação passa da transição; a outra recebe 409 `PURCHASE_NOT_PENDING`;
  - no banco: `ck_ledger_type` aceita `PURCHASE` (sempre `amount > 0`); `record_id` nulo se e somente se `GRANT` ou `PURCHASE`; coluna `purchase_id` preenchida se e somente se `PURCHASE`; **índice único** `uq_ledger_one_purchase` (barreira final contra crédito em dobro); a guarda `creditos.guard_ledger_entry` passa a exigir, no `PURCHASE`, compra **aprovada**, da organização da carteira e com exatamente os créditos comprados;
  - teto do saldo (D89): conferido na criação (recusa a compra) e de novo dentro da transação da confirmação (409 `BALANCE_CEILING`, a compra continua pendente);
  - validade: a compra pendente vencida aparece como `EXPIRED` na leitura e não é confirmada nem cancelada (409 `PURCHASE_EXPIRED`, "A compra expirou; faça uma nova"). `ExpirePurchasesUseCase` marca as vencidas como `EXPIRED` no timer da retenção (D56, no `server.ts`);
  - o e-mail é enfileirado **depois** do commit; falha no e-mail vai para o log com o número da compra e não desfaz nada (ADR 8);
  - a migração é idempotente (`IF NOT EXISTS`, `ON CONFLICT`, `DROP CONSTRAINT IF EXISTS` antes de cada `ADD`). A volta (`down`) não funciona depois que houver lançamentos `PURCHASE` (o extrato é imutável).
- **Consequência:** a tela desliga os botões enquanto um pedido está em andamento e relê a compra num 409. Testes: unitários com dublês (duplo clique, pedidos simultâneos, cancelada, vencida, outra organização, teto) e integração PostgreSQL com dez confirmações simultâneas e o índice único.

## D114 — Concessão manual atrás de `CREDITS_MANUAL_GRANT_ENABLED`

**Status:** implementada (R4, P3). Atualiza a ressalva da D84.

- **Decisão:**
  - a rota `POST /api/credits/wallet/grants` passa pelo middleware `requireManualGrantEnabled`: desligada, responde 403 `MANUAL_GRANT_DISABLED` ("Use Comprar créditos"). O `GrantCreditsUseCase` não muda;
  - padrão: ligada fora de produção (`development` e os testes) e desligada com `NODE_ENV=production` (o padrão do `docker compose`). Valor explícito (`true`/`false`) vence; valor inválido impede a subida;
  - `GET /api/credits/wallet` devolve também `manualGrantEnabled`, e a tela da carteira esconde o formulário de concessão quando está desligada (quem garante é o backend).
- **Consequência:** em produção a compra passa a ser o caminho dos créditos. A autoconcessão da D84 deixa de existir em produção, mas o risco não some: com a confirmação declarada (D112), quem é ADMIN da própria organização pessoal ainda obtém créditos sem pagar, agora com faturamento, CPF e a marca "declarado pelo comprador" registrados. Fecha de verdade só com um gateway que confira o pagamento.

## D115 — Retenção do faturamento das compras e e-mail de compra para o comprador

**Status:** implementada (R4, P5 e P6).

- **Decisão:**
  - **P5 (LGPD):** a compra aprovada guarda o faturamento completo (comprovante). Nas canceladas ou expiradas, `ExpirePurchasesUseCase` apaga telefone e endereço (CEP, logradouro, número, complemento, bairro, cidade e UF) depois de `DATA_RETENTION_DAYS` contados da resolução, e marca `billing_purged_at`. Nome, e-mail e CPF ficam, para identificar a tentativa de compra. Um `CHECK` só permite faturamento apagado em compra cancelada ou expirada, e o trigger só deixa apagar (nunca trocar) esses campos;
  - nada de CPF, telefone ou endereço nos logs nem nas respostas da API (D111);
  - **P6:** `paymentConfirmed` vai para **quem comprou**, mesmo que outro ADMIN tenha clicado em "Já paguei", com o número da compra, o pacote, os créditos, o valor em reais, o saldo novo e a forma de confirmação ("declarado pelo comprador").
- **Consequência:** o plano de e-mails (EM-02) e o REQ 07 ficam atendidos pela compra. Telefone e endereço de compras abandonadas não ficam guardados além do prazo da D56.

## D116 — Nível de integridade do registro: alta (coleta pelo servidor) ou baixa (coleta pelo navegador do usuário)

**Status:** implementada (fase de integridade da captura).

- **Contexto:** depois da D98, o vídeo passou a ser gravado no navegador do usuário e perdeu a neutralidade da coleta, enquanto a captura de tela continuou feita pelo servidor. O spike do navegador remoto (D01) mostrou que o servidor também consegue gravar a navegação do usuário. A equipe decidiu deixar a escolha explícita, por registro, em vez de amarrar o regime ao tipo.
- **Decisão:**
  - o registro ganha `integrityLevel: 'HIGH' | 'LOW'`, escolhido na criação junto com o tipo. Padrão na tela: alta. As quatro combinações:

    | Tipo | Alta (`HIGH`) | Baixa (`LOW`) |
    |---|---|---|
    | `SCREENSHOT` | `POST /records/:id/capture`, servidor (como antes); manifesto `SERVER_CAPTURE` | quadro da tela do usuário, `POST /records/:id/upload-screenshot` (D118); manifesto `CLIENT_UPLOAD` |
    | `VIDEO` | navegador remoto, o servidor grava e conclui (D117); manifesto `REMOTE_BROWSER` | `POST /records/:id/upload` (D98); manifesto `CLIENT_UPLOAD` |

  - **recusa da combinação errada:** cada rota de captura responde **400** (`WrongIntegrityLevelError`, ou `UnsupportedCaptureTypeError`/`WrongCaptureType*` quando o tipo é que não serve) **antes** de travar o registro e de reservar crédito. Testado nos casos de uso, no controller e na integração PostgreSQL (nada na carteira);
  - **catálogo de combinações:** `ICaptureModeCatalog` (domínio) diz quais combinações este servidor atende; `GET /api/records/capture-modes` (permissão `records:create`) devolve as quatro com `available` e `unavailableReason`. O `CreateRecordUseCase` recebe o catálogo como dependência opcional e recusa com 400 criar um registro numa combinação desligada (hoje só `VIDEO`/`HIGH`, com `REMOTE_BROWSER_ENABLED=false`);
  - **compatibilidade da API:** sem `integrityLevel` no corpo da criação, vale o regime de antes de cada tipo (`SCREENSHOT` → `HIGH`, `VIDEO` → `LOW`, função `defaultIntegrityLevel`). Assim clientes e testes que já existiam continuam funcionando; a tela sempre manda o nível;
  - **custo:** 1 crédito em qualquer combinação, com a mesma trava e o mesmo ciclo reserva → confirmação/estorno (D65, D94, D98), agora num colaborador único (D119);
  - **banco:** migração `1797390000000_nivel-de-integridade` em `registros.evidence_records`: `integrity_level VARCHAR(4) NOT NULL DEFAULT 'HIGH'` com `CHECK (integrity_level IN ('HIGH','LOW'))`, idempotente (C-05). Registros antigos: `VIDEO` com `metadata.capture.source = 'CLIENT_UPLOAD'` viram `LOW`. **Desvio da spec:** os `VIDEO` ainda não concluídos (`PENDING`/`FAILED`) também viram `LOW`, porque desde a D98 só o envio pelo navegador consegue concluí-los; como `HIGH` eles cairiam no navegador remoto, que o usuário não escolheu. O trigger `guard_evidence_record` passa a tratar `integrity_level` como imutável depois de `COMPLETED`, como os demais campos da prova;
  - **exibição:** selo "Alta integridade" (verde) ou "Baixa integridade" (âmbar) no livro de registros e nos detalhes, com a linha de explicação nos detalhes; no PDF, um selo logo abaixo do cabeçalho (`NIVEL DE INTEGRIDADE: ALTA/BAIXA`) com uma linha de explicação e o campo "Nivel de Integridade" na seção da coleta; no ZIP, um arquivo `NIVEL_DE_INTEGRIDADE.txt` com o nível e a explicação. O nível também vai no manifesto (`integrityLevel`);
  - **tela de nova captura:** além do formato, a escolha do nível com os textos da spec. A decisão do que pode ser escolhido é uma função pura (`decideCaptureOption`, testada no Node): o motivo do servidor vem primeiro; depois, só para a baixa, celular (sem `getDisplayMedia`), navegador sem captura de tela e navegador sem gravação local. A opção indisponível aparece desabilitada com o motivo; trocar de formato escolhe alta quando possível. Sem a lista do servidor (backend antigo, falha de rede), só as combinações de antes ficam liberadas.
- **Alternativas rejeitadas:** deduzir o nível do tipo (é o que se fazia, e impede o vídeo em alta e a tela em baixa); guardar o nível só no `metadata` JSONB (sem `CHECK`, sem imutabilidade no trigger e sem filtro barato).
- **Consequência:** o regime de neutralidade deixa de depender do tipo e passa a ser explícito por registro. A ADR 7 continua inalterada; a proposta de texto em dois níveis está na D120.

## D117 — Gravação de vídeo em alta integridade pelo navegador remoto

**Status:** implementada. Versão de produção do spike da D01 (relatório em `Docs/sprints/spike-navegador-remoto/RELATORIO_SPIKE.md`).

- **Contexto:** o spike validou um Chromium no servidor, transmitido por screencast do CDP via WebSocket, com o usuário controlando mouse e teclado e o servidor gravando os mesmos quadros com `ffmpeg` (abordagem 002a). Faltava ligar isso ao registro, à cobrança e ao armazenamento, e pagar as dívidas que o relatório listou.
- **Decisão (o que veio do spike e o que mudou):**
  - **fluxo:** `POST /api/remote-sessions { recordId }` abre a sessão já ligada a um registro `VIDEO`/`HIGH` do próprio usuário, não concluído, e navega para a URL dele (a URL passa pela `ITargetUrlPolicy` antes de abrir o navegador). **Gravar** (`POST /remote-sessions/recording`) trava o registro e reserva o crédito; **Parar** (`DELETE /remote-sessions/recording`) para o `ffmpeg`, confere a assinatura WebM, calcula o SHA-256 por partes (`calculateChunkedHash`, 64 KiB), salva o vídeo e o manifesto pelo `IStorageProvider` (nada mais em `spike-output`), conclui o registro, confirma o crédito, manda o e-mail do REQ 10 e destrói a sessão. `DELETE /remote-sessions` cancela;
  - **manifesto `REMOTE_BROWSER`:** URL inicial (`requestedUrl`), URLs visitadas com horário (`visitedUrls`: a aberta no início da gravação e as navegadas durante ela), `finalUrl`, status HTTP e cabeçalhos da resposta principal da **primeira** navegação (depois dos redirecionamentos), IP do servidor de destino dessa resposta, início/fim/duração medidos pelo servidor (`recordingStartedAtUtc`, `recordingStoppedAtUtc`, `durationMs`), user agent e viewport do Chromium, `integrityLevel: 'HIGH'`. O cabeçalho `set-cookie` fica de fora (é a sessão do site no navegador do servidor). O IP e os cabeçalhos também vão para `server_ip` e `http_headers`, como na captura de tela;
  - **status HTTP não decide a garantia:** a gravação documenta uma navegação livre; um 4xx/5xx na primeira página fica registrado, mas a tela de detalhes trata `REMOTE_BROWSER` como o `CLIENT_UPLOAD` (garantia = integridade dos arquivos), sem exigir 2xx;
  - **limites:** gravação de até `REMOTE_BROWSER_MAX_RECORDING_SECONDS` (padrão 120 s, como a D98). No limite, a sessão para o `ffmpeg` (o vídeo fica cortado ali) e avisa a tela (`recording-limit`), que conclui sozinha; se a tela não concluir (aba fechada), a manutenção do servidor conclui a gravação 10 s depois do limite. Sessões: `REMOTE_BROWSER_MAX_SESSIONS` no total (padrão 3, máximo 20, medido no spike) e **uma por usuário**: abrir para outro registro encerra a anterior (com estorno, se ela gravava). Inatividade de 5 min e vida máxima de 15 min, como no spike;
  - **fim da sessão:** parar, cancelar, sair da tela (desmontagem do painel e `pagehide`, com `fetch` `keepalive`), tempo limite, navegador caído e desligamento do servidor destroem o navegador e o perfil temporário. Uma gravação em andamento nesses casos é descartada, o crédito volta e o registro fica `FAILED` com motivo claro ("Gravação cancelada…"/"interrompida…"), podendo ser gravado de novo pelos detalhes (como a D105);
  - **variáveis:** `REMOTE_BROWSER_SPIKE` vira `REMOTE_BROWSER_ENABLED` (padrão `true` em development e no compose; desligada, as rotas nem são montadas e a combinação aparece indisponível com a explicação), mais `REMOTE_BROWSER_MAX_SESSIONS`, `REMOTE_BROWSER_MAX_RECORDING_SECONDS`, `REMOTE_BROWSER_WORK_DIR` (temporários da gravação, apagados ao parar) e `REMOTE_BROWSER_SESSION_CHECK_SECONDS`. `REMOTE_BROWSER_OUTPUT_DIR` sai;
  - **interface:** o painel `RemoteRecordingPanel` fica embutido na nova captura e nos detalhes de um registro `VIDEO`/`HIGH` pendente ou que falhou, com tela cheia, Voltar/Recarregar/endereço, Gravar e Parar (com relógio e tempo restante) e Cancelar. A página `/spike/navegador-remoto` e as métricas do spike saem; o cliente do canal, a tradução da entrada e o decodificador de quadros vão para `frontend/src/remote/`, com testes no Node. O StrictMode do React monta o painel duas vezes: a abertura em voo é compartilhada (`createSharedOpener`) e o fechamento da desmontagem é adiado e cancelado pela remontagem (`DeferredRemoteSessionCloser`); sem isso, o segundo pedido recebia 409 ou o DELETE derrubava a sessão nova (achado no teste da interface);
  - **dívidas do spike pagas:** guard de requisições único `records/infra/PuppeteerRequestGuard` (com ganchos para bloqueio e resposta de IP interno), usado pela `VideoCaptureStrategy` e pela sessão remota; a cópia `remote/PuppeteerRequestGuard` saiu. Na `VideoCaptureStrategy` a mudança foi só trocar o guard copiado pelo compartilhado, sem mudar o comportamento (o primeiro `TargetUrlNotAllowedError` e a resposta de IP interno continuam falhando a gravação); autenticação do token extraída para `shared/infra/authenticateAccessToken`, usada pelo `authMiddleware` (mesmos status e mensagens) e pelo canal; o canal reconfere a sessão a cada `REMOTE_BROWSER_SESSION_CHECK_SECONDS` (padrão 30 s) e, no logout, na troca de organização (o token antigo é revogado, D73) ou na perda do papel, fecha com 4401 e destrói a sessão; a resposta do Parar devolve o registro sem caminhos de arquivo (evidência e manifesto); navegação digitada só aceita `http(s)` que passe pela política (`data:`, `about:blank`, `javascript:`, `file:` recusados); com o buffer do WebSocket cheio, o quadro mais recente fica guardado e sai quando o buffer esvaziar (`RemoteFrameSender`); o atalho `app.locals` saiu: `buildApplication()` devolve `{ app, remoteBrowser }` e o `server.ts` liga o canal e a manutenção (a cada 5 s);
  - **scripts do spike:** `backend/scripts/spike/*` saíram em vez de ir para `scripts/remote-browser/`: dependiam da API do spike (abrir por URL, Parar com caminho de arquivo, `urls.json`) e mediam perguntas já respondidas no relatório. Ficam no histórico do git;
  - **SOLID:** casos de uso irmãos em `usecases/remote/` (`OpenRemoteSession`, `StartRemoteRecording`, `CompleteRemoteRecording`, `CloseRemoteSession`, `ExpireRemoteSessions`, `AttachRemoteScreen`, `RelayRemoteInput`, mais o `RemoteSessionTerminator`), dependentes só de interfaces do domínio (`IRemoteSessionRegistry`, `IRemoteBrowserLauncher`, `IRemoteRecorder`, `IRemoteScreen`, `EvidenceCaptureCycle`); Puppeteer, CDP, `ffmpeg` e `ws` só na infra.
- **LGPD:** o que o usuário digita no navegador remoto (inclusive senhas de sites) passa pelo servidor do Veridit, vai direto ao Chromium e **não é registrado** (os logs do canal têm só contadores por tipo de evento; endereços e teclas não vão para log, e o aviso de bloqueio mostrado na tela traz só o host). O perfil do Chromium (cookies, cache, storage) é apagado ao fim de cada sessão e nada da sessão é persistido além da evidência gravada (vídeo e manifesto, que podem mostrar o que estava na tela). A tela avisa isso ao usuário antes de gravar.
- **Pendências:** a captura de **tela** em alta integridade pelo navegador remoto (com login) e a fila de sessões (R1) ficam fora; as sessões vivem na memória de um processo (um backend só, como no spike); com `ffmpeg` ausente, Gravar falha com estorno e mensagem genérica.

## D118 — Captura de tela em baixa integridade: um quadro da tela do usuário, enviado como PNG

**Status:** implementada.

- **Decisão:**
  - **frontend:** `getDisplayMedia` (o usuário escolhe a aba ou a janela), prévia ao vivo, **Capturar agora** pega um quadro num `canvas` e gera PNG; o compartilhamento é encerrado na hora; o usuário confere a imagem e envia, refaz ou descarta. Mesmos estados e erros do `VideoRecorderPanel` (cancelar o diálogo volta ao início sem erro, navegador sem suporte, `NotSupportedError`, compartilhamento encerrado pela barra do navegador). A lógica fica na classe `ScreenFrameGrabber`, com o navegador injetado e testada no Node (D104); o painel `ScreenshotCapturePanel` só exibe. Também aparece nos detalhes de um registro `SCREENSHOT`/`LOW` pendente ou que falhou;
  - **backend:** caso de uso irmão `IngestUploadedScreenshotUseCase` (o de vídeo não muda). **Rota própria `POST /records/:id/upload-screenshot`**, e não o `/upload` aceitando também PNG: cada rota tem um caso de uso, um conjunto de campos (aqui só `capturedAtUtc`, sem duração) e um limite de tamanho; misturar exigiria ramificar o controller e o middleware pelo tipo do arquivo. A leitura do multipart virou uma fábrica comum (`createSingleFileUpload`) usada pelos dois envios;
  - **validações, antes de travar ou reservar:** registro `SCREENSHOT`, `LOW`, não concluído; `image/png`; arquivo não vazio; assinatura PNG; até 10 MiB (413); `capturedAtUtc` com fuso, na mesma janela da D99 (não antes da criação do registro e não no futuro além da folga de relógio);
  - SHA-256, manifesto `CLIENT_UPLOAD` com `captureType: 'SCREENSHOT'`, `integrityLevel: 'LOW'`, `declaredTargetUrl`, `capturedAtUtc` (declarado), `uploadedAtUtc` e `uploadedFromIp` (carimbados pelo servidor) e `clientUserAgent`; `server_ip` fica `NULL` (D100); 1 crédito. **Sem e-mail** (o REQ 11 fica para o plano de e-mails; o REQ 10 é só da gravação); *(Atualizado pela D121: a captura de tela concluída, nos dois níveis, passa a enfileirar o e-mail `screenCaptureConfirmed`, com o texto de captura recebida do usuário nesta combinação.)*
  - **exibição:** nos detalhes e no PDF, "Momento da captura (UTC, declarado)" no lugar de início/fim/duração, e "Quadro da tela do usuário, capturado no navegador dele" na descrição da evidência.
- **Consequência:** a captura de tela passa a funcionar em sites que bloqueiam o servidor e com o login do usuário, com o mesmo regime não neutro do vídeo da D98.
- **Limite de teste:** o Chromium headless não abre o diálogo do `getDisplayMedia`, então o fluxo de tela da interface foi testado pela classe com dublês e pelo envio real à API; a escolha da tela fica no roteiro de teste manual.

## D119 — Colaborador de cobrança e trava extraído (`EvidenceCaptureCycle`)

**Status:** implementada. Fecha o achado 7 da D98.

- **Contexto:** "travar → reservar → concluir/estornar → notificar" estava duplicado entre `CaptureEvidenceUseCase` e `IngestUploadedVideoUseCase`, e dois casos de uso novos (D117, D118) precisariam do mesmo.
- **Decisão:** colaborador de domínio `EvidenceCaptureCycle` (`records/domain/`), que depende só de `IRecordRepository`, `ICreditWallet` e `IRecordingNotifier`:
  - `loadOwnRecord` (404 fora da organização, 403 de quem não capturou ou recebeu por compartilhamento);
  - `begin`: trava (`claimForCapture`; sem trava → `RecordAlreadyCompletedError` ou `RecordBusyError`) e reserva (sem saldo/conflito → `FAILED` com a mensagem do domínio; falha interna → `FAILED` e, quando o chamador pede, mensagem genérica, C-03);
  - `abort`: **estorna primeiro** e só depois marca `FAILED` (falha nessa marcação vai para o log, com o registro `CAPTURING` até virar abandonado, 10 min);
  - `settle`: confirma a reserva (falha vai para o log, registro continua `COMPLETED`) e manda o e-mail do REQ 10 só para `VIDEO`. *(Atualizado pela D121: para `SCREENSHOT`, nos dois níveis, `settle` manda o e-mail do REQ 11 por uma porta própria, `IScreenCaptureNotifier`; e, pela D122, o e-mail de vídeo leva a origem e o nível.)*
  - Os quatro casos de uso usam o ciclo. Os dois antigos mantêm o construtor (montam o ciclo por dentro), e as suítes que já existiam passam sem mudança de comportamento, com três ajustes de teste: o texto do log da marcação `FAILED` (agora do ciclo) e os registros `VIDEO` dos testes do fallback do servidor, que passam a declarar `integrityLevel: 'HIGH'` (sem o campo, vídeo é baixa, D116, e o `/capture` recusaria). Testes do próprio ciclo em `tests/records/evidenceCaptureCycle.test.ts`.
- **Mudança de comportamento assumida:** no `CaptureEvidenceUseCase`, a ordem passa a ser a corrigida da D98 (estornar antes de marcar `FAILED`); antes, se a marcação falhasse, o estorno nem era tentado.
- **Pendência que continua:** a mensagem genérica (C-03) na falha interna da captura de tela pelo servidor. O ciclo já oferece (`internalFailureMessage`), mas mudar a mensagem do `CaptureEvidenceUseCase` não era necessário aqui e mudaria um comportamento testado; fica para o PR que tratar o C-03.

## D120 — Proposta de texto para a ADR 7 em dois níveis de integridade (para levar à sala)

**Status:** proposta. **A ADR 7 não foi alterada**; a mudança formal é decidida pela equipe em sala.

- **Contexto:** a D98 já tinha proposto escrever a ADR 7 em dois regimes (servidor e cliente). Com a D116 o regime é escolhido por registro, e o vídeo também pode ser coletado pelo servidor (D117).
- **Texto proposto:**
  > **ADR 7 — Integridade da evidência (proposta de revisão).** Toda evidência tem integridade bit a bit garantida por SHA-256 do arquivo e de um `manifest.json` também hasheado, em qualquer modo de coleta. O registro declara um **nível de integridade**, escolhido na criação:
  > - **Alta:** quem coleta é o servidor do Veridit, como terceiro neutro. Na captura de tela, o servidor abre a página (`source: SERVER_CAPTURE`); na gravação, o usuário navega num navegador do servidor, isolado e temporário, que o Veridit grava (`source: REMOTE_BROWSER`). IP de destino, cabeçalhos da resposta, URLs visitadas e horários são registrados pelo servidor.
  > - **Baixa:** quem coleta é o navegador do usuário (quadro de tela ou gravação, `source: CLIENT_UPLOAD`). Endereço, data e conteúdo são declarados pelo usuário; o servidor garante a integridade a partir do recebimento e carimba o momento e o IP do envio.
  >
  > O nível aparece no manifesto, na tela, no relatório PDF e no pacote ZIP, e não muda depois de concluído o registro.
- **Consequência:** se aprovada, a D98 deixa de ser exceção à ADR 7 e passa a ser um dos dois níveis.

## D121 — E-mail da captura de tela concluída (REQ 11, EM-01)

**Status:** implementada (plano de e-mails, EM-01).

- **Contexto:** o REQ 11 pede a confirmação da captura de tela por e-mail. Até aqui só o vídeo mandava e-mail (REQ 10, em `EvidenceCaptureCycle.settle()`, D119), e a D118 deixou a captura de tela em baixa integridade explicitamente sem e-mail. O `PLANEJAMENTO_EMAILS.md` foi escrito antes da D116 a D119: lá a captura de tela era só a do servidor.
- **Decisão:**
  - **template novo `screenCaptureConfirmed`** (`identity/infra/email/templates/`), registrado no índice e no `EmailTemplateData`, no formato do `recordingConfirmed` (`emailLayout`, `escapeHtml`, sem anexos e sem link público da prova, ADR 8). Leva título, id, endereço, data e hora da coleta no horário de Brasília, nível de integridade, SHA-256 e o link autenticado `/registros/:id`. Nada é dado sensível (`sensitiveFields` vazio);
  - **texto por origem:** alta (`SERVER_CAPTURE`): "O Veridit capturou a página solicitada em …", "Endereço capturado" e o código HTTP quando está no `CaptureInfo`; baixa (`CLIENT_UPLOAD`): "A captura que você fez foi recebida e registrada pelo Veridit", com a data "informada pelo seu navegador" e o "Endereço declarado". Na baixa o código HTTP nunca aparece, mesmo que chegue nos dados, para o e-mail não afirmar que o servidor viu a página;
  - **porta própria `IScreenCaptureNotifier`** (`records/domain/`) e adaptador `IdentityScreenCaptureNotifier` (`records/infra/`), no padrão do `IdentityRecordingNotifier` (usuário apagado: não enfileira e não falha). A `IRecordingNotifier` não foi reaproveitada (princípio I): os dados (origem restrita aos dois modos de tela, código HTTP) e o texto são outros;
  - **disparo:** `EvidenceCaptureCycle.settle()`, depois de confirmar a reserva, para `SCREENSHOT` nos dois níveis; um e-mail por registro concluído. A origem sai do `CaptureInfo` (`readCaptureSource`: sem `source`, foi o servidor), o nível do próprio registro (D116), sem campo novo no banco. Captura que falha não chega a `settle()` e não manda nada. Falha ao enfileirar vai para o log só com o id do registro e o tipo e o código do erro (o erro da fila pode trazer o e-mail do destinatário), e não desfaz a prova nem a cobrança;
  - **injeção:** `app.ts` monta o adaptador e o passa ao `EvidenceCaptureCycle` compartilhado (captura de tela em baixa, navegador remoto) e ao `CaptureEvidenceUseCase`. O notificador é o último parâmetro, opcional, nos dois construtores; sem ele nada é enviado, e os construtores que já existiam continuam válidos.
- **Alternativas rejeitadas:** reaproveitar o `recordingConfirmed` com um campo de tipo (o template ficaria ramificado por tipo e por origem, e a porta de vídeo receberia dados que não usa); disparar o e-mail em cada caso de uso (repetiria o que o ciclo da D119 centraliza).
- **Desvio de princípio assumido:** o `CaptureEvidenceUseCase` ganhou um parâmetro opcional no construtor só para repassar o notificador ao ciclo que ele monta por dentro (D119). A alternativa, receber o ciclo pronto, mudaria a assinatura que os testes e o `app.ts` usam.
- **Consequência:** o REQ 11 fica completo (captura e confirmação por e-mail) nos dois níveis. Testes: template em `tests/identity/email/screenCaptureConfirmedTemplate.test.ts`; casos de uso, ciclo e adaptador em `tests/records/captureConfirmationEmails.test.ts`.
- **Fora do escopo:** EM-04 (e-mails opcionais) e preferência do usuário para desligar o aviso.

## D122 — Texto do e-mail de vídeo conforme a origem da gravação (REQ 10, EM-03)

**Status:** implementada (plano de e-mails, EM-03).

- **Contexto:** o `recordingConfirmed` dizia "A gravação de vídeo da página solicitada foi concluída … e registrada com integridade" em qualquer modo. Desde a D98 o vídeo em baixa integridade é gravado no navegador do usuário, e o texto passava a impressão de que o servidor tinha gravado.
- **Decisão:**
  - a porta `IRecordingNotifier` passa a levar `origin` (o `source` do manifesto: `REMOTE_BROWSER`, `CLIENT_UPLOAD` ou `SERVER_CAPTURE` do fallback oculto da D98) e `integrityLevel`. O ciclo tira a origem do `CaptureInfo` e o nível do registro, como na D121; nenhum campo novo no banco;
  - **textos:** `CLIENT_UPLOAD`: "O vídeo que você gravou foi recebido e registrado pelo Veridit", com o início "informado pelo seu navegador", "Endereço declarado" e assunto "Vídeo registrado no Veridit: …"; `REMOTE_BROWSER`: "A gravação feita no navegador do Veridit foi concluída e registrada com integridade", com "Endereço inicial" (o usuário pode ter navegado depois); `SERVER_CAPTURE`: o texto de antes. Os três mostram o nível de integridade;
  - no `EmailTemplateData`, `origin` e `integrityLevel` são **opcionais**: um e-mail já enfileirado antes desta mudança (dados guardados na caixa de saída sem esses campos) ainda é renderizado, com o texto de antes e sem a linha do nível;
  - o HTML do vídeo e o da captura de tela passam a usar a mesma linha de tabela (`detailRow`) e os mesmos rótulos de nível (`evidenceLabels.ts`). Os rótulos repetem os da D116 porque o módulo de identidade não importa o de registros (ADR 4).
- **Consequência:** o e-mail de vídeo não afirma mais que o servidor gravou o que o usuário enviou. Testes: `tests/identity/email/recordingConfirmedTemplate.test.ts` (três origens e e-mail antigo sem origem) e `tests/records/captureConfirmationEmails.test.ts` (envio de vídeo, navegador remoto e fallback do servidor, cada um sem e-mail de captura de tela).
