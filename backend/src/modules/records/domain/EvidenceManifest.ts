import { EvidenceRecord } from './EvidenceRecord';

/**
 * Manifesto da coleta (ADR 7, C12, item C-09): um JSON gerado junto com o PNG que descreve
 * como, quando e de onde a evidência foi coletada. O hash SHA-256 do próprio manifesto fica
 * no registro; como o manifesto contém o hash do PNG, conferir o manifesto confere o conjunto.
 *
 * Não entram no manifesto dados que o usuário pode editar depois (referência interna, título):
 * o manifesto descreve só a coleta, e não muda depois de gerado.
 */
export interface EvidenceManifest {
  manifestVersion: 1;
  generator: 'Veridit';
  recordId: string;
  captureType: string;
  /** Endereço pedido pelo usuário. */
  requestedUrl: string;
  /** Endereço exibido no momento do print, depois dos redirecionamentos. */
  finalUrl?: string;
  httpStatus?: number;
  httpStatusText?: string;
  /** Data e hora da coleta, em UTC (ISO 8601). */
  capturedAtUtc: string;
  /** IP do servidor que respondeu a página capturada. */
  serverIp?: string;
  browser?: {
    userAgent: string;
    viewport?: { width: number; height: number };
  };
  /** Cabeçalhos enviados pelo Veridit ao pedir a página (sem cookie/authorization), em ordem alfabética. */
  requestHeaders: Record<string, string>;
  /** Cabeçalhos HTTP da resposta da página, em ordem alfabética. */
  responseHeaders: Record<string, string>;
  evidence: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  };
}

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
 */
export function serializeManifest(manifest: EvidenceManifest): Buffer {
  const sorted = (headers: Record<string, string>) =>
    Object.fromEntries(Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)));
  const normalized: EvidenceManifest = {
    ...manifest,
    requestHeaders: sorted(manifest.requestHeaders),
    responseHeaders: sorted(manifest.responseHeaders),
  };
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
