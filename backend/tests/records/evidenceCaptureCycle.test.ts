import { describe, expect, it, vi } from 'vitest';
import { EvidenceCaptureCycle } from '../../src/modules/records/domain/EvidenceCaptureCycle';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { readCaptureInfo } from '../../src/modules/records/domain/CaptureInfo';
import { InsufficientCaptureCreditsError, RecordCreditConflictError } from '../../src/modules/records/domain/ICreditWallet';
import { NotRecordOwnerError } from '../../src/modules/records/domain/NotRecordOwnerError';
import { RecordAlreadyCompletedError, RecordBusyError } from '../../src/modules/records/domain/RecordBusyError';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { WrongIntegrityLevelError } from '../../src/modules/records/domain/IntegrityLevel';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { IngestUploadedVideoUseCase } from '../../src/modules/records/usecases/IngestUploadedVideoUseCase';
import { CaptureStrategyRegistry } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { FakeNotifier, FakeWallet, InMemoryRecordRepo, MemoryStorage, makeRecord } from './fakes';

/** D119: ciclo de trava e cobrança extraído dos casos de uso de coleta (achado 7 da D98). */

const actor = { userId: 'ana', organizationId: 'org-1' };

function setup(record = makeRecord()) {
  const repo = new InMemoryRecordRepo(record);
  const wallet = new FakeWallet();
  const notifier = new FakeNotifier();
  const cycle = new EvidenceCaptureCycle(repo, wallet, 1, notifier);
  return { repo, wallet, notifier, cycle };
}

describe('EvidenceCaptureCycle (D119)', () => {
  it('loadOwnRecord: outra organização não vê (404); compartilhado não coleta (403)', async () => {
    const { cycle } = setup(makeRecord({ userId: 'bia' }));
    await expect(cycle.loadOwnRecord('reg-1', { userId: 'ana', organizationId: 'org-2' }, 'capturar')).rejects.toThrow(
      RecordNotFoundError
    );
    await expect(cycle.loadOwnRecord('reg-1', actor, 'gravar')).rejects.toThrow(NotRecordOwnerError);
  });

  it('sucesso: trava, reserva, confirma e manda o e-mail só para vídeo', async () => {
    const { repo, wallet, notifier, cycle } = setup();
    const claim = await cycle.begin(repo.record, 'ana');
    expect(repo.record.status).toBe('CAPTURING');
    claim.record.markAsCompleted('/f', 'a'.repeat(64), undefined, new Date(), {});
    await cycle.settle(claim);
    expect(wallet.calls).toEqual(['reserve:reg-1', 'confirm:res-reg-1']);
    expect(notifier.sent).toHaveLength(0); // captura de tela: o REQ 10 é só de vídeo

    const video = setup(makeRecord({ captureType: 'VIDEO' }));
    const videoClaim = await video.cycle.begin(video.repo.record, 'ana');
    videoClaim.record.markAsCompleted('/f', 'b'.repeat(64), undefined, new Date(), {});
    await video.cycle.settle(videoClaim);
    expect(video.notifier.sent.map((n) => n.recordId)).toEqual(['reg-1']);
  });

  it('sem saldo: registro FAILED com o motivo, nada estornado, e o erro de domínio sobe', async () => {
    const { repo, wallet, cycle } = setup();
    wallet.balance = 0;
    await expect(cycle.begin(repo.record, 'ana')).rejects.toThrow(InsufficientCaptureCreditsError);
    expect(repo.record.status).toBe('FAILED');
    expect(readCaptureInfo(repo.record)?.failureReason).toMatch(/Saldo insuficiente/);
    expect(wallet.calls).toEqual(['reserve:reg-1']);
  });

  it('conflito: registro em captura (409) ou já concluído (409), sem reservar', async () => {
    const busy = setup(makeRecord({ status: 'CAPTURING', startedAt: new Date() }));
    await expect(busy.cycle.begin(busy.repo.record, 'ana')).rejects.toThrow(RecordBusyError);
    const done = setup(makeRecord({ status: 'COMPLETED' }));
    await expect(done.cycle.begin(done.repo.record, 'ana')).rejects.toThrow(RecordAlreadyCompletedError);
    expect([...busy.wallet.calls, ...done.wallet.calls]).toEqual([]);

    const conflict = setup();
    conflict.wallet.failReserve = new RecordCreditConflictError();
    await expect(conflict.cycle.begin(conflict.repo.record, 'ana')).rejects.toThrow(RecordCreditConflictError);
    expect(conflict.repo.record.status).toBe('FAILED');
  });

  it('falha interna da carteira: mensagem genérica quando pedida (C-03), ou "Falha na captura: <motivo>"', async () => {
    const generic = setup();
    generic.wallet.failReserve = new Error('pg: relation creditos.x');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      generic.cycle.begin(generic.repo.record, 'ana', { internalFailureMessage: 'Tente de novo.' })
    ).rejects.toThrow(new CaptureFailedError('Tente de novo.'));
    expect(readCaptureInfo(generic.repo.record)?.failureReason).toBe('Tente de novo.');

    const plain = setup();
    plain.wallet.failReserve = new Error('carteira fora');
    await expect(plain.cycle.begin(plain.repo.record, 'ana')).rejects.toThrow('Falha na captura: carteira fora');
    vi.restoreAllMocks();
  });

  it('abort: estorna antes de marcar FAILED, e estorna mesmo com o banco fora', async () => {
    const { repo, wallet, cycle } = setup();
    const claim = await cycle.begin(repo.record, 'ana');
    await cycle.abort(claim, { failureReason: 'deu errado' });
    expect(wallet.calls).toEqual(['reserve:reg-1', 'refund:res-reg-1']);
    expect(repo.record.status).toBe('FAILED');
    expect(wallet.balance).toBe(5);

    const down = setup();
    const downClaim = await down.cycle.begin(down.repo.record, 'ana');
    down.repo.failUpdates = true;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(down.cycle.abort(downClaim, { failureReason: 'x' })).resolves.toBeUndefined();
    expect(down.wallet.calls).toContain('refund:res-reg-1');
    expect(logged).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('settle não desfaz a prova se o e-mail falhar', async () => {
    const { repo, notifier, cycle } = setup(makeRecord({ captureType: 'VIDEO' }));
    notifier.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const claim = await cycle.begin(repo.record, 'ana');
    claim.record.markAsCompleted('/f', 'c'.repeat(64), undefined, new Date(), {});
    await expect(cycle.settle(claim)).resolves.toBeUndefined();
    vi.restoreAllMocks();
  });
});

describe('cada rota de captura recusa a combinação que não é dela, antes de travar e reservar (D116)', () => {
  const hasher = new Sha256IntegrityHasher();
  const allowAll = { assertAllowed: async () => {}, isBlockedAddress: () => false };

  it('/capture (servidor) recusa captura de tela em baixa integridade', async () => {
    const repo = new InMemoryRecordRepo(makeRecord({ integrityLevel: 'LOW' }));
    const wallet = new FakeWallet();
    const strategy = { capture: vi.fn() };
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: strategy }),
      hasher,
      new MemoryStorage(),
      allowAll,
      wallet
    );
    await expect(useCase.execute({ recordId: 'reg-1', ...actor })).rejects.toThrow(WrongIntegrityLevelError);
    expect(repo.claims).toBe(0);
    expect(wallet.calls).toEqual([]);
    expect(strategy.capture).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('PENDING');
  });

  it('/upload (vídeo do navegador) recusa vídeo em alta integridade', async () => {
    const repo = new InMemoryRecordRepo(makeRecord({ captureType: 'VIDEO', integrityLevel: 'HIGH' }));
    const wallet = new FakeWallet();
    const useCase = new IngestUploadedVideoUseCase(repo, hasher, new MemoryStorage(), wallet);
    await expect(
      useCase.execute({
        recordId: 'reg-1',
        ...actor,
        buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1]),
        mimeType: 'video/webm',
        sizeBytes: 5,
        declaredDurationMs: 1000,
        recordedAtUtc: new Date(Date.now() - 60_000),
        clientUserAgent: 'teste',
        clientIp: '203.0.113.9',
      })
    ).rejects.toThrow(WrongIntegrityLevelError);
    expect(repo.claims).toBe(0);
    expect(wallet.calls).toEqual([]);
  });
});
