import { v4 as uuidv4 } from 'uuid';
import { IRecordRepository } from '../../records/domain/IRecordRepository';
import { IStorageProvider } from '../../records/domain/IStorageProvider';
import { IIntegrityHasher } from '../../records/domain/IIntegrityHasher';
import { IUserDirectory } from '../../records/domain/IUserDirectory';
import { RecordActor } from '../../records/domain/RecordActor';
import { RecordNotFoundError } from '../../records/domain/RecordNotFoundError';
import { readCaptureInfo } from '../../records/domain/CaptureInfo';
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
    const startedAt = record.startedAt;
    const finishedAt = record.finishedAt ?? record.capturedAt;
    const durationSeconds =
      startedAt && finishedAt ? Math.max(0, (finishedAt.getTime() - startedAt.getTime()) / 1000) : undefined;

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
      requestedUrl: record.targetUrl,
      finalUrl: captureInfo?.finalUrl,
      httpStatus: captureInfo?.httpStatus,
      serverIp: record.serverIp,
      startedAtUtc: startedAt?.toISOString(),
      finishedAtUtc: finishedAt?.toISOString(),
      durationSeconds,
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
}
