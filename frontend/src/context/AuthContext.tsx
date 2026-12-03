import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { SESSION_EXPIRED_EVENT } from '../services/api';

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface AuthContextData {
  user: User | null;
  token: string | null;
  login: (token: string, user: User) => void;
  logout: () => void;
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('@veridit:token');
    localStorage.removeItem('@veridit:user');
  }, []);

  const expireSession = useCallback(() => {
    logout();
    setSessionMessage(SESSION_EXPIRED_MESSAGE);
  }, [logout]);

  // Ao abrir o app, só restaura a sessão se o token salvo ainda estiver válido
  useEffect(() => {
    const storedToken = localStorage.getItem('@veridit:token');
    const storedUser = localStorage.getItem('@veridit:user');

    if (storedToken && storedUser) {
      if (isTokenExpired(storedToken)) {
        expireSession();
      } else {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
      }
    }
  }, [expireSession]);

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

