import { describe, expect, it, vi } from 'vitest';
import { InMemoryRemoteSessionRegistry } from '../../../src/modules/records/infra/remote/InMemoryRemoteSessionRegistry';
import { Sha256IntegrityHasher } from '../../../src/modules/records/infra/Sha256IntegrityHasher';
import { EvidenceCaptureCycle } from '../../../src/modules/records/domain/EvidenceCaptureCycle';
import { readCaptureInfo } from '../../../src/modules/records/domain/CaptureInfo';
import { readManifestInfo } from '../../../src/modules/records/domain/EvidenceManifest';
import { CaptureFailedError } from '../../../src/modules/records/domain/CaptureFailedError';
import { InsufficientCaptureCreditsError } from '../../../src/modules/records/domain/ICreditWallet';
import { WrongIntegrityLevelError } from '../../../src/modules/records/domain/IntegrityLevel';
import { NotRecordOwnerError } from '../../../src/modules/records/domain/NotRecordOwnerError';
import { RecordAlreadyCompletedError } from '../../../src/modules/records/domain/RecordBusyError';
import { TargetUrlNotAllowedError } from '../../../src/modules/records/domain/TargetUrlNotAllowedError';
import {
  RemoteRecordingStateError,
  RemoteSessionNotFoundError,
  WrongCaptureTypeForRemoteRecordingError,
} from '../../../src/modules/records/domain/remote/RemoteSessionErrors';
import { OpenRemoteSessionUseCase } from '../../../src/modules/records/usecases/remote/OpenRemoteSessionUseCase';
import { StartRemoteRecordingUseCase } from '../../../src/modules/records/usecases/remote/StartRemoteRecordingUseCase';
import { CompleteRemoteRecordingUseCase } from '../../../src/modules/records/usecases/remote/CompleteRemoteRecordingUseCase';
import { CloseRemoteSessionUseCase } from '../../../src/modules/records/usecases/remote/CloseRemoteSessionUseCase';
import { ExpireRemoteSessionsUseCase } from '../../../src/modules/records/usecases/remote/ExpireRemoteSessionsUseCase';
import { RelayRemoteInputUseCase } from '../../../src/modules/records/usecases/remote/RelayRemoteInputUseCase';
import { AttachRemoteScreenUseCase } from '../../../src/modules/records/usecases/remote/AttachRemoteScreenUseCase';
import {
  RECORDING_CANCELLED,
  RECORDING_INTERRUPTED,
  RemoteSessionTerminator,
} from '../../../src/modules/records/usecases/remote/RemoteSessionTerminator';
import { FakeNotifier, FakeWallet, InMemoryRecordRepo, MemoryStorage, makeRecord } from '../fakes';
import { FakeClock, FakeSession, fakeSession } from './fakes';

/** D117: gravação de vídeo em alta integridade pelo navegador remoto. */

const policy = {
  assertAllowed: async (url: string) => {
    if (url.includes('127.0.0.1')) throw new TargetUrlNotAllowedError('interno');
  },
  isBlockedAddress: () => false,
};
const actor = { userId: 'ana', organizationId: 'org-1' };
const MAX_RECORDING_MS = 120_000;

function setup(recordOverrides: Parameters<typeof makeRecord>[0] = {}) {
  const repo = new InMemoryRecordRepo(makeRecord({ captureType: 'VIDEO', integrityLevel: 'HIGH', ...recordOverrides }));
  const wallet = new FakeWallet();
  const notifier = new FakeNotifier();
  const storage = new MemoryStorage();
  const clock = new FakeClock();
  const registry = new InMemoryRemoteSessionRegistry(
    { maxSessions: 3, idleTimeoutMs: 5 * 60_000, maxLifetimeMs: 15 * 60_000 },
    clock
  );
  const cycle = new EvidenceCaptureCycle(repo, wallet, 1, notifier);
  const terminator = new RemoteSessionTerminator(cycle);
  const sessions: FakeSession[] = [];
  const launcher = { launch: vi.fn(async () => {
    const s = fakeSession();
    sessions.push(s);
    return s;
  }) };
  const hasher = new Sha256IntegrityHasher();
  const complete = new CompleteRemoteRecordingUseCase(registry, cycle, repo, hasher, storage, terminator);
  return {
    repo,
    wallet,
    notifier,
    storage,
    clock,
    registry,
    sessions,
    launcher,
    hasher,
    open: new OpenRemoteSessionUseCase(registry, launcher, policy, cycle, terminator),
    start: new StartRemoteRecordingUseCase(registry, cycle, clock),
    complete,
    close: new CloseRemoteSessionUseCase(registry, terminator),
    expire: new ExpireRemoteSessionsUseCase(registry, terminator, complete, MAX_RECORDING_MS, clock),
  };
}

describe('abrir a sessão remota ligada ao registro (D117)', () => {
  it('abre na URL do registro e reaproveita a sessão do mesmo registro', async () => {
    const t = setup();
    const first = await t.open.execute({ ...actor, recordId: 'reg-1' });
    const second = await t.open.execute({ ...actor, recordId: 'reg-1' });
    expect(t.launcher.launch).toHaveBeenCalledTimes(1);
    expect(t.sessions[0].dispatched).toEqual([{ type: 'navigate', url: 'https://exemplo.com' }]);
    expect(second).toMatchObject({ sessionId: first.sessionId, reused: true, recordId: 'reg-1' });
  });

  it('só vídeo em alta integridade, do próprio usuário, não concluído — antes de abrir o navegador', async () => {
    await expect(setup({ captureType: 'SCREENSHOT' }).open.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow(
      WrongCaptureTypeForRemoteRecordingError
    );
    await expect(setup({ integrityLevel: 'LOW' }).open.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow(
      WrongIntegrityLevelError
    );
    await expect(setup({ userId: 'bia' }).open.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow(NotRecordOwnerError);
    await expect(setup({ status: 'COMPLETED' }).open.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow(
      RecordAlreadyCompletedError
    );
    const internal = setup({ targetUrl: 'http://127.0.0.1/admin' });
    await expect(internal.open.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow(TargetUrlNotAllowedError);
    expect(internal.launcher.launch).not.toHaveBeenCalled();
  });

  it('libera a vaga se o navegador não abre', async () => {
    const t = setup();
    t.launcher.launch.mockRejectedValueOnce(new Error('sem chrome'));
    await expect(t.open.execute({ ...actor, recordId: 'reg-1' })).rejects.toThrow('sem chrome');
    await expect(t.open.execute({ ...actor, recordId: 'reg-1' })).resolves.toMatchObject({ reused: false });
  });

  it('uma por usuário: abrir para outro registro encerra a anterior e estorna a gravação dela', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await t.start.execute(actor);
    // o mesmo usuário abre para outro registro (o repositório do teste troca o registro)
    const other = makeRecord({ id: 'reg-2', captureType: 'VIDEO', integrityLevel: 'HIGH' });
    const previous = t.repo.record;
    t.repo.record = other;
    await t.open.execute({ ...actor, recordId: 'reg-2' });
    expect(t.sessions[0].closedWith).toBeDefined();
    expect(t.sessions[0].discarded).toBe(1);
    expect(t.wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
    expect(previous.status).toBe('FAILED');
    expect(readCaptureInfo(previous)?.failureReason).toBe(RECORDING_CANCELLED);
    expect(t.registry.findByOwner('ana')?.recordId).toBe('reg-2');
  });
});

describe('gravar e concluir como evidência (D117)', () => {
  it('Gravar trava e reserva; Parar gera WebM + manifesto REMOTE_BROWSER, confirma, manda e-mail e destrói a sessão', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    const started = await t.start.execute(actor);
    expect(started.recordId).toBe('reg-1');
    expect(t.repo.record.status).toBe('CAPTURING');
    expect(t.wallet.calls).toEqual(['reserve:reg-1']);

    const record = await t.complete.execute(actor);
    expect(record.status).toBe('COMPLETED');
    expect(record.sha256Hash).toBe(t.hasher.calculateHash(t.sessions[0].video));
    expect(record.serverIp).toBe('93.184.216.34');
    expect(record.capturedAt).toEqual(new Date('2026-12-15T12:00:00.000Z'));
    expect(record.httpHeaders).toEqual({ 'content-type': 'text/html', server: 'exemplo' });
    expect(readCaptureInfo(record)).toMatchObject({
      source: 'REMOTE_BROWSER',
      httpStatus: 200,
      finalUrl: 'https://exemplo.com/pagina',
      durationMs: 30_000,
      visitedUrlCount: 2,
    });
    expect(t.wallet.calls).toEqual(['reserve:reg-1', 'confirm:res-reg-1']);
    expect(t.notifier.sent.map((n) => n.recordId)).toEqual(['reg-1']);
    expect(t.sessions[0].closedWith).toBe('gravação concluída');
    expect(t.registry.size()).toBe(0);

    const manifestInfo = readManifestInfo(record)!;
    const manifestBytes = await t.storage.read(manifestInfo.filePath);
    expect(t.hasher.calculateHash(manifestBytes)).toBe(manifestInfo.sha256);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    expect(manifest).toMatchObject({
      source: 'REMOTE_BROWSER',
      integrityLevel: 'HIGH',
      captureType: 'VIDEO',
      requestedUrl: 'https://exemplo.com',
      finalUrl: 'https://exemplo.com/pagina',
      httpStatus: 200,
      serverIp: '93.184.216.34',
      recordingStartedAtUtc: '2026-12-15T12:00:00.000Z',
      recordingStoppedAtUtc: '2026-12-15T12:00:30.000Z',
      durationMs: 30_000,
      browser: { userAgent: 'Mozilla/5.0 HeadlessChrome/127', viewport: { width: 1280, height: 720 } },
      evidence: { mimeType: 'video/webm', sha256: record.sha256Hash },
    });
    expect(manifest.visitedUrls).toHaveLength(2);
    // a resposta de Parar não leva caminho de arquivo do servidor
    expect(JSON.stringify(manifest)).not.toContain('/tmp');
  });

  it('sem saldo: a gravação nem começa e o registro fica FAILED', async () => {
    const t = setup();
    t.wallet.balance = 0;
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await expect(t.start.execute(actor)).rejects.toThrow(InsufficientCaptureCreditsError);
    expect(t.sessions[0].isRecording()).toBe(false);
    expect(t.repo.record.status).toBe('FAILED');
  });

  it('Gravar duas vezes: 409 (estado), sem segunda reserva', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await t.start.execute(actor);
    await expect(t.start.execute(actor)).rejects.toThrow(RemoteRecordingStateError);
    expect(t.wallet.calls).toEqual(['reserve:reg-1']);
  });

  it('ffmpeg não inicia: estorna e o registro fica FAILED', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    t.sessions[0].failStart = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(t.start.execute(actor)).rejects.toThrow(CaptureFailedError);
    vi.restoreAllMocks();
    expect(t.wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
    expect(t.repo.record.status).toBe('FAILED');
  });

  it('falha ao parar ou no storage: estorna, FAILED genérico (C-03) e a sessão é destruída', async () => {
    for (const breakIt of ['stop', 'storage', 'empty'] as const) {
      const t = setup();
      await t.open.execute({ ...actor, recordId: 'reg-1' });
      await t.start.execute(actor);
      if (breakIt === 'stop') t.sessions[0].failStop = true;
      if (breakIt === 'storage') t.storage.failSave = true;
      if (breakIt === 'empty') t.sessions[0].video = Buffer.alloc(0);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const err = await t.complete.execute(actor).catch((e) => e);
      vi.restoreAllMocks();
      expect(err).toBeInstanceOf(CaptureFailedError);
      expect(err.message).not.toMatch(/ffmpeg|\/srv/);
      expect(t.wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
      expect(t.repo.record.status).toBe('FAILED');
      expect(t.registry.size()).toBe(0);
      expect(t.sessions[0].isClosed()).toBe(true);
    }
  });

  it('Parar sem gravação: 409', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await expect(t.complete.execute(actor)).rejects.toThrow(RemoteRecordingStateError);
  });
});

describe('fim da sessão: cancelar, tempo limite, organização (D117)', () => {
  it('cancelar durante a gravação descarta o vídeo e devolve o crédito', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await t.start.execute(actor);
    await t.close.execute(actor);
    expect(t.sessions[0].discarded).toBe(1);
    expect(t.sessions[0].isClosed()).toBe(true);
    expect(t.wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
    expect(readCaptureInfo(t.repo.record)?.failureReason).toBe(RECORDING_CANCELLED);
    expect(t.registry.size()).toBe(0);
    // dá para gravar de novo depois
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await expect(t.start.execute(actor)).resolves.toMatchObject({ recordId: 'reg-1' });
  });

  it('gravação que passou do tempo máximo e não foi concluída pela tela: o servidor conclui', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await t.start.execute(actor);
    t.clock.advance(MAX_RECORDING_MS - 1000);
    expect(await t.expire.execute()).toEqual({ completed: 0, expired: 0 });
    t.clock.advance(20_000);
    expect(await t.expire.execute()).toEqual({ completed: 1, expired: 0 });
    expect(t.repo.record.status).toBe('COMPLETED');
    expect(t.wallet.calls).toEqual(['reserve:reg-1', 'confirm:res-reg-1']);
  });

  it('navegador caído durante a gravação: a sessão sai e o crédito volta', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    await t.start.execute(actor);
    await t.sessions[0].close('o navegador remoto parou');
    expect(await t.expire.execute()).toEqual({ completed: 0, expired: 1 });
    expect(t.wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
    expect(readCaptureInfo(t.repo.record)?.failureReason).toBe(RECORDING_INTERRUPTED);
  });

  it('sessão parada 5 min: expira e fecha', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    t.clock.advance(5 * 60_000);
    expect(await t.expire.execute()).toEqual({ completed: 0, expired: 1 });
    expect(t.sessions[0].closedWith).toBe('tempo limite');
  });

  it('depois de trocar de organização, a sessão aberta na outra não é encontrada', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    const otherOrg = { userId: 'ana', organizationId: 'org-2' };
    expect(() => new AttachRemoteScreenUseCase(t.registry).execute(otherOrg)).toThrow(RemoteSessionNotFoundError);
    await expect(t.start.execute(otherOrg)).rejects.toThrow(RemoteSessionNotFoundError);
    await expect(t.close.execute(otherOrg)).rejects.toThrow(RemoteSessionNotFoundError);
  });
});

describe('entrada do usuário no navegador remoto (D117)', () => {
  it('só repassa para a sessão do próprio usuário e confere a navegação pela política', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    const relay = new RelayRemoteInputUseCase(t.registry, policy);
    await relay.execute({ ...actor, event: { type: 'navigate', url: 'https://github.com' } });
    expect(t.sessions[0].dispatched).toContainEqual({ type: 'navigate', url: 'https://github.com' });
    await expect(
      relay.execute({ userId: 'bia', organizationId: 'org-1', event: { type: 'back' } })
    ).rejects.toThrow(RemoteSessionNotFoundError);
    await expect(relay.execute({ ...actor, event: { type: 'navigate', url: 'http://127.0.0.1/' } })).rejects.toThrow(
      TargetUrlNotAllowedError
    );
  });

  it('não aceita mais data: nem about:blank digitados (dívida do spike)', async () => {
    const t = setup();
    await t.open.execute({ ...actor, recordId: 'reg-1' });
    const relay = new RelayRemoteInputUseCase(t.registry, policy);
    for (const url of ['data:text/html,<b>x</b>', 'about:blank', 'javascript:alert(1)', 'file:///etc/passwd']) {
      await expect(relay.execute({ ...actor, event: { type: 'navigate', url } })).rejects.toThrow(TargetUrlNotAllowedError);
    }
    expect(t.sessions[0].dispatched).toHaveLength(1); // só a navegação inicial
  });
});
