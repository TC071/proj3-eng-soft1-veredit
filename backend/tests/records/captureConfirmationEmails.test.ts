import { afterEach, describe, expect, it, vi } from 'vitest';
import { EvidenceCaptureCycle } from '../../src/modules/records/domain/EvidenceCaptureCycle';
import { CaptureStrategyRegistry } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { IngestUploadedScreenshotUseCase } from '../../src/modules/records/usecases/IngestUploadedScreenshotUseCase';
import { IngestUploadedVideoUseCase } from '../../src/modules/records/usecases/IngestUploadedVideoUseCase';
import { OpenRemoteSessionUseCase } from '../../src/modules/records/usecases/remote/OpenRemoteSessionUseCase';
import { StartRemoteRecordingUseCase } from '../../src/modules/records/usecases/remote/StartRemoteRecordingUseCase';
import { CompleteRemoteRecordingUseCase } from '../../src/modules/records/usecases/remote/CompleteRemoteRecordingUseCase';
import { RemoteSessionTerminator } from '../../src/modules/records/usecases/remote/RemoteSessionTerminator';
import { InMemoryRemoteSessionRegistry } from '../../src/modules/records/infra/remote/InMemoryRemoteSessionRegistry';
import { IdentityRecordingNotifier } from '../../src/modules/records/infra/IdentityRecordingNotifier';
import { IdentityScreenCaptureNotifier } from '../../src/modules/records/infra/IdentityScreenCaptureNotifier';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IEmailQueue } from '../../src/modules/identity/domain/IEmailQueue';
import { IUserRepository } from '../../src/modules/identity/domain/IUserRepository';
import { EmailMessage } from '../../src/modules/identity/domain/EmailMessage';
import { User } from '../../src/modules/identity/domain/User';
import { renderEmail } from '../../src/modules/identity/infra/email/templates';
import { FakeNotifier, FakeScreenCaptureNotifier, FakeWallet, InMemoryRecordRepo, MemoryStorage, makeRecord } from './fakes';
import { FakeClock, FakeSession, fakeSession } from './remote/fakes';

/**
 * REQ 10 e 11 (D121, D122): e-mail de conclusão em cada um dos quatro modos de coleta, com os
 * adaptadores reais até a fila do C05 e o template renderizado, para conferir o texto por origem.
 */

const actor = { userId: 'ana', organizationId: 'org-1' };
const hasher = new Sha256IntegrityHasher();
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('quadro')]);
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('webm-de-teste'.repeat(100))]);
const policy = { assertAllowed: async () => {}, isBlockedAddress: () => false };

/** Fila do C05 em memória; `fail` simula a caixa de saída fora do ar. */
class MemoryEmailQueue implements IEmailQueue {
  messages: EmailMessage[] = [];
  fail = false;
  async enqueue(message: EmailMessage) {
    if (this.fail) throw Object.assign(new Error('insert falhou para ana@escritorio.com'), { code: '57P01' });
    this.messages.push(message);
  }
}

function mail() {
  const userRepository = {
    findById: vi.fn(
      async () =>
        new User({
          id: 'ana',
          name: 'Dra. Ana',
          email: 'ana@escritorio.com',
          passwordHash: 'hash',
          accountType: 'lawyer',
          cpf: '12345678901',
          oab: 'BA 12345',
        })
    ),
  } as unknown as IUserRepository;
  const queue = new MemoryEmailQueue();
  return {
    queue,
    recording: new IdentityRecordingNotifier(userRepository, queue, 'http://localhost:3000'),
    screen: new IdentityScreenCaptureNotifier(userRepository, queue, 'http://localhost:3000'),
    rendered: () => queue.messages.map(renderEmail),
  };
}

function serverScreenshot(record: EvidenceRecord, strategyResult?: () => Promise<any>) {
  const repo = new InMemoryRecordRepo(record);
  const wallet = new FakeWallet();
  const m = mail();
  const strategy = {
    capture: vi.fn(
      strategyResult ??
        (async () => ({
          buffer: PNG,
          serverIp: '93.184.216.34',
          httpHeaders: { 'content-type': 'text/html' },
          httpStatus: 200,
          httpStatusText: 'OK',
          finalUrl: 'https://exemplo.com/',
          capturedAt: new Date('2026-12-15T12:00:00.000Z'),
          mimeType: 'image/png',
        }))
    ),
  };
  const useCase = new CaptureEvidenceUseCase(
    repo,
    new CaptureStrategyRegistry({ SCREENSHOT: strategy, VIDEO: strategy }),
    hasher,
    new MemoryStorage(),
    policy,
    wallet,
    1,
    m.recording,
    m.screen
  );
  return { repo, wallet, ...m, useCase };
}

function uploadedScreenshot(storage = new MemoryStorage()) {
  const repo = new InMemoryRecordRepo(makeRecord({ integrityLevel: 'LOW' }));
  const wallet = new FakeWallet();
  const m = mail();
  const useCase = new IngestUploadedScreenshotUseCase(
    new EvidenceCaptureCycle(repo, wallet, 1, m.recording, m.screen),
    repo,
    hasher,
    storage
  );
  const execute = () =>
    useCase.execute({
      ...actor,
      recordId: 'reg-1',
      buffer: PNG,
      mimeType: 'image/png',
      capturedAtUtc: new Date(Date.now() - 30_000),
      clientUserAgent: 'Mozilla/5.0 (teste)',
      clientIp: '203.0.113.7',
    });
  return { repo, wallet, ...m, execute };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('REQ 11 (D121): e-mail da captura de tela concluída', () => {
  it('alta integridade: um e-mail, "O Veridit capturou a página", com o código HTTP', async () => {
    const t = serverScreenshot(makeRecord({ integrityLevel: 'HIGH' }));
    const record = await t.useCase.execute({ ...actor, recordId: 'reg-1' });
    expect(record.status).toBe('COMPLETED');

    expect(t.queue.messages).toHaveLength(1);
    expect(t.queue.messages[0]).toMatchObject({
      to: 'ana@escritorio.com',
      template: 'screenCaptureConfirmed',
      data: { origin: 'SERVER_CAPTURE', integrityLevel: 'HIGH', httpStatus: 200, sha256Hash: record.sha256Hash },
    });
    const [email] = t.rendered();
    expect(email.text).toContain('O Veridit capturou a página');
    expect(email.text).toContain('Código HTTP da página: 200');
    expect(email.text).toContain('Alta integridade');
    expect(email.text).toContain('http://localhost:3000/registros/reg-1');
  });

  it('baixa integridade: um e-mail, "A captura que você fez foi recebida", sem código HTTP', async () => {
    const t = uploadedScreenshot();
    const record = await t.execute();
    expect(record.status).toBe('COMPLETED');

    expect(t.queue.messages).toHaveLength(1);
    expect(t.queue.messages[0]).toMatchObject({
      template: 'screenCaptureConfirmed',
      data: { origin: 'CLIENT_UPLOAD', integrityLevel: 'LOW', targetUrl: 'https://exemplo.com' },
    });
    expect(t.queue.messages[0].data).not.toHaveProperty('httpStatus');
    const [email] = t.rendered();
    expect(email.text).toContain('A captura que você fez foi recebida e registrada');
    expect(email.text).toContain('Endereço declarado: https://exemplo.com');
    expect(email.text).not.toContain('O Veridit capturou');
  });

  it('captura que falha não enfileira e-mail (servidor e envio)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const server = serverScreenshot(makeRecord({ integrityLevel: 'HIGH' }), async () => {
      throw new Error('navegador caiu');
    });
    await expect(server.useCase.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow(CaptureFailedError);
    expect(server.repo.record.status).toBe('FAILED');
    expect(server.queue.messages).toEqual([]);

    const storage = new MemoryStorage();
    storage.failSave = true;
    const upload = uploadedScreenshot(storage);
    await expect(upload.execute()).rejects.toThrow(CaptureFailedError);
    expect(upload.repo.record.status).toBe('FAILED');
    expect(upload.queue.messages).toEqual([]);
  });

  it('falha da fila não quebra a captura nem o crédito, e o log não leva dados pessoais', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const t of [serverScreenshot(makeRecord({ integrityLevel: 'HIGH' })), uploadedScreenshot()]) {
      t.queue.fail = true;
      const run = 'useCase' in t ? () => t.useCase.execute({ ...actor, recordId: 'reg-1' }) : t.execute;
      const record = await run();
      expect(record.status).toBe('COMPLETED');
      expect(t.repo.record.status).toBe('COMPLETED');
      expect(t.wallet.calls).toEqual(['reserve:reg-1', 'confirm:res-reg-1']);
    }
    const lines = logged.mock.calls.map((args) => args.map(String).join(' '));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toContain('REQ 11');
      expect(line).toContain('reg-1');
      expect(line).not.toContain('ana@escritorio.com');
      expect(line).not.toContain('Dra. Ana');
    }
  });

  it('captura de tela não manda o e-mail de gravação de vídeo', async () => {
    const recording = new FakeNotifier();
    const screen = new FakeScreenCaptureNotifier();
    const repo = new InMemoryRecordRepo(makeRecord());
    const cycle = new EvidenceCaptureCycle(repo, new FakeWallet(), 1, recording, screen);
    const claim = await cycle.begin(repo.record, 'ana');
    claim.record.markAsCompleted('/f', 'a'.repeat(64), undefined, new Date(), {});
    await cycle.settle(claim);
    expect(recording.sent).toEqual([]);
    expect(screen.sent.map((n) => n.recordId)).toEqual(['reg-1']);
  });
});

describe('REQ 10 (D122): texto do e-mail de vídeo conforme a origem', () => {
  it('CLIENT_UPLOAD: "O vídeo que você gravou foi recebido e registrado", e nenhum e-mail de captura de tela', async () => {
    const repo = new InMemoryRecordRepo(makeRecord({ captureType: 'VIDEO', integrityLevel: 'LOW' }));
    const m = mail();
    const useCase = new IngestUploadedVideoUseCase(repo, hasher, new MemoryStorage(), new FakeWallet(), 1, m.recording);
    await useCase.execute({
      ...actor,
      recordId: 'reg-1',
      buffer: WEBM,
      mimeType: 'video/webm',
      sizeBytes: WEBM.length,
      declaredDurationMs: 30_000,
      recordedAtUtc: new Date(Date.now() - 60_000),
      clientUserAgent: 'Mozilla/5.0 (teste)',
      clientIp: '203.0.113.7',
    });

    expect(m.queue.messages.map((msg) => msg.template)).toEqual(['recordingConfirmed']);
    expect(m.queue.messages[0].data).toMatchObject({ origin: 'CLIENT_UPLOAD', integrityLevel: 'LOW' });
    const [email] = m.rendered();
    expect(email.text).toContain('O vídeo que você gravou foi recebido e registrado');
    expect(email.text).not.toContain('navegador do Veridit');
    expect(email.text).not.toContain('A gravação de vídeo da página solicitada foi concluída');
  });

  it('REMOTE_BROWSER: "A gravação feita no navegador do Veridit foi concluída", e nenhum e-mail de captura de tela', async () => {
    const repo = new InMemoryRecordRepo(makeRecord({ captureType: 'VIDEO', integrityLevel: 'HIGH' }));
    const m = mail();
    const screen = new FakeScreenCaptureNotifier();
    const cycle = new EvidenceCaptureCycle(repo, new FakeWallet(), 1, m.recording, screen);
    const clock = new FakeClock();
    const registry = new InMemoryRemoteSessionRegistry(
      { maxSessions: 3, idleTimeoutMs: 5 * 60_000, maxLifetimeMs: 15 * 60_000 },
      clock
    );
    const terminator = new RemoteSessionTerminator(cycle);
    const sessions: FakeSession[] = [];
    const launcher = {
      launch: vi.fn(async () => {
        const s = fakeSession();
        sessions.push(s);
        return s;
      }),
    };
    await new OpenRemoteSessionUseCase(registry, launcher, policy, cycle, terminator).execute({ ...actor, recordId: 'reg-1' });
    await new StartRemoteRecordingUseCase(registry, cycle, clock).execute(actor);
    const record = await new CompleteRemoteRecordingUseCase(registry, cycle, repo, hasher, new MemoryStorage(), terminator).execute(
      actor
    );
    expect(record.status).toBe('COMPLETED');

    expect(screen.sent).toEqual([]);
    expect(m.queue.messages.map((msg) => msg.template)).toEqual(['recordingConfirmed']);
    expect(m.queue.messages[0].data).toMatchObject({ origin: 'REMOTE_BROWSER', integrityLevel: 'HIGH' });
    const [email] = m.rendered();
    expect(email.text).toContain('A gravação feita no navegador do Veridit foi concluída');
    expect(email.text).not.toContain('O vídeo que você gravou');
  });

  it('SERVER_CAPTURE (fallback oculto da D98): texto de antes, e nenhum e-mail de captura de tela', async () => {
    const t = serverScreenshot(makeRecord({ captureType: 'VIDEO', integrityLevel: 'HIGH' }), async () => ({
      buffer: WEBM,
      httpStatus: 200,
      capturedAt: new Date('2026-12-15T12:00:00.000Z'),
      mimeType: 'video/webm',
    }));
    await t.useCase.execute({ ...actor, recordId: 'reg-1' });
    expect(t.queue.messages.map((msg) => msg.template)).toEqual(['recordingConfirmed']);
    expect(t.queue.messages[0].data).toMatchObject({ origin: 'SERVER_CAPTURE', integrityLevel: 'HIGH' });
    expect(t.rendered()[0].text).toContain('A gravação de vídeo da página solicitada foi concluída');
  });
});

describe('IdentityScreenCaptureNotifier (D121)', () => {
  it('usuário apagado: não enfileira e não falha', async () => {
    const queue = new MemoryEmailQueue();
    const users = { findById: vi.fn(async () => null) } as unknown as IUserRepository;
    const adapter = new IdentityScreenCaptureNotifier(users, queue, 'http://localhost:3000/');
    await expect(
      adapter.notifyScreenCaptureCompleted({
        userId: 'sumiu',
        recordId: 'reg-1',
        recordTitle: 'Prova',
        targetUrl: 'https://exemplo.com',
        sha256Hash: 'a'.repeat(64),
        capturedAt: new Date(),
        origin: 'SERVER_CAPTURE',
        integrityLevel: 'HIGH',
      })
    ).resolves.toBeUndefined();
    expect(queue.messages).toEqual([]);
  });
});
