import { IEmailQueue } from '../domain/IEmailQueue';
import { InvalidResetTokenError } from '../domain/InvalidResetTokenError';
import { IPasswordHasher } from '../domain/IPasswordHasher';
import { IPasswordResetTokenRepository } from '../domain/IPasswordResetTokenRepository';
import { IResetTokenService } from '../domain/IResetTokenService';
import { ITokenRevocationList } from '../domain/ITokenRevocationList';
import { IUserRepository } from '../domain/IUserRepository';

export interface ResetPasswordDTO {
  token: string;
  newPassword: string;
}

/**
 * REQ 02 (C04): definição da nova senha a partir do link recebido por e-mail.
 *
 * 1. Usa o token (uso único, S5). Inválido, usado, substituído ou expirado → InvalidResetTokenError.
 * 2. Derruba as sessões abertas: todo token de acesso emitido até agora deixa de valer,
 *    em qualquer dispositivo (D48). Vem antes da troca: se a troca falhar, o pior caso é
 *    o usuário ter que entrar de novo, e nunca uma sessão antiga sobreviver à senha nova.
 * 3. Grava o novo hash da senha (bcrypt).
 * 4. Invalida qualquer outro link do usuário (S6).
 * 5. Enfileira o aviso "sua senha foi alterada" (S12).
 *
 * O token é usado antes de a senha ser gravada: se a gravação falhar, o link fica gasto e o
 * usuário pede outro. Assim o mesmo link nunca troca a senha duas vezes.
 */
export class ResetPasswordUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly tokenRepository: IPasswordResetTokenRepository,
    private readonly tokenService: IResetTokenService,
    private readonly passwordHasher: IPasswordHasher,
    private readonly emailQueue: IEmailQueue,
    private readonly revocationList: ITokenRevocationList,
    private readonly now: () => Date = () => new Date()
  ) {}

  public async execute(dto: ResetPasswordDTO): Promise<void> {
    const userId = await this.tokenRepository.consume(this.tokenService.hash(dto.token));
    if (!userId) throw new InvalidResetTokenError();

    const user = await this.userRepository.findById(userId);
    if (!user) throw new InvalidResetTokenError();

    const passwordHash = await this.passwordHasher.hash(dto.newPassword);
    const changedAt = this.now();
    await this.revocationList.revokeAllForUser(user.id, changedAt);
    await this.userRepository.updatePassword(user.id, passwordHash);
    await this.tokenRepository.invalidateAllForUser(user.id);

    await this.emailQueue.enqueue({
      to: user.email,
      template: 'passwordChanged',
      data: { name: user.name, changedAt: changedAt.toISOString() },
    });
  }
}
