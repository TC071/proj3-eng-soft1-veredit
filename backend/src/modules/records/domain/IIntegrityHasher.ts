/**
 * Interface para cálculo e verificação de hash criptográfico de evidências (ADR 7).
 * Princípios SOLID:
 * - S (Single Responsibility): Foco exclusivo em integridade criptográfica.
 * - I (Interface Segregation): Contrato limpo com métodos essenciais de hash.
 */
export interface IIntegrityHasher {
  calculateHash(data: Buffer): string;
  /**
   * ADR 7 + REQ 09: calcula o SHA-256 por partes (chunks) para vídeos e arquivos grandes,
   * sem precisar concatenar tudo antes de iniciar o hashing.
   */
  calculateChunkedHash?(chunks: Iterable<Buffer> | AsyncIterable<Buffer>): Promise<string>;
  verifyHash(data: Buffer, expectedHash: string): boolean;
}

