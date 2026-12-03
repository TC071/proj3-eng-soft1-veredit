/** Endereços das telas do Portal Web (C01). Centralizados para não espalhar strings. */
export const ROUTES = {
  login: '/login',
  register: '/cadastro',
  capture: '/capturar',
  records: '/registros',
  recordDetails: (recordId: string) => `/registros/${recordId}`,
} as const;
