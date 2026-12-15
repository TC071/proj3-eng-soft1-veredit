import { EvidenceRecord } from './EvidenceRecord';
import { IntegrityLevel } from './IntegrityLevel';

/**
 * Manifesto da coleta (ADR 7, C12, item C-09): um JSON gerado junto com o PNG que descreve
 * como, quando e de onde a evidência foi coletada. O hash SHA-256 do próprio manifesto fica
 * no registro; como o manifesto contém o hash do PNG, conferir o manifesto confere o conjunto.
 *
 * Não entram no manifesto dados que o usuário pode editar depois (referência interna, título):
 * o manifesto descreve só a coleta, e não muda depois de gerado.
 */
export type ManifestSource = 'SERVER_CAPTURE' | 'CLIENT_UPLOAD' | 'REMOTE_BROWSER';

export interface EvidenceManifest {
  manifestVersion: 1;
  generator: 'Veridit';
  /**
   * D98: quem coletou a evidência. `SERVER_CAPTURE` (padrão, manifestos antigos sem o campo):
   * o servidor navegou e carimbou IP/cabeçalhos. `CLIENT_UPLOAD`: o navegador do usuário gravou
   * o vídeo e o servidor só recebeu os bytes, sem testemunhar a coleta. `REMOTE_BROWSER` (D117): o
   * usuário navegou num navegador que roda no servidor, e o servidor gravou o que esse navegador mostrou.
   */
  source?: ManifestSource;
  /**
   * D116: nível de integridade do registro. Ausente nos manifestos anteriores à D116 (o nível sai do
   * `source`: SERVER_CAPTURE é alta, CLIENT_UPLOAD é baixa).
   */
  integrityLevel?: IntegrityLevel;
  recordId: string;
  captureType: string;
  /**
   * SERVER_CAPTURE: endereço pedido pelo usuário, que o servidor abriu. Presente em todos os
   * manifestos SERVER_CAPTURE (inclusive os antigos, sem `source`). D102: o CLIENT_UPLOAD não usa
   * este campo, e sim `declaredTargetUrl`, porque o servidor não abriu o endereço.
   */
  requestedUrl?: string;
  /** Endereço exibido no momento do print, depois dos redirecionamentos. */
  finalUrl?: string;
  httpStatus?: number;
  httpStatusText?: string;
  /** Data e hora da coleta, em UTC (ISO 8601). No CLIENT_UPLOAD é a data informada pelo cliente. */
  capturedAtUtc: string;
  /** CLIENT_UPLOAD: endereço que o usuário declarou ter gravado (informado, não verificado). */
  declaredTargetUrl?: string;
  /** CLIENT_UPLOAD: instante em que o servidor recebeu o arquivo (UTC, carimbado pelo servidor). */
  uploadedAtUtc?: string;
  /** CLIENT_UPLOAD: IP de onde o servidor viu o upload chegar. */
  uploadedFromIp?: string;
  /** CLIENT_UPLOAD: User-Agent do navegador que enviou o arquivo. */
  clientUserAgent?: string;
  /**
   * CLIENT_UPLOAD: duração do vídeo declarada pelo cliente, em milissegundos.
   * REMOTE_BROWSER: duração medida pelo servidor.
   */
  durationMs?: number;
  /** REMOTE_BROWSER: início e fim da gravação, pelo relógio do servidor (UTC). */
  recordingStartedAtUtc?: string;
  recordingStoppedAtUtc?: string;
  /**
   * REMOTE_BROWSER: endereço aberto no início da gravação e os visitados durante ela, com o horário
   * do servidor. `httpStatus`, `responseHeaders` e `serverIp` são os da resposta principal da
   * primeira navegação da sessão (o endereço do registro).
   */
  visitedUrls?: { url: string; atUtc: string }[];
  /** IP do servidor que respondeu a página capturada. */
  serverIp?: string;
  browser?: {
    userAgent: string;
    viewport?: { width: number; height: number };
  };
  /** Cabeçalhos enviados pelo Veridit ao pedir a página (sem cookie/authorization), em ordem alfabética. */
  requestHeaders?: Record<string, string>;
  /** Cabeçalhos HTTP da resposta da página, em ordem alfabética. */
  responseHeaders?: Record<string, string>;
  evidence: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  };
}

/**
 * D102: tipos de retorno dos construtores de manifesto. `source` é obrigatório em cada um (só os
 * manifestos antigos, já gravados, não têm o campo), e cada modo exige o endereço que lhe cabe:
 * um terceiro modo precisa declarar o próprio tipo em vez de esquecer o `source`.
 */
export type ServerCaptureManifest = EvidenceManifest & {
  source: 'SERVER_CAPTURE';
  integrityLevel: 'HIGH';
  requestedUrl: string;
};
export type ClientUploadManifest = EvidenceManifest & {
  source: 'CLIENT_UPLOAD';
  integrityLevel: 'LOW';
  declaredTargetUrl: string;
  requestedUrl?: never;
};

export type RemoteBrowserManifest = EvidenceManifest & {
  source: 'REMOTE_BROWSER';
  integrityLevel: 'HIGH';
  requestedUrl: string;
  recordingStartedAtUtc: string;
  recordingStoppedAtUtc: string;
  durationMs: number;
  visitedUrls: { url: string; atUtc: string }[];
};

/** Onde o manifesto foi guardado e o hash dele (coluna JSONB `metadata`, chave `manifest`). */
export interface ManifestInfo {
  filePath: string;
  sha256: string;
}

const MANIFEST_INFO_KEY = 'manifest';

/** Nome do arquivo de evidência no download (PNG para captura de tela, WebM para vídeo). */
export function evidenceDownloadName(recordId: string, mimeType?: string): string {
  const ext = mimeType === 'video/webm' ? 'webm' : 'png';
  return `evidencia_${recordId}.${ext}`;
}

export function manifestDownloadName(recordId: string): string {
  return `manifesto_${recordId}.json`;
}

/**
 * Serializa o manifesto de forma determinística (ordem fixa dos campos, cabeçalhos ordenados,
 * UTF-8, quebra de linha no fim). Os bytes gerados aqui são exatamente os guardados e baixados.
 *
 * D98: a ordem das chaves depende de `source`. A ordem é a de construção do objeto pelo chamador
 * (cada modo monta o seu manifesto sempre na mesma sequência) e os cabeçalhos, quando existem,
 * vão ordenados. Chaves `undefined` não entram no JSON; no modo CLIENT_UPLOAD não há cabeçalhos
 * HTTP, IP do servidor, status nem endereço final.
 */
export function serializeManifest(manifest: EvidenceManifest): Buffer {
  const sorted = (headers: Record<string, string>) =>
    Object.fromEntries(Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)));
  const normalized: EvidenceManifest = { ...manifest };
  if (manifest.requestHeaders) normalized.requestHeaders = sorted(manifest.requestHeaders);
  if (manifest.responseHeaders) normalized.responseHeaders = sorted(manifest.responseHeaders);
  return Buffer.from(`${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
}

export function readManifestInfo(record: EvidenceRecord): ManifestInfo | undefined {
  const info = record.metadata?.[MANIFEST_INFO_KEY];
  return info && typeof info === 'object' && info.filePath && info.sha256 ? (info as ManifestInfo) : undefined;
}

export function writeManifestInfo(record: EvidenceRecord, info: ManifestInfo | undefined): void {
  const metadata = { ...(record.metadata || {}) };
  if (info) metadata[MANIFEST_INFO_KEY] = info;
  else delete metadata[MANIFEST_INFO_KEY];
  record.metadata = metadata;
}
