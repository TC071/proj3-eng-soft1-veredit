/**
 * REQ 05 (Apêndice A, D2, P1): pacote de créditos à venda. Os pacotes ficam no banco
 * (creditos.credit_packages, migração de dados): pacote novo é uma linha nova, sem mudar código (O).
 * Valores em centavos de real (inteiros), nunca em ponto flutuante.
 */
export interface CreditPackage {
  id: string;
  /** Código estável do pacote (BASIC, MEDIUM, PREMIUM, ...). */
  code: string;
  name: string;
  credits: number;
  pricePerCreditCents: number;
  /** credits × pricePerCreditCents */
  totalCents: number;
  /** Descrição dos benefícios (Apêndice A). */
  benefits: string;
  active: boolean;
}

/** Catálogo de pacotes (S): só leitura. */
export interface ICreditPackageCatalog {
  /** Pacotes ativos, na ordem de exibição. */
  listActive(): Promise<CreditPackage[]>;
  /** Pacote ativo pelo id; desativado ou inexistente: null. */
  findActiveById(packageId: string): Promise<CreditPackage | null>;
}
