import { IRecordRepository } from '../../records/domain/IRecordRepository';
import { IStorageProvider } from '../../records/domain/IStorageProvider';
import { RecordActor } from '../../records/domain/RecordActor';
import { RecordNotFoundError } from '../../records/domain/RecordNotFoundError';
import {
  evidenceDownloadName,
  manifestDownloadName,
  readManifestInfo,
} from '../../records/domain/EvidenceManifest';
import { IZipPackager, ZipEntry } from '../domain/IZipPackager';
import { INTEGRITY_LEVEL_LABELS } from '../../records/domain/IntegrityLevel';
import { GenerateRecordReportUseCase } from './GenerateRecordReportUseCase';

export interface GeneratedZip {
  fileName: string;
  mimeType: 'application/zip';
  buffer: Buffer;
}

/**
 * REQ 15 (C16 + C12, ADR 7, SOLID — S e D):
 * Empacota em um único arquivo `.zip` a evidência capturada (PNG/WebM), o manifesto JSON
 * da coleta e o relatório PDF (REQ 14), após conferir os hashes SHA-256 originais.
 */
export class GenerateRecordZipUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly storageProvider: IStorageProvider,
    private readonly generateReportUseCase: GenerateRecordReportUseCase,
    private readonly zipPackager: IZipPackager
  ) {}

  public async execute(recordId: string, actor: RecordActor): Promise<GeneratedZip> {
    // 1. Gera o relatório PDF (que já valida acesso, status COMPLETED e integridade SHA-256)
    const report = await this.generateReportUseCase.execute(recordId, actor);

    // 2. Recupera os arquivos originais verificados
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    const record = accessible?.record;
    if (!record || !record.filePath) throw new RecordNotFoundError();

    const mimeType = record.captureType === 'VIDEO' ? 'video/webm' : 'image/png';
    const evidenceBytes = await this.storageProvider.read(record.filePath);

    const entries: ZipEntry[] = [
      { name: evidenceDownloadName(record.id, mimeType), content: evidenceBytes },
      { name: report.fileName, content: report.buffer },
    ];

    const manifestInfo = readManifestInfo(record);
    if (manifestInfo) {
      const manifestBytes = await this.storageProvider.read(manifestInfo.filePath);
      entries.push({ name: manifestDownloadName(record.id), content: manifestBytes });
    }

    // D116: o nível de integridade acompanha o pacote, legível sem abrir o PDF
    const level = INTEGRITY_LEVEL_LABELS[record.integrityLevel];
    entries.push({
      name: 'NIVEL_DE_INTEGRIDADE.txt',
      content: Buffer.from(`${level.label}\n\n${level.explanation}\n\nRegistro ${record.id}\n`, 'utf8'),
    });

    const buffer = await this.zipPackager.pack(entries);
    return {
      fileName: `registro_${record.id}.zip`,
      mimeType: 'application/zip',
      buffer,
    };
  }
}
