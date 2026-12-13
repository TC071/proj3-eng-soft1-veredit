import { IRecordRepository } from '../domain/IRecordRepository';
import { CaptureResult } from '../domain/ICaptureStrategy';
import { ICaptureStrategyRegistry } from '../domain/ICaptureStrategyRegistry';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { IStorageProvider } from '../domain/IStorageProvider';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';
import { CaptureFailedError } from '../domain/CaptureFailedError';
import { CaptureInfo, describeHttpFailure, writeCaptureInfo } from '../domain/CaptureInfo';
import {
  EvidenceManifest,
  evidenceDownloadName,
  serializeManifest,
  writeManifestInfo,
} from '../domain/EvidenceManifest';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { RecordActor } from '../domain/RecordActor';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { RecordAlreadyCompletedError, RecordBusyError } from '../domain/RecordBusyError';
import {
  ICreditWallet,
  InsufficientCaptureCreditsError,
  RecordCreditConflictError,
} from '../domain/ICreditWallet';
import { IRecordingNotifier } from '../domain/IRecordingNotifier';

/**
 * Uma captura em andamento há mais que isto foi abandonada (o processo caiu no meio dela)
 * e pode ser retomada. Bem acima do tempo máximo de uma captura.
 */
const ABANDONED_CAPTURE_MS = 10 * 60 * 1000;
const DEFAULT_CAPTURE_COST = 1;

export interface CaptureEvidenceDTO extends RecordActor {
  recordId: string;
}

/**
 * REQ 11 + E-07: Concluir captura de tela, assegurar integridade e cobrar créditos na carteira
 * Princípios SOLID:
 * - S (Single Responsibility): Orquestra o ciclo de captura, hash, armazenamento probatório e liquidação de créditos.
 * - O (Open/Closed): Funciona com qualquer implementação de ICaptureStrategy sem alterações.
 * - L (Liskov Substitution): Permite substituição de IStorageProvider sem impacto.
 * - D (Dependency Inversion): Todas as dependências externas são interfaces injetadas no construtor (inclusive ICreditWallet).
 */
export class CaptureEvidenceUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly captureStrategies: ICaptureStrategyRegistry,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly storageProvider: IStorageProvider,
    private readonly targetUrlPolicy: ITargetUrlPolicy,
    private readonly creditWallet: ICreditWallet,
    private readonly captureCost: number = DEFAULT_CAPTURE_COST,
    private readonly recordingNotifier?: IRecordingNotifier
  ) {}

  public async execute(dto: CaptureEvidenceDTO): Promise<EvidenceRecord> {
    // ADR 3 (Segurança) + ADR 5 + E-05 (D80): só um registro que o usuário vê na organização ativa
    const accessible = await this.recordRepository.findAccessible(dto.recordId, dto);
    if (!accessible) throw new RecordNotFoundError();
    // D82: quem recebeu o registro compartilhado não captura
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError('capturar');
    const found = accessible.record;
    if (found.status === 'COMPLETED') throw new RecordAlreadyCompletedError();
    // D98: tipo que o servidor não captura sozinho (VIDEO) falha aqui, antes de travar o registro
    // ou reservar crédito, com UnsupportedCaptureTypeError (400). O envio de vídeo vai por /upload.
    this.captureStrategies.get(found.captureType);

    // D65: passa para CAPTURING (e registra started_at) num UPDATE atômico. Se outro pedido
    // pegou o registro antes, ou se ele foi concluído nesse meio-tempo, esta captura não roda.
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

    // E-07 (C10, ADR 3): reserva os créditos na carteira da organização dona do registro antes de abrir o navegador.
    let reservationId: string;
    try {
      reservationId = await this.creditWallet.reserveForCapture(
        record.organizationId,
        record.id,
        this.captureCost,
        dto.userId
      );
    } catch (err: any) {
      const reason: string = err?.message || 'Não foi possível reservar créditos para a captura.';
      await this.fail(record, { failureReason: reason });
      if (err instanceof InsufficientCaptureCreditsError || err instanceof RecordCreditConflictError) {
        throw err;
      }
      throw new CaptureFailedError(`Falha na captura: ${reason}`);
    }

    try {
      // 0. C11 (ADR 3): confere de novo o destino (registros antigos, DNS que mudou desde a criação)
      await this.targetUrlPolicy.assertAllowed(record.targetUrl);

      // 1. Executa a captura através da estratégia selecionada para o captureType (C-10, princípio O)
      const captureStrategy = this.captureStrategies.get(record.captureType);
      const captureResult = await captureStrategy.capture(record.targetUrl);
      const captureInfo: CaptureInfo = {
        httpStatus: captureResult.httpStatus,
        httpStatusText: captureResult.httpStatusText,
        finalUrl: captureResult.finalUrl,
      };

      // 2. D10: página de erro (4xx/5xx) ou sem resposta 2xx não vira prova "garantida"
      const httpFailure = describeHttpFailure(captureResult.httpStatus, captureResult.httpStatusText);
      if (httpFailure) {
        await this.fail(record, { ...captureInfo, failureReason: httpFailure });
        await this.safeRefund(record.organizationId, reservationId, dto.userId);
        throw new CaptureFailedError(`Falha na captura: ${httpFailure}`);
      }

      // 3. Calcula o Hash SHA-256 da prova (ADR 7 — por partes para vídeos)
      const sha256 =
        record.captureType === 'VIDEO' && this.integrityHasher.calculateChunkedHash
          ? await this.integrityHasher.calculateChunkedHash(this.splitIntoChunks(captureResult.buffer))
          : this.integrityHasher.calculateHash(captureResult.buffer);

      // 4. Salva a evidência de forma imutável no storage
      const savedAt = Date.now();
      const extension = captureResult.mimeType === 'video/webm' ? 'webm' : 'png';
      const filename = `evidence_${record.id}_${savedAt}.${extension}`;
      const filePath = await this.storageProvider.save(filename, captureResult.buffer);

      // 5. C-09 (ADR 7, C12): manifesto da coleta, com o hash do PNG; o hash do manifesto fica no registro
      const manifestBytes = serializeManifest(this.buildManifest(record, captureResult, sha256));
      const manifestSha256 = this.integrityHasher.calculateHash(manifestBytes);
      const manifestPath = await this.storageProvider.save(`manifest_${record.id}_${savedAt}.json`, manifestBytes);

      // 6. Marca o registro como concluído com todos os metadados de auditoria
      writeCaptureInfo(record, captureInfo);
      writeManifestInfo(record, { filePath: manifestPath, sha256: manifestSha256 });
      record.markAsCompleted(
        filePath,
        sha256,
        captureResult.serverIp || '127.0.0.1',
        captureResult.capturedAt,
        captureResult.httpHeaders
      );

      await this.recordRepository.update(record);
    } catch (err: any) {
      if (err instanceof CaptureFailedError) throw err; // registro já marcado como FAILED e reserva estornada
      const reason: string = err?.message || 'Erro desconhecido.';
      await this.fail(record, { failureReason: reason });
      await this.safeRefund(record.organizationId, reservationId, dto.userId);
      if (err instanceof TargetUrlNotAllowedError) throw err;
      throw new CaptureFailedError(`Falha na captura: ${reason}`);
    }

    // 7. E-07: prova persistida com sucesso -> confirma a reserva (consumo definitivo)
    await this.safeConfirm(record.organizationId, reservationId, dto.userId);

    // 8. REQ 10 (C05, ADR 8): notifica por e-mail quando uma gravação de vídeo é concluída
    if (record.captureType === 'VIDEO' && this.recordingNotifier && record.sha256Hash && record.capturedAt) {
      await this.safeNotifyRecording(record);
    }

    return record;
  }

  private buildManifest(record: EvidenceRecord, result: CaptureResult, sha256: string): EvidenceManifest {
    return {
      manifestVersion: 1,
      generator: 'Veridit',
      source: 'SERVER_CAPTURE',
      recordId: record.id,
      captureType: record.captureType,
      requestedUrl: record.targetUrl,
      finalUrl: result.finalUrl,
      httpStatus: result.httpStatus,
      httpStatusText: result.httpStatusText,
      capturedAtUtc: result.capturedAt.toISOString(),
      serverIp: result.serverIp,
      browser: result.browser,
      requestHeaders: result.requestHeaders || {},
      responseHeaders: result.httpHeaders || {},
      evidence: {
        fileName: evidenceDownloadName(record.id, result.mimeType),
        mimeType: result.mimeType,
        sizeBytes: result.buffer.length,
        sha256,
      },
    };
  }

  /** Divide buffers grandes em fatias de 64 KiB para cálculo incremental de SHA-256 (ADR 7). */
  private *splitIntoChunks(buffer: Buffer, chunkSize = 64 * 1024): Generator<Buffer> {
    if (buffer.length === 0) {
      yield buffer;
      return;
    }
    for (let offset = 0; offset < buffer.length; offset += chunkSize) {
      yield buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
    }
  }

  /** Marca o registro como FAILED guardando o motivo (e o código HTTP, se houve resposta). */
  private async fail(record: EvidenceRecord, info: CaptureInfo): Promise<void> {
    writeCaptureInfo(record, info);
    record.markAsFailed();
    await this.recordRepository.update(record);
  }

  private async safeConfirm(organizationId: string, reservationId: string, actorUserId: string): Promise<void> {
    try {
      await this.creditWallet.confirmReservation(organizationId, reservationId, actorUserId);
    } catch (err) {
      console.error('Erro ao confirmar reserva de créditos após captura concluída:', err);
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
      });
    } catch (err) {
      console.error('Erro ao enfileirar e-mail de confirmação de gravação (REQ 10):', err);
    }
  }

  private async safeRefund(organizationId: string, reservationId: string, actorUserId: string): Promise<void> {
    try {
      await this.creditWallet.refundReservation(organizationId, reservationId, actorUserId);
    } catch (err) {
      console.error('Erro ao estornar reserva de créditos após falha na captura:', err);
    }
  }
}

