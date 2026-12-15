import { CaptureFailedError } from '../../domain/CaptureFailedError';
import { writeCaptureInfo } from '../../domain/CaptureInfo';
import { EvidenceCaptureCycle, splitIntoChunks } from '../../domain/EvidenceCaptureCycle';
import {
  RemoteBrowserManifest,
  evidenceDownloadName,
  serializeManifest,
  writeManifestInfo,
} from '../../domain/EvidenceManifest';
import { EvidenceRecord } from '../../domain/EvidenceRecord';
import { IIntegrityHasher } from '../../domain/IIntegrityHasher';
import { IRecordRepository } from '../../domain/IRecordRepository';
import { IStorageProvider } from '../../domain/IStorageProvider';
import { RecordActor } from '../../domain/RecordActor';
import { WEBM_EBML_SIGNATURE } from '../../domain/VideoUploadErrors';
import { IRemoteSessionRegistry, RemoteSessionEntry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteRecordingStateError } from '../../domain/remote/RemoteSessionErrors';
import { RemoteRecording } from '../../domain/remote/RemoteTypes';
import { findOwnSession } from './findOwnSession';
import { REMOTE_RECORDING_FAILURE } from './StartRemoteRecordingUseCase';
import { RemoteSessionTerminator } from './RemoteSessionTerminator';

const WEBM = Buffer.from(WEBM_EBML_SIGNATURE);
const VIDEO_MIME = 'video/webm';

/**
 * D117: fecha a gravação remota como evidência. Para a gravação, calcula o SHA-256 por partes
 * (ADR 7), guarda o WebM e o manifesto REMOTE_BROWSER pelo IStorageProvider, conclui o registro,
 * confirma o crédito e enfileira o e-mail do REQ 10 (D119). Depois, destrói a sessão (D01).
 * Qualquer falha devolve o crédito e deixa o registro FAILED, pronto para gravar de novo.
 * Princípios SOLID:
 * - S: só transforma uma gravação já feita em evidência; abrir, iniciar e cancelar são outros casos de uso.
 * - O: caso de uso irmão do CaptureEvidenceUseCase e dos envios, que não mudam.
 * - D: depende só de interfaces do domínio (registry, repositório, hasher, storage) e do ciclo.
 */
export class CompleteRemoteRecordingUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly cycle: EvidenceCaptureCycle,
    private readonly recordRepository: IRecordRepository,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly storageProvider: IStorageProvider,
    private readonly terminator: RemoteSessionTerminator
  ) {}

  /** O usuário clicou em Parar (ou a tela recebeu o aviso de tempo máximo). */
  async execute(input: RecordActor): Promise<EvidenceRecord> {
    const entry = findOwnSession(this.registry, input);
    if (!entry.recording) throw new RemoteRecordingStateError('Nenhuma gravação em andamento.');
    return this.complete(entry);
  }

  /**
   * Conclui a gravação de uma sessão (também usado pelo servidor quando a gravação passou do tempo
   * máximo e ninguém clicou em Parar). A sessão sai do registry e é destruída no fim, com ou sem erro.
   */
  async complete(entry: RemoteSessionEntry): Promise<EvidenceRecord> {
    const recordingInProgress = entry.recording;
    if (!recordingInProgress) throw new RemoteRecordingStateError('Nenhuma gravação em andamento.');
    entry.recording = undefined; // um Parar repetido não conclui duas vezes
    const { claim } = recordingInProgress;
    const { record } = claim;

    try {
      const recording = await entry.session.stopRecording();
      if (recording.video.length === 0 || !recording.video.subarray(0, WEBM.length).equals(WEBM)) {
        throw new Error(`gravação sem vídeo WebM válido (${recording.video.length} bytes)`);
      }

      const sha256 = this.integrityHasher.calculateChunkedHash
        ? await this.integrityHasher.calculateChunkedHash(splitIntoChunks(recording.video))
        : this.integrityHasher.calculateHash(recording.video);

      const savedAt = Date.now();
      const filePath = await this.storageProvider.save(`evidence_${record.id}_${savedAt}.webm`, recording.video);
      const manifestBytes = serializeManifest(this.buildManifest(record, recording, sha256));
      const manifestSha256 = this.integrityHasher.calculateHash(manifestBytes);
      const manifestPath = await this.storageProvider.save(`manifest_${record.id}_${savedAt}.json`, manifestBytes);

      const initial = recording.initialResponse;
      const finalUrl = recording.visitedUrls[recording.visitedUrls.length - 1]?.url;
      writeCaptureInfo(record, {
        source: 'REMOTE_BROWSER',
        httpStatus: initial?.httpStatus,
        httpStatusText: initial?.httpStatusText,
        finalUrl,
        durationMs: recording.durationMs,
        visitedUrlCount: recording.visitedUrls.length,
      });
      writeManifestInfo(record, { filePath: manifestPath, sha256: manifestSha256 });
      // IP e cabeçalhos são os da resposta principal da primeira navegação, vistos pelo servidor
      record.markAsCompleted(
        filePath,
        sha256,
        initial?.serverIp,
        new Date(recording.startedAtUtc),
        initial?.responseHeaders ?? {}
      );
      await this.recordRepository.update(record);
    } catch (err) {
      // C-03: o detalhe (ffmpeg, storage, banco) vai só para o log
      console.error(`[remote] erro ao concluir a gravação do registro ${record.id}; estornando o crédito:`, err);
      await this.cycle.abort(claim, { failureReason: REMOTE_RECORDING_FAILURE });
      await this.destroy(entry);
      throw new CaptureFailedError(REMOTE_RECORDING_FAILURE);
    }

    await this.cycle.settle(claim);
    await this.destroy(entry);
    return record;
  }

  private async destroy(entry: RemoteSessionEntry): Promise<void> {
    this.registry.remove(entry.id);
    await this.terminator.terminate(entry, 'gravação concluída');
  }

  /** Manifesto REMOTE_BROWSER: tudo o que está aqui foi visto e carimbado pelo servidor. */
  private buildManifest(record: EvidenceRecord, recording: RemoteRecording, sha256: string): RemoteBrowserManifest {
    const initial = recording.initialResponse;
    return {
      manifestVersion: 1,
      generator: 'Veridit',
      source: 'REMOTE_BROWSER',
      integrityLevel: 'HIGH',
      recordId: record.id,
      captureType: record.captureType,
      requestedUrl: record.targetUrl,
      finalUrl: recording.visitedUrls[recording.visitedUrls.length - 1]?.url,
      httpStatus: initial?.httpStatus,
      httpStatusText: initial?.httpStatusText,
      capturedAtUtc: recording.startedAtUtc,
      recordingStartedAtUtc: recording.startedAtUtc,
      recordingStoppedAtUtc: recording.stoppedAtUtc,
      durationMs: recording.durationMs,
      visitedUrls: recording.visitedUrls,
      serverIp: initial?.serverIp,
      browser: { userAgent: recording.userAgent, viewport: recording.viewport },
      responseHeaders: initial?.responseHeaders ?? {},
      evidence: {
        fileName: evidenceDownloadName(record.id, VIDEO_MIME),
        mimeType: VIDEO_MIME,
        sizeBytes: recording.video.length,
        sha256,
      },
    };
  }
}
