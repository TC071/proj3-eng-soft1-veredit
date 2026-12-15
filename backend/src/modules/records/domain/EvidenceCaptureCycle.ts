import { CaptureFailedError } from './CaptureFailedError';
import { CaptureInfo, readCaptureInfo, readCaptureSource, writeCaptureInfo } from './CaptureInfo';
import { EvidenceRecord } from './EvidenceRecord';
import { ICreditWallet, InsufficientCaptureCreditsError, RecordCreditConflictError } from './ICreditWallet';
import { IRecordingNotifier } from './IRecordingNotifier';
import { IRecordRepository } from './IRecordRepository';
import { IScreenCaptureNotifier } from './IScreenCaptureNotifier';
import { NotRecordOwnerError, RecordOwnerAction } from './NotRecordOwnerError';
import { RecordActor } from './RecordActor';
import { RecordAlreadyCompletedError, RecordBusyError } from './RecordBusyError';
import { RecordNotFoundError } from './RecordNotFoundError';

/**
 * Uma captura em andamento há mais que isto foi abandonada (o processo caiu no meio dela)
 * e pode ser retomada (D65). Bem acima do tempo máximo de uma captura ou gravação.
 */
export const ABANDONED_CAPTURE_MS = 10 * 60 * 1000;
export const DEFAULT_CAPTURE_COST = 1;

/** Registro travado para a captura, com a reserva de crédito aberta na carteira da organização. */
export interface CaptureClaim {
  record: EvidenceRecord;
  reservationId: string;
  actorUserId: string;
}

export interface BeginCaptureOptions {
  /**
   * C-03: mensagem para o usuário quando a carteira falha por motivo interno (o detalhe vai só para
   * o log). Sem ela, a mensagem é "Falha na captura: <motivo>" (comportamento da captura de tela).
   */
  internalFailureMessage?: string;
}

/**
 * D119 (fecha o achado 7 da D98): o ciclo de cobrança comum a toda forma de coletar uma evidência
 * (captura pelo servidor, envio de vídeo, envio de quadro da tela, gravação remota):
 * conferir o dono → travar o registro (D65) → reservar o crédito (E-07) → concluir ou estornar
 * (falha não consome crédito, ADR 3/D64) → e-mail de conclusão (REQ 10 para vídeo, REQ 11 para
 * captura de tela, D121).
 *
 * Princípios SOLID:
 * - S: só o ciclo de trava e cobrança; hash, storage e manifesto ficam em cada caso de uso.
 * - O: um modo de coleta novo usa o ciclo sem copiá-lo, e sem mudar os casos de uso que já existem.
 * - D: depende só de interfaces do domínio (repositório, carteira, notificadores).
 * - I (D121): um notificador por tipo de evidência (IRecordingNotifier, IScreenCaptureNotifier).
 */
export class EvidenceCaptureCycle {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly creditWallet: ICreditWallet,
    private readonly captureCost: number = DEFAULT_CAPTURE_COST,
    private readonly recordingNotifier?: IRecordingNotifier,
    private readonly screenCaptureNotifier?: IScreenCaptureNotifier
  ) {}

  /**
   * Registro que o usuário vê na organização ativa (E-05, D80) e que ele mesmo criou (D82).
   * `action` completa a mensagem de recusa ("capturar", "enviar vídeo"...).
   */
  async loadOwnRecord(recordId: string, actor: RecordActor, action: RecordOwnerAction): Promise<EvidenceRecord> {
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    if (!accessible) throw new RecordNotFoundError();
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError(action);
    return accessible.record;
  }

  /**
   * Trava o registro (UPDATE atômico, D65) e reserva o crédito. Se outro pedido pegou o registro, ou
   * se ele já foi concluído, nada é reservado. Sem saldo (ou conflito de reserva), o registro volta a
   * FAILED com o motivo, para uma nova tentativa depois.
   */
  async begin(found: EvidenceRecord, actorUserId: string, options: BeginCaptureOptions = {}): Promise<CaptureClaim> {
    const now = new Date();
    const record = await this.recordRepository.claimForCapture(
      found.id,
      now,
      new Date(now.getTime() - ABANDONED_CAPTURE_MS)
    );
    if (!record) {
      const current = await this.recordRepository.findById(found.id);
      if (current?.status === 'COMPLETED') throw new RecordAlreadyCompletedError();
      throw new RecordBusyError();
    }

    try {
      const reservationId = await this.creditWallet.reserveForCapture(
        record.organizationId,
        record.id,
        this.captureCost,
        actorUserId
      );
      return { record, reservationId, actorUserId };
    } catch (err: any) {
      // Sem saldo ou conflito de reserva: erro de domínio, com mensagem pensada para o usuário
      if (err instanceof InsufficientCaptureCreditsError || err instanceof RecordCreditConflictError) {
        await this.markFailed(record, { failureReason: err.message });
        throw err;
      }
      if (options.internalFailureMessage) {
        // C-03: falha interna da carteira; o detalhe fica só no log
        console.error(`Erro ao reservar crédito para o registro ${record.id}:`, err);
        await this.markFailed(record, { failureReason: options.internalFailureMessage });
        throw new CaptureFailedError(options.internalFailureMessage);
      }
      const reason: string = err?.message || 'Não foi possível reservar créditos para a captura.';
      await this.markFailed(record, { failureReason: reason });
      throw new CaptureFailedError(`Falha na captura: ${reason}`);
    }
  }

  /**
   * Falha depois da reserva: primeiro o estorno (se a falha foi o próprio banco, marcar FAILED também
   * falha, e o crédito não pode ficar preso); depois o registro vai a FAILED com o motivo. Se nem isso
   * der certo, ele fica CAPTURING e é liberado como captura abandonada (ABANDONED_CAPTURE_MS).
   */
  async abort(claim: CaptureClaim, info: CaptureInfo): Promise<void> {
    await this.safeRefund(claim);
    try {
      await this.markFailed(claim.record, info);
    } catch (err) {
      console.error(`Erro ao marcar o registro ${claim.record.id} como FAILED:`, err);
    }
  }

  /**
   * Prova persistida (o caso de uso já gravou o registro COMPLETED): confirma a reserva (consumo
   * definitivo) e enfileira um e-mail: gravação concluída (REQ 10) para vídeo, captura de tela
   * concluída (REQ 11, D121) para captura de tela, nos dois níveis. Nenhum dos dois desfaz a prova
   * se falhar: o erro vai para o log.
   */
  async settle(claim: CaptureClaim): Promise<void> {
    try {
      await this.creditWallet.confirmReservation(claim.record.organizationId, claim.reservationId, claim.actorUserId);
    } catch (err) {
      console.error(`Erro ao confirmar a reserva de créditos do registro ${claim.record.id}:`, err);
    }
    if (claim.record.captureType === 'VIDEO') await this.safeNotifyRecording(claim.record);
    else if (claim.record.captureType === 'SCREENSHOT') await this.safeNotifyScreenCapture(claim.record);
  }

  private async markFailed(record: EvidenceRecord, info: CaptureInfo): Promise<void> {
    writeCaptureInfo(record, info);
    record.markAsFailed();
    await this.recordRepository.update(record);
  }

  private async safeRefund(claim: CaptureClaim): Promise<void> {
    try {
      await this.creditWallet.refundReservation(claim.record.organizationId, claim.reservationId, claim.actorUserId);
    } catch (err) {
      console.error(`Erro ao estornar a reserva de créditos do registro ${claim.record.id}:`, err);
    }
  }

  private async safeNotifyRecording(record: EvidenceRecord): Promise<void> {
    if (!this.recordingNotifier || !record.sha256Hash || !record.capturedAt) return;
    try {
      await this.recordingNotifier.notifyRecordingCompleted({
        userId: record.userId,
        recordId: record.id,
        recordTitle: record.title || `Registro ${record.id.substring(0, 8)}`,
        targetUrl: record.targetUrl,
        sha256Hash: record.sha256Hash,
        capturedAt: record.capturedAt,
        // EM-03 (D122): o texto do e-mail depende de quem gravou
        origin: readCaptureSource(record),
        integrityLevel: record.integrityLevel,
      });
    } catch (err) {
      console.error('Erro ao enfileirar e-mail de confirmação de gravação (REQ 10):', err);
    }
  }

  /**
   * REQ 11 (D121): o texto do e-mail depende da origem (o servidor capturou ou recebeu o quadro do
   * navegador). No log vão só o id do registro e o tipo do erro, sem e-mail nem nome do usuário.
   */
  private async safeNotifyScreenCapture(record: EvidenceRecord): Promise<void> {
    if (!this.screenCaptureNotifier || !record.sha256Hash || !record.capturedAt) return;
    const origin = readCaptureSource(record) === 'CLIENT_UPLOAD' ? 'CLIENT_UPLOAD' : 'SERVER_CAPTURE';
    const httpStatus = origin === 'SERVER_CAPTURE' ? readCaptureInfo(record)?.httpStatus : undefined;
    try {
      await this.screenCaptureNotifier.notifyScreenCaptureCompleted({
        userId: record.userId,
        recordId: record.id,
        recordTitle: record.title || `Registro ${record.id.substring(0, 8)}`,
        targetUrl: record.targetUrl,
        sha256Hash: record.sha256Hash,
        capturedAt: record.capturedAt,
        origin,
        integrityLevel: record.integrityLevel,
        ...(typeof httpStatus === 'number' ? { httpStatus } : {}),
      });
    } catch (err: any) {
      console.error(
        `Erro ao enfileirar e-mail de confirmação de captura de tela (REQ 11) do registro ${record.id}: ${err?.name ?? 'Error'}${err?.code ? ` (${err.code})` : ''}`
      );
    }
  }
}

/** Fatias de 64 KiB para o SHA-256 incremental de arquivos grandes (ADR 7). */
export function* splitIntoChunks(buffer: Buffer, chunkSize = 64 * 1024): Generator<Buffer> {
  if (buffer.length === 0) {
    yield buffer;
    return;
  }
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    yield buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
  }
}
