import jwt, { JwtPayload } from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { ITokenGenerator } from '../domain/ITokenGenerator';
import { IAuthTokenVerifier } from '../domain/IAuthTokenVerifier';
import { TokenPayload, VerifiedToken } from '../domain/TokenPayload';
import { env } from '../../../config/env';

/**
 * Implementação JWT das duas interfaces de token. A mesma instância é injetada
 * no LoginUseCase (como ITokenGenerator) e no authMiddleware (como IAuthTokenVerifier).
 */
export class JwtTokenService implements ITokenGenerator, IAuthTokenVerifier {
  public generateToken(payload: TokenPayload): string {
    // jwtid: identificador único, usado pela lista de bloqueio no logout (E-10)
    return jwt.sign({ userId: payload.userId, email: payload.email, role: payload.role }, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn as any,
      jwtid: uuidv4(),
    });
  }

  public verifyToken(token: string): VerifiedToken | null {
    try {
      const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload & TokenPayload;
      if (typeof decoded.jti !== 'string' || typeof decoded.iat !== 'number' || typeof decoded.exp !== 'number') return null;
      return {
        userId: decoded.userId,
        email: decoded.email,
        role: decoded.role,
        jti: decoded.jti,
        issuedAt: new Date(decoded.iat * 1000),
        expiresAt: new Date(decoded.exp * 1000),
      };
    } catch {
      return null;
    }
  }
}

