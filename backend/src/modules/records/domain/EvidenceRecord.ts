import { IntegrityLevel, defaultIntegrityLevel } from './IntegrityLevel';

export type RecordStatus = 'PENDING' | 'CAPTURING' | 'COMPLETED' | 'FAILED';
export type CaptureType = 'SCREENSHOT' | 'VIDEO';

export interface EvidenceRecordProps {
  id: string;
  /** Quem capturou: o "usuário responsável pelo registro" (Apêndice A, REQ 13). */
  userId: string;
  /** Organização dona do registro (D65). Nunca muda. */
  organizationId: string;
  targetUrl: string;
  status: RecordStatus;
  captureType: CaptureType;
  /**
   * D116: alta (o servidor coletou) ou baixa (o navegador do usuário coletou). Escolhido na criação e
   * imutável. Sem valor, o padrão do tipo (`defaultIntegrityLevel`).
   */
  integrityLevel?: IntegrityLevel;
  /** Título do registro (Apêndice A, REQ 08). Obrigatório nos registros novos; ausente nos anteriores ao C-15. Não entra no hash. */
  title?: string;
  /** Identificação livre do usuário (ex.: nº do processo, cliente). Não faz parte da prova nem do hash. */
  internalReference?: string;
  filePath?: string;
  sha256Hash?: string;
  serverIp?: string;
  capturedAt?: Date;
  /** Início da captura (Apêndice A, REQ 12 e 13). */
  startedAt?: Date;
  /** Fim da captura, com sucesso ou falha (Apêndice A, REQ 12 e 13). */
  finishedAt?: Date;
  httpHeaders?: Record<string, string>;
  metadata?: Record<string, any>;
  createdAt?: Date;
  updatedAt?: Date;
}

export class EvidenceRecord {
  public readonly id: string;
  public readonly userId: string;
  public readonly organizationId: string;
  public readonly targetUrl: string;
  public status: RecordStatus;
  public readonly captureType: CaptureType;
  public readonly integrityLevel: IntegrityLevel;
  public readonly title?: string;
  public readonly internalReference?: string;
  public filePath?: string;
  public sha256Hash?: string;
  public serverIp?: string;
  public capturedAt?: Date;
  public startedAt?: Date;
  public finishedAt?: Date;
  public httpHeaders?: Record<string, string>;
  public metadata?: Record<string, any>;
  public readonly createdAt: Date;
  public updatedAt: Date;

  constructor(props: EvidenceRecordProps) {
    this.id = props.id;
    this.userId = props.userId;
    this.organizationId = props.organizationId;
    this.targetUrl = props.targetUrl;
    this.status = props.status;
    this.captureType = props.captureType;
    this.integrityLevel = props.integrityLevel ?? defaultIntegrityLevel(props.captureType);
    this.title = props.title;
    this.internalReference = props.internalReference;
    this.filePath = props.filePath;
    this.sha256Hash = props.sha256Hash;
    this.serverIp = props.serverIp;
    this.capturedAt = props.capturedAt;
    this.startedAt = props.startedAt;
    this.finishedAt = props.finishedAt;
    this.httpHeaders = props.httpHeaders;
    this.metadata = props.metadata;
    this.createdAt = props.createdAt || new Date();
    this.updatedAt = props.updatedAt || new Date();
  }

  /**
   * `serverIp` é o IP do servidor que respondeu a página capturada. D100: no envio de vídeo pelo
   * navegador (CLIENT_UPLOAD) não há servidor testemunha, então vai `undefined` (coluna `server_ip`
   * NULL); o IP de quem enviou fica no CaptureInfo e no manifesto, não nesta coluna.
   */
  public markAsCompleted(
    filePath: string,
    sha256Hash: string,
    serverIp: string | undefined,
    capturedAt: Date,
    httpHeaders?: Record<string, string>
  ): void {
    this.status = 'COMPLETED';
    this.filePath = filePath;
    this.sha256Hash = sha256Hash;
    this.serverIp = serverIp;
    this.capturedAt = capturedAt;
    this.httpHeaders = httpHeaders;
    this.finish();
  }

  public markAsFailed(): void {
    this.status = 'FAILED';
    this.finish();
  }

  /** Fim da captura, nunca antes do início (o banco confere: finished_at >= started_at). */
  private finish(): void {
    const now = new Date();
    this.updatedAt = now;
    this.finishedAt = this.startedAt && this.startedAt > now ? this.startedAt : now;
  }
}

