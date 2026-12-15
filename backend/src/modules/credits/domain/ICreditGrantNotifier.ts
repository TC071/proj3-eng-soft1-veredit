export interface CreditGrantNotification {
  /** Quem concedeu (e recebe o aviso, E1 do plano de e-mails). */
  userId: string;
  organizationId: string;
  amountCredits: number;
  newBalance: number;
  reason: string;
  grantedAt: Date;
}

/**
 * EM-02 (C05, ADR 8): aviso de concessão manual de créditos.
 * Separado do aviso de pagamento (princípio I): a concessão não tem pagamento, e o e-mail
 * "Pagamento confirmado" fica só para a compra (P6). O módulo de créditos não conhece a fila
 * de e-mails; o adaptador na infra faz a ponte com o módulo de identidade (princípio D).
 */
export interface ICreditGrantNotifier {
  notifyCreditsGranted(data: CreditGrantNotification): Promise<void>;
}
