import { v4 as uuidv4 } from 'uuid';
import { IEmailQueue } from '../domain/IEmailQueue';
import { IPasswordResetTokenRepository } from '../domain/IPasswordResetTokenRepository';
import { IResetTokenService } from '../domain/IResetTokenService';
import { IUserRepository } from '../domain/IUserRepository';

export interface RequestPasswordResetDTO {
  email: string;
  requestedIp?: string;
}

export interface RequestPasswordResetConfig {
  /** Endereço da tela de redefinição, montado a partir de FRONTEND_URL (S8). Ex.: http://localhost:3000/redefinir-senha */
  resetPageUrl: string;
  /** Validade do link, em minutos (S4) */
  tokenTtlMinutes: number;
  /** Máximo de links por usuário a cada hora (S7) */
  maxRequestsPerHour: number;
}

/**
 * REQ 02 (C04): pedido do link de redefinição de senha.
 *
 * Termina do mesmo jeito para e-mail cadastrado ou não, e não devolve nada (S1): quem chama
 * não tem como saber se a conta existe. Acima do limite por hora, também não faz nada (S7).
 *
 * Princípios:
 * - S: só o pedido do link; a troca da senha é do ResetPasswordUseCase.
 * - D: depende de interfaces (usuários, tokens, gerador de token e fila de e-mails).
 */
export class RequestPasswordResetUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly tokenRepository: IPasswordResetTokenRepository,
    private readonly tokenService: IResetTokenService,
    private readonly emailQueue: IEmailQueue,
    private readonly config: RequestPasswordResetConfig
  ) {}

  public async execute(dto: RequestPasswordResetDTO): Promise<void> {
    const user = await this.userRepository.findByEmailIgnoringCase(dto.email);
    if (!user) return;

    const recentRequests = await this.tokenRepository.countRecentByUser(user.id, 60);
    if (recentRequests >= this.config.maxRequestsPerHour) return;

    // Só o link mais recente vale (S6)
    await this.tokenRepository.invalidateAllForUser(user.id);

    const { token, tokenHash } = this.tokenService.generate();
    await this.tokenRepository.create({
      id: uuidv4(),
      userId: user.id,
      tokenHash,
      ttlMinutes: this.config.tokenTtlMinutes,
      requestedIp: dto.requestedIp,
    });

    const resetUrl = new URL(this.config.resetPageUrl);
    resetUrl.searchParams.set('token', token);

    await this.emailQueue.enqueue({
      to: user.email,
      template: 'passwordReset',
      data: {
        name: user.name,
        resetUrl: resetUrl.toString(),
        expiresInMinutes: this.config.tokenTtlMinutes,
      },
    });
  }
}
