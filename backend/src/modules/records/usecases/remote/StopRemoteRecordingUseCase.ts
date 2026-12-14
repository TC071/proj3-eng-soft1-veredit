import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteSessionNotFoundError } from '../../domain/remote/RemoteSessionErrors';
import { RemoteRecordingResult } from '../../domain/remote/RemoteTypes';

/**
 * Spike D01 (pergunta 002): para a gravação e devolve o WebM e as URLs visitadas.
 * - S: só para. - I: usa só a parte IRemoteRecorder da sessão.
 */
export class StopRemoteRecordingUseCase {
  constructor(private readonly registry: IRemoteSessionRegistry) {}

  async execute(input: { ownerId: string }): Promise<RemoteRecordingResult> {
    const entry = this.registry.findByOwner(input.ownerId);
    if (!entry) throw new RemoteSessionNotFoundError();
    this.registry.touch(entry.id);
    return entry.session.stopRecording();
  }
}
