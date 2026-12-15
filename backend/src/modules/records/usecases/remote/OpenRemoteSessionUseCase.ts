import { EvidenceCaptureCycle } from '../../domain/EvidenceCaptureCycle';
import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';
import { RecordActor } from '../../domain/RecordActor';
import { IRemoteBrowserLauncher } from '../../domain/remote/IRemoteBrowserLauncher';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { assertRemoteNavigationAllowed } from './remoteNavigationPolicy';
import { assertRemoteRecordable } from './remoteRecordRules';
import { RECORDING_CANCELLED, RemoteSessionTerminator } from './RemoteSessionTerminator';

export interface OpenRemoteSessionInput extends RecordActor {
  recordId: string;
}

export interface OpenRemoteSessionResult {
  sessionId: string;
  recordId: string;
  viewport: { width: number; height: number };
  currentUrl: string;
  reused: boolean;
  recording: boolean;
}

/**
 * D117: abre o navegador remoto já ligado a um registro de vídeo em alta integridade, na URL dele.
 * Uma sessão por usuário: se ele já tem uma para o mesmo registro, ela é devolvida; se tem para outro
 * registro (outra aba, outra tela), a antiga é encerrada (e uma gravação dela, descartada e estornada).
 * - S: só abre. - D: launcher, registry, política de URL e ciclo de cobrança são do domínio.
 */
export class OpenRemoteSessionUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly launcher: IRemoteBrowserLauncher,
    private readonly urlPolicy: ITargetUrlPolicy,
    private readonly cycle: EvidenceCaptureCycle,
    private readonly terminator: RemoteSessionTerminator
  ) {}

  async execute(input: OpenRemoteSessionInput): Promise<OpenRemoteSessionResult> {
    const record = await this.cycle.loadOwnRecord(input.recordId, input, 'gravar');
    assertRemoteRecordable(record);
    await assertRemoteNavigationAllowed(this.urlPolicy, record.targetUrl);

    const existing = this.registry.findByOwner(input.userId);
    if (existing && existing.recordId === record.id && existing.organizationId === input.organizationId) {
      this.registry.touch(existing.id);
      return {
        sessionId: existing.id,
        recordId: record.id,
        viewport: existing.session.viewport,
        currentUrl: existing.session.currentUrl(),
        reused: true,
        recording: Boolean(existing.recording),
      };
    }
    if (existing) {
      this.registry.remove(existing.id);
      await this.terminator.terminate(existing, 'outra sessão aberta pelo usuário', RECORDING_CANCELLED);
    }

    const reservationId = this.registry.reserve(input.userId, {
      recordId: record.id,
      organizationId: input.organizationId,
    });
    let entry;
    try {
      const session = await this.launcher.launch();
      entry = this.registry.activate(reservationId, session);
    } catch (err) {
      this.registry.release(reservationId);
      throw err;
    }

    // Falha ao carregar a primeira página não derruba a sessão: o aviso chega pela tela
    await entry.session.dispatch({ type: 'navigate', url: record.targetUrl }).catch(() => {});
    return {
      sessionId: entry.id,
      recordId: record.id,
      viewport: entry.session.viewport,
      currentUrl: entry.session.currentUrl(),
      reused: false,
      recording: false,
    };
  }
}
