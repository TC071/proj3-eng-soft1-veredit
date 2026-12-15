/** Endereços das telas do Portal Web (C01). Centralizados para não espalhar strings. */
export const ROUTES = {
  login: '/login',
  register: '/cadastro',
  forgotPassword: '/recuperar-senha',
  resetPassword: '/redefinir-senha',
  capture: '/capturar',
  records: '/registros',
  recordDetails: (recordId: string) => `/registros/${recordId}`,
  organization: '/organizacao',
  wallet: '/carteira',
  /** Spike D01: fora da Navbar e da sidebar, acesso só digitando o endereço */
  remoteBrowserSpike: '/spike/navegador-remoto',
  /** R4 (Tela 9): pacotes e faturamento */
  buyCredits: '/creditos/comprar',
  /** R4 (Telas 10 e 11): pagamento PIX e confirmação */
  purchase: (purchaseId: string) => `/creditos/compras/${purchaseId}`,
} as const;

/**
 * State que o React Router leva para a tela de login.
 * from: tela protegida que a pessoa tentou abrir. passwordChanged: veio da redefinição de senha (REQ 02).
 */
export interface LoginLocationState {
  from?: string;
  passwordChanged?: boolean;
}
