import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';

/**
 * Faixas IPv4 que não são internet pública (IANA Special-Purpose Address Registry).
 * Inclui loopback, redes privadas, link-local (169.254.169.254, metadados de nuvem),
 * CGNAT, documentação, benchmark, multicast e reservados.
 */
const BLOCKED_IPV4: Array<[string, number]> = [
  ['0.0.0.0', 8], // "esta rede"
  ['10.0.0.0', 8], // privada
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (metadados de nuvem)
  ['172.16.0.0', 12], // privada
  ['192.0.0.0', 24], // atribuições de protocolo IETF
  ['192.0.2.0', 24], // documentação (TEST-NET-1)
  ['192.88.99.0', 24], // relay 6to4 (obsoleto)
  ['192.168.0.0', 16], // privada
  ['198.18.0.0', 15], // benchmark
  ['198.51.100.0', 24], // documentação (TEST-NET-2)
  ['203.0.113.0', 24], // documentação (TEST-NET-3)
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reservada (inclui 255.255.255.255)
];

/**
 * IPv6: só o unicast global (2000::/3) é público. Tudo fora dele fica bloqueado
 * (::1, ::, fc00::/7, fe80::/10, ff00::/8, 64:ff9b::/96, 100::/64...), além das faixas
 * especiais dentro de 2000::/3. IPv4 mapeado (::ffff:a.b.c.d) é avaliado pelas regras IPv4.
 */
const BLOCKED_IPV6: Array<[string, number]> = [
  ['::', 3], // 0000::-1fff:: (loopback, não especificado, NAT64, descarte...)
  ['4000::', 2], // 4000::-7fff:: (não alocado)
  ['8000::', 1], // 8000::-ffff:: (fc00::/7, fe80::/10, ff00::/8...)
  ['2001::', 23], // atribuições de protocolo IETF (Teredo, ORCHID...)
  ['2001:db8::', 32], // documentação
  ['2002::', 16], // 6to4 (embute um IPv4 qualquer)
  ['3fff::', 20], // documentação
];

const ipv4BlockList = new BlockList();
for (const [network, prefix] of BLOCKED_IPV4) ipv4BlockList.addSubnet(network, prefix, 'ipv4');

const ipv6BlockList = new BlockList();
for (const [network, prefix] of BLOCKED_IPV6) ipv6BlockList.addSubnet(network, prefix, 'ipv6');

const ipv4MappedList = new BlockList();
ipv4MappedList.addSubnet('::ffff:0:0', 96, 'ipv6');

/**
 * Política de rede pública para o motor de captura (C11, ADR 3): aceita só http/https
 * e recusa nomes que resolvem (por DNS) para endereços internos ou reservados.
 * Usada ao criar o registro e, dentro do navegador, em cada requisição e redirecionamento.
 */
export class PublicNetworkUrlPolicy implements ITargetUrlPolicy {
  public async assertAllowed(url: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new TargetUrlNotAllowedError('URL inválida. Informe um endereço completo, como https://www.site.com.br/pagina.');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new TargetUrlNotAllowedError(
        `Só é possível capturar endereços http:// ou https:// (recebido: ${parsed.protocol}).`
      );
    }

    // O parser WHATWG já normaliza formas alternativas de IPv4 (2130706433, 0x7f.1, 0177.0.0.1)
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    if (!hostname) {
      throw new TargetUrlNotAllowedError('URL inválida: o endereço não tem nome de servidor.');
    }

    const addresses = await this.resolve(hostname);
    const blocked = addresses.find((address) => this.isBlockedAddress(address));
    if (blocked) {
      throw new TargetUrlNotAllowedError(
        `O endereço "${parsed.hostname}" aponta para uma rede interna ou reservada (${blocked}) e não pode ser capturado.`
      );
    }
  }

  public isBlockedAddress(ip: string): boolean {
    const address = ip.replace(/^\[|\]$/g, '');
    const version = isIP(address);
    if (version === 4) return ipv4BlockList.check(address, 'ipv4');
    if (version === 6) {
      // ::ffff:a.b.c.d: vale a regra do IPv4 embutido (o BlockList do Node compara com as faixas IPv4)
      if (ipv4MappedList.check(address, 'ipv6')) return ipv4BlockList.check(address, 'ipv6');
      return ipv6BlockList.check(address, 'ipv6');
    }
    return true; // não é um IP válido: na dúvida, bloqueia
  }

  private async resolve(hostname: string): Promise<string[]> {
    if (isIP(hostname)) return [hostname];
    try {
      // Todos os endereços: um nome com um IP público e outro interno é recusado
      const results = await lookup(hostname, { all: true, verbatim: true });
      return results.map((result) => result.address);
    } catch {
      throw new TargetUrlNotAllowedError(
        `Não foi possível encontrar o endereço "${hostname}". Verifique se a URL está correta.`
      );
    }
  }
}
