import crypto from 'crypto';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';

/**
 * Implementação do cálculo de Hash SHA-256 (ADR 7).
 * Garante a integridade e cadeia de custódia das provas digitais.
 *
 * Obs.: no README (tabela SOLID) esta classe aparece como `HashIntegrityService`,
 * nome usado no planejamento. No código ela passou a se chamar `Sha256IntegrityHasher`,
 * que deixa explícito o algoritmo exigido pela ADR 7 e segue a interface IIntegrityHasher.
 */
export class Sha256IntegrityHasher implements IIntegrityHasher {
  public calculateHash(data: Buffer): string {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  public async calculateChunkedHash(chunks: Iterable<Buffer> | AsyncIterable<Buffer>): Promise<string> {
    const hash = crypto.createHash('sha256');
    for await (const chunk of chunks) {
      hash.update(chunk);
    }
    return hash.digest('hex');
  }

  public verifyHash(data: Buffer, expectedHash: string): boolean {
    const calculated = this.calculateHash(data);
    return calculated.toLowerCase() === expectedHash.toLowerCase();
  }
}

