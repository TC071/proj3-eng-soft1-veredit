import { describe, expect, it } from 'vitest';
import { renderEmail, stripSensitiveData } from '../../../src/modules/identity/infra/email/templates';
import { formatBRL } from '../../../src/modules/identity/infra/email/templates/paymentConfirmed';

const purchase = {
  name: 'Dra. Ana <Silva>',
  purchaseId: '3f1c1c3e-0b1a-4b7a-9a52-1f7f2f0c2a11',
  packageName: 'Médio',
  amountCredits: 50,
  totalCents: 22500,
  newBalance: 55,
  confirmationMethod: 'SELF_DECLARED' as const,
  confirmedAt: '2026-12-10T15:00:00.000Z',
  walletUrl: 'http://localhost:3000/carteira',
};

describe('Template paymentConfirmed (REQ 07, P6, ADR 8)', () => {
  it('traz o número da compra, o pacote, o valor em reais, o saldo e o link autenticado', () => {
    const rendered = renderEmail({ to: 'advogado@veridit.local', template: 'paymentConfirmed', data: purchase });

    expect(rendered.to).toBe('advogado@veridit.local');
    expect(rendered.subject).toBe('Compra confirmada: +50 créditos no Veridit');
    expect(rendered.text).toContain(purchase.purchaseId);
    expect(rendered.text).toContain('Pacote: Médio');
    expect(rendered.text).toContain('R$ 225,00');
    expect(rendered.text).toContain('55 créditos');
    expect(rendered.text).toContain('http://localhost:3000/carteira');
    expect(rendered.html).toContain('Dra. Ana &lt;Silva&gt;');
    expect(rendered.html).toContain('Abrir carteira no Veridit');
  });

  it('diz que o pagamento foi declarado pelo comprador (simulação, P4)', () => {
    const rendered = renderEmail({ to: 'a@v.local', template: 'paymentConfirmed', data: purchase });
    expect(rendered.text).toContain('declarado pelo comprador');
    expect(rendered.html).toContain('declarado pelo comprador');
  });

  it('usa singular para 1 crédito e guarda todos os dados no histórico (nada sensível)', () => {
    const data = { ...purchase, amountCredits: 1, newBalance: 1, totalCents: 500 };
    const rendered = renderEmail({ to: 'c@v.local', template: 'paymentConfirmed', data });
    expect(rendered.subject).toBe('Compra confirmada: +1 crédito no Veridit');
    expect(stripSensitiveData('paymentConfirmed', data)).toEqual(data);
  });

  it('formata centavos em reais', () => {
    expect(formatBRL(5000)).toBe('R$ 50,00');
    expect(formatBRL(80000)).toBe('R$ 800,00');
    expect(formatBRL(123456)).toBe('R$ 1.234,56');
  });
});

describe('Template creditsGranted (EM-02)', () => {
  const grant = {
    name: 'Carlos',
    organizationName: 'Escritório <X>',
    amountCredits: 5,
    newBalance: 12,
    reason: 'Créditos do piloto',
    grantedBy: 'Carlos',
    grantedAt: '2026-12-10T15:00:00.000Z',
    walletUrl: 'http://localhost:3000/carteira',
  };

  it('fala em concessão, com organização, motivo e quem concedeu, e não fala em pagamento', () => {
    const rendered = renderEmail({ to: 'c@v.local', template: 'creditsGranted', data: grant });
    expect(rendered.subject).toBe('Créditos concedidos: +5 créditos no Veridit');
    expect(rendered.text).toContain('Escritório <X>');
    expect(rendered.text).toContain('Motivo: Créditos do piloto');
    expect(rendered.text).toContain('Concedido por: Carlos');
    expect(rendered.text).toContain('12 créditos');
    expect(rendered.html).toContain('Escritório &lt;X&gt;');
    expect(`${rendered.subject} ${rendered.text} ${rendered.html}`.toLowerCase()).not.toContain('pagamento');
  });
});
