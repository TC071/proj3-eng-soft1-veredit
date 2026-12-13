import { IRecordRepository } from '../domain/IRecordRepository';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { IStorageProvider } from '../domain/IStorageProvider';
import { ICreditWallet, InsufficientCaptureCreditsError, RecordCreditConflictError } from '../domain/ICreditWallet';
import { IRecordingNotifier } from '../domain/IRecordingNotifier';
import { CaptureFailedError } from '../domain/CaptureFailedError';
import { CaptureInfo, writeCaptureInfo } from '../domain/CaptureInfo';
import { ClientUploadManifest, evidenceDownloadName, serializeManifest, writeManifestInfo } from '../domain/EvidenceManifest';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { RecordActor } from '../domain/RecordActor';
import { RecordAlreadyCompletedError, RecordBusyError } from '../domain/RecordBusyError';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import {
  EmptyVideoError,
  RECORDED_AT_CLOCK_SKEW_MS,
  RecordedAtOutOfRangeError,
  UnsupportedVideoMimeTypeError,
  VIDEO_UPLOAD_MAX_BYTES,
  VIDEO_UPLOAD_MAX_DURATION_MS,
  VIDEO_UPLOAD_MIME_TYPE,
  VideoContentNotWebmError,
  VideoDurationOutOfRangeError,
  VideoTooLargeError,
  WEBM_EBML_SIGNATURE,
  WrongCaptureTypeForUploadError,
} from '../domain/VideoUploadErrors';

/** Mesma trava otimista do SCREENSHOT: captura em andamento há mais que isto foi abandonada. */
const ABANDONED_CAPTURE_MS = 10 * 60 * 1000;
const DEFAULT_CAPTURE_COST = 1;
const HASH_CHUNK_SIZE = 64 * 1024;
const WEBM_SIGNATURE = Buffer.from(WEBM_EBML_SIGNATURE);
/**
 * C-03: o cliente recebe só esta mensagem quando a falha é interna (storage, banco, carteira); o
 * detalhe vai para o log. Ela também é o `failureReason` exibido na tela de detalhes.
 */
const GENERIC_UPLOAD_FAILURE = 'Não foi possível concluir o envio do vídeo. Tente enviar de novo.';

export interface IngestUploadedVideoDTO extends RecordActor {
  recordId: string;
  buffer: Buffer;
  mimeType: string;
  sizeBytes: number;
  /** Duração informada pelo cliente (não verificada pelo servidor). */
  declaredDurationMs: number;
  /** Data da gravação informada pelo cliente. */
  recordedAtUtc: Date;
  clientUserAgent: string;
  /** IP de onde o servidor viu o upload chegar. */
  clientIp: string;
}

/**
 * REQ 09 em modo cliente (D98): ingere um WebM que o navegador do usuário já gravou.
 * Princípios SOLID:
 * - S: faz uma coisa só — valida, hasheia, persiste e cobra o crédito de um vídeo já capturado.
 *   Não navega, não captura e o e-mail sai por IRecordingNotifier.
 * - O: caminho separado do CaptureEvidenceUseCase, que não precisa mudar para suportar o modo cliente.
 * - I: não reusa ICaptureStrategy (ela recebe uma URL e devolve bytes; aqui o cliente entrega os bytes).
 * - D: depende só de interfaces do domínio; Express/busboy/fs/pg ficam em infra e app.ts.
 */
export class IngestUploadedVideoUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly storageProvider: IStorageProvider,
    private readonly creditWallet: ICreditWallet,
    private readonly captureCost: number = DEFAULT_CAPTURE_COST,
    private readonly recordingNotifier?: IRecordingNotifier
  ) {}

  public async execute(dto: IngestUploadedVideoDTO): Promise<EvidenceRecord> {
    // 1-2. Só um registro que o usuário vê na organização ativa, e só quem o criou envia o vídeo (D82)
    const accessible = await this.recordRepository.findAccessible(dto.recordId, dto);
    if (!accessible) throw new RecordNotFoundError();
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError('enviar vídeo');
    const found = accessible.record;

    // 3-4. Só registro de vídeo ainda não concluído
    if (found.captureType !== 'VIDEO') throw new WrongCaptureTypeForUploadError();
    if (found.status === 'COMPLETED') throw new RecordAlreadyCompletedError();

    // 5. Validações do payload e da data da gravação (D99), antes de travar o registro e reservar crédito
    this.validatePayload(dto);
    this.validateRecordedAt(dto, found);

    // 6. Mesma trava otimista (D65) da captura de tela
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

    // 7. Reserva do crédito (ADR 3); sem saldo, o registro volta a FAILED para nova tentativa
    let reservationId: string;
    try {
      reservationId = await this.creditWallet.reserveForCapture(
        record.organizationId,
        record.id,
        this.captureCost,
        dto.userId
      );
    } catch (err: any) {
      // Sem saldo ou conflito de reserva: erro de domínio, com mensagem pensada para o usuário
      if (err instanceof InsufficientCaptureCreditsError || err instanceof RecordCreditConflictError) {
        await this.fail(record, { failureReason: err.message });
        throw err;
      }
      // C-03: falha interna da carteira; o detalhe fica só no log
      console.error(`Erro ao reservar crédito para o envio de vídeo do registro ${record.id}:`, err);
      await this.fail(record, { failureReason: GENERIC_UPLOAD_FAILURE });
      throw new CaptureFailedError(GENERIC_UPLOAD_FAILURE);
    }

    try {
      // 8. SHA-256 por partes (ADR 7)
      const sha256 = this.integrityHasher.calculateChunkedHash
        ? await this.integrityHasher.calculateChunkedHash(this.splitIntoChunks(dto.buffer))
        : this.integrityHasher.calculateHash(dto.buffer);

      // 9. Evidência imutável no storage
      const savedAt = Date.now();
      const filePath = await this.storageProvider.save(`evidence_${record.id}_${savedAt}.webm`, dto.buffer);

      // 10. Manifesto variante CLIENT_UPLOAD, com o hash do vídeo; o hash do manifesto fica no registro
      const manifestBytes = serializeManifest(this.buildManifest(record, dto, sha256, new Date(savedAt)));
      const manifestSha256 = this.integrityHasher.calculateHash(manifestBytes);
      const manifestPath = await this.storageProvider.save(`manifest_${record.id}_${savedAt}.json`, manifestBytes);

      // 11-12. Conclui o registro. Sem cabeçalhos HTTP nem IP do servidor: o servidor não navegou (D98).
      // D100: o IP de quem enviou e a duração declarada ficam no CaptureInfo, não em `server_ip`
      writeCaptureInfo(record, {
        source: 'CLIENT_UPLOAD',
        uploadedFromIp: dto.clientIp,
        durationMs: dto.declaredDurationMs,
      });
      writeManifestInfo(record, { filePath: manifestPath, sha256: manifestSha256 });
      record.markAsCompleted(filePath, sha256, undefined, dto.recordedAtUtc, {});
      await this.recordRepository.update(record);
    } catch (err: any) {
      // 15. Qualquer falha depois da reserva. Primeiro o estorno: se a falha foi o próprio banco
      // (o update acima), o update dentro de fail() também falha, e o crédito não pode ficar preso.
      // C-03: o detalhe (caminho do storage, mensagem do banco) vai só para o log
      console.error(`Erro no envio de vídeo do registro ${record.id}; estornando o crédito:`, err);
      await this.safeRefund(record.organizationId, reservationId, dto.userId);
      try {
        await this.fail(record, { failureReason: GENERIC_UPLOAD_FAILURE });
      } catch (failErr) {
        // O registro fica CAPTURING e é liberado como captura abandonada depois de 10 min
        console.error('Erro ao marcar o envio de vídeo como FAILED:', failErr);
      }
      throw new CaptureFailedError(GENERIC_UPLOAD_FAILURE);
    }

    // 13. Prova persistida: consumo definitivo do crédito
    await this.safeConfirm(record.organizationId, reservationId, dto.userId);

    // 14. REQ 10 (C05, ADR 8): e-mail de confirmação da gravação
    await this.safeNotifyRecording(record);

    return record;
  }

  private validatePayload(dto: IngestUploadedVideoDTO): void {
    if (dto.mimeType !== VIDEO_UPLOAD_MIME_TYPE) throw new UnsupportedVideoMimeTypeError(dto.mimeType);
    // D99: um blob vazio (MediaRecorder que falhou) ou um arquivo que só declara video/webm
    // não pode virar evidência concluída nem consumir crédito
    if (dto.buffer.length === 0) throw new EmptyVideoError();
    if (!dto.buffer.subarray(0, WEBM_SIGNATURE.length).equals(WEBM_SIGNATURE)) throw new VideoContentNotWebmError();
    if (dto.sizeBytes > VIDEO_UPLOAD_MAX_BYTES || dto.buffer.length > VIDEO_UPLOAD_MAX_BYTES) {
      throw new VideoTooLargeError();
    }
    const duration = dto.declaredDurationMs;
    if (!Number.isFinite(duration) || duration <= 0 || duration > VIDEO_UPLOAD_MAX_DURATION_MS) {
      throw new VideoDurationOutOfRangeError();
    }
  }

  /**
   * D99: a data da gravação vira `captured_at`, a data exibida da evidência. Ela precisa caber numa
   * janela coerente: não no futuro, não antes da criação do registro, e o fim da gravação
   * (data + duração declarada) não pode passar do momento do envio. Tolerância de 5 min de relógio.
   */
  private validateRecordedAt(dto: IngestUploadedVideoDTO, record: EvidenceRecord): void {
    const recordedAt = dto.recordedAtUtc.getTime();
    const latest = Date.now() + RECORDED_AT_CLOCK_SKEW_MS;
    const earliest = record.createdAt.getTime() - RECORDED_AT_CLOCK_SKEW_MS;
    if (
      !Number.isFinite(recordedAt) ||
      recordedAt > latest ||
      recordedAt < earliest ||
      recordedAt + dto.declaredDurationMs > latest
    ) {
      throw new RecordedAtOutOfRangeError();
    }
  }

  /**
   * Variante CLIENT_UPLOAD (D98): sem serverIp, httpStatus, cabeçalhos nem finalUrl, porque o
   * servidor não testemunhou a coleta. Data da gravação e URL são declaradas pelo cliente; o
   * instante do recebimento, o IP e o User-Agent vistos no upload são carimbados pelo servidor.
   * D102: o endereço vai só em `declaredTargetUrl` (sem `requestedUrl`, que no SERVER_CAPTURE é o
   * endereço que o servidor abriu).
   */
  private buildManifest(
    record: EvidenceRecord,
    dto: IngestUploadedVideoDTO,
    sha256: string,
    uploadedAt: Date
  ): ClientUploadManifest {
    return {
      manifestVersion: 1,
      generator: 'Veridit',
      source: 'CLIENT_UPLOAD',
      recordId: record.id,
      captureType: record.captureType,
      declaredTargetUrl: record.targetUrl,
      capturedAtUtc: dto.recordedAtUtc.toISOString(),
      uploadedAtUtc: uploadedAt.toISOString(),
      uploadedFromIp: dto.clientIp,
      clientUserAgent: dto.clientUserAgent,
      durationMs: dto.declaredDurationMs,
      evidence: {
        fileName: evidenceDownloadName(record.id, VIDEO_UPLOAD_MIME_TYPE),
        mimeType: VIDEO_UPLOAD_MIME_TYPE,
        sizeBytes: dto.buffer.length,
        sha256,
      },
    };
  }

  /** Fatias de 64 KiB para o SHA-256 incremental (ADR 7). */
  private *splitIntoChunks(buffer: Buffer): Generator<Buffer> {
    if (buffer.length === 0) {
      yield buffer;
      return;
    }
    for (let offset = 0; offset < buffer.length; offset += HASH_CHUNK_SIZE) {
      yield buffer.subarray(offset, Math.min(offset + HASH_CHUNK_SIZE, buffer.length));
    }
  }

  private async fail(record: EvidenceRecord, info: CaptureInfo): Promise<void> {
    writeCaptureInfo(record, info);
    record.markAsFailed();
    await this.recordRepository.update(record);
  }

  private async safeConfirm(organizationId: string, reservationId: string, actorUserId: string): Promise<void> {
    try {
      await this.creditWallet.confirmReservation(organizationId, reservationId, actorUserId);
    } catch (err) {
      console.error('Erro ao confirmar reserva de créditos após o envio do vídeo:', err);
    }
  }

  private async safeRefund(organizationId: string, reservationId: string, actorUserId: string): Promise<void> {
    try {
      await this.creditWallet.refundReservation(organizationId, reservationId, actorUserId);
    } catch (err) {
      console.error('Erro ao estornar reserva de créditos após falha no envio do vídeo:', err);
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
}
