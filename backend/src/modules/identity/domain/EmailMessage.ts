/**
 * Origem da evidência citada nos e-mails de registro (mesmos valores do `source` do manifesto, D102):
 * SERVER_CAPTURE (o servidor coletou), CLIENT_UPLOAD (o navegador do usuário coletou e enviou) e
 * REMOTE_BROWSER (gravação no navegador remoto do Veridit, D117).
 */
export type EvidenceEmailOrigin = 'SERVER_CAPTURE' | 'CLIENT_UPLOAD' | 'REMOTE_BROWSER';
/** Captura de tela só tem dois modos (D116): pelo servidor ou pelo navegador do usuário. */
export type ScreenCaptureEmailOrigin = 'SERVER_CAPTURE' | 'CLIENT_UPLOAD';
/** Nível de integridade do registro (D116). */
export type EmailIntegrityLevel = 'HIGH' | 'LOW';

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
  /**
   * REQ 11 (C05, ADR 8, EM-01): confirmação de captura de tela concluída, nos dois níveis de
   * integridade. O texto muda com a origem: o servidor capturou (alta) ou recebeu o quadro (baixa).
   */
  screenCaptureConfirmed: {
    name: string;
    recordId: string;
    recordTitle: string;
    /** Endereço pedido (alta) ou declarado pelo usuário (baixa) */
    targetUrl: string;
    sha256Hash: string;
    /** Data e hora da coleta, em ISO 8601 */
    capturedAt: string;
    origin: ScreenCaptureEmailOrigin;
    integrityLevel: EmailIntegrityLevel;
    /** Código HTTP da página (só quando o servidor capturou e o código foi registrado) */
    httpStatus?: number;
    /** Link autenticado para a tela de detalhes do registro no Portal Web (ADR 8) */
    recordUrl: string;
  };
  /** REQ 10 (C05, ADR 8): confirmação de gravação de conteúdo (vídeo) concluída */
  recordingConfirmed: {
    name: string;
    recordId: string;
    recordTitle: string;
    targetUrl: string;
    sha256Hash: string;
    /** Data e hora da gravação (início, nos modos que medem a duração), em ISO 8601 */
    capturedAt: string;
    /**
     * EM-03 (D122): quem gravou, para o texto não afirmar que o servidor gravou um vídeo enviado pelo
     * usuário. Opcional só por causa dos e-mails enfileirados antes da D122 (texto genérico).
     */
    origin?: EvidenceEmailOrigin;
    /** EM-03 (D122): nível de integridade do registro (D116). Opcional pelo mesmo motivo. */
    integrityLevel?: EmailIntegrityLevel;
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
