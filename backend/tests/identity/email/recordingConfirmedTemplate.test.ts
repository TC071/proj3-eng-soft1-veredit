import { describe, expect, it } from 'vitest';
import { renderEmail } from '../../../src/modules/identity/infra/email/templates';

describe('Template recordingConfirmed (REQ 10, ADR 8)', () => {
  it('renderiza e-mail de gravação concluída com hash SHA-256 e link autenticado sem anexos', () => {
    const rendered = renderEmail({
      to: 'advogado@veridit.local',
      template: 'recordingConfirmed',
      data: {
        name: 'Dra. Carla',
        recordId: 'rec-999',
        recordTitle: 'Gravação de postagem <ofensiva>',
        targetUrl: 'https://exemplo.com/post/1',
        sha256Hash: 'a'.repeat(64),
        capturedAt: '2026-12-10T15:30:00.000Z',
        recordUrl: 'http://localhost:3000/registros/rec-999',
      },
    });

    expect(rendered.subject).toContain('Gravação concluída no Veridit');
    expect(rendered.text).toContain('rec-999');
    expect(rendered.text).toContain('a'.repeat(64));
    expect(rendered.text).toContain('http://localhost:3000/registros/rec-999');
    expect(rendered.html).toContain('Gravação de postagem &lt;ofensiva&gt;');
    expect(rendered.html).toContain('evidências não são enviadas em anexo');
  });
});

describe('Template recordingConfirmed conforme a origem da gravação (EM-03, D122)', () => {
  const base = {
    name: 'Dra. Carla',
    recordId: 'rec-999',
    recordTitle: 'Gravação <x>',
    targetUrl: 'https://exemplo.com/post/1',
    sha256Hash: 'a'.repeat(64),
    capturedAt: '2026-12-10T15:30:00.000Z',
    recordUrl: 'http://localhost:3000/registros/rec-999',
  };
  const render = (extra: Partial<{ origin: any; integrityLevel: any }>) =>
    renderEmail({ to: 'carla@escritorio.com', template: 'recordingConfirmed', data: { ...base, ...extra } });

  it('CLIENT_UPLOAD: vídeo recebido e registrado, endereço declarado, sem dizer que o servidor gravou', () => {
    const email = render({ origin: 'CLIENT_UPLOAD', integrityLevel: 'LOW' });
    expect(email.subject).toBe('Vídeo registrado no Veridit: Gravação <x>');
    expect(email.text).toContain('O vídeo que você gravou foi recebido e registrado');
    expect(email.text).toContain('Endereço declarado: https://exemplo.com/post/1');
    expect(email.text).toContain('Baixa integridade');
    for (const body of [email.text, email.html]) {
      expect(body).not.toContain('A gravação de vídeo da página solicitada foi concluída');
      expect(body).not.toContain('navegador do Veridit');
      expect(body).not.toContain('registrada com integridade');
    }
  });

  it('REMOTE_BROWSER: gravação feita no navegador do Veridit, em alta integridade', () => {
    const email = render({ origin: 'REMOTE_BROWSER', integrityLevel: 'HIGH' });
    expect(email.subject).toBe('Gravação concluída no Veridit: Gravação <x>');
    expect(email.text).toContain('A gravação feita no navegador do Veridit foi concluída');
    expect(email.text).toContain('Endereço inicial: https://exemplo.com/post/1');
    expect(email.text).toContain('Alta integridade');
    expect(email.html).toContain('A gravação feita no navegador do Veridit foi concluída');
    expect(email.text).not.toContain('O vídeo que você gravou');
  });

  it('SERVER_CAPTURE (fallback oculto) e e-mail antigo sem origem: o texto de antes', () => {
    for (const extra of [{ origin: 'SERVER_CAPTURE', integrityLevel: 'HIGH' }, {}]) {
      const email = render(extra);
      expect(email.text).toContain('A gravação de vídeo da página solicitada foi concluída');
      expect(email.text).toContain('Endereço registrado');
    }
    expect(render({}).text).not.toContain('Nível de integridade');
  });

  it('nos três textos: escape de HTML e nenhum link além do registro autenticado', () => {
    for (const origin of ['CLIENT_UPLOAD', 'REMOTE_BROWSER', 'SERVER_CAPTURE']) {
      const email = render({ origin, integrityLevel: origin === 'CLIENT_UPLOAD' ? 'LOW' : 'HIGH' });
      expect(email.html).toContain('Gravação &lt;x&gt;');
      expect([...email.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([
        'http://localhost:3000/registros/rec-999',
      ]);
    }
  });
});
