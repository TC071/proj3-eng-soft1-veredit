import { describe, expect, it } from 'vitest';
import {
  BrCodePixPayloadBuilder,
  crc16ccitt,
  sanitizePixText,
} from '../../src/modules/credits/infra/BrCodePixPayloadBuilder';
import { StaticPixGateway } from '../../src/modules/credits/infra/StaticPixGateway';

/** Lê os campos EMV de nível superior (id, tamanho, valor). */
function parseEmv(payload: string): Map<string, string> {
  const fields = new Map<string, string>();
  let i = 0;
  while (i < payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    fields.set(id, payload.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  return fields;
}

const input = {
  key: 'gabrielmarcosgmms@outlook.com',
  receiverName: 'Veridit',
  receiverCity: 'Salvador',
  amountCents: 5000,
  transactionId: 'ABC123',
};

describe('CRC16 do BR Code', () => {
  it('vetor padrão do CRC-16/CCITT-FALSE ("123456789" = 29B1)', () => {
    expect(crc16ccitt('123456789')).toBe('29B1');
  });

  it('exemplo do Manual de Padrões para Iniciação do Pix (Banco Central)', () => {
    const semCrc =
      '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR' +
      '5913Fulano de Tal6008BRASILIA62070503***6304';
    expect(crc16ccitt(semCrc)).toBe('1D3D');
  });
});

describe('BrCodePixPayloadBuilder (PIX estático)', () => {
  const builder = new BrCodePixPayloadBuilder();

  it('monta o vetor conhecido da chave da plataforma', () => {
    expect(builder.build(input)).toBe(
      '00020126510014br.gov.bcb.pix0129gabrielmarcosgmms@outlook.com520400005303986540550.00' +
        '5802BR5907VERIDIT6008SALVADOR62100506ABC12363049827'
    );
  });

  it('tem os campos do padrão e um CRC que confere', () => {
    const payload = builder.build({ ...input, amountCents: 22500 });
    const fields = parseEmv(payload);
    expect(fields.get('00')).toBe('01');
    expect(parseEmv(fields.get('26')!)).toEqual(new Map([['00', 'br.gov.bcb.pix'], ['01', input.key]]));
    expect(fields.get('52')).toBe('0000');
    expect(fields.get('53')).toBe('986');
    expect(fields.get('54')).toBe('225.00');
    expect(fields.get('58')).toBe('BR');
    expect(fields.get('59')).toBe('VERIDIT');
    expect(fields.get('60')).toBe('SALVADOR');
    expect(parseEmv(fields.get('62')!).get('05')).toBe('ABC123');
    expect(fields.get('63')).toBe(crc16ccitt(payload.slice(0, -4)));
  });

  it('tira acentos e corta nome (25) e cidade (15)', () => {
    expect(sanitizePixText('Organização São João da Bahia Ltda', 25)).toBe('ORGANIZACAO SAO JOAO DA B');
    const fields = parseEmv(builder.build({ ...input, receiverName: 'Ação & Cia', receiverCity: 'São Gonçalo dos Campos' }));
    expect(fields.get('59')).toBe('ACAO CIA');
    expect(fields.get('60')).toBe('SAO GONCALO DOS');
  });

  it.each([
    [{ amountCents: 0 }],
    [{ amountCents: 10.5 }],
    [{ transactionId: 'com-hifen' }],
    [{ transactionId: 'X'.repeat(26) }],
    [{ key: '' }],
    [{ receiverName: '***' }],
  ])('recusa entrada inválida %j', (override) => {
    expect(() => builder.build({ ...input, ...override })).toThrow();
  });
});

describe('StaticPixGateway', () => {
  const gateway = new StaticPixGateway(new BrCodePixPayloadBuilder(), {
    key: input.key,
    receiverName: 'Veridit',
    receiverCity: 'Salvador',
  });

  it('gera um identificador de 25 caracteres por compra e o código com o valor', async () => {
    const a = await gateway.start({ totalCents: 80000 });
    const b = await gateway.start({ totalCents: 80000 });
    expect(a.transactionId).toMatch(/^[A-Z0-9]{25}$/);
    expect(a.transactionId).not.toBe(b.transactionId);
    expect(parseEmv(a.pixCopyPaste).get('54')).toBe('800.00');
    expect(parseEmv(parseEmv(a.pixCopyPaste).get('62')!).get('05')).toBe(a.transactionId);
  });

  it('as instruções trazem o copia e cola e o QR Code em PNG base64', async () => {
    const payment = await gateway.start({ totalCents: 5000 });
    const instructions = await gateway.instructions({ payment, totalCents: 5000 });
    expect(instructions.method).toBe('PIX');
    expect(instructions.pixCopyPaste).toBe(payment.pixCopyPaste);
    expect(instructions.qrCodeDataUrl).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
    expect(instructions.receiverName).toBe('VERIDIT');
  });
});
