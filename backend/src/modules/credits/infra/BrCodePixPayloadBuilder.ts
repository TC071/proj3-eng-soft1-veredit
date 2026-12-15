import { IPixPayloadBuilder, PixPayloadInput } from '../domain/IPixPayloadBuilder';

/** Limites do BR Code (Manual de Padrões para Iniciação do Pix, Banco Central). */
export const PIX_LIMITS = { receiverName: 25, receiverCity: 15, transactionId: 25, key: 77 } as const;

/** Um campo EMV: id de 2 dígitos, tamanho de 2 dígitos e o valor. */
function field(id: string, value: string): string {
  if (value.length > 99) throw new Error(`Campo ${id} do PIX com mais de 99 caracteres.`);
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

/** Nome e cidade: sem acentos, só caracteres simples, em maiúsculas e cortados no limite. */
export function sanitizePixText(value: string, max: number): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 .\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim();
}

/** CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), em 4 dígitos hexadecimais maiúsculos. */
export function crc16ccitt(payload: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * REQ 06 (P4, SOLID — S): "copia e cola" do PIX estático (BR Code), sem chamar nada externo.
 * Campos: 00 (formato), 26 (conta: GUI br.gov.bcb.pix + chave), 52 (categoria 0000), 53 (moeda 986,
 * real), 54 (valor), 58 (BR), 59 (nome), 60 (cidade), 62 (identificador da transação) e 63 (CRC16).
 * Qualquer aplicativo de banco lê o código e mostra a chave, o valor e o nome do recebedor.
 */
export class BrCodePixPayloadBuilder implements IPixPayloadBuilder {
  public build(input: PixPayloadInput): string {
    const key = input.key.trim();
    if (key.length === 0 || key.length > PIX_LIMITS.key) throw new Error('Chave PIX inválida.');
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Valor do PIX inválido.');
    if (!/^[A-Za-z0-9]{1,25}$/.test(input.transactionId)) {
      throw new Error('O identificador da transação PIX deve ter de 1 a 25 letras e números.');
    }
    const name = sanitizePixText(input.receiverName, PIX_LIMITS.receiverName);
    const city = sanitizePixText(input.receiverCity, PIX_LIMITS.receiverCity);
    if (!name || !city) throw new Error('Nome e cidade do recebedor do PIX são obrigatórios.');

    const amount = (input.amountCents / 100).toFixed(2);
    const payload =
      field('00', '01') +
      field('26', field('00', 'br.gov.bcb.pix') + field('01', key)) +
      field('52', '0000') +
      field('53', '986') +
      field('54', amount) +
      field('58', 'BR') +
      field('59', name) +
      field('60', city) +
      field('62', field('05', input.transactionId)) +
      '6304';
    return payload + crc16ccitt(payload);
  }
}
