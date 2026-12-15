import { EvidenceRecord } from './EvidenceRecord';
import type { ManifestSource } from './EvidenceManifest';

/**
 * Dados da tentativa de captura que não são colunas próprias do registro (ADR 7, D10).
 * Ficam na coluna JSONB `metadata`, chave `capture`, como a referência interna (D09):
 * assim não é preciso migrar bancos já criados.
 */
export interface CaptureInfo {
  /** Código HTTP da resposta final da página principal. */
  httpStatus?: number;
  httpStatusText?: string;
  /** Endereço exibido no momento do print, depois dos redirecionamentos. */
  finalUrl?: string;
  /** Motivo da falha, para mostrar ao usuário. */
  failureReason?: string;
  /**
   * D98: vídeo (ou, D118, quadro da tela) coletado no navegador do usuário e enviado ao servidor (não
   * há resposta HTTP a conferir). D117: `REMOTE_BROWSER`, gravado pelo servidor no navegador remoto;
   * o código HTTP é o da primeira navegação da sessão. Sem `source`: captura pelo servidor.
   */
  source?: 'CLIENT_UPLOAD' | 'REMOTE_BROWSER';
  /**
   * D100 (só CLIENT_UPLOAD): IP de onde o servidor viu o upload chegar. Fica aqui, e não na coluna
   * `server_ip`, que é o IP do servidor da página capturada e é exibida como tal na tela e no PDF.
   */
  uploadedFromIp?: string;
  /**
   * D100 (CLIENT_UPLOAD): duração do vídeo declarada pelo cliente, em milissegundos.
   * D117 (REMOTE_BROWSER): duração medida pelo servidor.
   */
  durationMs?: number;
  /** D117 (REMOTE_BROWSER): quantos endereços foram visitados durante a gravação. */
  visitedUrlCount?: number;
}

const CAPTURE_INFO_KEY = 'capture';

export function readCaptureInfo(record: EvidenceRecord): CaptureInfo | undefined {
  const info = record.metadata?.[CAPTURE_INFO_KEY];
  return info && typeof info === 'object' ? (info as CaptureInfo) : undefined;
}

export function writeCaptureInfo(record: EvidenceRecord, info: CaptureInfo): void {
  record.metadata = { ...(record.metadata || {}), [CAPTURE_INFO_KEY]: info };
}

/**
 * Origem da coleta, com os valores do `source` do manifesto (D102): sem `source` no CaptureInfo,
 * quem coletou foi o servidor (captura de tela em alta, ou o vídeo do fallback oculto da D98).
 */
export function readCaptureSource(record: EvidenceRecord): ManifestSource {
  return readCaptureInfo(record)?.source ?? 'SERVER_CAPTURE';
}

/** Só uma resposta 2xx indica que a página pedida foi entregue (D10). */
export function isSuccessfulHttpStatus(status?: number): boolean {
  return typeof status === 'number' && status >= 200 && status <= 299;
}

/** Motivo de falha para uma resposta que não é 2xx, ou undefined se a resposta indica sucesso. */
export function describeHttpFailure(status?: number, statusText?: string): string | undefined {
  if (isSuccessfulHttpStatus(status)) return undefined;
  if (typeof status !== 'number') {
    return 'O servidor não devolveu uma resposta HTTP para a página, então não é possível confirmar o conteúdo capturado.';
  }
  const code = `${status}${statusText ? ` (${statusText})` : ''}`;
  if (status >= 400) {
    return `A página respondeu com o código HTTP ${code}. O conteúdo exibido é uma página de erro ou de bloqueio, não o conteúdo pedido.`;
  }
  return `A página terminou com o código HTTP ${code}, que não indica sucesso.`;
}
