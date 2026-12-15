import { EvidenceCaptureCycle } from '../../domain/EvidenceCaptureCycle';
import { RemoteSessionEntry } from '../../domain/remote/IRemoteSessionRegistry';

export const RECORDING_CANCELLED =
  'A gravação foi cancelada antes de ser concluída. Nenhum crédito foi cobrado; grave de novo quando quiser.';
export const RECORDING_INTERRUPTED =
  'A sessão do navegador remoto terminou antes de a gravação ser concluída. Nenhum crédito foi cobrado; grave de novo quando quiser.';

/**
 * D117: destrói uma sessão remota já tirada do registry. Se havia gravação em andamento, joga o
 * vídeo fora e devolve o crédito (o registro vai a FAILED com o motivo, e pode ser gravado de novo).
 * Nada da sessão fica no servidor: o navegador fecha e o perfil temporário é apagado (D01).
 * - S: só encerra; usado por cancelar, sair da tela, tempo limite, troca de registro e logout.
 * - D: depende do ciclo de cobrança (D119) e da sessão pela interface.
 */
export class RemoteSessionTerminator {
  constructor(private readonly cycle: EvidenceCaptureCycle) {}

  async terminate(entry: RemoteSessionEntry, reason: string, failureReason = RECORDING_INTERRUPTED): Promise<void> {
    const recording = entry.recording;
    entry.recording = undefined;
    if (recording) {
      await entry.session.discardRecording().catch((err) => {
        console.error(`[remote] erro ao descartar a gravação da sessão ${entry.id.slice(0, 8)}:`, err?.message ?? err);
      });
      await this.cycle.abort(recording.claim, { failureReason });
    }
    await entry.session.close(reason).catch(() => {});
  }
}
