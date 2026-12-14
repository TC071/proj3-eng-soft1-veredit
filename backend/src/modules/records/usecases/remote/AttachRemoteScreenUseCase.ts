import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { IRemoteScreen } from '../../domain/remote/IRemoteScreen';
import { RemoteSessionNotFoundError } from '../../domain/remote/RemoteSessionErrors';

/**
 * Spike D01: entrega ao canal ao vivo a tela da sessão do próprio usuário.
 * - I: devolve só IRemoteScreen (o canal não grava nem encerra). - D: depende só do registry.
 */
export class AttachRemoteScreenUseCase {
  constructor(private readonly registry: IRemoteSessionRegistry) {}

  execute(input: { ownerId: string }): { sessionId: string; screen: IRemoteScreen; viewport: { width: number; height: number } } {
    const entry = this.registry.findByOwner(input.ownerId);
    if (!entry) throw new RemoteSessionNotFoundError();
    this.registry.touch(entry.id);
    return { sessionId: entry.id, screen: entry.session, viewport: entry.session.viewport };
  }
}
