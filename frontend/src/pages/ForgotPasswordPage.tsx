import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, describeRequestError } from '../services/api';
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
  successAlertStyle,
} from '../components/authFormStyles';

/** Usada só se o 202 vier sem "message"; é o mesmo texto do contrato (seção 3 do planejamento). */
const DEFAULT_SENT_MESSAGE = 'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.';

/**
 * REQ 02 (C04): pedido do link de redefinição de senha.
 * A resposta do backend é a mesma para e-mail cadastrado ou não (S1), e a tela só repete
 * a mensagem recebida: não há nada aqui que diferencie os dois casos.
 */
export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sentMessage, setSentMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const data = await apiRequest('/identity/password/forgot', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setSentMessage(typeof data.message === 'string' && data.message ? data.message : DEFAULT_SENT_MESSAGE);
    } catch (err) {
      setError(describeRequestError(err));
    } finally {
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
            Esqueceu a <span style={{ color: '#991b1b', fontStyle: 'italic', fontWeight: 600 }}>senha?</span>
          </h1>

          <p style={introStyle}>
            Informe o e-mail da sua conta. Enviaremos um link para você criar uma senha nova.
            O link vale uma única vez e por pouco tempo.
          </p>
        </div>

        {/* Coluna da direita (formulário) */}
        <div className="aside">
          <h2 style={formTitleStyle}>Recuperar senha</h2>

          {sentMessage ? (
            <>
              <div role="status" style={successAlertStyle}>
                {sentMessage}
              </div>
              <p style={{ fontSize: '0.85rem', color: '#4b5563', lineHeight: 1.6, marginBottom: '2rem' }}>
                Confira também a caixa de spam. Se nada chegar em alguns minutos, peça de novo.
              </p>
              <Link to={ROUTES.login} style={secondaryButtonStyle}>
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

              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
                <div>
                  <label htmlFor="forgot-email" style={labelStyle}>
                    E-MAIL
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    autoComplete="email"
                    autoFocus
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={inputStyle}
                    placeholder="seu.email@exemplo.com.br"
                  />
                </div>

                <button type="submit" disabled={loading} style={primaryButtonStyle(loading)}>
                  {loading ? 'ENVIANDO...' : 'ENVIAR LINK →'}
                </button>
              </form>

              <Link to={ROUTES.login} style={{ ...secondaryButtonStyle, marginTop: '1rem' }}>
                ← Voltar ao login
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
