import jwt from 'jsonwebtoken';
import { ITokenGenerator } from '../domain/ITokenGenerator';
import { IAuthTokenVerifier } from '../domain/IAuthTokenVerifier';
import { TokenPayload } from '../domain/TokenPayload';
import { env } from '../../../config/env';

/**
 * Implementação JWT das duas interfaces de token. A mesma instância é injetada
 * no LoginUseCase (como ITokenGenerator) e no authMiddleware (como IAuthTokenVerifier).
 */
export class JwtTokenService implements ITokenGenerator, IAuthTokenVerifier {
  public generateToken(payload: TokenPayload): string {
    return jwt.sign(payload, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn as any,
    });
  }

  public verifyToken(token: string): TokenPayload | null {
    try {
      const decoded = jwt.verify(token, env.jwtSecret) as TokenPayload;
      return decoded;
    } catch {
      return null;
    }
  }
}

