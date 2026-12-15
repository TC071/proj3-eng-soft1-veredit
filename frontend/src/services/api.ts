/** Endereço da API. Configurável por VITE_API_URL (ex.: outra porta em teste local); o padrão não muda. */
export const API_BASE_URL: string = (import.meta.env?.VITE_API_URL || 'http://localhost:8000/api').replace(/\/+$/, '');
const BASE_URL = API_BASE_URL;

const TOKEN_KEY = '@veridit:token';

/** Token da sessão atual (o que vai no cabeçalho Authorization), ou null. */
export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

// ---------------------------------------------------------------
// E-09 (D73): trocas de organização em andamento
// ---------------------------------------------------------------
// A troca revoga o token antigo no servidor ANTES de a resposta (com o token novo) chegar. Um
// pedido que saiu com o token antigo pode receber 401 (ou 403 da organização anterior) enquanto
// o navegador ainda guarda o token antigo. Para não deslogar a pessoa por isso, o pedido recusado
// espera as trocas em andamento e, se o token mudou, repete uma vez com o token novo.

/** Trocas registradas desde que o app abriu (muda quando uma troca começa). */
let switchSequence = 0;
/** Trocas registradas que ainda não terminaram. */
let pendingSwitches = 0;
/** Fila das trocas: cada uma começa só depois da anterior terminar (o token antigo é consumido). */
let switchQueue: Promise<unknown> = Promise.resolve();

/**
 * Roda uma troca de sessão (troca de organização) na fila, uma de cada vez: cada troca usa o
 * token deixado pela anterior. Os pedidos recusados nesse meio-tempo esperam a fila.
 * `work` deve chamar apiRequest com `{ sessionSwitch: true }` (o pedido da troca não espera a si mesmo).
 */
export function runSessionSwitch<T>(work: () => Promise<T>): Promise<T> {
  switchSequence++;
  pendingSwitches++;
  const run = switchQueue.then(work).finally(() => {
    pendingSwitches--;
  });
  switchQueue = run.catch(() => undefined);
  return run;
}

/** Espera todas as trocas registradas (inclusive as que entrarem na fila enquanto espera). */
export async function waitForSessionSwitches(): Promise<void> {
  while (pendingSwitches > 0) await switchQueue;
}

interface RequestControl {
  /** O próprio pedido da troca de organização: não espera a fila de trocas. */
  sessionSwitch?: boolean;
  /** Token a usar no lugar do guardado (ex.: revogar um token que não chegou a ser gravado). */
  token?: string;
}

/**
 * Envia o pedido com o token atual. Recusado com 401 ou 403 enquanto havia uma troca de
 * organização em andamento (ou uma que começou depois do envio): espera as trocas e, se o token
 * mudou, repete uma vez com o token novo, mas só leituras (GET). Um POST/PATCH/DELETE não é
 * repetido: com o token novo, ele valeria para OUTRA organização (ex.: criar o registro na nova).
 * Nesse caso a recusa vai para quem chamou, sem deslogar (o token usado não é mais o atual).
 * Devolve a resposta e o token usado nela.
 */
async function sendWithSession(
  endpoint: string,
  buildInit: (token: string | null) => RequestInit,
  control: RequestControl = {}
): Promise<{ response: Response; usedToken: string | null }> {
  const sequenceAtStart = switchSequence;
  const token = control.token ?? getStoredToken();
  const response = await fetch(`${BASE_URL}${endpoint}`, buildInit(token));

  const refused = response.status === 401 || response.status === 403;
  const switchOverlapped = pendingSwitches > 0 || switchSequence !== sequenceAtStart;
  if (!refused || control.sessionSwitch || control.token || !switchOverlapped) {
    return { response, usedToken: token };
  }

  await waitForSessionSwitches();
  const current = getStoredToken();
  const method = (buildInit(token).method ?? 'GET').toUpperCase();
  if (current && current !== token && method === 'GET') {
    return { response: await fetch(`${BASE_URL}${endpoint}`, buildInit(current)), usedToken: current };
  }
  return { response, usedToken: token };
}

/** Evento disparado quando a API recusa o JWT (expirado ou inválido). O AuthContext escuta e desloga. */
export const SESSION_EXPIRED_EVENT = 'veridit:session-expired';

/**
 * E-09 (D72, D76): a pessoa não faz mais parte da organização ativa (403 ORGANIZATION_ACCESS_ENDED).
 * O AuthContext escuta e troca para a organização pessoal.
 */
export const ORGANIZATION_ACCESS_ENDED_EVENT = 'veridit:organization-access-ended';

/**
 * E-09: a API recusou uma operação pelo papel (403 FORBIDDEN_OPERATION). O papel pode ter mudado
 * desde que a sessão foi lida; o AuthContext escuta e relê a sessão (D74) para a tela se ajustar.
 */
export const SESSION_CHANGED_EVENT = 'veridit:session-changed';

/**
 * Avisa o AuthContext sobre recusas que mudam a sessão:
 * - 401 numa rota protegida: sessão expirada/inválida (ADR 2 e 5). As rotas de /identity ficam
 *   de fora: lá, 401 é "credenciais inválidas" no login;
 * - 403 com code ORGANIZATION_ACCESS_ENDED ou FORBIDDEN_OPERATION (D76).
 * Só avisa se o token usado no pedido ainda é o atual: depois de uma troca de organização (D73),
 * o token antigo é revogado, e um pedido que saiu com ele antes da troca recebe 401 sem que a
 * sessão tenha acabado.
 */
function notifySessionProblem(endpoint: string, status: number, code: string | undefined, usedToken: string | null): void {
  if (getStoredToken() !== usedToken) return;
  if (status === 401 && !endpoint.startsWith('/identity')) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  } else if (status === 403 && code === 'ORGANIZATION_ACCESS_ENDED') {
    window.dispatchEvent(new Event(ORGANIZATION_ACCESS_ENDED_EVENT));
  } else if (status === 403 && code === 'FORBIDDEN_OPERATION') {
    window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
  }
}

/**
 * Erro devolvido pela API (resposta fora da faixa 2xx). Guarda o status HTTP e o "code" do corpo,
 * quando a API envia um (ex.: INVALID_OR_EXPIRED_TOKEN, TOO_MANY_REQUESTS), para que a tela
 * decida o que fazer sem depender do texto da mensagem.
 * Como estende Error, quem só lê err.message continua funcionando.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /** C-03: primeira mensagem de cada campo inválido (400), quando a API envia. */
    readonly fields?: Record<string, string>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const TOO_MANY_REQUESTS_MESSAGE = 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
const NETWORK_ERROR_MESSAGE = 'Não foi possível falar com o servidor. Confira sua conexão e tente de novo.';

/**
 * Texto para mostrar ao usuário a partir de um erro de apiRequest:
 * - 429: a mensagem da API quando ela vem com code TOO_MANY_REQUESTS; senão (corpo que não é
 *   o da nossa API, como o de um proxy), um aviso genérico de "aguarde alguns minutos";
 * - falha de rede (o fetch nem obteve resposta): mensagem em português;
 * - demais erros: o "error" enviado pela API.
 */
export function describeRequestError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.code !== 'TOO_MANY_REQUESTS') return TOO_MANY_REQUESTS_MESSAGE;
    return err.message;
  }
  return NETWORK_ERROR_MESSAGE;
}

export async function apiRequest(endpoint: string, options: RequestInit = {}, control: RequestControl = {}) {
  const { response, usedToken } = await sendWithSession(
    endpoint,
    (token) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      return { ...options, headers };
    },
    control
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const code = typeof data.code === 'string' ? data.code : undefined;
    // Pedido com um token avulso (control.token) não é a sessão atual: não mexe nela
    if (!control.token) notifySessionProblem(endpoint, response.status, code, usedToken);
    const fields = data.fields && typeof data.fields === 'object' ? (data.fields as Record<string, string>) : undefined;
    throw new ApiError(data.error || 'Erro na requisição à API.', response.status, code, fields);
  }

  return data;
}

/**
 * D98: envia um multipart/form-data com o token da sessão. Não define `Content-Type`: o navegador
 * gera o cabeçalho com o boundary. Não lança em resposta fora de 2xx (quem chama traduz o status);
 * só avisa o AuthContext das recusas de sessão, como o apiRequest. Falha de rede lança o erro do fetch.
 */
export async function apiMultipart(
  endpoint: string,
  form: FormData
): Promise<{ status: number; ok: boolean; data: any }> {
  const { response, usedToken } = await sendWithSession(endpoint, (token): RequestInit => ({
    method: 'POST',
    body: form,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  }));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    notifySessionProblem(endpoint, response.status, typeof data.code === 'string' ? data.code : undefined, usedToken);
  }
  return { status: response.status, ok: response.ok, data };
}

/** Baixa um arquivo protegido com o token no cabeçalho Authorization (ADR 5) e devolve uma URL blob:. */
async function fetchProtectedBlobUrl(endpoint: string, fallbackError: string): Promise<string> {
  const { response, usedToken } = await sendWithSession(endpoint, (token): RequestInit => ({
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  }));

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    notifySessionProblem(endpoint, response.status, typeof data.code === 'string' ? data.code : undefined, usedToken);
    throw new Error(data.error || fallbackError);
  }

  return URL.createObjectURL(await response.blob());
}

/**
 * Baixa o PNG da evidência com o token no cabeçalho Authorization (ADR 5) e
 * devolve uma URL local (blob:) para usar em <img> e no download.
 * Uma tag <img> apontando direto para /file não envia o token e recebe 401.
 * Quem chama deve liberar a URL com URL.revokeObjectURL quando não precisar mais.
 */
export async function fetchEvidenceBlobUrl(recordId: string): Promise<string> {
  return fetchProtectedBlobUrl(`/records/${recordId}/file`, 'Não foi possível carregar a evidência.');
}

/** C-09: baixa o manifesto da coleta (JSON) com os mesmos bytes cujo SHA-256 está no registro. */
export async function fetchManifestBlobUrl(recordId: string): Promise<string> {
  return fetchProtectedBlobUrl(`/records/${recordId}/manifest`, 'Não foi possível baixar o manifesto.');
}

/** REQ 14 (C15): gera e baixa o relatório PDF do registro. */
export async function fetchReportBlobUrl(recordId: string): Promise<string> {
  return fetchProtectedBlobUrl(`/records/${recordId}/report`, 'Não foi possível gerar o relatório PDF.');
}

/** REQ 15 (C16): empacota e baixa o arquivo ZIP completo do registro (evidência + manifesto + PDF). */
export async function fetchZipBlobUrl(recordId: string): Promise<string> {
  return fetchProtectedBlobUrl(`/records/${recordId}/zip`, 'Não foi possível gerar o arquivo ZIP.');
}
