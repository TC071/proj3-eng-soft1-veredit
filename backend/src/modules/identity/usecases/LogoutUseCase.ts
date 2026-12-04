import { ITokenRevocationList } from '../domain/ITokenRevocationList';
import { VerifiedToken } from '../domain/TokenPayload';

/**
 * REQ 04 (C03, E-10): sair do sistema. O token usado na requisição vai para a lista de
 * bloqueio até expirar; a partir daí, qualquer requisição com ele recebe 401.
 */
export class LogoutUseCase {
  constructor(private readonly revocationList: ITokenRevocationList) {}

  public async execute(token: VerifiedToken): Promise<void> {
    await this.revocationList.revoke(token.jti, token.userId, token.expiresAt);
  }
}
