import { v4 as uuidv4 } from 'uuid';
import { IRecordRepository } from '../../records/domain/IRecordRepository';
import { IStorageProvider } from '../../records/domain/IStorageProvider';
import { IIntegrityHasher } from '../../records/domain/IIntegrityHasher';
import { IUserDirectory } from '../../records/domain/IUserDirectory';
import { RecordActor } from '../../records/domain/RecordActor';
import { RecordNotFoundError } from '../../records/domain/RecordNotFoundError';
import { CaptureInfo, readCaptureInfo } from '../../records/domain/CaptureInfo';
import { EvidenceRecord } from '../../records/domain/EvidenceRecord';
import { evidenceDownloadName, readManifestInfo } from '../../records/domain/EvidenceManifest';
import { IPdfReportGenerator } from '../domain/IPdfReportGenerator';
import {
  GeneratedReport,
  RecordReportData,
  ReportIntegrityError,
  ReportUnavailableError,
} from '../domain/ReportData';

/**
 * REQ 14 (C15 + C12, ADR 7, SOLID — S e D):
 * Gera o relatório PDF do registro com os campos do Apêndice A e os hashes SHA-256.
 * Antes de emitir o relatório, recalcula e confere a integridade do arquivo de evidência
 * (e do manifesto, quando presente) no armazenamento.
 */
export class GenerateRecordReportUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly storageProvider: IStorageProvider,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly userDirectory: IUserDirectory,
    private readonly pdfGenerator: IPdfReportGenerator
  ) {}

  public async execute(recordId: string, actor: RecordActor): Promise<GeneratedReport> {
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    if (!accessible) throw new RecordNotFoundError();
    const { record } = accessible;

    if (record.status !== 'COMPLETED' || !record.filePath || !record.sha256Hash) {
      throw new ReportUnavailableError('O relatório só pode ser gerado para registros concluídos.');
    }

    // C12 / ADR 7: recalcula e confere o hash da evidência antes de gerar o PDF
    if (!(await this.storageProvider.exists(record.filePath))) {
      throw new ReportIntegrityError('Arquivo de evidência ausente no armazenamento.');
    }
    const evidenceBuffer = await this.storageProvider.read(record.filePath);
    if (!this.integrityHasher.verifyHash(evidenceBuffer, record.sha256Hash)) {
      throw new ReportIntegrityError('Falha de integridade: o hash SHA-256 da evidência não confere.');
    }

    // Confere também o manifesto, se existir
    const manifestInfo = readManifestInfo(record);
    if (manifestInfo) {
      if (!(await this.storageProvider.exists(manifestInfo.filePath))) {
        throw new ReportIntegrityError('Manifesto da coleta ausente no armazenamento.');
      }
      const manifestBuffer = await this.storageProvider.read(manifestInfo.filePath);
      if (!this.integrityHasher.verifyHash(manifestBuffer, manifestInfo.sha256)) {
        throw new ReportIntegrityError('Falha de integridade: o hash SHA-256 do manifesto não confere.');
      }
    }

    const profile = this.userDirectory.findUserProfile
      ? await this.userDirectory.findUserProfile(record.userId)
      : null;
    const fallbackName = profile?.name ?? (await this.userDirectory.findUserName(record.userId)) ?? 'Usuário removido';

    const captureInfo = readCaptureInfo(record);
    const collection = this.collectionPeriod(record, captureInfo);

    const mimeType = record.captureType === 'VIDEO' ? 'video/webm' : 'image/png';
    const reportId = uuidv4();

    const reportData: RecordReportData = {
      reportId,
      generatedAtUtc: new Date().toISOString(),
      recordId: record.id,
      title: record.title || `Registro ${record.id.substring(0, 8)}`,
      internalReference: record.internalReference,
      responsibleUser: {
        id: record.userId,
        name: fallbackName,
        cpf: profile?.cpf ?? 'Não disponível',
        oab: profile?.oab,
      },
      captureType: record.captureType,
      integrityLevel: record.integrityLevel,
      collectionMode: collection.mode,
      visitedUrlCount: collection.mode === 'REMOTE_BROWSER' ? captureInfo?.visitedUrlCount : undefined,
      requestedUrl: record.targetUrl,
      finalUrl: captureInfo?.finalUrl,
      httpStatus: captureInfo?.httpStatus,
      // D100: no CLIENT_UPLOAD não há servidor de coleta; o IP é o do envio
      serverIp: collection.mode === 'CLIENT_UPLOAD' ? undefined : record.serverIp,
      uploadedFromIp: collection.mode === 'CLIENT_UPLOAD' ? captureInfo?.uploadedFromIp : undefined,
      uploadedAtUtc: collection.uploadedAt?.toISOString(),
      startedAtUtc: collection.startedAt?.toISOString(),
      finishedAtUtc: collection.finishedAt?.toISOString(),
      durationSeconds: collection.durationSeconds,
      imageCount: record.captureType === 'SCREENSHOT' ? 1 : 0,
      videoCount: record.captureType === 'VIDEO' ? 1 : 0,
      evidenceFileName: evidenceDownloadName(record.id, mimeType),
      evidenceSizeBytes: evidenceBuffer.length,
      evidenceSha256: record.sha256Hash,
      manifestSha256: manifestInfo?.sha256,
    };

    const buffer = await this.pdfGenerator.generate(reportData);
    return {
      reportId,
      fileName: `relatorio_${record.id}.pdf`,
      mimeType: 'application/pdf',
      buffer,
    };
  }

  /**
   * Período da coleta exibido no relatório.
   * - REMOTE_BROWSER (D117): o da gravação no navegador remoto, medido pelo servidor.
   * - SERVER_CAPTURE: `startedAt`/`finishedAt` marcam a captura feita pelo servidor.
   * - CLIENT_UPLOAD (D98): esses campos marcam só o processamento do envio (milissegundos). O período
   *   é o da gravação: início = data declarada (`capturedAt`), fim = início + duração declarada
   *   (`CaptureInfo.durationMs`, D100). O fim do processamento vira o "recebimento do envio".
   */
  private collectionPeriod(
    record: EvidenceRecord,
    captureInfo: CaptureInfo | undefined
  ): {
    mode: 'SERVER_CAPTURE' | 'CLIENT_UPLOAD' | 'REMOTE_BROWSER';
    startedAt?: Date;
    finishedAt?: Date;
    durationSeconds?: number;
    uploadedAt?: Date;
  } {
    if (captureInfo?.source === 'CLIENT_UPLOAD') {
      const startedAt = record.capturedAt;
      const durationMs = captureInfo.durationMs;
      const hasDuration = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0;
      return {
        mode: 'CLIENT_UPLOAD',
        startedAt,
        finishedAt: startedAt && hasDuration ? new Date(startedAt.getTime() + durationMs) : undefined,
        durationSeconds: hasDuration ? durationMs / 1000 : undefined,
        uploadedAt: record.finishedAt,
      };
    }
    // D117: gravação no navegador remoto; o período é o da gravação, medido pelo servidor
    // (`capturedAt` = início, `durationMs` = duração). startedAt/finishedAt incluem o Gravar e a conclusão
    if (captureInfo?.source === 'REMOTE_BROWSER' && record.capturedAt && typeof captureInfo.durationMs === 'number') {
      return {
        mode: 'REMOTE_BROWSER',
        startedAt: record.capturedAt,
        finishedAt: new Date(record.capturedAt.getTime() + captureInfo.durationMs),
        durationSeconds: captureInfo.durationMs / 1000,
      };
    }
    const startedAt = record.startedAt;
    const finishedAt = record.finishedAt ?? record.capturedAt;
    return {
      mode: 'SERVER_CAPTURE',
      startedAt,
      finishedAt,
      durationSeconds:
        startedAt && finishedAt ? Math.max(0, (finishedAt.getTime() - startedAt.getTime()) / 1000) : undefined,
    };
  }
}
