import { IRemoteBrowserLauncher } from '../../domain/remote/IRemoteBrowserLauncher';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { assertRemoteNavigationAllowed } from './remoteNavigationPolicy';
import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';

export interface OpenRemoteSessionResult {
  sessionId: string;
  viewport: { width: number; height: number };
  currentUrl: string;
  reused: boolean;
}

/**
 * Spike D01: abre o navegador remoto do usuário (ou devolve o que já está aberto).
 * - S: só abre a sessão. - D: depende do launcher, do registry e da política de URL, todos interfaces.
 */
export class OpenRemoteSessionUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly launcher: IRemoteBrowserLauncher,
    private readonly urlPolicy: ITargetUrlPolicy
  ) {}

  async execute(input: { ownerId: string; initialUrl?: string }): Promise<OpenRemoteSessionResult> {
    if (input.initialUrl) await assertRemoteNavigationAllowed(this.urlPolicy, input.initialUrl);

    const existing = this.registry.findByOwner(input.ownerId);
    if (existing) {
      this.registry.touch(existing.id);
      return {
        sessionId: existing.id,
        viewport: existing.session.viewport,
        currentUrl: existing.session.currentUrl(),
        reused: true,
      };
    }

    const reservationId = this.registry.reserve(input.ownerId);
    let entry;
    try {
      const session = await this.launcher.launch();
      entry = this.registry.activate(reservationId, session);
    } catch (err) {
      this.registry.release(reservationId);
      throw err;
    }

    if (input.initialUrl) {
      // Falha ao carregar a primeira página não derruba a sessão: o usuário tenta outro endereço
      await entry.session.dispatch({ type: 'navigate', url: input.initialUrl }).catch(() => {});
    }
    return {
      sessionId: entry.id,
      viewport: entry.session.viewport,
      currentUrl: entry.session.currentUrl(),
      reused: false,
    };
  }
}
