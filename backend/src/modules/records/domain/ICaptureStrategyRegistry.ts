import { CaptureType } from './EvidenceRecord';
import { ICaptureStrategy } from './ICaptureStrategy';

/** Erro lançado quando não há estratégia registrada para o tipo de captura solicitado. */
export class UnsupportedCaptureTypeError extends Error {
  constructor(captureType: string) {
    super(`Tipo de captura não suportado: ${captureType}.`);
    this.name = 'UnsupportedCaptureTypeError';
  }
}

/**
 * C-10 (SOLID — Open/Closed): seleciona a estratégia de captura pelo `CaptureType` sem
 * modificar o `CaptureEvidenceUseCase`. Para adicionar vídeo (REQ 09), basta registrar uma
 * `VideoCaptureStrategy` para `'VIDEO'`.
 */
export interface ICaptureStrategyRegistry {
  get(captureType: CaptureType): ICaptureStrategy;
}

export class CaptureStrategyRegistry implements ICaptureStrategyRegistry {
  private readonly strategies: Partial<Record<CaptureType, ICaptureStrategy>>;

  constructor(strategies: Partial<Record<CaptureType, ICaptureStrategy>>) {
    this.strategies = { ...strategies };
  }

  public get(captureType: CaptureType): ICaptureStrategy {
    const strategy = this.strategies[captureType];
    if (!strategy) throw new UnsupportedCaptureTypeError(captureType);
    return strategy;
  }
}
