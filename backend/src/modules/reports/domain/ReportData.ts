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
  /** D116: alta (coleta pelo servidor) ou baixa (coleta pelo navegador do usuário). */
  integrityLevel: 'HIGH' | 'LOW';
  /**
   * D98: `SERVER_CAPTURE` (o servidor abriu a página) ou `CLIENT_UPLOAD` (vídeo gravado no navegador
   * do usuário e enviado). No CLIENT_UPLOAD, início/fim/duração são os da gravação, declarados pelo
   * cliente, e o IP é o de onde o envio chegou (`uploadedFromIp`), não um IP de servidor de coleta.
   */
  collectionMode: 'SERVER_CAPTURE' | 'CLIENT_UPLOAD' | 'REMOTE_BROWSER';
  /** REMOTE_BROWSER (D117): quantos endereços foram visitados na gravação (a lista vai no manifesto). */
  visitedUrlCount?: number;
  /** No CLIENT_UPLOAD: endereço declarado pelo usuário (não verificado). */
  requestedUrl: string;
  finalUrl?: string;
  httpStatus?: number;
  serverIp?: string;
  /** CLIENT_UPLOAD (D100): IP de onde o servidor viu o envio chegar. */
  uploadedFromIp?: string;
  /** CLIENT_UPLOAD: instante em que o servidor concluiu o recebimento do envio. */
  uploadedAtUtc?: string;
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
