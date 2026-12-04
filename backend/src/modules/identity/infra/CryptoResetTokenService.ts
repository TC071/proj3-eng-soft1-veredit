import { createHash, randomBytes } from 'crypto';
import { GeneratedResetToken, IResetTokenService } from '../domain/IResetTokenService';

/** 32 bytes = 256 bits de aleatoriedade: impossível de adivinhar (S2). */
const TOKEN_BYTES = 32;

/** C04: tokens com o gerador criptográfico do Node e hash SHA-256 em hexadecimal (64 caracteres). */
export class CryptoResetTokenService implements IResetTokenService {
  public generate(): GeneratedResetToken {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    return { token, tokenHash: this.hash(token) };
  }

  public hash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }
}
