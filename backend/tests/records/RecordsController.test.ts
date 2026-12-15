import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import { UnsupportedCaptureTypeError } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { InsufficientCaptureCreditsError } from '../../src/modules/records/domain/ICreditWallet';
import {
  EmptyVideoError,
  RecordedAtOutOfRangeError,
  UnsupportedVideoMimeTypeError,
  VideoContentNotWebmError,
  VideoDurationOutOfRangeError,
  VideoTooLargeError,
  WrongCaptureTypeForUploadError,
} from '../../src/modules/records/domain/VideoUploadErrors';
import { WrongIntegrityLevelError } from '../../src/modules/records/domain/IntegrityLevel';
import { receiveVideoUpload } from '../../src/modules/records/infra/videoUploadMiddleware';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { writeManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { RecordsController } from '../../src/modules/records/infra/RecordsController';
import { ListRecordsUseCase } from '../../src/modules/records/usecases/ListRecordsUseCase';
import { GetEvidenceFileUseCase } from '../../src/modules/records/usecases/GetEvidenceFileUseCase';
import { GetManifestFileUseCase } from '../../src/modules/records/usecases/GetManifestFileUseCase';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { SimplePdfReportGenerator } from '../../src/modules/reports/infra/SimplePdfReportGenerator';
import { NodeZipPackager } from '../../src/modules/reports/infra/NodeZipPackager';
import { GenerateRecordReportUseCase } from '../../src/modules/reports/usecases/GenerateRecordReportUseCase';
import { GenerateRecordZipUseCase } from '../../src/modules/reports/usecases/GenerateRecordZipUseCase';

const unused: any = new Proxy({}, { get: () => () => { throw new Error('não deveria ser chamado'); } });

const hasher = new Sha256IntegrityHasher();
const EVIDENCE_BYTES = Buffer.from('conteúdo de evidence_reg.png');
const MANIFEST_BYTES = Buffer.from('conteúdo de manifest_reg.json');

/** Registro concluído do escritório, com arquivo e manifesto: o 404 só pode vir da regra da D79. */
function completedRecord(): EvidenceRecord {
  const record = new EvidenceRecord({
    id: 'reg-escritorio', userId: 'ana', organizationId: 'escritorio', targetUrl: 'https://exemplo.com',
    status: 'COMPLETED', captureType: 'SCREENSHOT', title: 'Do escritório',
    filePath: 'evidence_reg.png', sha256Hash: hasher.calculateHash(EVIDENCE_BYTES),
  });
  writeManifestInfo(record, { filePath: 'manifest_reg.json', sha256: hasher.calculateHash(MANIFEST_BYTES) });
  return record;
}

function controller() {
  const record = completedRecord();
  // Mesma regra do repositório (D80): da organização ativa e capturado pelo usuário
  const repo: any = {
    findAccessible: async (id: string, actor: { userId: string; organizationId: string }) =>
      id === record.id && actor.organizationId === record.organizationId && actor.userId === record.userId
        ? { record, access: 'OWNER' }
        : null,
  };
  const files: Record<string, Buffer> = {
    'evidence_reg.png': EVIDENCE_BYTES,
    'manifest_reg.json': MANIFEST_BYTES,
  };
  const storage: any = {
    exists: async (path: string) => Boolean(files[path]),
    read: async (path: string) => files[path],
  };
  const userDirectory: any = {
    findUserName: async () => 'Dra. Ana',
    findUserProfile: async () => ({ name: 'Dra. Ana', cpf: '12345678901', oab: 'BA 1234' }),
  };
  const reportUseCase = new GenerateRecordReportUseCase(
    repo,
    storage,
    hasher,
    userDirectory,
    new SimplePdfReportGenerator()
  );
  const zipUseCase = new GenerateRecordZipUseCase(repo, storage, reportUseCase, new NodeZipPackager());
  return new RecordsController(
    unused,
    unused,
    unused,
    new ListRecordsUseCase(repo),
    new GetEvidenceFileUseCase(repo, storage),
    new GetManifestFileUseCase(repo, storage),
    unused,
    unused,
    unused,
    unused,
    reportUseCase,
    zipUseCase
  );
}

async function call(handler: 'getEvidenceFile' | 'getManifestFile' | 'getReport' | 'getZip', organizationId: string) {
  const req: any = { params: { recordId: 'reg-escritorio' }, user: { userId: 'ana', organizationId } };
  const res: any = { statusCode: 200, headers: {} };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
  res.send = (body: unknown) => { res.body = body; return res; };
  await controller()[handler](req, res);
  return res;
}

/** E-04, E-05, REQ 14 e REQ 15: baixar arquivo, manifesto, PDF e ZIP exige que o usuário veja o registro. */
describe('RecordsController: arquivo, manifesto, relatório PDF e ZIP (E-04, REQ 14, REQ 15)', () => {
  for (const handler of ['getEvidenceFile', 'getManifestFile', 'getReport', 'getZip'] as const) {
    it(`${handler}: a dona, com outra organização ativa, recebe 404 sem ler o arquivo`, async () => {
      const res = await call(handler, 'pessoal-ana');
      expect(res.statusCode).toBe(404);
      expect(Buffer.isBuffer(res.body)).toBe(false);
    });

    it(`${handler}: com a organização do registro ativa, baixa`, async () => {
      const res = await call(handler, 'escritorio');
      expect(res.statusCode).toBe(200);
      expect(Buffer.isBuffer(res.body)).toBe(true);
    });
  }
});

function fakeRes() {
  const res: any = { statusCode: 200, headers: {} };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
  return res;
}

function uploadController(useCase: any) {
  return new RecordsController(
    unused, unused, unused, unused, unused, unused, unused, unused, unused, unused, undefined, undefined, useCase
  );
}

function uploadReq(overrides: any = {}) {
  return {
    params: { recordId: 'reg-1' },
    user: { userId: 'ana', organizationId: 'org-1', organizationRole: 'RECORDER' },
    headers: { 'user-agent': 'Mozilla/5.0 (teste)' },
    ip: '203.0.113.7',
    uploadedVideo: { buffer: Buffer.from('webm'), mimeType: 'video/webm', originalName: 'g.webm' },
    body: { declaredDurationMs: '30000', recordedAtUtc: '2026-12-08T12:00:00.000Z' },
    ...overrides,
  };
}

/** D98: POST /records/:id/upload */
describe('RecordsController.uploadVideo (D98)', () => {
  it('200: propaga User-Agent, IP, duração e data ao caso de uso', async () => {
    const execute = vi.fn(async () => ({ id: 'reg-1', status: 'COMPLETED' }));
    const res = fakeRes();
    await uploadController({ execute }).uploadVideo(uploadReq() as any, res);

    expect(res.statusCode).toBe(200);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({
      recordId: 'reg-1',
      userId: 'ana',
      organizationId: 'org-1',
      mimeType: 'video/webm',
      sizeBytes: 4,
      declaredDurationMs: 30000,
      clientUserAgent: 'Mozilla/5.0 (teste)',
      clientIp: '203.0.113.7',
    }));
    const call = (execute.mock.calls[0] as any[])[0];
    expect(call.recordedAtUtc).toEqual(new Date('2026-12-08T12:00:00.000Z'));
    // revisão do PR #40: o papel não é usado pelo caso de uso e não é mais repassado
    expect(call).not.toHaveProperty('organizationRole');
  });

  it.each([
    [new WrongCaptureTypeForUploadError(), 400],
    [new VideoDurationOutOfRangeError(), 400],
    [new EmptyVideoError(), 400],
    [new RecordedAtOutOfRangeError(), 400],
    [new UnsupportedVideoMimeTypeError('video/mp4'), 415],
    [new VideoContentNotWebmError(), 415],
    [new VideoTooLargeError(), 413],
    [new InsufficientCaptureCreditsError(1, 0), 402],
  ])('mapeia %s para HTTP %i', async (error, status) => {
    const res = fakeRes();
    await uploadController({ execute: async () => { throw error; } }).uploadVideo(uploadReq() as any, res);
    expect(res.statusCode).toBe(status);
    if (status === 402) expect(res.body.code).toBe('INSUFFICIENT_CREDITS');
  });

  it('400 sem arquivo, sem chamar o caso de uso', async () => {
    const execute = vi.fn();
    const res = fakeRes();
    await uploadController({ execute }).uploadVideo(uploadReq({ uploadedVideo: undefined }) as any, res);
    expect(res.statusCode).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });

  it('400 com metadado inválido (data e duração)', async () => {
    const execute = vi.fn();
    const res = fakeRes();
    await uploadController({ execute }).uploadVideo(
      uploadReq({ body: { declaredDurationMs: 'abc', recordedAtUtc: 'ontem' } }) as any,
      res
    );
    expect(res.statusCode).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });

  it.each(['2026', 'Dec 1 1990', '1', '2026-12-08', '2026-12-08T12:00:00'])(
    '400 com recordedAtUtc que não é ISO 8601 completo com fuso (%s)',
    async (recordedAtUtc) => {
      const execute = vi.fn();
      const res = fakeRes();
      await uploadController({ execute }).uploadVideo(
        uploadReq({ body: { declaredDurationMs: '30000', recordedAtUtc } }) as any,
        res
      );
      expect(res.statusCode).toBe(400);
      expect(execute).not.toHaveBeenCalled();
    }
  );

  it('aceita recordedAtUtc ISO 8601 com deslocamento (-03:00) e converte para o instante certo', async () => {
    const execute = vi.fn(async () => ({ id: 'reg-1', status: 'COMPLETED' }));
    const res = fakeRes();
    await uploadController({ execute }).uploadVideo(
      uploadReq({ body: { declaredDurationMs: '30000', recordedAtUtc: '2026-12-08T09:00:00-03:00' } }) as any,
      res
    );
    expect(res.statusCode).toBe(200);
    expect((execute.mock.calls[0] as any[])[0].recordedAtUtc).toEqual(new Date('2026-12-08T12:00:00.000Z'));
  });

  it('POST /capture de um registro VIDEO devolve 400 (UnsupportedCaptureTypeError), não 500', async () => {
    const ctrl = new RecordsController(
      unused,
      { execute: async () => { throw new UnsupportedCaptureTypeError('VIDEO'); } } as any,
      unused, unused, unused, unused, unused, unused, unused, unused
    );
    const res = fakeRes();
    await ctrl.capture({ params: { recordId: 'reg-1' }, user: { userId: 'ana', organizationId: 'org-1' } } as any, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toContain('VIDEO');
  });

  it('D116: combinação de nível errada devolve 400 no /capture e no /upload', async () => {
    const levelError = new WrongIntegrityLevelError('SCREENSHOT', 'LOW', 'use o envio.');
    const ctrl = new RecordsController(
      unused,
      { execute: async () => { throw levelError; } } as any,
      unused, unused, unused, unused, unused, unused, unused, unused, unused, unused,
      { execute: async () => { throw new WrongIntegrityLevelError('VIDEO', 'HIGH', 'use o navegador remoto.'); } } as any
    );
    const user = { userId: 'ana', organizationId: 'org-1' };
    const captured = fakeRes();
    await ctrl.capture({ params: { recordId: 'reg-1' }, user } as any, captured);
    expect(captured.statusCode).toBe(400);
    expect(captured.body.error).toContain('baixa integridade');

    const uploaded = fakeRes();
    await ctrl.uploadVideo(
      {
        params: { recordId: 'reg-1' },
        user,
        headers: {},
        uploadedVideo: { buffer: Buffer.from('x'), mimeType: 'video/webm', originalName: 'v.webm' },
        body: { declaredDurationMs: '1000', recordedAtUtc: '2026-12-08T12:00:00.000Z' },
      } as any,
      uploaded
    );
    expect(uploaded.statusCode).toBe(400);
    expect(uploaded.body.error).toContain('alta integridade');
  });
});

/** D98: multipart real (busboy) com limite de 50 MiB aplicado na leitura. */
describe('receiveVideoUpload (middleware multipart)', () => {
  async function withServer<T>(fn: (url: string, seen: any[]) => Promise<T>): Promise<T> {
    const seen: any[] = [];
    const app = express();
    app.post('/up', receiveVideoUpload, (req: any, res) => {
      seen.push({ body: req.body, file: req.uploadedVideo });
      res.json({ ok: true });
    });
    const server = app.listen(0);
    try {
      return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}/up`, seen);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  it('lê o arquivo e os campos de texto; normaliza o mime (sem codecs)', async () => {
    await withServer(async (url, seen) => {
      const form = new FormData();
      form.append('declaredDurationMs', '1500');
      form.append('recordedAtUtc', '2026-12-08T12:00:00.000Z');
      form.append('file', new Blob([Buffer.from('conteudo')], { type: 'video/webm;codecs=vp9' }), 'g.webm');
      const res = await fetch(url, { method: 'POST', body: form });
      expect(res.status).toBe(200);
      expect(seen[0].body).toEqual({ declaredDurationMs: '1500', recordedAtUtc: '2026-12-08T12:00:00.000Z' });
      expect(seen[0].file.mimeType).toBe('video/webm');
      expect(seen[0].file.buffer.toString()).toBe('conteudo');
    });
  });

  it('413 quando o arquivo passa de 50 MiB', async () => {
    await withServer(async (url, seen) => {
      const form = new FormData();
      form.append('file', new Blob([Buffer.alloc(52_428_801)], { type: 'video/webm' }), 'g.webm');
      const res = await fetch(url, { method: 'POST', body: form });
      expect(res.status).toBe(413);
      expect(seen).toHaveLength(0);
    });
  });

  it('400 quando um campo de texto passa de 1 KiB (não corta o valor em silêncio)', async () => {
    await withServer(async (url, seen) => {
      const form = new FormData();
      form.append('recordedAtUtc', 'x'.repeat(2048));
      const res = await fetch(url, { method: 'POST', body: form });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('recordedAtUtc');
      expect(seen).toHaveLength(0);
    });
  });

  it('413 com arquivo bem maior que o limite (200 MiB): corta durante a leitura, sem receber o corpo inteiro', async () => {
    const TOTAL = 200 * 1024 * 1024;
    const finished: { status: number; bytesRead: number }[] = [];
    const app = express();
    app.post('/up', (req, res, next) => {
      res.on('finish', () => finished.push({ status: res.statusCode, bytesRead: req.socket.bytesRead }));
      next();
    }, receiveVideoUpload, (_req, res) => { res.json({ ok: true }); });
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const boundary = '----veridit-413';
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="g.webm"\r\nContent-Type: video/webm\r\n\r\n`
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      const chunk = Buffer.alloc(1024 * 1024);

      // envia em partes de 1 MiB, respeitando o backpressure, e para quando o servidor responde ou fecha
      const clientStatus = await new Promise<number | undefined>((resolve) => {
        let done = false;
        let sent = 0;
        const stop = (status?: number) => { if (!done) { done = true; resolve(status); } };
        const req = http.request({
          port,
          path: '/up',
          method: 'POST',
          headers: {
            'content-type': `multipart/form-data; boundary=${boundary}`,
            'content-length': head.length + TOTAL + tail.length,
          },
        }, (res) => { res.resume(); stop(res.statusCode); req.destroy(); });
        // o servidor fecha a conexão depois do 413 (Connection: close); EPIPE/ECONNRESET aqui é esperado
        req.on('error', () => stop());
        req.on('close', () => stop());
        const pump = () => {
          while (!done && sent < TOTAL) {
            sent += chunk.length;
            if (!req.write(chunk)) { req.once('drain', pump); return; }
          }
          if (!done) req.end(tail);
        };
        req.write(head);
        pump();
      });

      // a resposta é conferida no servidor (a do cliente pode se perder no fechamento, achado 10)
      expect(finished).toHaveLength(1);
      expect(finished[0].status).toBe(413);
      if (clientStatus !== undefined) expect(clientStatus).toBe(413);
      // o servidor parou de ler muito antes dos 200 MiB: o corte foi durante o streaming
      expect(finished[0].bytesRead).toBeLessThan(TOTAL / 2);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('400 quando não é multipart', async () => {
    await withServer(async (url) => {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect(res.status).toBe(400);
    });
  });
});
