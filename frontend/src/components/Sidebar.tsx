import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../routes';
import { showOrganizationItem } from '../services/organizationNav';

/** Abaixo de 768px a sidebar some e a navegação fica só na Navbar superior (D106). */
function useIsNarrow() {
  const [narrow, setNarrow] = React.useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  );
  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const handler = (e: MediaQueryListEvent) => setNarrow(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return narrow;
}

/** Item da sidebar: caixa alta como na Navbar, ativo marcado por faixa preta à esquerda. */
const SidebarItem: React.FC<{ label: string; active: boolean; onClick: () => void }> = ({ label, active, onClick }) => {
  const [hover, setHover] = React.useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        background: hover ? '#f9fafb' : 'none',
        border: 'none',
        borderLeft: active ? '3px solid #000000' : '3px solid transparent',
        padding: '0.75rem 1.5rem',
        fontSize: '0.8rem',
        fontWeight: 600,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: active ? '#000000' : '#6b7280',
        cursor: 'pointer'
      }}
    >
      {label}
    </button>
  );
};

export const Sidebar: React.FC = () => {
  const { isAuthenticated, activeOrganization, canDo } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isNarrow = useIsNarrow();

  if (!isAuthenticated || isNarrow) return null;

  // Mesmas regras de visibilidade da Navbar; "Registros" fica ativo também nos detalhes
  const canCapture = canDo('records:capture');
  const canPurchase = canDo('credits:purchase');
  const isBuyActive = pathname === ROUTES.buyCredits || pathname.startsWith('/creditos/compras/');
  const showOrganization = showOrganizationItem(activeOrganization);
  const isRecordsActive = pathname === ROUTES.records || pathname.startsWith(`${ROUTES.records}/`);

  return (
    <aside
      style={{
        position: 'sticky',
        top: 0,
        alignSelf: 'flex-start',
        height: '100vh',
        width: 220,
        flexShrink: 0,
        backgroundColor: '#ffffff',
        borderRight: '1px solid #e5e7eb',
        padding: '1.5rem 0',
        boxSizing: 'border-box',
      }}
    >
      <nav style={{ display: 'flex', flexDirection: 'column' }}>
        {canCapture && (
          <SidebarItem label="Capturar" active={pathname === ROUTES.capture} onClick={() => navigate(ROUTES.capture)} />
        )}
        <SidebarItem label="Registros" active={isRecordsActive} onClick={() => navigate(ROUTES.records)} />
        {showOrganization && (
          <SidebarItem label="Organização" active={pathname === ROUTES.organization} onClick={() => navigate(ROUTES.organization)} />
        )}
        <SidebarItem label="Carteira" active={pathname === ROUTES.wallet} onClick={() => navigate(ROUTES.wallet)} />
        {/* R4 (P2): só quem pode comprar créditos para a organização ativa */}
        {canPurchase && (
          <SidebarItem label="Comprar créditos" active={isBuyActive} onClick={() => navigate(ROUTES.buyCredits)} />
        )}
      </nav>
    </aside>
  );
};
