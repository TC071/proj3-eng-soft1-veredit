import { join } from 'node:path';
import { IRemoteSessionRegistry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteSessionNotFoundError } from '../../domain/remote/RemoteSessionErrors';

/**
 * Spike D01 (pergunta 002): começa a gravar o que o navegador remoto renderiza.
 * - S: só inicia. - I: usa só a parte IRemoteRecorder da sessão. - D: sem ffmpeg aqui.
 */
export class StartRemoteRecordingUseCase {
  constructor(
    private readonly registry: IRemoteSessionRegistry,
    private readonly outputRoot: string,
    private readonly now: () => Date = () => new Date()
  ) {}

  async execute(input: { ownerId: string }): Promise<{ outputDir: string }> {
    const entry = this.registry.findByOwner(input.ownerId);
    if (!entry) throw new RemoteSessionNotFoundError();
    this.registry.touch(entry.id);
    const stamp = this.now().toISOString().replace(/[:.]/g, '-');
    const outputDir = join(this.outputRoot, `${stamp}-${entry.id.slice(0, 8)}`);
    await entry.session.startRecording(outputDir);
    return { outputDir };
  }
}
