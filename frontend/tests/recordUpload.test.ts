import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadVideoEvidence, VideoUploadError, VIDEO_UPLOAD_MAX_BYTES } from '../src/services/recordUpload';
import { SESSION_EXPIRED_EVENT } from '../src/services/api';

/** D104: dublês de fetch, localStorage e window (o service roda no Node, sem navegador). */
const fetchMock = vi.fn();
const dispatchEvent = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  dispatchEvent.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', { getItem: () => 'token-de-teste' });
  vi.stubGlobal('window', { dispatchEvent });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const WEBM = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9])], { type: 'video/webm' });

const input = (overrides: Partial<Parameters<typeof uploadVideoEvidence>[0]> = {}) => ({
  recordId: 'reg-1',
  blob: WEBM,
  declaredDurationMs: 30_000.4,
  recordedAtUtc: new Date('2026-12-13T12:00:00.000Z'),
  ...overrides,
});

const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

async function uploadError(overrides = {}): Promise<VideoUploadError> {
  const err = await uploadVideoEvidence(input(overrides)).catch((e) => e);
  expect(err).toBeInstanceOf(VideoUploadError);
  return err;
}

describe('uploadVideoEvidence (D103)', () => {
  it('monta o multipart certo, com o token e sem Content-Type manual, e devolve o registro', async () => {
    respond(200, { message: 'ok', record: { id: 'reg-1', status: 'COMPLETED' } });

    const record = await uploadVideoEvidence(input());

    expect(record).toEqual({ id: 'reg-1', status: 'COMPLETED' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:8000/api/records/reg-1/upload');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer token-de-teste' });
    const form = init.body as FormData;
    expect(form.get('declaredDurationMs')).toBe('30000');
    expect(form.get('recordedAtUtc')).toBe('2026-12-13T12:00:00.000Z');
    const file = form.get('file') as File;
    expect(file.name).toBe('evidence.webm');
    expect(file.size).toBe(WEBM.size);
    // os campos de texto vão antes do arquivo
    expect([...form.keys()]).toEqual(['declaredDurationMs', 'recordedAtUtc', 'file']);
  });

  it('vídeo acima de 50 MB: avisa antes de enviar, sem chamar a API', async () => {
    const err = await uploadError({ blob: new Blob([new Uint8Array(VIDEO_UPLOAD_MAX_BYTES + 1)], { type: 'video/webm' }) });
    expect(err.kind).toBe('too-large');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falha de rede: pode tentar de novo sem regravar', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const err = await uploadError();
    expect(err.kind).toBe('retryable');
    expect(err.retryable).toBe(true);
    expect(err.message).toContain('a gravação continua aqui');
  });

  it.each([500, 502, 503])('%i: erro genérico, pode tentar de novo', async (status) => {
    respond(status, {});
    const err = await uploadError();
    expect(err.kind).toBe('retryable');
    expect(err.retryable).toBe(true);
  });

  it('422 (falha interna, crédito estornado): mensagem do servidor e pode tentar de novo', async () => {
    respond(422, { error: 'Não foi possível concluir o envio do vídeo. Tente enviar de novo.' });
    const err = await uploadError();
    expect(err.retryable).toBe(true);
    expect(err.message).toContain('Não foi possível concluir o envio do vídeo.');
  });

  it('402: sem créditos, com tipo próprio para o atalho da carteira', async () => {
    respond(402, { error: 'Saldo insuficiente', code: 'INSUFFICIENT_CREDITS' });
    const err = await uploadError();
    expect(err.kind).toBe('insufficient-credits');
    expect(err.status).toBe(402);
    expect(err.message).toContain('Sem créditos');
  });

  it('413: vídeo grande demais', async () => {
    respond(413, { error: 'O vídeo excede o limite de 50 MB.' });
    const err = await uploadError();
    expect(err.kind).toBe('too-large');
    expect(err.retryable).toBe(false);
  });

  it('415: formato não aceito, citando o tipo que o navegador gerou', async () => {
    respond(415, { error: 'O conteúdo enviado não é um vídeo WebM.' });
    const err = await uploadError({ blob: new Blob([new Uint8Array([1])], { type: 'video/x-matroska' }) });
    expect(err.kind).toBe('unsupported-format');
    expect(err.message).toContain('video/x-matroska');
  });

  it.each([
    'O arquivo de vídeo enviado está vazio.',
    'A data da gravação está fora do intervalo possível: ela não pode estar no futuro, ser anterior à criação do registro, nem terminar depois do envio.',
    'A duração da gravação deve ser maior que zero e de no máximo 120 segundos.',
  ])('400: mostra a mensagem específica do backend (%s)', async (message) => {
    respond(400, { error: message });
    const err = await uploadError();
    expect(err.kind).toBe('invalid');
    expect(err.message).toBe(message);
  });

  it('409: envio em andamento (pode tentar de novo depois)', async () => {
    respond(409, { error: 'Este registro já está sendo capturado.' });
    const err = await uploadError();
    expect(err.kind).toBe('conflict');
    expect(err.retryable).toBe(true);
  });

  it('401: sessão expirada avisa o AuthContext', async () => {
    respond(401, { error: 'Token inválido' });
    const err = await uploadError();
    expect(err.kind).toBe('session');
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_EXPIRED_EVENT }));
  });

  it('404: registro de outra organização ou inexistente', async () => {
    respond(404, { error: 'Registro não encontrado.' });
    const err = await uploadError();
    expect(err.kind).toBe('not-allowed');
    expect(err.message).toBe('Registro não encontrado.');
  });
});
