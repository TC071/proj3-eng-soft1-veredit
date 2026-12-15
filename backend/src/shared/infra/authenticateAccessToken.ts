import { IAuthTokenVerifier } from '../../modules/identity/domain/IAuthTokenVerifier';
import { ITokenRevocationList } from '../../modules/identity/domain/ITokenRevocationList';
import { AuthenticatedUser } from '../../modules/identity/domain/TokenPayload';

export type AccessTokenCheck =
  | { ok: true; user: AuthenticatedUser }
  /** invalid: assinatura ou validade; revoked: logout, troca de organização ou senha nova; unavailable: lista fora. */
  | { ok: false; reason: 'invalid' | 'revoked' | 'unavailable'; error?: unknown };

/**
 * C17 + E-10 + E-03 (D71), extraído na D117: a regra única de autenticação do token de acesso,
 * usada pelo `authMiddleware` (HTTP) e pelo canal WebSocket do navegador remoto.
 * Confere a assinatura e a validade, depois a lista de bloqueio, que devolve o papel ATUAL na
 * organização ativa do token (null se a pessoa saiu dela, D72). Se a lista não puder ser
 * consultada, o resultado é `unavailable`: na dúvida, um token revogado não passa.
 */
export async function authenticateAccessToken(
  tokenVerifier: IAuthTokenVerifier,
  revocationList: ITokenRevocationList,
  rawToken: string
): Promise<AccessTokenCheck> {
  const token = tokenVerifier.verifyToken(rawToken);
  if (!token) return { ok: false, reason: 'invalid' };
  try {
    const session = await revocationList.checkSession(token);
    if (session.revoked) return { ok: false, reason: 'revoked' };
    return { ok: true, user: { ...token, organizationRole: session.organizationRole } };
  } catch (error) {
    return { ok: false, reason: 'unavailable', error };
  }
}
