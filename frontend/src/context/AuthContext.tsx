import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  ApiError,
  ORGANIZATION_ACCESS_ENDED_EVENT,
  SESSION_CHANGED_EVENT,
  SESSION_EXPIRED_EVENT,
  apiRequest,
  getStoredToken,
  runSessionSwitch,
} from '../services/api';
import { can, type Operation, type OrganizationRole } from '../services/permissions';

export interface User {
  id: string;
  name: string;
  email: string;
  accountType: 'lawyer' | 'common';
}

/** Organização ativa da sessão (E-03). role null: a pessoa não é mais membro (D72). */
export interface ActiveOrganization {
  id: string;
  name: string;
  personal: boolean;
  role: OrganizationRole | null;
}

/** Uma organização de que o usuário é membro, com o papel dele (GET /identity/organizations). */
export interface OrganizationSummary {
  id: string;
  name: string;
  personal: boolean;
  role: OrganizationRole;
  memberCount: number;
}

/** Organização e lista de organizações, como vêm do login, da sessão e da troca (D73, D74). */
export interface SessionOrganizations {
  activeOrganization: ActiveOrganization;
  organizations: OrganizationSummary[];
}

interface AuthContextData {
  user: User | null;
  token: string | null;
  /** Organização ativa; null enquanto a sessão não foi lida (sessão salva antes do E-09). */
  activeOrganization: ActiveOrganization | null;
  organizations: OrganizationSummary[];
  login: (token: string, user: User, session?: Partial<SessionOrganizations>) => void;
  logout: () => Promise<void>;
  /** Relê a sessão na API (D74): papel atual, organizações e dados do usuário. */
  refreshSession: () => Promise<void>;
  /** Troca a organização ativa (D73): a API devolve um token novo e revoga o atual. */
  switchOrganization: (organizationId: string) => Promise<void>;
  /**
   * O papel na organização ativa permite a operação? Só para mostrar ou esconder ações:
   * quem decide é o backend. Enquanto a sessão não foi lida, responde sim (o backend recusa se não puder).
   */
  canDo: (operation: Operation) => boolean;
  /** Saldo da carteira da organização ativa (E-06); null se ainda não carregou ou falhou. */
  balance: number | null;
  refreshBalance: () => Promise<void>;
  /**
   * Trava a troca de organização pelo seletor enquanto uma operação depende da organização ativa
   * (ex.: a captura cria o registro numa organização e captura em seguida). Devolve a função que destrava.
   */
  lockOrganization: () => () => void;
  /** Há uma operação travando a troca de organização. */
  organizationLocked: boolean;
  /** Aviso sobre a organização (ex.: a pessoa saiu e voltou para a pessoal, D72); null se não houver. */
  organizationNotice: string | null;
  clearOrganizationNotice: () => void;
  /** Mensagem exibida no login quando a sessão expirou; null se não houver. */
  sessionMessage: string | null;
  clearSessionMessage: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextData>({} as AuthContextData);

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Faça login novamente.';

const STORAGE_KEYS = {
  token: '@veridit:token',
  user: '@veridit:user',
  activeOrganization: '@veridit:activeOrganization',
  organizations: '@veridit:organizations',
} as const;

function clearStoredSession(): void {
  Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
}

/** Lê um JSON salvo; null se não houver ou estiver corrompido. */
function readStoredJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Lê o campo exp (segundos) do payload do JWT. Só decodifica, não valida a assinatura:
 * quem valida é o backend (ADR 5). Retorna null se o token não puder ser lido.
 */
function getTokenExpiration(token: string): number | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function isTokenExpired(token: string): boolean {
  const exp = getTokenExpiration(token);
  return exp === null || exp <= Date.now();
}

/**
 * Lê a sessão salva já na primeira renderização (de forma síncrona), para que as rotas
 * protegidas não mandem para /login antes de o token ser restaurado.
 * Token vencido não é restaurado e vira o aviso de sessão expirada.
 * A organização ativa e a lista podem faltar (sessão salva antes do E-09): a sessão é relida na API ao abrir.
 * Precisa ser pura (sem mexer no localStorage): o React.StrictMode chama o
 * inicializador do useState duas vezes em desenvolvimento.
 */
function readStoredSession(): {
  token: string | null;
  user: User | null;
  activeOrganization: ActiveOrganization | null;
  organizations: OrganizationSummary[];
  expired: boolean;
} {
  const empty = { token: null, user: null, activeOrganization: null, organizations: [], expired: false };
  const storedToken = localStorage.getItem(STORAGE_KEYS.token);
  const storedUser = readStoredJson<User>(STORAGE_KEYS.user);

  if (!storedToken || !storedUser) return empty;

  if (isTokenExpired(storedToken)) {
    return { ...empty, expired: true };
  }

  const organizations = readStoredJson<OrganizationSummary[]>(STORAGE_KEYS.organizations);
  return {
    token: storedToken,
    user: storedUser,
    activeOrganization: readStoredJson<ActiveOrganization>(STORAGE_KEYS.activeOrganization),
    organizations: Array.isArray(organizations) ? organizations : [],
    expired: false,
  };
}

const accessEndedMessage = (organizationName?: string) =>
  `Você não faz mais parte da organização${organizationName ? ` "${organizationName}"` : ''}. ` +
  'Voltamos para a sua organização pessoal.';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialSession] = useState(readStoredSession);
  const [user, setUser] = useState<User | null>(initialSession.user);
  const [token, setToken] = useState<string | null>(initialSession.token);
  const [activeOrganization, setActiveOrganization] = useState<ActiveOrganization | null>(
    initialSession.activeOrganization
  );
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>(initialSession.organizations);
  const [balance, setBalance] = useState<number | null>(null);
  const [organizationNotice, setOrganizationNotice] = useState<string | null>(null);
  const [organizationLocks, setOrganizationLocks] = useState(0);
  const [sessionMessage, setSessionMessage] = useState<string | null>(
    initialSession.expired ? SESSION_EXPIRED_MESSAGE : null
  );
  /**
   * Geração da sessão: muda ao sair, ao expirar e quando outra aba troca o token. Respostas
   * (troca, sessão, saldo) de pedidos feitos numa geração anterior são descartadas: sem isso,
   * uma troca que termina depois do "Sair" logaria a pessoa de novo.
   */
  const sessionGeneration = useRef(0);
  const returningToPersonal = useRef<Promise<void> | null>(null);
  const latestBalanceRequest = useRef(0);
  // Token do estado, para os ouvintes de eventos (sincronização entre abas)
  const tokenRef = useRef(token);
  tokenRef.current = token;

  /** Zera a sessão no estado desta aba (sem mexer no localStorage). */
  const resetSessionState = useCallback(() => {
    sessionGeneration.current++;
    setToken(null);
    setUser(null);
    setActiveOrganization(null);
    setOrganizations([]);
    setBalance(null);
    setOrganizationNotice(null);
  }, []);

  /** Apaga a sessão só no navegador. */
  const clearSession = useCallback(() => {
    resetSessionState();
    clearStoredSession();
  }, [resetSessionState]);

  /** Guarda a organização ativa e a lista (no estado e no localStorage). */
  const applyOrganizations = useCallback((session: Partial<SessionOrganizations>) => {
    if (session.activeOrganization) {
      setActiveOrganization(session.activeOrganization);
      localStorage.setItem(STORAGE_KEYS.activeOrganization, JSON.stringify(session.activeOrganization));
    }
    if (Array.isArray(session.organizations)) {
      setOrganizations(session.organizations);
      localStorage.setItem(STORAGE_KEYS.organizations, JSON.stringify(session.organizations));
    }
  }, []);

  const applyUser = useCallback((newUser: User) => {
    setUser(newUser);
    localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(newUser));
  }, []);

  /**
   * REQ 04 (E-10): "Sair". Apaga a sessão local e pede à API para revogar o token. A sessão local
   * é apagada mesmo se a API falhar: o usuário pediu para sair.
   * Uma troca de organização em andamento (D73) não loga a pessoa de novo: a geração muda, a troca
   * descarta a resposta e revoga o token novo que recebeu (ver switchOrganization). O token antigo
   * é consumido pela troca ou por este logout, o que chegar primeiro ao servidor.
   */
  const logout = useCallback(async (): Promise<void> => {
    const currentToken = getStoredToken();
    clearSession();
    if (!currentToken) return;
    // Espera a API no máximo 3 s: com o backend travado, o "Sair" não pode ficar sem resposta
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3000);
    try {
      await apiRequest('/identity/logout', { method: 'POST', signal: controller.signal }, { token: currentToken });
    } catch {
      // Token já inválido, API fora do ar ou demora: o token expira sozinho
    } finally {
      window.clearTimeout(timeout);
    }
  }, [clearSession]);

  // Sessão já recusada pela API: não há o que revogar, só limpar o navegador
  const expireSession = useCallback(() => {
    clearSession();
    setSessionMessage(SESSION_EXPIRED_MESSAGE);
  }, [clearSession]);

  /**
   * As rotas de /identity respondem 401 sem disparar o evento de sessão expirada (lá, 401 também
   * é "senha errada"). Para a sessão e a troca de organização, 401 com o token atual é sessão encerrada.
   * O apiRequest já esperou as trocas em andamento e repetiu o pedido com o token novo, se havia um.
   */
  const expireIfUnauthorized = useCallback(
    (err: unknown, usedToken: string | null, generation: number) => {
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        sessionGeneration.current === generation &&
        getStoredToken() === usedToken
      ) {
        expireSession();
      }
    },
    [expireSession]
  );

  /**
   * D73: troca a organização ativa e grava o token novo (o antigo foi revogado pela API).
   * As trocas entram numa fila (runSessionSwitch): cada uma usa o token deixado pela anterior.
   */
  const switchOrganization = useCallback(
    (organizationId: string): Promise<void> => {
      const generation = sessionGeneration.current;
      return runSessionSwitch(async () => {
        // Saiu (ou outra aba trocou a sessão) enquanto esperava na fila: não troca
        if (sessionGeneration.current !== generation) return;
        const usedToken = getStoredToken();
        if (!usedToken) return;
        try {
          const data = await apiRequest(
            '/identity/session/organization',
            { method: 'POST', body: JSON.stringify({ organizationId }) },
            { sessionSwitch: true }
          );
          if (sessionGeneration.current !== generation) {
            // A sessão acabou durante a troca: o token novo não é de ninguém, então é revogado
            apiRequest('/identity/logout', { method: 'POST' }, { token: data.token }).catch(() => undefined);
            return;
          }
          localStorage.setItem(STORAGE_KEYS.token, data.token);
          setToken(data.token);
          applyUser(data.user);
          applyOrganizations(data);
        } catch (err) {
          expireIfUnauthorized(err, usedToken, generation);
          throw err;
        }
      });
    },
    [applyUser, applyOrganizations, expireIfUnauthorized]
  );

  /**
   * D72: a pessoa saiu (ou foi removida) da organização ativa. Continua logada e volta para a
   * organização pessoal. A lista vem da sessão relida, porque a guardada pode estar velha.
   */
  const returnToPersonalImpl = useCallback(
    async (previousName?: string): Promise<void> => {
      const generation = sessionGeneration.current;
      const usedToken = getStoredToken();
      if (!usedToken) return;
      try {
        const session: SessionOrganizations = await apiRequest('/identity/session');
        // A sessão mudou enquanto era lida (outra troca, "Sair" ou outra aba): nada a fazer
        if (sessionGeneration.current !== generation || getStoredToken() !== usedToken) return;
        if (session.activeOrganization.role !== null) {
          applyOrganizations(session);
          return;
        }
        const personal = session.organizations.find((o) => o.personal);
        if (!personal) return;
        await switchOrganization(personal.id);
        if (sessionGeneration.current !== generation) return;
        setOrganizationNotice(accessEndedMessage(previousName ?? session.activeOrganization.name));
      } catch (err) {
        expireIfUnauthorized(err, usedToken, generation);
      }
    },
    [applyOrganizations, switchOrganization, expireIfUnauthorized]
  );

  // Várias telas podem receber o 403 juntas: uma volta só para a pessoal
  const switchToPersonal = useCallback(
    (previousName?: string): Promise<void> => {
      if (returningToPersonal.current) return returningToPersonal.current;
      const work = returnToPersonalImpl(previousName).finally(() => {
        returningToPersonal.current = null;
      });
      returningToPersonal.current = work;
      return work;
    },
    [returnToPersonalImpl]
  );

  /** D74: relê a sessão. Papel nulo na organização ativa: volta para a pessoal (D72). */
  const refreshSession = useCallback(async (): Promise<void> => {
    const generation = sessionGeneration.current;
    const usedToken = getStoredToken();
    if (!usedToken) return;
    try {
      const data = await apiRequest('/identity/session');
      // Resposta de uma sessão que já mudou (troca, "Sair" ou outra aba): descartada
      if (sessionGeneration.current !== generation || getStoredToken() !== usedToken) return;
      applyUser(data.user);
      applyOrganizations(data);
      if (data.activeOrganization?.role === null) {
        await switchToPersonal(data.activeOrganization.name);
      }
    } catch (err) {
      expireIfUnauthorized(err, usedToken, generation);
    }
  }, [applyUser, applyOrganizations, switchToPersonal, expireIfUnauthorized]);

  /** E-06 (D85): saldo da carteira da organização ativa. Todos os papéis veem. */
  const refreshBalance = useCallback(async (): Promise<void> => {
    const usedToken = getStoredToken();
    if (!usedToken) return;
    const generation = sessionGeneration.current;
    const requestId = ++latestBalanceRequest.current;
    // Só a resposta do pedido mais recente, da mesma sessão e com o mesmo token, vale: depois de
    // uma troca, o saldo da organização anterior (ou a recusa do token antigo) é descartado
    const isCurrent = () =>
      requestId === latestBalanceRequest.current &&
      sessionGeneration.current === generation &&
      getStoredToken() === usedToken;
    try {
      const data = await apiRequest('/credits/wallet');
      if (isCurrent()) setBalance(typeof data.balance === 'number' ? data.balance : null);
    } catch {
      if (isCurrent()) setBalance(null);
    }
  }, []);

  /** Trava a troca de organização pelo seletor; devolve a função que destrava (uma vez só). */
  const lockOrganization = useCallback(() => {
    setOrganizationLocks((n) => n + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setOrganizationLocks((n) => Math.max(n - 1, 0));
    };
  }, []);

  // Apaga do navegador o token vencido encontrado ao abrir o app
  useEffect(() => {
    if (initialSession.expired) clearStoredSession();
  }, [initialSession]);

  // Ao abrir o app com sessão salva, relê a sessão: o papel pode ter mudado (D74), e sessões
  // salvas antes do E-09 não têm a organização
  useEffect(() => {
    if (initialSession.token) refreshSession();
    // Só na abertura do app
  }, []);

  // O saldo é o da organização do token: recarrega a cada login e troca de organização
  useEffect(() => {
    if (token) refreshBalance();
    else setBalance(null);
  }, [token, refreshBalance]);

  /**
   * Várias abas dividem o mesmo localStorage. Se outra aba troca de organização (token novo),
   * entra ou sai, esta aba adota a sessão guardada; senão continuaria mostrando a organização
   * anterior enquanto os pedidos já vão com o token da nova.
   */
  useEffect(() => {
    const sessionKeys: readonly string[] = Object.values(STORAGE_KEYS);
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== localStorage || (e.key !== null && !sessionKeys.includes(e.key))) return;
      const storedToken = getStoredToken();
      if (!storedToken) {
        // Saiu em outra aba
        if (tokenRef.current) resetSessionState();
        return;
      }
      if (storedToken !== tokenRef.current) {
        sessionGeneration.current++;
        setToken(storedToken);
        setSessionMessage(null);
      }
      const storedUser = readStoredJson<User>(STORAGE_KEYS.user);
      if (storedUser) setUser(storedUser);
      const storedOrganization = readStoredJson<ActiveOrganization>(STORAGE_KEYS.activeOrganization);
      setActiveOrganization(storedOrganization);
      const storedOrganizations = readStoredJson<OrganizationSummary[]>(STORAGE_KEYS.organizations);
      setOrganizations(Array.isArray(storedOrganizations) ? storedOrganizations : []);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [resetSessionState]);

  // A API avisa (evento) quando recusa o token com 401
  useEffect(() => {
    window.addEventListener(SESSION_EXPIRED_EVENT, expireSession);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expireSession);
  }, [expireSession]);

  // 403 ORGANIZATION_ACCESS_ENDED: volta para a organização pessoal (D72, D76)
  useEffect(() => {
    const onAccessEnded = () => {
      switchToPersonal(activeOrganization?.name);
    };
    window.addEventListener(ORGANIZATION_ACCESS_ENDED_EVENT, onAccessEnded);
    return () => window.removeEventListener(ORGANIZATION_ACCESS_ENDED_EVENT, onAccessEnded);
  }, [switchToPersonal, activeOrganization?.name]);

  // 403 FORBIDDEN_OPERATION: o papel pode ter mudado; relê a sessão para a tela se ajustar
  useEffect(() => {
    const onSessionChanged = () => {
      refreshSession();
    };
    window.addEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
  }, [refreshSession]);

  // Desloga sozinho no instante em que o token vence, mesmo sem nenhuma chamada à API
  useEffect(() => {
    if (!token) return;
    const exp = getTokenExpiration(token);
    if (exp === null) return;
    const delay = Math.max(exp - Date.now(), 0);
    // setTimeout dispara na hora se o atraso passar de ~24,8 dias (2^31-1 ms)
    if (delay > 2_147_483_647) return;
    const timer = window.setTimeout(expireSession, delay);
    return () => window.clearTimeout(timer);
  }, [token, expireSession]);

  /**
   * Login (D73): entra sempre na organização pessoal. A resposta traz a organização ativa e a
   * lista; se faltar (backend antigo), a sessão é relida na API.
   */
  const login = (newToken: string, newUser: User, session?: Partial<SessionOrganizations>) => {
    sessionGeneration.current++;
    setToken(newToken);
    setUser(newUser);
    setSessionMessage(null);
    setOrganizationNotice(null);
    localStorage.setItem(STORAGE_KEYS.token, newToken);
    localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(newUser));
    localStorage.removeItem(STORAGE_KEYS.activeOrganization);
    localStorage.removeItem(STORAGE_KEYS.organizations);
    setActiveOrganization(null);
    setOrganizations([]);
    if (session?.activeOrganization) applyOrganizations(session);
    else refreshSession();
  };

  const canDo = useCallback(
    (operation: Operation) => (activeOrganization ? can(activeOrganization.role, operation) : true),
    [activeOrganization]
  );

  const clearSessionMessage = () => setSessionMessage(null);
  const clearOrganizationNotice = () => setOrganizationNotice(null);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        activeOrganization,
        organizations,
        login,
        logout,
        refreshSession,
        switchOrganization,
        canDo,
        balance,
        refreshBalance,
        lockOrganization,
        organizationLocked: organizationLocks > 0,
        organizationNotice,
        clearOrganizationNotice,
        sessionMessage,
        clearSessionMessage,
        isAuthenticated: !!token,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

