import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../../domain/TargetUrlNotAllowedError';

/**
 * Spike D01: endereços que o usuário pode digitar na barra do navegador remoto.
 * `about:blank` e `data:` não saem para a rede (as sub-requisições da página continuam passando
 * pelo bloqueio de SSRF do navegador); o resto passa pela mesma ITargetUrlPolicy da captura.
 */
export async function assertRemoteNavigationAllowed(policy: ITargetUrlPolicy, url: string): Promise<void> {
  if (typeof url !== 'string' || url.length > 8192) {
    throw new TargetUrlNotAllowedError('Endereço inválido.');
  }
  if (url === 'about:blank' || url.startsWith('data:')) return;
  await policy.assertAllowed(url);
}
