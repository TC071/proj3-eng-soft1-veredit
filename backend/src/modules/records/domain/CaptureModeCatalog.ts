import type { CaptureType } from './EvidenceRecord';
import { INTEGRITY_LEVELS, IntegrityLevel } from './IntegrityLevel';

/** D116: uma combinação de tipo e nível, e se este servidor a oferece agora. */
export interface CaptureMode {
  captureType: CaptureType;
  integrityLevel: IntegrityLevel;
  available: boolean;
  /** Por que a combinação está fora do ar (ex.: navegador remoto desligado). */
  unavailableReason?: string;
}

/** D116: a combinação pedida não está disponível neste servidor. Responde 400. */
export class CaptureModeUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'CaptureModeUnavailableError';
  }
}

/**
 * D116: quais combinações de tipo e nível este servidor atende.
 * - I: só a criação do registro e a tela de nova captura dependem dela.
 * - L: `CaptureModeCatalog` (montado em app.ts a partir das variáveis de ambiente) ou um dublê.
 */
export interface ICaptureModeCatalog {
  list(): CaptureMode[];
  /** Lança CaptureModeUnavailableError se a combinação estiver fora do ar. */
  assertAvailable(captureType: CaptureType, integrityLevel: IntegrityLevel): void;
}

const CAPTURE_TYPES: readonly CaptureType[] = ['SCREENSHOT', 'VIDEO'];

/**
 * D116: catálogo fixo, com as combinações desligadas e o motivo de cada uma.
 * - O: ligar ou desligar uma combinação é configuração (app.ts), sem mudar o caso de uso.
 */
export class CaptureModeCatalog implements ICaptureModeCatalog {
  constructor(private readonly unavailable: Partial<Record<`${CaptureType}:${IntegrityLevel}`, string>> = {}) {}

  list(): CaptureMode[] {
    return CAPTURE_TYPES.flatMap((captureType) =>
      INTEGRITY_LEVELS.map((integrityLevel) => {
        const reason = this.unavailable[`${captureType}:${integrityLevel}`];
        return reason
          ? { captureType, integrityLevel, available: false, unavailableReason: reason }
          : { captureType, integrityLevel, available: true };
      })
    );
  }

  assertAvailable(captureType: CaptureType, integrityLevel: IntegrityLevel): void {
    const reason = this.unavailable[`${captureType}:${integrityLevel}`];
    if (reason) throw new CaptureModeUnavailableError(reason);
  }
}
