/** E-06 (D88): saldo insuficiente. A captura (E-07) não começa. */
export class InsufficientCreditsError extends Error {
  constructor(
    public readonly required: number,
    public readonly balance: number
  ) {
    super(
      `Saldo insuficiente: a captura custa ${required} crédito${required === 1 ? '' : 's'} ` +
        `e a organização tem ${balance}. Peça créditos ao administrador da organização.`
    );
    this.name = 'InsufficientCreditsError';
  }
}

/** A reserva não existe nesta carteira, ou já foi confirmada ou estornada. */
export class ReservationNotOpenError extends Error {
  constructor() {
    super('A reserva de créditos não existe ou já foi concluída.');
    this.name = 'ReservationNotOpenError';
  }
}

/** Já há uma reserva aberta para o registro, ou a captura dele já foi cobrada (D64). */
export class CaptureAlreadyReservedError extends Error {
  constructor() {
    super('A captura deste registro já tem créditos reservados ou já foi cobrada.');
    this.name = 'CaptureAlreadyReservedError';
  }
}

/** Dados inválidos numa concessão (valor fora dos limites, motivo vazio). */
export class CreditValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreditValidationError';
  }
}
