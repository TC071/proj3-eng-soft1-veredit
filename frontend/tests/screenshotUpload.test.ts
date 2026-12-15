import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreenshotUploadError, uploadScreenshotEvidence } from '../src/services/screenshotUpload';
import { SCREENSHOT_MAX_BYTES } from '../src/hooks/screenFrameGrabber';

/** D118: envio do quadro PNG (fetch, localStorage e window trocados por dublês). */
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', { getItem: () => 'token-de-teste' });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' });
const input = { recordId: 'reg 1', blob: PNG, capturedAtUtc: new Date('2026-12-15T12:00:00.000Z') };
const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

describe('uploadScreenshotEvidence (D118)', () => {
  it('manda o PNG e o horário do quadro para /upload-screenshot e devolve o registro', async () => {
    respond(201, { record: { id: 'reg 1', status: 'COMPLETED' } });
    const record = await uploadScreenshotEvidence(input);
    expect(record).toEqual({ id: 'reg 1', status: 'COMPLETED' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/records\/reg%201\/upload-screenshot$/);
    expect(init.headers.Authorization).toBe('Bearer token-de-teste');
    const form = init.body as FormData;
    expect(form.get('capturedAtUtc')).toBe('2026-12-15T12:00:00.000Z');
    expect((form.get('file') as File).name).toBe('evidence.png');
  });

  it('acima de 10 MB nem envia', async () => {
    const err = await uploadScreenshotEvidence({ ...input, blob: { size: SCREENSHOT_MAX_BYTES + 1 } as Blob }).catch((e) => e);
    expect(err).toBeInstanceOf(ScreenshotUploadError);
    expect(err.kind).toBe('too-large');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('traduz as recusas: sem saldo, nível errado, conflito, falha interna e rede', async () => {
    const cases: Array<[number, unknown, string, boolean]> = [
      [402, { error: 'x', code: 'INSUFFICIENT_CREDITS' }, 'insufficient-credits', true],
      [400, { error: 'Este registro é de captura de tela em alta integridade' }, 'invalid', false],
      [409, { error: 'Registro já concluído.' }, 'conflict', true],
      [415, { error: 'O arquivo não é um PNG.' }, 'unsupported-format', false],
      [422, { error: 'Falha no envio.' }, 'retryable', true],
    ];
    for (const [status, body, kind, retryable] of cases) {
      respond(status, body);
      const err = await uploadScreenshotEvidence(input).catch((e) => e);
      expect(err).toBeInstanceOf(ScreenshotUploadError);
      expect([status, err.kind, err.retryable]).toEqual([status, kind, retryable]);
    }
    fetchMock.mockRejectedValueOnce(new TypeError('rede'));
    const network = await uploadScreenshotEvidence(input).catch((e) => e);
    expect(network.kind).toBe('retryable');
    expect(network.message).toMatch(/captura continua aqui/);
  });
});
