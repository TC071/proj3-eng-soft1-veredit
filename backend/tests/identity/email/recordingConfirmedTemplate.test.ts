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
