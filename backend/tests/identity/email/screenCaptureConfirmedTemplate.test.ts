import { describe, expect, it } from 'vitest';
import { renderEmail, stripSensitiveData } from '../../../src/modules/identity/infra/email/templates';
import { EmailTemplateData } from '../../../src/modules/identity/domain/EmailMessage';

type Data = EmailTemplateData['screenCaptureConfirmed'];

const server: Data = {
  name: 'Dra. Carla',
  recordId: 'rec-123',
  recordTitle: 'Postagem <ofensiva> & cia',
  targetUrl: 'https://exemplo.com/post?id=1&x=<b>',
  sha256Hash: 'a'.repeat(64),
  capturedAt: '2026-12-10T15:30:00.000Z',
  origin: 'SERVER_CAPTURE',
  integrityLevel: 'HIGH',
  httpStatus: 200,
  recordUrl: 'http://localhost:3000/registros/rec-123',
};

const client: Data = {
  ...server,
  origin: 'CLIENT_UPLOAD',
  integrityLevel: 'LOW',
  httpStatus: undefined,
};

const render = (data: Data) => renderEmail({ to: 'carla@escritorio.com', template: 'screenCaptureConfirmed', data });

describe('template screenCaptureConfirmed (REQ 11, EM-01, ADR 8)', () => {
  it('traz assunto, título, id, endereço, data em Brasília, nível, hash e o link autenticado', () => {
    const email = render(server);
    expect(email.to).toBe('carla@escritorio.com');
    expect(email.subject).toBe('Captura de tela registrada no Veridit: Postagem <ofensiva> & cia');
    for (const body of [email.text, email.html]) {
      expect(body).toContain('rec-123');
      expect(body).toContain('a'.repeat(64));
      expect(body).toContain('10 de dezembro de 2026');
      expect(body).toContain('12:30'); // 15:30 UTC = 12:30 em Brasília
      expect(body).toContain('Alta integridade');
      expect(body).toContain('http://localhost:3000/registros/rec-123');
    }
    expect(email.text).toContain('Postagem <ofensiva> & cia');
    expect(email.text).toContain('Endereço capturado: https://exemplo.com/post?id=1&x=<b>');
  });

  it('alta integridade: o Veridit capturou a página e o código HTTP aparece', () => {
    const email = render(server);
    expect(email.text).toContain('O Veridit capturou a página');
    expect(email.text).toContain('Código HTTP da página: 200');
    expect(email.html).toContain('Código HTTP');
    expect(email.text).not.toContain('A captura que você fez');
  });

  it('alta integridade sem código HTTP registrado: a linha some', () => {
    const email = render({ ...server, httpStatus: undefined });
    expect(email.text).not.toContain('Código HTTP');
    expect(email.html).not.toContain('Código HTTP');
  });

  it('baixa integridade: captura recebida, endereço declarado, sem dizer que o servidor viu a página', () => {
    const email = render(client);
    expect(email.text).toContain('A captura que você fez foi recebida e registrada');
    expect(email.text).toContain('Endereço declarado: https://exemplo.com/post?id=1&x=<b>');
    expect(email.text).toContain('Baixa integridade');
    expect(email.text).not.toContain('O Veridit capturou');
    expect(email.text).not.toContain('Código HTTP');
    expect(email.html).not.toContain('O Veridit capturou');
    // Mesmo que um código chegue por engano, não se afirma resposta HTTP vista pelo servidor
    expect(render({ ...client, httpStatus: 200 }).text).not.toContain('Código HTTP');
  });

  it('escapa o HTML dos dados do usuário', () => {
    const email = render({ ...server, name: '<script>alert(1)</script>' });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(email.html).toContain('Postagem &lt;ofensiva&gt; &amp; cia');
    expect(email.html).toContain('https://exemplo.com/post?id=1&amp;x=&lt;b&gt;');
  });

  it('sem anexo nem link público: o único link é o registro autenticado', () => {
    for (const data of [server, client]) {
      const email = render(data);
      expect(Object.keys(email).sort()).toEqual(['html', 'subject', 'text', 'to']);
      const links = [...email.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      expect(links).toEqual(['http://localhost:3000/registros/rec-123']);
      expect(email.html).not.toMatch(/\/evidence|\/download|\/files?\//);
      expect(email.html).toContain('evidências não são enviadas em anexo');
    }
  });

  it('nada é apagado do histórico (sem dado sensível)', () => {
    expect(stripSensitiveData('screenCaptureConfirmed', server)).toEqual(server);
  });
});
