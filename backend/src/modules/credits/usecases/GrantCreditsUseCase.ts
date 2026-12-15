import { IWalletRepository } from '../domain/IWalletRepository';
import { LedgerEntry, MAX_GRANT_AMOUNT, NOTE_MAX_LENGTH, NOTE_MIN_LENGTH } from '../domain/LedgerEntry';
import { CreditValidationError } from '../domain/CreditErrors';
import { ICreditGrantNotifier } from '../domain/ICreditGrantNotifier';

export interface GrantCreditsDTO {
  /** Organização ativa (a carteira). O papel ADMIN já foi conferido na rota (credits:grant). */
  organizationId: string;
  authorId: string;
  amount: unknown;
  note: unknown;
}

/**
 * E-06 (Q4, D84, D89) + EM-02 (C05, ADR 8): o administrador concede créditos à carteira da
 * organização ativa. Cada concessão é um lançamento GRANT com quem concedeu e o motivo, e enfileira
 * o e-mail "Créditos concedidos" (não o de pagamento, que é só da compra).
 * Em produção a rota fica desligada (P3, CREDITS_MANUAL_GRANT_ENABLED): este caso de uso não muda.
 */
export class GrantCreditsUseCase {
  constructor(
    private readonly walletRepository: IWalletRepository,
    private readonly grantNotifier?: ICreditGrantNotifier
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

    // ADR 8: falha no enfileiramento do e-mail não desfaz o lançamento já gravado
    if (this.grantNotifier) {
      try {
        await this.grantNotifier.notifyCreditsGranted({
          userId: dto.authorId,
          organizationId: dto.organizationId,
          amountCredits: amount,
          newBalance: result.balance,
          reason,
          grantedAt: result.entry.createdAt,
        });
      } catch (err: any) {
        console.error(`Erro ao enfileirar o e-mail da concessão ${result.entry.id}:`, err?.message ?? err);
      }
    }

    return result;
  }
}
