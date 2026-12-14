import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteSessionNotFoundError } from '../../domain/remote/RemoteSessionErrors';
import { RemoteInputEvent } from '../../domain/remote/RemoteTypes';
import { assertRemoteNavigationAllowed } from './remoteNavigationPolicy';

/**
 * Spike D01: leva um evento do usuário (mouse, tecla, texto, navegação) ao navegador dele.
 * Só o dono da sessão chega aqui (o gateway passa o userId do token). Navegação passa pela
 * política de URL antes de sair. Nada do conteúdo do evento é registrado em log.
 * - S: só repassa. - D: registry e política são interfaces.
 */
export class RelayRemoteInputUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly urlPolicy: ITargetUrlPolicy
  ) {}

  async execute(input: { ownerId: string; event: RemoteInputEvent }): Promise<void> {
    const entry = this.registry.findByOwner(input.ownerId);
    if (!entry) throw new RemoteSessionNotFoundError();
    this.registry.touch(entry.id);
    if (input.event.type === 'navigate') {
      await assertRemoteNavigationAllowed(this.urlPolicy, input.event.url);
    }
    await entry.session.dispatch(input.event);
  }
}
