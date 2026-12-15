import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../../domain/TargetUrlNotAllowedError';

/**
 * D117: endereços que o usuário pode digitar na barra do navegador remoto. Só http e https, pela
 * mesma ITargetUrlPolicy da captura (SSRF). `data:` e `about:blank` digitados, aceitos no spike para
 * os testes, deixam de ser aceitos (a página ainda pode abrir sub-recursos `data:` e `blob:`).
 */
export async function assertRemoteNavigationAllowed(policy: ITargetUrlPolicy, url: string): Promise<void> {
  if (typeof url !== 'string' || url.length > 8192) {
    throw new TargetUrlNotAllowedError('Endereço inválido.');
  }
  if (!/^https?:\/\//i.test(url.trim())) {
    throw new TargetUrlNotAllowedError('Digite um endereço que comece com http:// ou https://.');
  }
  await policy.assertAllowed(url);
}
