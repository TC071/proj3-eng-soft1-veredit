import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';
import { RecordActor } from '../../domain/RecordActor';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteInputEvent } from '../../domain/remote/RemoteTypes';
import { findOwnSession } from './findOwnSession';
import { assertRemoteNavigationAllowed } from './remoteNavigationPolicy';

/**
 * D117: leva um evento do usuário (mouse, tecla, texto, navegação) ao navegador dele.
 * Só o dono da sessão chega aqui (o gateway passa o usuário do token). Navegação passa pela
 * política de URL antes de sair. Nada do conteúdo do evento é registrado em log (LGPD: o que o
 * usuário digita, inclusive senhas, passa pelo servidor sem ficar guardado).
 * - S: só repassa. - D: registry e política são interfaces.
 */
export class RelayRemoteInputUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly urlPolicy: ITargetUrlPolicy
  ) {}

  async execute(input: RecordActor & { event: RemoteInputEvent }): Promise<void> {
    const entry = findOwnSession(this.registry, input);
    this.registry.touch(entry.id);
    if (input.event.type === 'navigate') {
      await assertRemoteNavigationAllowed(this.urlPolicy, input.event.url);
    }
    await entry.session.dispatch(input.event);
  }
}
