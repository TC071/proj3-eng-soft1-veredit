import { IRemoteRecorder } from './IRemoteRecorder';
import { IRemoteScreen } from './IRemoteScreen';

/** Sessão aberta: tela ao vivo + gravação + encerramento (que apaga o perfil temporário). */
export interface RemoteBrowserSession extends IRemoteScreen, IRemoteRecorder {
  readonly viewport: { width: number; height: number };
  close(reason: string): Promise<void>;
  isClosed(): boolean;
}

/**
 * Abre um navegador remoto (D01, D117).
 * - D (Dependency Inversion): os casos de uso não sabem que é Puppeteer.
 * - L (Liskov): os testes usam um dublê que abre sessões em memória.
 */
export interface IRemoteBrowserLauncher {
  launch(): Promise<RemoteBrowserSession>;
}
