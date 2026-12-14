import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteSessionNotFoundError } from '../../domain/remote/RemoteSessionErrors';

/**
 * Spike D01: encerra a sessão do usuário (fecha o navegador e apaga o perfil temporário).
 * - S: só encerra. - D: depende só do registry.
 */
export class CloseRemoteSessionUseCase {
  constructor(private readonly registry: IRemoteSessionRegistry) {}

  async execute(input: { ownerId: string; reason?: string }): Promise<void> {
    const entry = this.registry.findByOwner(input.ownerId);
    if (!entry) throw new RemoteSessionNotFoundError();
    this.registry.remove(entry.id);
    await entry.session.close(input.reason ?? 'encerrada pelo usuário');
  }
}
