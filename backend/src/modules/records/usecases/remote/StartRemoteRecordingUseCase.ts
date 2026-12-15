import { CaptureFailedError } from '../../domain/CaptureFailedError';
import { EvidenceCaptureCycle } from '../../domain/EvidenceCaptureCycle';
import { RecordActor } from '../../domain/RecordActor';
import { IClock, systemClock } from '../../domain/remote/IClock';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteRecordingStateError } from '../../domain/remote/RemoteSessionErrors';
import { findOwnSession } from './findOwnSession';
import { assertRemoteRecordable } from './remoteRecordRules';

export const REMOTE_RECORDING_FAILURE = 'Não foi possível gravar pelo navegador remoto. Tente gravar de novo.';

/**
 * D117: começa a gravar o que o navegador remoto renderiza. Antes, trava o registro e reserva o
 * crédito (D65, E-07) pelo ciclo comum (D119): sem saldo, a gravação nem começa.
 * - S: só inicia. - I: usa só a parte IRemoteRecorder da sessão. - D: sem ffmpeg aqui.
 */
export class StartRemoteRecordingUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly cycle: EvidenceCaptureCycle,
    private readonly clock: IClock = systemClock
  ) {}

  async execute(input: RecordActor): Promise<{ recordId: string; startedAtUtc: string }> {
    const entry = findOwnSession(this.registry, input);
    this.registry.touch(entry.id);
    if (entry.recording || entry.session.isRecording()) {
      throw new RemoteRecordingStateError('A gravação já está em andamento.');
    }

    const record = await this.cycle.loadOwnRecord(entry.recordId, input, 'gravar');
    assertRemoteRecordable(record);
    const claim = await this.cycle.begin(record, input.userId, { internalFailureMessage: REMOTE_RECORDING_FAILURE });

    try {
      await entry.session.startRecording();
    } catch (err) {
      console.error(`[remote] erro ao iniciar a gravação do registro ${record.id}:`, (err as Error)?.message ?? err);
      await this.cycle.abort(claim, { failureReason: REMOTE_RECORDING_FAILURE });
      throw new CaptureFailedError(REMOTE_RECORDING_FAILURE);
    }
    const startedAtMs = this.clock.nowMs();
    entry.recording = { claim, startedAtMs };
    return { recordId: record.id, startedAtUtc: new Date(startedAtMs).toISOString() };
  }
}
