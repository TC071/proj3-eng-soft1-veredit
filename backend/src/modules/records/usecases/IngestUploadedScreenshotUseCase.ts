import { IRecordRepository } from '../domain/IRecordRepository';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { IStorageProvider } from '../domain/IStorageProvider';
import { CaptureFailedError } from '../domain/CaptureFailedError';
import { writeCaptureInfo } from '../domain/CaptureInfo';
import { ClientUploadManifest, evidenceDownloadName, serializeManifest, writeManifestInfo } from '../domain/EvidenceManifest';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { EvidenceCaptureCycle } from '../domain/EvidenceCaptureCycle';
import { WrongIntegrityLevelError } from '../domain/IntegrityLevel';
import { RecordActor } from '../domain/RecordActor';
import { RecordAlreadyCompletedError } from '../domain/RecordBusyError';
import { RECORDED_AT_CLOCK_SKEW_MS } from '../domain/VideoUploadErrors';
import {
  CapturedAtOutOfRangeError,
  EmptyScreenshotError,
  PNG_SIGNATURE,
  SCREENSHOT_UPLOAD_MAX_BYTES,
  SCREENSHOT_UPLOAD_MIME_TYPE,
  ScreenshotContentNotPngError,
  ScreenshotTooLargeError,
  UnsupportedScreenshotMimeTypeError,
  WrongCaptureTypeForScreenshotUploadError,
} from '../domain/ScreenshotUploadErrors';

const PNG = Buffer.from(PNG_SIGNATURE);
/** C-03: mensagem para o usuário em falha interna; o detalhe vai para o log. */
const GENERIC_UPLOAD_FAILURE = 'Não foi possível concluir o envio da captura de tela. Tente enviar de novo.';

export interface IngestUploadedScreenshotDTO extends RecordActor {
  recordId: string;
  buffer: Buffer;
  mimeType: string;
  /** Data da captura informada pelo cliente (o instante em que o quadro foi tirado). */
  capturedAtUtc: Date;
  clientUserAgent: string;
  /** IP de onde o servidor viu o envio chegar. */
  clientIp: string;
}

/**
 * D118: captura de tela em baixa integridade. Ingere o PNG de um quadro da tela que o usuário
 * escolheu no navegador dele (getDisplayMedia + canvas).
 * Princípios SOLID:
 * - S: valida, hasheia, guarda e cobra um PNG já capturado; não navega nem captura.
 * - O: caso de uso irmão do IngestUploadedVideoUseCase, que não muda.
 * - I: não reusa ICaptureStrategy (aqui o cliente entrega os bytes).
 * - D: depende só de interfaces do domínio e do EvidenceCaptureCycle (D119); Express/busboy ficam na infra.
 */
export class IngestUploadedScreenshotUseCase {
  constructor(
    private readonly cycle: EvidenceCaptureCycle,
    private readonly recordRepository: IRecordRepository,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly storageProvider: IStorageProvider,
    private readonly now: () => Date = () => new Date()
  ) {}

  public async execute(dto: IngestUploadedScreenshotDTO): Promise<EvidenceRecord> {
    const found = await this.cycle.loadOwnRecord(dto.recordId, dto, 'enviar a captura de tela');

    // D116: só captura de tela em baixa integridade, ainda não concluída
    if (found.captureType !== 'SCREENSHOT') throw new WrongCaptureTypeForScreenshotUploadError();
    if (found.integrityLevel !== 'LOW') {
      throw new WrongIntegrityLevelError(
        found.captureType,
        found.integrityLevel,
        'a captura é feita pelo servidor do Veridit, não pelo envio de imagem.'
      );
    }
    if (found.status === 'COMPLETED') throw new RecordAlreadyCompletedError();

    this.validatePayload(dto);
    this.validateCapturedAt(dto, found);

    const claim = await this.cycle.begin(found, dto.userId, { internalFailureMessage: GENERIC_UPLOAD_FAILURE });
    const { record } = claim;

    try {
      const sha256 = this.integrityHasher.calculateHash(dto.buffer);
      const uploadedAt = this.now();
      const savedAt = uploadedAt.getTime();
      const filePath = await this.storageProvider.save(`evidence_${record.id}_${savedAt}.png`, dto.buffer);

      const manifestBytes = serializeManifest(this.buildManifest(record, dto, sha256, uploadedAt));
      const manifestSha256 = this.integrityHasher.calculateHash(manifestBytes);
      const manifestPath = await this.storageProvider.save(`manifest_${record.id}_${savedAt}.json`, manifestBytes);

      // Sem cabeçalhos HTTP nem IP de servidor de coleta: o servidor não abriu a página (D100)
      writeCaptureInfo(record, { source: 'CLIENT_UPLOAD', uploadedFromIp: dto.clientIp });
      writeManifestInfo(record, { filePath: manifestPath, sha256: manifestSha256 });
      record.markAsCompleted(filePath, sha256, undefined, dto.capturedAtUtc, {});
      await this.recordRepository.update(record);
    } catch (err: any) {
      console.error(`Erro no envio da captura de tela do registro ${record.id}; estornando o crédito:`, err);
      await this.cycle.abort(claim, { failureReason: GENERIC_UPLOAD_FAILURE });
      throw new CaptureFailedError(GENERIC_UPLOAD_FAILURE);
    }

    // REQ 11 (D121): o e-mail de captura de tela concluída sai do ciclo, em settle()
    await this.cycle.settle(claim);
    return record;
  }

  private validatePayload(dto: IngestUploadedScreenshotDTO): void {
    if (dto.mimeType !== SCREENSHOT_UPLOAD_MIME_TYPE) throw new UnsupportedScreenshotMimeTypeError(dto.mimeType);
    if (dto.buffer.length === 0) throw new EmptyScreenshotError();
    if (dto.buffer.length > SCREENSHOT_UPLOAD_MAX_BYTES) throw new ScreenshotTooLargeError();
    if (!dto.buffer.subarray(0, PNG.length).equals(PNG)) throw new ScreenshotContentNotPngError();
  }

  /** Mesma janela da D99, sem duração: não no futuro, não antes da criação do registro (±5 min). */
  private validateCapturedAt(dto: IngestUploadedScreenshotDTO, record: EvidenceRecord): void {
    const capturedAt = dto.capturedAtUtc.getTime();
    const latest = this.now().getTime() + RECORDED_AT_CLOCK_SKEW_MS;
    const earliest = record.createdAt.getTime() - RECORDED_AT_CLOCK_SKEW_MS;
    if (!Number.isFinite(capturedAt) || capturedAt > latest || capturedAt < earliest) {
      throw new CapturedAtOutOfRangeError();
    }
  }

  /**
   * Manifesto CLIENT_UPLOAD (D98, D102) em baixa integridade: endereço e data declarados pelo
   * usuário; instante do recebimento, IP e User-Agent do envio carimbados pelo servidor.
   */
  private buildManifest(
    record: EvidenceRecord,
    dto: IngestUploadedScreenshotDTO,
    sha256: string,
    uploadedAt: Date
  ): ClientUploadManifest {
    return {
      manifestVersion: 1,
      generator: 'Veridit',
      source: 'CLIENT_UPLOAD',
      integrityLevel: 'LOW',
      recordId: record.id,
      captureType: record.captureType,
      declaredTargetUrl: record.targetUrl,
      capturedAtUtc: dto.capturedAtUtc.toISOString(),
      uploadedAtUtc: uploadedAt.toISOString(),
      uploadedFromIp: dto.clientIp,
      clientUserAgent: dto.clientUserAgent,
      evidence: {
        fileName: evidenceDownloadName(record.id, SCREENSHOT_UPLOAD_MIME_TYPE),
        mimeType: SCREENSHOT_UPLOAD_MIME_TYPE,
        sizeBytes: dto.buffer.length,
        sha256,
      },
    };
  }
}
