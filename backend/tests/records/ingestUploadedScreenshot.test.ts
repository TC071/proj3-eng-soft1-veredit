import express from 'express';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { EvidenceCaptureCycle } from '../../src/modules/records/domain/EvidenceCaptureCycle';
import { readCaptureInfo } from '../../src/modules/records/domain/CaptureInfo';
import { readManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { InsufficientCaptureCreditsError } from '../../src/modules/records/domain/ICreditWallet';
import { WrongIntegrityLevelError } from '../../src/modules/records/domain/IntegrityLevel';
import { RecordAlreadyCompletedError, RecordBusyError } from '../../src/modules/records/domain/RecordBusyError';
import { NotRecordOwnerError } from '../../src/modules/records/domain/NotRecordOwnerError';
import {
  CapturedAtOutOfRangeError,
  EmptyScreenshotError,
  ScreenshotContentNotPngError,
  ScreenshotTooLargeError,
  UnsupportedScreenshotMimeTypeError,
  WrongCaptureTypeForScreenshotUploadError,
} from '../../src/modules/records/domain/ScreenshotUploadErrors';
import {
  IngestUploadedScreenshotDTO,
  IngestUploadedScreenshotUseCase,
} from '../../src/modules/records/usecases/IngestUploadedScreenshotUseCase';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { RecordsController } from '../../src/modules/records/infra/RecordsController';
import { receiveScreenshotUpload } from '../../src/modules/records/infra/videoUploadMiddleware';
import { FakeNotifier, FakeWallet, InMemoryRecordRepo, MemoryStorage, makeRecord } from './fakes';

/** D118: captura de tela em baixa integridade (quadro da tela do usuário enviado como PNG). */

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('quadro')]);
const hasher = new Sha256IntegrityHasher();

function setup(overrides: Parameters<typeof makeRecord>[0] = {}) {
  const repo = new InMemoryRecordRepo(makeRecord({ integrityLevel: 'LOW', ...overrides }));
  const wallet = new FakeWallet();
  const storage = new MemoryStorage();
  const notifier = new FakeNotifier();
  const useCase = new IngestUploadedScreenshotUseCase(
    new EvidenceCaptureCycle(repo, wallet, 1, notifier),
    repo,
    hasher,
    storage,
    () => new Date('2026-12-15T12:00:00.000Z')
  );
  return { repo, wallet, storage, notifier, useCase };
}

const dto = (over: Partial<IngestUploadedScreenshotDTO> = {}): IngestUploadedScreenshotDTO => ({
  recordId: 'reg-1',
  userId: 'ana',
  organizationId: 'org-1',
  buffer: PNG,
  mimeType: 'image/png',
  capturedAtUtc: new Date('2026-12-15T11:59:30.000Z'),
  clientUserAgent: 'Mozilla/5.0 (teste)',
  clientIp: '203.0.113.7',
  ...over,
});

describe('IngestUploadedScreenshotUseCase (D118)', () => {
  const createdAt = new Date('2026-12-15T11:50:00.000Z');

  it('sucesso: hash do PNG, manifesto CLIENT_UPLOAD baixa integridade, 1 crédito e sem e-mail', async () => {
    const { repo, wallet, storage, notifier, useCase } = setup({ createdAt });
    const record = await useCase.execute(dto());

    expect(record.status).toBe('COMPLETED');
    expect(record.sha256Hash).toBe(hasher.calculateHash(PNG));
    expect(record.serverIp).toBeUndefined();
    expect(record.capturedAt).toEqual(new Date('2026-12-15T11:59:30.000Z'));
    expect(readCaptureInfo(record)).toEqual({ source: 'CLIENT_UPLOAD', uploadedFromIp: '203.0.113.7' });
    expect(wallet.calls).toEqual(['reserve:reg-1', 'confirm:res-reg-1']);
    expect(notifier.sent).toHaveLength(0); // REQ 11 fica para o plano de e-mails

    const manifestPath = readManifestInfo(record)!.filePath;
    const manifestBytes = await storage.read(manifestPath);
    expect(hasher.calculateHash(manifestBytes)).toBe(readManifestInfo(record)!.sha256);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    expect(manifest).toMatchObject({
      source: 'CLIENT_UPLOAD',
      integrityLevel: 'LOW',
      captureType: 'SCREENSHOT',
      declaredTargetUrl: 'https://exemplo.com',
      capturedAtUtc: '2026-12-15T11:59:30.000Z',
      uploadedAtUtc: '2026-12-15T12:00:00.000Z',
      uploadedFromIp: '203.0.113.7',
      clientUserAgent: 'Mozilla/5.0 (teste)',
      evidence: { mimeType: 'image/png', sizeBytes: PNG.length, sha256: record.sha256Hash },
    });
    expect(manifest.requestedUrl).toBeUndefined();
    expect(repo.record.status).toBe('COMPLETED');
  });

  it('sem saldo: FAILED, nada gravado, e dá para tentar de novo', async () => {
    const { repo, wallet, storage, useCase } = setup({ createdAt });
    wallet.balance = 0;
    await expect(useCase.execute(dto())).rejects.toThrow(InsufficientCaptureCreditsError);
    expect(repo.record.status).toBe('FAILED');
    expect(storage.files.size).toBe(0);
    wallet.balance = 1;
    await expect(useCase.execute(dto())).resolves.toMatchObject({ status: 'COMPLETED' });
  });

  it('conflito: registro em captura ou já concluído (409)', async () => {
    await expect(setup({ createdAt, status: 'CAPTURING', startedAt: new Date() }).useCase.execute(dto())).rejects.toThrow(
      RecordBusyError
    );
    const done = setup({ createdAt, status: 'COMPLETED' });
    await expect(done.useCase.execute(dto())).rejects.toThrow(RecordAlreadyCompletedError);
    expect(done.wallet.calls).toEqual([]);
  });

  it('falha no storage: estorna, FAILED com mensagem genérica e sem detalhe interno (C-03)', async () => {
    const { repo, wallet, storage, useCase } = setup({ createdAt });
    storage.failSave = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = await useCase.execute(dto()).catch((e) => e);
    vi.restoreAllMocks();
    expect(err).toBeInstanceOf(CaptureFailedError);
    expect(err.message).not.toContain('/srv');
    expect(wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
    expect(repo.record.status).toBe('FAILED');
  });

  it('combinação errada (vídeo, ou tela em alta) e registro alheio: recusa sem travar nem reservar', async () => {
    const video = setup({ createdAt, captureType: 'VIDEO' });
    await expect(video.useCase.execute(dto())).rejects.toThrow(WrongCaptureTypeForScreenshotUploadError);
    const high = setup({ createdAt, integrityLevel: 'HIGH' });
    await expect(high.useCase.execute(dto())).rejects.toThrow(WrongIntegrityLevelError);
    const shared = setup({ createdAt, userId: 'bia' });
    await expect(shared.useCase.execute(dto())).rejects.toThrow(NotRecordOwnerError);
    for (const s of [video, high, shared]) {
      expect(s.repo.claims).toBe(0);
      expect(s.wallet.calls).toEqual([]);
    }
  });

  it('conteúdo inválido: mime, vazio, assinatura, tamanho e data fora da janela, antes de reservar', async () => {
    const cases: Array<[Partial<IngestUploadedScreenshotDTO>, new (...args: any[]) => Error]> = [
      [{ mimeType: 'image/jpeg' }, UnsupportedScreenshotMimeTypeError],
      [{ buffer: Buffer.alloc(0) }, EmptyScreenshotError],
      [{ buffer: Buffer.from('GIF89a......') }, ScreenshotContentNotPngError],
      [{ buffer: Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]) }, ScreenshotTooLargeError],
      [{ capturedAtUtc: new Date('2026-12-15T12:10:00.000Z') }, CapturedAtOutOfRangeError], // futuro
      [{ capturedAtUtc: new Date('2026-12-15T11:40:00.000Z') }, CapturedAtOutOfRangeError], // antes da criação
    ];
    for (const [over, error] of cases) {
      const s = setup({ createdAt });
      await expect(s.useCase.execute(dto(over))).rejects.toThrow(error);
      expect(s.wallet.calls).toEqual([]);
    }
  });
});

describe('POST /records/:id/upload-screenshot (D118)', () => {
  async function post(form: FormData, execute = vi.fn(async () => ({ id: 'reg-1' }))) {
    const controller = new RecordsController(
      ...(Array(15).fill(undefined) as []),
    );
    (controller as any).ingestUploadedScreenshotUseCase = { execute };
    const app = express();
    app.post('/up', (req: any, _res, next) => {
      req.user = { userId: 'ana', organizationId: 'org-1' };
      next();
    }, receiveScreenshotUpload, (req: any, res) => {
      req.params = { recordId: 'reg-1' };
      return controller.uploadScreenshot(req, res);
    });
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/up`, { method: 'POST', body: form });
      return { status: res.status, body: await res.json(), execute };
    } finally {
      server.close();
    }
  }

  it('lê o PNG e a data e chama o caso de uso; data inválida dá 400; arquivo acima de 10 MiB dá 413', async () => {
    const ok = new FormData();
    ok.append('capturedAtUtc', '2026-12-15T09:00:00-03:00');
    ok.append('file', new Blob([PNG], { type: 'image/png' }), 'tela.png');
    const res = await post(ok);
    expect(res.status).toBe(200);
    const call = (res.execute.mock.calls[0] as any[])[0];
    expect(call.mimeType).toBe('image/png');
    expect(call.capturedAtUtc).toEqual(new Date('2026-12-15T12:00:00.000Z'));

    const badDate = new FormData();
    badDate.append('capturedAtUtc', 'ontem');
    badDate.append('file', new Blob([PNG], { type: 'image/png' }), 'tela.png');
    expect((await post(badDate)).status).toBe(400);

    const big = new FormData();
    big.append('capturedAtUtc', '2026-12-15T12:00:00.000Z');
    big.append('file', new Blob([Buffer.alloc(10 * 1024 * 1024 + 1)], { type: 'image/png' }), 'tela.png');
    expect((await post(big)).status).toBe(413);
  });

  it('erros do caso de uso viram 415, 400 e 402', async () => {
    const form = () => {
      const f = new FormData();
      f.append('capturedAtUtc', '2026-12-15T12:00:00.000Z');
      f.append('file', new Blob([PNG], { type: 'image/png' }), 'tela.png');
      return f;
    };
    const fail = (err: Error) => vi.fn(async () => { throw err; });
    expect((await post(form(), fail(new ScreenshotContentNotPngError()))).status).toBe(415);
    expect((await post(form(), fail(new WrongIntegrityLevelError('SCREENSHOT', 'HIGH', 'x')))).status).toBe(400);
    const noCredits = await post(form(), fail(new InsufficientCaptureCreditsError(1, 0)));
    expect(noCredits.status).toBe(402);
    expect(noCredits.body.code).toBe('INSUFFICIENT_CREDITS');
  });
});
