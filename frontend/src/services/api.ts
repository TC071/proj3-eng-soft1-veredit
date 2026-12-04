const BASE_URL = 'http://localhost:8000/api';

const TOKEN_KEY = '@veridit:token';

/** Evento disparado quando a API recusa o JWT (expirado ou inválido). O AuthContext escuta e desloga. */
export const SESSION_EXPIRED_EVENT = 'veridit:session-expired';

/**
 * Um 401 numa rota protegida significa sessão expirada/inválida (ADR 2 e 5).
 * As rotas de /identity ficam de fora: lá, 401 é "credenciais inválidas" no login.
 */
function handleUnauthorized(endpoint: string, status: number): void {
  if (status === 401 && !endpoint.startsWith('/identity')) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
}

/**
 * Erro devolvido pela API (resposta fora da faixa 2xx). Guarda o status HTTP e o "code" do corpo,
 * quando a API envia um (ex.: INVALID_OR_EXPIRED_TOKEN, TOO_MANY_REQUESTS), para que a tela
 * decida o que fazer sem depender do texto da mensagem.
 * Como estende Error, quem só lê err.message continua funcionando.
 */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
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

export async function apiRequest(endpoint: string, options: RequestInit = {}) {
  const token = localStorage.getItem(TOKEN_KEY);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    handleUnauthorized(endpoint, response.status);
    throw new ApiError(
      data.error || 'Erro na requisição à API.',
      response.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }

  return data;
}


/** Baixa um arquivo protegido com o token no cabeçalho Authorization (ADR 5) e devolve uma URL blob:. */
async function fetchProtectedBlobUrl(endpoint: string, fallbackError: string): Promise<string> {
  const token = localStorage.getItem(TOKEN_KEY);

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!response.ok) {
    handleUnauthorized(endpoint, response.status);
    const data = await response.json().catch(() => ({}));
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
