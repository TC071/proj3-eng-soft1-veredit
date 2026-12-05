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
    // sv: versão das sessões do usuário, conferida a cada requisição (D57)
    const claims = { userId: payload.userId, email: payload.email, accountType: payload.accountType, sv: payload.sessionVersion };
    return jwt.sign(claims, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn as any,
      jwtid: uuidv4(),
    });
  }

  public verifyToken(token: string): VerifiedToken | null {
    try {
      const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload & Omit<TokenPayload, 'sessionVersion'> & { sv?: unknown };
      // Sem jti (D54) ou sem sv (D57), o token não poderia ser revogado: é recusado
      if (typeof decoded.jti !== 'string' || typeof decoded.exp !== 'number' || !Number.isInteger(decoded.sv)) return null;
      // E-01: tokens de antes da troca de role por accountType são recusados (D62)
      if (typeof decoded.accountType !== 'string') return null;
      return {
        userId: decoded.userId,
        email: decoded.email,
        accountType: decoded.accountType,
        jti: decoded.jti,
        sessionVersion: decoded.sv as number,
        expiresAt: new Date(decoded.exp * 1000),
      };
    } catch {
      return null;
    }
  }
}

