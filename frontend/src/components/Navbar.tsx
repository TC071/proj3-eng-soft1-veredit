import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../routes';

export const Navbar: React.FC = () => {
  const { user, logout, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // A aba "Registros" fica ativa também nos detalhes (/registros/:id)
  const isCaptureActive = pathname === ROUTES.capture;
  const isRecordsActive = pathname === ROUTES.records || pathname.startsWith(`${ROUTES.records}/`);

  return (
    <header style={{ borderBottom: '1px solid #111827', backgroundColor: '#ffffff' }}>
      {/* Barra Superior Principal */}
      <div style={{
        maxWidth: '1200px',
        margin: '0 auto',
        padding: '1.25rem 2rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.75rem 1.5rem'
      }}>
        {/* Logotipo Veridit em Serifa */}
        <div
          onClick={() => isAuthenticated && navigate(ROUTES.capture)}
          style={{ cursor: isAuthenticated ? 'pointer' : 'default' }}
        >
          <span style={{
            fontFamily: "'Playfair Display', Georgia, serif",
            fontSize: '1.5rem',
            fontWeight: 700,
            letterSpacing: '0.12em',
            color: '#000000',
            textTransform: 'uppercase'
          }}>
            VERIDIT
          </span>
        </div>

        {/* Navegação */}
        {isAuthenticated ? (
          <nav style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem 2rem' }}>
            <span
              onClick={() => navigate(ROUTES.capture)}
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                paddingBottom: '0.25rem',
                borderBottom: isCaptureActive ? '2px solid #000000' : 'none',
                color: isCaptureActive ? '#000000' : '#6b7280'
              }}
            >
              Capturar
            </span>

            <span
              onClick={() => navigate(ROUTES.records)}
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                paddingBottom: '0.25rem',
                borderBottom: isRecordsActive ? '2px solid #000000' : 'none',
                color: isRecordsActive ? '#000000' : '#6b7280'
              }}
            >
              Registros
            </span>

            <button
              onClick={async () => {
                // Saída voluntária: revoga o token na API (E-10) e vai para /login sem lembrar a tela anterior
                await logout();
                navigate(ROUTES.login, { replace: true });
              }}
              style={{
                background: 'none',
                border: 'none',
                fontSize: '0.8rem',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#991b1b',
                cursor: 'pointer',
                marginLeft: '1rem'
              }}
            >
              Sair →
            </button>
          </nav>
        ) : (
          <div>
            {pathname !== ROUTES.register ? (
              <span style={{ fontSize: '0.875rem', color: '#4b5563' }}>
                Ainda não tem conta?{' '}
                <strong
                  onClick={() => navigate(ROUTES.register)}
                  style={{ color: '#000000', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Criar conta →
                </strong>
              </span>
            ) : (
              <span style={{ fontSize: '0.875rem', color: '#4b5563' }}>
                Já tem conta?{' '}
                <strong
                  onClick={() => navigate(ROUTES.login)}
                  style={{ color: '#000000', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Entrar →
                </strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Sub-barra de Status do Usuário (Conforme Tela 5 do Figma) */}
      {isAuthenticated && (
        <div style={{
          borderTop: '1px solid #e5e7eb',
          backgroundColor: '#f9fafb',
          fontSize: '0.75rem',
          color: '#4b5563'
        }}>
          <div style={{
            maxWidth: '1200px',
            margin: '0 auto',
            padding: '0.5rem 2rem',
            display: 'flex',
            // Sem o saldo, os dados do usuário ficam à direita, onde já estavam.
            // Com a carteira (E-06), voltar para 'space-between'.
            justifyContent: 'flex-end',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.25rem 1.5rem'
          }}>
            {/* C-11: o saldo de créditos fica oculto até existir a carteira (E-06 da sprint de
                evolução). Antes era um valor fixo ("12 créditos") que não vinha do backend. */}
            <div>
              {user?.accountType === 'lawyer' ? 'Dr(a). ' : ''}
              <strong style={{ color: '#000000' }}>{user?.name}</strong> ·{' '}
              {user?.accountType === 'lawyer' ? 'Advogado' : 'Cidadão'}
              {user?.accountType === 'lawyer' && ' · OAB Autenticada'}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
