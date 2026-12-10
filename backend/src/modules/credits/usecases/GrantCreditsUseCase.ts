import { IWalletRepository } from '../domain/IWalletRepository';
import { LedgerEntry, MAX_GRANT_AMOUNT, NOTE_MAX_LENGTH, NOTE_MIN_LENGTH } from '../domain/LedgerEntry';
import { CreditValidationError } from '../domain/CreditErrors';
import { IPaymentConfirmationNotifier } from '../domain/IPaymentConfirmationNotifier';

export interface GrantCreditsDTO {
  /** Organização ativa (a carteira). O papel ADMIN já foi conferido na rota (credits:grant). */
  organizationId: string;
  authorId: string;
  amount: unknown;
  note: unknown;
}

/**
 * E-06 (Q4, D84, D89) + REQ 07 (C05, ADR 8): o administrador concede créditos à carteira da
 * organização ativa. Cada concessão é um lançamento GRANT com quem concedeu, o motivo e o
 * enfileiramento assíncrono do e-mail de confirmação de crédito/pagamento.
 */
export class GrantCreditsUseCase {
  constructor(
    private readonly walletRepository: IWalletRepository,
    private readonly paymentNotifier?: IPaymentConfirmationNotifier
  ) {}

  public async execute(dto: GrantCreditsDTO): Promise<{ entry: LedgerEntry; balance: number }> {
    const { amount, note } = dto;
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > MAX_GRANT_AMOUNT) {
      throw new CreditValidationError(`A quantidade deve ser um número inteiro de 1 a ${MAX_GRANT_AMOUNT}.`);
    }
    const reason = typeof note === 'string' ? note.trim() : '';
    if (reason.length < NOTE_MIN_LENGTH || reason.length > NOTE_MAX_LENGTH) {
      throw new CreditValidationError(`Informe o motivo da concessão (de ${NOTE_MIN_LENGTH} a ${NOTE_MAX_LENGTH} caracteres).`);
    }
    const result = await this.walletRepository.grant(dto.organizationId, amount, dto.authorId, reason);

    // REQ 07 (ADR 8): falha no enfileiramento de e-mail não desfaz o lançamento já confirmado
    if (this.paymentNotifier) {
      try {
        await this.paymentNotifier.notifyPaymentConfirmed({
          userId: dto.authorId,
          amountCredits: amount,
          newBalance: result.balance,
          paymentReference: reason,
          confirmedAt: result.entry.createdAt,
        });
      } catch (err) {
        console.error('Erro ao enfileirar e-mail de confirmação de pagamento/créditos:', err);
      }
    }

    return result;
  }
}
