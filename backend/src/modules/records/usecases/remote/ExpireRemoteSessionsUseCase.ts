import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';

/**
 * Spike D01: fecha as sessões vencidas (5 min sem uso ou 15 min no total). Chamado por um timer.
 * - S: só aplica o tempo limite. - D: depende só do registry.
 */
export class ExpireRemoteSessionsUseCase {
  constructor(private readonly registry: IRemoteSessionRegistry) {}

  async execute(): Promise<number> {
    const expired = this.registry.takeExpired();
    await Promise.all(expired.map((entry) => entry.session.close('tempo limite').catch(() => {})));
    return expired.length;
  }
}
