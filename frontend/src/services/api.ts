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
    throw new Error(data.error || 'Erro na requisição à API.');
  }

  return data;
}


/**
 * Baixa o PNG da evidência com o token no cabeçalho Authorization (ADR 5) e
 * devolve uma URL local (blob:) para usar em <img> e no download.
 * Uma tag <img> apontando direto para /file não envia o token e recebe 401.
 * Quem chama deve liberar a URL com URL.revokeObjectURL quando não precisar mais.
 */
export async function fetchEvidenceBlobUrl(recordId: string): Promise<string> {
  const token = localStorage.getItem(TOKEN_KEY);

  const response = await fetch(`${BASE_URL}/records/${recordId}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!response.ok) {
    handleUnauthorized('/records', response.status);
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Não foi possível carregar a evidência.');
  }

  return URL.createObjectURL(await response.blob());
}
