import { RecordActor } from '../../domain/RecordActor';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { findOwnSession } from './findOwnSession';
import { RECORDING_CANCELLED, RemoteSessionTerminator } from './RemoteSessionTerminator';

/**
 * D117: encerra a sessão do usuário (cancelar, sair da tela). Uma gravação em andamento é jogada
 * fora e o crédito volta. O navegador fecha e o perfil temporário é apagado (D01).
 * - S: só encerra. - D: depende do registry e do RemoteSessionTerminator.
 */
export class CloseRemoteSessionUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly terminator: RemoteSessionTerminator
  ) {}

  async execute(input: RecordActor & { reason?: string }): Promise<void> {
    const entry = findOwnSession(this.registry, input);
    this.registry.remove(entry.id);
    await this.terminator.terminate(entry, input.reason ?? 'encerrada pelo usuário', RECORDING_CANCELLED);
  }
}
