/**
 * Política que decide se um endereço pode ser acessado pelo motor de captura (C11, ADR 3).
 * - D (Dependency Inversion): casos de uso e estratégias de captura dependem desta abstração,
 *   não de DNS nem de faixas de IP.
 */
export interface ITargetUrlPolicy {
  /** Lança TargetUrlNotAllowedError se a URL não puder ser acessada. */
  assertAllowed(url: string): Promise<void>;
  /** Indica se um IP já conhecido (ex.: o IP que respondeu à requisição) é interno ou reservado. */
  isBlockedAddress(ip: string): boolean;
}
