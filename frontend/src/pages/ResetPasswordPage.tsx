import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, apiRequest, describeRequestError } from '../services/api';
import { ROUTES } from '../routes';
import {
  eyebrowStyle,
  headlineStyle,
  introStyle,
  formTitleStyle,
  labelStyle,
  inputStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  errorAlertStyle,
} from '../components/authFormStyles';

/** Mesma regra do cadastro (S11): o bcrypt só considera os primeiros 72 bytes. */
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72;

/** Mesmo texto do backend, mostrado quando a página abre sem token. */
const INVALID_LINK_MESSAGE = 'Link inválido ou expirado. Peça um novo.';

/**
 * O contrato devolve 400 tanto para link inválido/expirado quanto para senha fora da regra,
 * sem um código que os diferencie; a distinção é feita pelo texto do erro.
 */
function isInvalidLinkError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 400) return false;
  const text = err.message.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return text.includes('link invalido') || text.includes('expirado');
}

/** Mantém <meta name="referrer" content="no-referrer"> enquanto a tela está aberta e restaura ao sair (S9). */
function useNoReferrerPolicy() {
  useLayoutEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    const previousContent = meta?.content ?? null;

    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'referrer';
      document.head.appendChild(meta);
    }
    meta.content = 'no-referrer';

    const element = meta;
    return () => {
      if (previousContent === null) {
        element.remove();
      } else {
        element.content = previousContent;
      }
    };
  }, []);
}

interface ResetPasswordPageProps {
  /** Senha trocada: o App leva para o login com o aviso de sucesso (RS-04.2). */
  onSuccess: () => void;
}

/**
 * REQ 02 (C04): definição da nova senha a partir do link enviado por e-mail.
 * O token sai da barra de endereço assim que a tela abre e fica só em memória (S9).
 */
export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({ onSuccess }) => {
  const location = useLocation();
  const navigate = useNavigate();

  // Lido uma vez, na primeira renderização. Fica só em memória: nunca vai para o console nem para o histórico.
  const [initialToken] = useState(() => new URLSearchParams(location.search).get('token'));
  const tokenRef = useRef<string | null>(initialToken);

  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [linkInvalid, setLinkInvalid] = useState(!initialToken);
  const [loading, setLoading] = useState(false);

  useNoReferrerPolicy();

  // Tira o token da URL antes da primeira pintura, trocando a entrada atual do histórico (replace)
  useLayoutEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has('token')) return;
    params.delete('token');
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
    // Só na montagem: depois disso a URL já está limpa
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(`A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`);
      return;
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
      setError(`A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`);
      return;
    }
    if (password !== confirmation) {
      setError('As senhas não conferem.');
      return;
    }

    const token = tokenRef.current;
    if (!token) {
      setLinkInvalid(true);
      return;
    }

    setLoading(true);
    try {
      await apiRequest('/identity/password/reset', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      tokenRef.current = null;
      onSuccess();
    } catch (err) {
      if (isInvalidLinkError(err)) {
        // Link gasto ou vencido: não adianta tentar de novo com ele
        tokenRef.current = null;
        setError((err as ApiError).message);
        setLinkInvalid(true);
      } else {
        setError(describeRequestError(err));
      }
      setLoading(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: '1100px', margin: '4rem auto' }}>
      <div className="split split--login">
        {/* Coluna da esquerda (editorial) */}
        <div>
          <span style={eyebrowStyle}>RECUPERAR ACESSO</span>

          <h1 style={headlineStyle}>
            Crie uma senha <span style={{ color: '#991b1b', fontStyle: 'italic', fontWeight: 600 }}>nova.</span>
          </h1>

          <p style={introStyle}>
            Escolha uma senha de {PASSWORD_MIN_LENGTH} a {PASSWORD_MAX_LENGTH} caracteres. Depois de salvar,
            entre de novo com a senha nova.
          </p>
        </div>

        {/* Coluna da direita (formulário) */}
        <div className="aside">
          <h2 style={formTitleStyle}>Redefinir senha</h2>

          {linkInvalid ? (
            <>
              <div role="alert" style={errorAlertStyle}>
                {error || INVALID_LINK_MESSAGE}
              </div>
              <p style={{ fontSize: '0.85rem', color: '#4b5563', lineHeight: 1.6, marginBottom: '2rem' }}>
                O link de redefinição vale uma única vez e por pouco tempo. Peça outro para continuar.
              </p>
              <Link to={ROUTES.forgotPassword} style={{ ...secondaryButtonStyle, backgroundColor: '#000000', color: '#ffffff' }}>
                Pedir um novo link →
              </Link>
              <Link to={ROUTES.login} style={{ ...secondaryButtonStyle, marginTop: '1rem' }}>
                ← Voltar ao login
              </Link>
            </>
          ) : (
            <>
              {error && (
                <div role="alert" style={errorAlertStyle}>
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
                <div>
                  <label htmlFor="reset-password" style={labelStyle}>
                    NOVA SENHA
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    required
                    autoComplete="new-password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={inputStyle}
                    placeholder={`De ${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres`}
                  />
                </div>

                <div>
                  <label htmlFor="reset-password-confirmation" style={labelStyle}>
                    CONFIRMAR NOVA SENHA
                  </label>
                  <input
                    id="reset-password-confirmation"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    style={inputStyle}
                    placeholder="Repita a nova senha"
                  />
                </div>

                <button type="submit" disabled={loading} style={primaryButtonStyle(loading)}>
                  {loading ? 'SALVANDO...' : 'SALVAR NOVA SENHA →'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
