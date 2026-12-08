import { IWalletRepository } from '../../credits/domain/IWalletRepository';
import {
  CaptureAlreadyReservedError,
  InsufficientCreditsError,
} from '../../credits/domain/CreditErrors';
import {
  ICreditWallet,
  InsufficientCaptureCreditsError,
  RecordCreditConflictError,
} from '../domain/ICreditWallet';

/**
 * E-07 (ADR 4, princípio D): adaptador que liga o módulo de registros ao módulo de créditos.
 * Se os serviços forem separados em processos distintos (R8), apenas este adaptador muda.
 */
export class CreditsWalletAdapter implements ICreditWallet {
  constructor(private readonly walletRepository: IWalletRepository) {}

  public async reserveForCapture(
    organizationId: string,
    recordId: string,
    cost: number,
    actorUserId: string
  ): Promise<string> {
    // Se uma captura anterior foi interrompida por queda do processo e retomada após o tempo
    // limite (ABANDONED_CAPTURE_MS), reaproveita a reserva ainda aberta dessa organização
    // antes de tentar uma nova reserva (mesmo que o saldo atual da carteira esteja em 0).
    const existingOpen = await this.walletRepository.findOpenReservationId(organizationId, recordId);
    if (existingOpen) return existingOpen;

    try {
      const entry = await this.walletRepository.reserve(organizationId, recordId, cost, actorUserId);
      return entry.id;
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        throw new InsufficientCaptureCreditsError(err.required, err.balance, err.message);
      }
      if (err instanceof CaptureAlreadyReservedError) {
        const openReservationId = await this.walletRepository.findOpenReservationId(organizationId, recordId);
        if (openReservationId) return openReservationId;
        throw new RecordCreditConflictError(err.message);
      }
      throw err;
    }
  }

  public async confirmReservation(organizationId: string, reservationId: string, actorUserId: string): Promise<void> {
    await this.walletRepository.confirm(organizationId, reservationId, actorUserId);
  }

  public async refundReservation(organizationId: string, reservationId: string, actorUserId: string): Promise<void> {
    await this.walletRepository.refund(organizationId, reservationId, actorUserId);
  }
}
