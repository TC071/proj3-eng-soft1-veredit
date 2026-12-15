import React from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { OrganizationPage } from './pages/OrganizationPage';
import { WalletPage } from './pages/WalletPage';
import { RemoteBrowserSpikePage } from './pages/RemoteBrowserSpikePage';
import { BuyCreditsPage } from './pages/BuyCreditsPage';
import { PurchasePage } from './pages/PurchasePage';
import { ROUTES, type LoginLocationState } from './routes';

/**
 * Rota protegida: sem sessão válida, manda para /login guardando de onde a pessoa veio,
 * para voltar à mesma tela depois do login (inclusive quando a sessão expira).
 */
const RequireAuth: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />;
  }
  return children;
};

/**
 * Login, cadastro e recuperação de senha: quem já está logado vai direto para a captura.
 * Na redefinição, o redirecionamento usa replace e também tira o token da barra de endereço (S9).
 */
const PublicOnly: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Navigate to={ROUTES.capture} replace /> : children;
};

/** Telas autenticadas: painel lateral de navegação à esquerda do conteúdo (D106). */
const AuthenticatedLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'flex', alignItems: 'stretch' }}>
    <Sidebar />
    <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
  </div>
);

const AppContent: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Depois do login, volta para a tela que a pessoa tentou abrir (ou vai para a captura)
  const redirectAfterLogin = () => {
    const from = (location.state as LoginLocationState | null)?.from;
    navigate(from && from !== ROUTES.login ? from : ROUTES.capture, { replace: true });
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: '#ffffff' }}>
      <Navbar />

      <main style={{ flex: 1, paddingBottom: '3rem' }}>
        <Routes>
          <Route
            path={ROUTES.login}
            element={
              <PublicOnly>
                <LoginPage
                  onSuccess={redirectAfterLogin}
                  onNavigateToRegister={() => navigate(ROUTES.register)}
                />
              </PublicOnly>
            }
          />
          <Route
            path={ROUTES.register}
            element={
              <PublicOnly>
                <RegisterPage
                  onSuccess={() => navigate(ROUTES.login)}
                  onNavigateToLogin={() => navigate(ROUTES.login)}
                />
              </PublicOnly>
            }
          />
          <Route
            path={ROUTES.forgotPassword}
            element={<PublicOnly><ForgotPasswordPage /></PublicOnly>}
          />
          <Route
            path={ROUTES.resetPassword}
            element={
              <PublicOnly>
                <ResetPasswordPage
                  onSuccess={() => {
                    const state: LoginLocationState = { passwordChanged: true };
                    navigate(ROUTES.login, { replace: true, state });
                  }}
                />
              </PublicOnly>
            }
          />
          {/* key força uma instância nova por tela, recarregando os dados ao navegar */}
          <Route
            path={ROUTES.capture}
            element={<RequireAuth><AuthenticatedLayout><DashboardPage key="capture" view="capture" /></AuthenticatedLayout></RequireAuth>}
          />
          <Route
            path={ROUTES.records}
            element={<RequireAuth><AuthenticatedLayout><DashboardPage key="records" view="records" /></AuthenticatedLayout></RequireAuth>}
          />
          <Route
            path={`${ROUTES.records}/:recordId`}
            element={<RequireAuth><AuthenticatedLayout><DashboardPage key={location.pathname} view="details" /></AuthenticatedLayout></RequireAuth>}
          />
          {/* E-09: organização ativa, com os membros (F3), e carteira de créditos (F6) */}
          <Route
            path={ROUTES.organization}
            element={<RequireAuth><AuthenticatedLayout><OrganizationPage /></AuthenticatedLayout></RequireAuth>}
          />
          {/* D108: a tela "Membros" virou "Organização"; o endereço antigo continua funcionando */}
          <Route path="/membros" element={<Navigate to={ROUTES.organization} replace />} />
          <Route
            path={ROUTES.wallet}
            element={<RequireAuth><AuthenticatedLayout><WalletPage /></AuthenticatedLayout></RequireAuth>}
          />
          {/* Spike D01: navegador remoto, só para usuário logado e sem painel lateral */}
          <Route
            path={ROUTES.remoteBrowserSpike}
            element={<RequireAuth><RemoteBrowserSpikePage /></RequireAuth>}
          />
          {/* R4 (REQ 05 e 06): compra de créditos (Tela 9) e pagamento PIX (Telas 10 e 11) */}
          <Route
            path={ROUTES.buyCredits}
            element={<RequireAuth><AuthenticatedLayout><BuyCreditsPage /></AuthenticatedLayout></RequireAuth>}
          />
          <Route
            path="/creditos/compras/:purchaseId"
            element={<RequireAuth><AuthenticatedLayout><PurchasePage key={location.pathname} /></AuthenticatedLayout></RequireAuth>}
          />
          <Route
            path="*"
            element={<Navigate to={isAuthenticated ? ROUTES.capture : ROUTES.login} replace />}
          />
        </Routes>
      </main>

      <footer style={{
        textAlign: 'center',
        padding: '2rem',
        borderTop: '1px solid #e5e7eb',
        color: '#6b7280',
        fontSize: '0.75rem',
        backgroundColor: '#ffffff'
      }}>
        © Veridit — Sistema de Registro de Provas Digitais na Web · Engenharia de Software I (2026.2) · UFBA
      </footer>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
};
