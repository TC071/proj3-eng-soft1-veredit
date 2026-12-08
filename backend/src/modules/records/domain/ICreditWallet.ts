/** E-07 (D88): saldo insuficiente na organização para iniciar a captura. */
export class InsufficientCaptureCreditsError extends Error {
  constructor(
    public readonly required: number,
    public readonly balance: number,
    message?: string
  ) {
    super(
      message ||
        `Saldo insuficiente: a captura custa ${required} crédito${required === 1 ? '' : 's'} ` +
          `e a organização tem ${balance}. Peça créditos ao administrador da organização.`
    );
    this.name = 'InsufficientCaptureCreditsError';
  }
}

/** E-07 (D64): conflito de reserva/cobrança para o registro na carteira. */
export class RecordCreditConflictError extends Error {
  constructor(message = 'A captura deste registro já tem créditos reservados ou já foi cobrada.') {
    super(message);
    this.name = 'RecordCreditConflictError';
  }
}

/**
 * E-07 (C10, ADR 3, ADR 4): porta do módulo de registros para reserva, confirmação e estorno
 * de créditos da captura. O domínio de registros não conhece o módulo `credits` (princípio D).
 */
export interface ICreditWallet {
  /** Reserva `cost` créditos na organização dona do registro e devolve o id da reserva. */
  reserveForCapture(organizationId: string, recordId: string, cost: number, actorUserId: string): Promise<string>;
  /** Confirma a reserva quando a captura é concluída com sucesso. */
  confirmReservation(organizationId: string, reservationId: string, actorUserId: string): Promise<void>;
  /** Estorna a reserva quando a captura falha, garantindo que falhas não consumam créditos. */
  refundReservation(organizationId: string, reservationId: string, actorUserId: string): Promise<void>;
}
