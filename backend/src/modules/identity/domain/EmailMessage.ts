/**
 * C05 (ADR 8): e-mails que os casos de uso pedem para enviar.
 *
 * Cada template declara aqui os dados de que precisa, e o TypeScript confere que
 * quem enfileira um e-mail passa exatamente esses dados. Um template novo entra
 * neste mapa e no registro de templates (infra/email/templates), sem mudar a fila
 * nem o worker (princípio O).
 */
export interface EmailTemplateData {
  /** REQ 02: link de redefinição de senha (o link é dado sensível: some do histórico depois do envio) */
  passwordReset: {
    name: string;
    resetUrl: string;
    expiresInMinutes: number;
  };
  /** REQ 02: aviso de que a senha foi alterada (S12), sem link de redefinição */
  passwordChanged: {
    name: string;
    /** Data e hora da alteração, em ISO 8601 */
    changedAt: string;
  };
  /**
   * REQ 07 (C05, ADR 8): compra de créditos confirmada. Só a compra dispara este e-mail (EM-02);
   * a concessão manual usa o `creditsGranted`.
   */
  paymentConfirmed: {
    name: string;
    /** Número da compra (id) */
    purchaseId: string;
    packageName: string;
    amountCredits: number;
    /** Valor pago, em centavos de real */
    totalCents: number;
    newBalance: number;
    /** Como o pagamento foi confirmado. SELF_DECLARED: o próprio comprador declarou que pagou (simulação) */
    confirmationMethod: 'SELF_DECLARED';
    /** Data e hora da confirmação, em ISO 8601 */
    confirmedAt: string;
    /** Link para a tela de carteira no Portal Web (ADR 8: sem anexos nem links públicos) */
    walletUrl: string;
  };
  /** E-06 (EM-02): créditos concedidos manualmente pelo administrador (sem pagamento) */
  creditsGranted: {
    name: string;
    organizationName: string;
    amountCredits: number;
    newBalance: number;
    reason: string;
    /** Nome de quem concedeu */
    grantedBy: string;
    /** Data e hora da concessão, em ISO 8601 */
    grantedAt: string;
    walletUrl: string;
  };
  /** REQ 10 (C05, ADR 8): confirmação de gravação de conteúdo (vídeo) concluída */
  recordingConfirmed: {
    name: string;
    recordId: string;
    recordTitle: string;
    targetUrl: string;
    sha256Hash: string;
    /** Data e hora da conclusão da gravação, em ISO 8601 */
    capturedAt: string;
    /** Link autenticado para a tela de detalhes do registro no Portal Web (ADR 8) */
    recordUrl: string;
  };
}

export type EmailTemplateName = keyof EmailTemplateData;

/** Pedido de e-mail: destinatário, template e os dados daquele template. */
export type EmailMessage = {
  [K in EmailTemplateName]: { to: string; template: K; data: EmailTemplateData[K] };
}[EmailTemplateName];

/** E-mail pronto para envio, sem anexos (ADR 8). */
export interface RenderedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
