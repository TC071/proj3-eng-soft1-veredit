import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { SESSION_EXPIRED_EVENT, apiRequest } from '../services/api';

export interface User {
  id: string;
  name: string;
  email: string;
  accountType: 'lawyer' | 'common';
}

interface AuthContextData {
  user: User | null;
  token: string | null;
  login: (token: string, user: User) => void;
  logout: () => Promise<void>;
  /** Mensagem exibida no login quando a sessão expirou; null se não houver. */
  sessionMessage: string | null;
  clearSessionMessage: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextData>({} as AuthContextData);

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Faça login novamente.';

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
 * Precisa ser pura (sem mexer no localStorage): o React.StrictMode chama o
 * inicializador do useState duas vezes em desenvolvimento.
 */
function readStoredSession(): { token: string | null; user: User | null; expired: boolean } {
  const storedToken = localStorage.getItem('@veridit:token');
  const storedUser = localStorage.getItem('@veridit:user');

  if (!storedToken || !storedUser) return { token: null, user: null, expired: false };

  if (isTokenExpired(storedToken)) {
    return { token: null, user: null, expired: true };
  }

  try {
    return { token: storedToken, user: JSON.parse(storedUser), expired: false };
  } catch {
    return { token: null, user: null, expired: false };
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialSession] = useState(readStoredSession);
  const [user, setUser] = useState<User | null>(initialSession.user);
  const [token, setToken] = useState<string | null>(initialSession.token);
  const [sessionMessage, setSessionMessage] = useState<string | null>(
    initialSession.expired ? SESSION_EXPIRED_MESSAGE : null
  );

  /** Apaga a sessão só no navegador. */
  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('@veridit:token');
    localStorage.removeItem('@veridit:user');
  }, []);

  /**
   * REQ 04 (E-10): "Sair". Pede à API para revogar o token e, em seguida, apaga a sessão
   * local. A sessão local é apagada mesmo se a API falhar: o usuário pediu para sair.
   */
  const logout = useCallback(async (): Promise<void> => {
    // Espera a API no máximo 3 s: com o backend travado, o "Sair" não pode ficar sem resposta
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3000);
    try {
      await apiRequest('/identity/logout', { method: 'POST', signal: controller.signal });
    } catch {
      // Token já inválido, API fora do ar ou demora: o token expira sozinho
    } finally {
      window.clearTimeout(timeout);
      clearSession();
    }
  }, [clearSession]);

  // Sessão já recusada pela API: não há o que revogar, só limpar o navegador
  const expireSession = useCallback(() => {
    clearSession();
    setSessionMessage(SESSION_EXPIRED_MESSAGE);
  }, [clearSession]);

  // Apaga do navegador o token vencido encontrado ao abrir o app
  useEffect(() => {
    if (initialSession.expired) {
      localStorage.removeItem('@veridit:token');
      localStorage.removeItem('@veridit:user');
    }
  }, [initialSession]);

  // A API avisa (evento) quando recusa o token com 401
  useEffect(() => {
    window.addEventListener(SESSION_EXPIRED_EVENT, expireSession);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expireSession);
  }, [expireSession]);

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

  const login = (newToken: string, newUser: User) => {
    setToken(newToken);
    setUser(newUser);
    setSessionMessage(null);
    localStorage.setItem('@veridit:token', newToken);
    localStorage.setItem('@veridit:user', JSON.stringify(newUser));
  };

  const clearSessionMessage = () => setSessionMessage(null);

  return (
    <AuthContext.Provider
      value={{ user, token, login, logout, sessionMessage, clearSessionMessage, isAuthenticated: !!token }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

