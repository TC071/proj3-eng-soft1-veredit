import { IRecordRepository } from '../domain/IRecordRepository';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { IStorageProvider } from '../domain/IStorageProvider';
import { ICreditWallet } from '../domain/ICreditWallet';
import { IRecordingNotifier } from '../domain/IRecordingNotifier';
import { CaptureFailedError } from '../domain/CaptureFailedError';
import { writeCaptureInfo } from '../domain/CaptureInfo';
import { ClientUploadManifest, evidenceDownloadName, serializeManifest, writeManifestInfo } from '../domain/EvidenceManifest';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordActor } from '../domain/RecordActor';
import { RecordAlreadyCompletedError } from '../domain/RecordBusyError';
import { WrongIntegrityLevelError } from '../domain/IntegrityLevel';
import { DEFAULT_CAPTURE_COST, EvidenceCaptureCycle, splitIntoChunks } from '../domain/EvidenceCaptureCycle';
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
 * D119: trava, reserva, estorno, confirmação e e-mail ficam no EvidenceCaptureCycle.
 */
export class IngestUploadedVideoUseCase {
  private readonly cycle: EvidenceCaptureCycle;

  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly storageProvider: IStorageProvider,
    private readonly creditWallet: ICreditWallet,
    private readonly captureCost: number = DEFAULT_CAPTURE_COST,
    private readonly recordingNotifier?: IRecordingNotifier
  ) {
    this.cycle = new EvidenceCaptureCycle(recordRepository, creditWallet, captureCost, recordingNotifier);
  }

  public async execute(dto: IngestUploadedVideoDTO): Promise<EvidenceRecord> {
    // 1-2. Só um registro que o usuário vê na organização ativa, e só quem o criou envia o vídeo (D82)
    const found = await this.cycle.loadOwnRecord(dto.recordId, dto, 'enviar vídeo');

    // 3-4. Só registro de vídeo em baixa integridade (D116) ainda não concluído
    if (found.captureType !== 'VIDEO') throw new WrongCaptureTypeForUploadError();
    if (found.integrityLevel !== 'LOW') {
      throw new WrongIntegrityLevelError(
        found.captureType,
        found.integrityLevel,
        'a gravação é feita pelo navegador remoto do Veridit, não pelo envio de arquivo.'
      );
    }
    if (found.status === 'COMPLETED') throw new RecordAlreadyCompletedError();

    // 5. Validações do payload e da data da gravação (D99), antes de travar o registro e reservar crédito
    this.validatePayload(dto);
    this.validateRecordedAt(dto, found);

    // 6-7. Mesma trava otimista (D65) da captura de tela e reserva do crédito (ADR 3); sem saldo,
    // o registro volta a FAILED para nova tentativa
    const claim = await this.cycle.begin(found, dto.userId, { internalFailureMessage: GENERIC_UPLOAD_FAILURE });
    const { record } = claim;

    try {
      // 8. SHA-256 por partes (ADR 7)
      const sha256 = this.integrityHasher.calculateChunkedHash
        ? await this.integrityHasher.calculateChunkedHash(splitIntoChunks(dto.buffer))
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
      // 15. Qualquer falha depois da reserva: estorno primeiro, depois FAILED (EvidenceCaptureCycle.abort).
      // C-03: o detalhe (caminho do storage, mensagem do banco) vai só para o log
      console.error(`Erro no envio de vídeo do registro ${record.id}; estornando o crédito:`, err);
      await this.cycle.abort(claim, { failureReason: GENERIC_UPLOAD_FAILURE });
      throw new CaptureFailedError(GENERIC_UPLOAD_FAILURE);
    }

    // 13-14. Prova persistida: consumo definitivo do crédito e e-mail de gravação concluída (REQ 10)
    await this.cycle.settle(claim);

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
      integrityLevel: 'LOW',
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
}
