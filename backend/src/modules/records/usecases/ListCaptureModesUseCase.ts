import { CaptureMode, ICaptureModeCatalog } from '../domain/CaptureModeCatalog';

/**
 * D116: combinações de tipo e nível que a tela de nova captura pode oferecer.
 * - S: só lista. - D: depende só de ICaptureModeCatalog.
 */
export class ListCaptureModesUseCase {
  constructor(private readonly catalog: ICaptureModeCatalog) {}

  execute(): CaptureMode[] {
    return this.catalog.list();
  }
}
