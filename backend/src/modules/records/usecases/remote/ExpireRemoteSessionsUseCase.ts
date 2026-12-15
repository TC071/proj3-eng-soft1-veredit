import { IClock, systemClock } from '../../domain/remote/IClock';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { CompleteRemoteRecordingUseCase } from './CompleteRemoteRecordingUseCase';
import { RemoteSessionTerminator } from './RemoteSessionTerminator';

/** Folga depois do tempo máximo para a tela concluir a gravação sozinha, antes de o servidor concluir. */
const OVERDUE_GRACE_MS = 10_000;

/**
 * D117: manutenção periódica das sessões (chamada por um timer do server.ts).
 * 1. Gravação que passou do tempo máximo (o vídeo já parou ali) e que a tela não concluiu (fechou a
 *    aba, caiu a rede): o servidor conclui como evidência, em nome de quem começou a gravar.
 * 2. Sessão vencida (5 min sem uso, 15 min no total) ou com o navegador caído: é destruída, e uma
 *    gravação dela é descartada com estorno.
 * - S: só aplica os tempos. - D: registry, relógio e casos de uso irmãos.
 */
export class ExpireRemoteSessionsUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly terminator: RemoteSessionTerminator,
    private readonly completeRecording: CompleteRemoteRecordingUseCase,
    private readonly maxRecordingMs: number,
    private readonly clock: IClock = systemClock
  ) {}

  async execute(): Promise<{ completed: number; expired: number }> {
    const now = this.clock.nowMs();
    const overdue = this.registry
      .list()
      .filter((entry) => entry.recording && !entry.session.isClosed() && now - entry.recording.startedAtMs >= this.maxRecordingMs + OVERDUE_GRACE_MS);
    let completed = 0;
    for (const entry of overdue) {
      try {
        await this.completeRecording.complete(entry);
        completed++;
      } catch {
        // já estornado e registrado no log pelo caso de uso
      }
    }

    const expired = this.registry.takeExpired();
    await Promise.all(expired.map((entry) => this.terminator.terminate(entry, 'tempo limite')));
    return { completed, expired: expired.length };
  }
}
