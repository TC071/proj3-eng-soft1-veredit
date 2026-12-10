/**
 * REQ 14 (C15, Apêndice A): dados estruturados para geração do relatório PDF do registro.
 */
export interface RecordReportData {
  reportId: string;
  generatedAtUtc: string;
  recordId: string;
  title: string;
  internalReference?: string;
  responsibleUser: {
    id: string;
    name: string;
    cpf: string;
    oab?: string;
  };
  captureType: 'SCREENSHOT' | 'VIDEO';
  requestedUrl: string;
  finalUrl?: string;
  httpStatus?: number;
  serverIp?: string;
  startedAtUtc?: string;
  finishedAtUtc?: string;
  durationSeconds?: number;
  imageCount: number;
  videoCount: number;
  evidenceFileName: string;
  evidenceSizeBytes: number;
  evidenceSha256: string;
  manifestSha256?: string;
}

export interface GeneratedReport {
  reportId: string;
  fileName: string;
  mimeType: 'application/pdf';
  buffer: Buffer;
}

export class ReportUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReportUnavailableError';
  }
}

export class ReportIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReportIntegrityError';
  }
}
