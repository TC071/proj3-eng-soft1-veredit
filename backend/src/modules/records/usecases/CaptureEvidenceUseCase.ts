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
  ServerCaptureManifest,
  evidenceDownloadName,
  serializeManifest,
  writeManifestInfo,
} from '../domain/EvidenceManifest';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordActor } from '../domain/RecordActor';
import { RecordAlreadyCompletedError } from '../domain/RecordBusyError';
import { ICreditWallet } from '../domain/ICreditWallet';
import { IRecordingNotifier } from '../domain/IRecordingNotifier';
import { IScreenCaptureNotifier } from '../domain/IScreenCaptureNotifier';
import { WrongIntegrityLevelError } from '../domain/IntegrityLevel';
import {
  DEFAULT_CAPTURE_COST,
  EvidenceCaptureCycle,
  splitIntoChunks,
} from '../domain/EvidenceCaptureCycle';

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
 * D119: trava, reserva, estorno, confirmação e e-mail ficam no EvidenceCaptureCycle (comum aos modos de coleta).
 * D121: o notificador de captura de tela (REQ 11) só é repassado ao ciclo; é opcional, e sem ele nada é enviado.
 */
export class CaptureEvidenceUseCase {
  private readonly cycle: EvidenceCaptureCycle;

  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly captureStrategies: ICaptureStrategyRegistry,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly storageProvider: IStorageProvider,
    private readonly targetUrlPolicy: ITargetUrlPolicy,
    private readonly creditWallet: ICreditWallet,
    private readonly captureCost: number = DEFAULT_CAPTURE_COST,
    private readonly recordingNotifier?: IRecordingNotifier,
    screenCaptureNotifier?: IScreenCaptureNotifier
  ) {
    this.cycle = new EvidenceCaptureCycle(
      recordRepository,
      creditWallet,
      captureCost,
      recordingNotifier,
      screenCaptureNotifier
    );
  }

  public async execute(dto: CaptureEvidenceDTO): Promise<EvidenceRecord> {
    // ADR 3 (Segurança) + ADR 5 + E-05 (D80): só um registro que o usuário vê na organização ativa;
    // D82: quem recebeu o registro compartilhado não captura
    const found = await this.cycle.loadOwnRecord(dto.recordId, dto, 'capturar');
    if (found.status === 'COMPLETED') throw new RecordAlreadyCompletedError();
    // D98: tipo que o servidor não captura sozinho (VIDEO) falha aqui, antes de travar o registro
    // ou reservar crédito, com UnsupportedCaptureTypeError (400). O envio de vídeo vai por /upload.
    const captureStrategy = this.captureStrategies.get(found.captureType);
    // D116: aqui só a captura de tela em alta integridade (o servidor coleta); a baixa vem pelo envio
    if (found.integrityLevel !== 'HIGH') {
      throw new WrongIntegrityLevelError(
        found.captureType,
        found.integrityLevel,
        'a captura é feita pelo seu navegador e enviada ao Veridit.'
      );
    }

    // D65 + E-07 (C10, ADR 3): trava o registro e reserva os créditos antes de abrir o navegador
    const claim = await this.cycle.begin(found, dto.userId);
    const { record } = claim;

    try {
      // 0. C11 (ADR 3): confere de novo o destino (registros antigos, DNS que mudou desde a criação)
      await this.targetUrlPolicy.assertAllowed(record.targetUrl);

      // 1. Executa a captura pela estratégia do captureType, obtida do registry antes de travar (C-10, princípio O)
      const captureResult = await captureStrategy.capture(record.targetUrl);
      const captureInfo: CaptureInfo = {
        httpStatus: captureResult.httpStatus,
        httpStatusText: captureResult.httpStatusText,
        finalUrl: captureResult.finalUrl,
      };

      // 2. D10: página de erro (4xx/5xx) ou sem resposta 2xx não vira prova "garantida"
      const httpFailure = describeHttpFailure(captureResult.httpStatus, captureResult.httpStatusText);
      if (httpFailure) {
        await this.cycle.abort(claim, { ...captureInfo, failureReason: httpFailure });
        throw new CaptureFailedError(`Falha na captura: ${httpFailure}`);
      }

      // 3. Calcula o Hash SHA-256 da prova (ADR 7 — por partes para vídeos)
      const sha256 =
        record.captureType === 'VIDEO' && this.integrityHasher.calculateChunkedHash
          ? await this.integrityHasher.calculateChunkedHash(splitIntoChunks(captureResult.buffer))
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
      await this.cycle.abort(claim, { failureReason: reason });
      if (err instanceof TargetUrlNotAllowedError) throw err;
      throw new CaptureFailedError(`Falha na captura: ${reason}`);
    }

    // 7. E-07: prova persistida -> confirma a reserva (consumo definitivo);
    // 8. REQ 10 (C05, ADR 8): e-mail quando uma gravação de vídeo é concluída
    await this.cycle.settle(claim);

    return record;
  }

  private buildManifest(record: EvidenceRecord, result: CaptureResult, sha256: string): ServerCaptureManifest {
    return {
      manifestVersion: 1,
      generator: 'Veridit',
      source: 'SERVER_CAPTURE',
      integrityLevel: 'HIGH',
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
}
