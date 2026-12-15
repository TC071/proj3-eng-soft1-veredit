import { RecordActor } from '../../domain/RecordActor';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { IRemoteScreen } from '../../domain/remote/IRemoteScreen';
import { findOwnSession } from './findOwnSession';

export interface AttachedRemoteScreen {
  sessionId: string;
  recordId: string;
  screen: IRemoteScreen;
  viewport: { width: number; height: number };
  recording: boolean;
}

/**
 * D117: entrega ao canal ao vivo a tela da sessão do próprio usuário, na organização ativa dele.
 * - I: devolve só IRemoteScreen (o canal não grava nem encerra). - D: depende só do registry.
 */
export class AttachRemoteScreenUseCase {
  constructor(private readonly registry: IRemoteSessionRegistry) {}

  execute(input: RecordActor): AttachedRemoteScreen {
    const entry = findOwnSession(this.registry, input);
    this.registry.touch(entry.id);
    return {
      sessionId: entry.id,
      recordId: entry.recordId,
      screen: entry.session,
      viewport: entry.session.viewport,
      recording: Boolean(entry.recording),
    };
  }
}
