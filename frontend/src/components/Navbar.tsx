import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../routes';
import { showOrganizationItem } from '../services/organizationNav';
import { OrganizationSwitcher } from './OrganizationSwitcher';

/** Link de navegação no estilo das abas da barra (caixa alta, sublinhado quando ativo). */
const NavItem: React.FC<{ label: string; active: boolean; onClick: () => void }> = ({ label, active, onClick }) => (
  <span
    onClick={onClick}
    style={{
      fontSize: '0.8rem',
      fontWeight: 600,
      letterSpacing: '0.08em',
      textTransform: 'uppercase',
      cursor: 'pointer',
      paddingBottom: '0.25rem',
      borderBottom: active ? '2px solid #000000' : 'none',
      color: active ? '#000000' : '#6b7280'
    }}
  >
    {label}
  </span>
);

const formatCredits = (balance: number) =>
  `${balance.toLocaleString('pt-BR')} ${balance === 1 ? 'crédito' : 'créditos'}`;

export const Navbar: React.FC = () => {
  const {
    user,
    logout,
    isAuthenticated,
    activeOrganization,
    canDo,
    balance,
    organizationNotice,
    clearOrganizationNotice,
  } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // A aba "Registros" fica ativa também nos detalhes (/registros/:id)
  const isCaptureActive = pathname === ROUTES.capture;
  const isRecordsActive = pathname === ROUTES.records || pathname.startsWith(`${ROUTES.records}/`);

  // F4: o perfil de consulta não captura. "Organização" aparece em qualquer organização (D109): na
  // pessoal a tela só explica que ela não tem membros (D68); nas outras, todo membro vê a lista (D70)
  // e pode sair (D69); só o administrador edita
  const canCapture = canDo('records:capture');
  const canPurchase = canDo('credits:purchase');
  const showOrganization = showOrganizationItem(activeOrganization);
  const home = canCapture ? ROUTES.capture : ROUTES.records;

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
          onClick={() => isAuthenticated && navigate(home)}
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
          <nav style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem 1.5rem' }}>
            {canCapture && (
              <NavItem label="Capturar" active={isCaptureActive} onClick={() => navigate(ROUTES.capture)} />
            )}
            <NavItem label="Registros" active={isRecordsActive} onClick={() => navigate(ROUTES.records)} />
            {showOrganization && (
              <NavItem label="Organização" active={pathname === ROUTES.organization} onClick={() => navigate(ROUTES.organization)} />
            )}
            <NavItem label="Carteira" active={pathname === ROUTES.wallet} onClick={() => navigate(ROUTES.wallet)} />
            {canPurchase && (
              <NavItem
                label="Comprar créditos"
                active={pathname === ROUTES.buyCredits || pathname.startsWith('/creditos/compras/')}
                onClick={() => navigate(ROUTES.buyCredits)}
              />
            )}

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

      {/* Sub-barra de Status do Usuário (Conforme Tela 5 do Figma): organização ativa, saldo e usuário */}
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
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem 1.5rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem 1.5rem', minWidth: 0 }}>
              <OrganizationSwitcher />
              {/* F5 (D85): saldo real da carteira da organização ativa, para todos os papéis */}
              <span
                onClick={() => navigate(ROUTES.wallet)}
                title="Ver a carteira de créditos"
                style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}
              >
                Saldo:{' '}
                <strong style={{ color: '#000000' }}>{balance === null ? '—' : formatCredits(balance)}</strong>
              </span>
            </div>
            <div>
              {user?.accountType === 'lawyer' ? 'Dr(a). ' : ''}
              <strong style={{ color: '#000000' }}>{user?.name}</strong> ·{' '}
              {user?.accountType === 'lawyer' ? 'Advogado' : 'Cidadão'}
              {user?.accountType === 'lawyer' && ' · OAB Autenticada'}
            </div>
          </div>
        </div>
      )}

      {/* D72: a pessoa saiu da organização ativa e voltou para a pessoal */}
      {isAuthenticated && organizationNotice && (
        <div style={{ backgroundColor: '#fef3c7', borderTop: '1px solid #e5e7eb', color: '#92400e', fontSize: '0.8rem' }}>
          <div style={{
            maxWidth: '1200px',
            margin: '0 auto',
            padding: '0.6rem 2rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem 1rem'
          }}>
            <span style={{ overflowWrap: 'anywhere' }}>{organizationNotice}</span>
            <button
              onClick={clearOrganizationNotice}
              style={{ background: 'none', border: 'none', color: '#92400e', fontSize: '0.75rem', fontWeight: 700, textDecoration: 'underline' }}
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
