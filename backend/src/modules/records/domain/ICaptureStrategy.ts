export interface CaptureResult {
  buffer: Buffer;
  serverIp?: string;
  httpHeaders?: Record<string, string>;
  capturedAt: Date;
  mimeType: string;
  /** Código HTTP da resposta final da página principal, depois dos redirecionamentos. */
  httpStatus?: number;
  httpStatusText?: string;
  /** Endereço exibido no momento do print (pode diferir do pedido por causa de redirecionamentos). */
  finalUrl?: string;
  /** Identificação do navegador usado na coleta, para o manifesto (C-09). */
  browser?: {
    userAgent: string;
    viewport?: { width: number; height: number };
  };
  /** Cabeçalhos enviados na requisição da página principal, sem cookies nem credenciais. */
  requestHeaders?: Record<string, string>;
}

/**
 * Interface para estratégias de captura automatizada em navegador headless.
 * Princípios SOLID:
 * - O (Open/Closed): O sistema pode ser estendido com novas estratégias (vídeo, full-page) sem alterar os Use Cases.
 * - L (Liskov Substitution): Qualquer implementação (PuppeteerScreenshot, PlaywrightScreenshot) deve ser intercambiável.
 */
export interface ICaptureStrategy {
  capture(url: string): Promise<CaptureResult>;
}

