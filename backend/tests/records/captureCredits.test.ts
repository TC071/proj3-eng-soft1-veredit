import { describe, expect, it, vi } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import {
  ICreditWallet,
  InsufficientCaptureCreditsError,
  RecordCreditConflictError,
} from '../../src/modules/records/domain/ICreditWallet';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { TargetUrlNotAllowedError } from '../../src/modules/records/domain/TargetUrlNotAllowedError';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { CaptureStrategyRegistry, UnsupportedCaptureTypeError } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { RecordsController } from '../../src/modules/records/infra/RecordsController';
import { CreditsWalletAdapter } from '../../src/modules/records/infra/CreditsWalletAdapter';
import { IWalletRepository } from '../../src/modules/credits/domain/IWalletRepository';
import { CaptureAlreadyReservedError, InsufficientCreditsError } from '../../src/modules/credits/domain/CreditErrors';

function makeRecord(overrides: Partial<ConstructorParameters<typeof EvidenceRecord>[0]> = {}): EvidenceRecord {
  return new EvidenceRecord({
    id: 'reg-1',
    userId: 'ana',
    organizationId: 'org-1',
    targetUrl: 'https://exemplo.com',
    status: 'PENDING',
    captureType: 'SCREENSHOT',
    title: 'Teste',
    ...overrides,
  });
}

class InMemoryCaptureRepo implements IRecordRepository {
  record: EvidenceRecord;
  constructor(record = makeRecord()) {
    this.record = record;
  }
  async save(r: EvidenceRecord) { this.record = r; }
  async update(r: EvidenceRecord) { this.record = r; }
  async claimForCapture(id: string, startedAt: Date): Promise<EvidenceRecord | null> {
    if (this.record.id !== id || this.record.status === 'COMPLETED') return null;
    this.record.status = 'CAPTURING';
    this.record.startedAt = startedAt;
    this.record.finishedAt = undefined;
    return this.record;
  }
  async findById(id: string) { return this.record.id === id ? this.record : null; }
  async findAccessible(id: string, actor: { userId: string; organizationId: string }) {
    if (this.record.id !== id || this.record.organizationId !== actor.organizationId || this.record.userId !== actor.userId) {
      return null;
    }
    return { record: this.record, access: 'OWNER' as const };
  }
  async listAccessible() { return []; }
  async updateAnnotations() { return true; }
}

const okCaptureStrategy = (httpStatus = 200) => ({
  capture: vi.fn(async () => ({
    buffer: Buffer.from('png-bytes'),
    serverIp: '93.184.216.34',
    httpHeaders: { 'content-type': 'text/html' },
    capturedAt: new Date('2026-12-08T12:00:00.000Z'),
    mimeType: 'image/png',
    httpStatus,
    httpStatusText: httpStatus === 200 ? 'OK' : 'Not Found',
    finalUrl: 'https://exemplo.com',
    browser: { userAgent: 'HeadlessChrome' },
    requestHeaders: {},
  })),
});

const hasher = {
  calculateHash: () => 'a'.repeat(64),
  verifyHash: () => true,
};

const storage = {
  save: vi.fn(async (name: string) => name),
  read: async () => Buffer.alloc(0),
  exists: async () => true,
};

const allowAll = { assertAllowed: vi.fn(async () => {}) };

function makeCreditWallet(overrides: Partial<ICreditWallet> = {}): ICreditWallet {
  return {
    reserveForCapture: vi.fn(async () => 'res-1'),
    confirmReservation: vi.fn(async () => {}),
    refundReservation: vi.fn(async () => {}),
    ...overrides,
  };
}

/** E-07 (C10, ADR 3): reserva -> captura -> confirmação ou estorno. */
describe('captura integrada à carteira (E-07)', () => {
  const actor = { userId: 'ana', organizationId: 'org-1' };

  it('captura concluída (200): reserva na organização dona e confirma a reserva', async () => {
    const repo = new InMemoryCaptureRepo();
    const wallet = makeCreditWallet();
    const strategy = okCaptureStrategy(200);
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: strategy }),
      hasher,
      storage,
      allowAll,
      wallet,
      1
    );

    const result = await useCase.execute({ recordId: 'reg-1', ...actor });

    expect(result.status).toBe('COMPLETED');
    expect(wallet.reserveForCapture).toHaveBeenCalledWith('org-1', 'reg-1', 1, 'ana');
    expect(wallet.confirmReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.refundReservation).not.toHaveBeenCalled();
  });

  it('D98: registro VIDEO no registry só com SCREENSHOT lança UnsupportedCaptureTypeError sem travar o registro nem reservar crédito', async () => {
    const repo = new InMemoryCaptureRepo(makeRecord({ captureType: 'VIDEO' }));
    const wallet = makeCreditWallet();
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: okCaptureStrategy(200) }),
      hasher,
      storage,
      allowAll,
      wallet,
      1
    );

    await expect(useCase.execute({ recordId: 'reg-1', ...actor })).rejects.toBeInstanceOf(UnsupportedCaptureTypeError);
    expect(repo.record.status).toBe('PENDING');
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('sem saldo: não abre navegador, marca FAILED para permitir nova tentativa e lança InsufficientCaptureCreditsError', async () => {
    const repo = new InMemoryCaptureRepo();
    const strategy = okCaptureStrategy(200);
    const wallet = makeCreditWallet({
      reserveForCapture: vi.fn(async () => {
        throw new InsufficientCaptureCreditsError(1, 0);
      }),
    });
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: strategy }),
      hasher,
      storage,
      allowAll,
      wallet,
      1
    );

    await expect(useCase.execute({ recordId: 'reg-1', ...actor })).rejects.toBeInstanceOf(
      InsufficientCaptureCreditsError
    );
    expect(strategy.capture).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('FAILED');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
    expect(wallet.refundReservation).not.toHaveBeenCalled();
  });

  it('página respondeu 404 (C-02): marca FAILED e estorna os créditos (ADR 3)', async () => {
    const repo = new InMemoryCaptureRepo();
    const wallet = makeCreditWallet();
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: okCaptureStrategy(404) }),
      hasher,
      storage,
      allowAll,
      wallet,
      1
    );

    await expect(useCase.execute({ recordId: 'reg-1', ...actor })).rejects.toBeInstanceOf(CaptureFailedError);
    expect(repo.record.status).toBe('FAILED');
    expect(wallet.refundReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
  });

  it('SSRF ou erro inesperado durante a captura: marca FAILED e estorna os créditos', async () => {
    const repo = new InMemoryCaptureRepo();
    const wallet = makeCreditWallet();
    const blockUrl = {
      assertAllowed: vi.fn(async () => {
        throw new TargetUrlNotAllowedError('Endereço interno bloqueado.');
      }),
    };
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: okCaptureStrategy(200) }),
      hasher,
      storage,
      blockUrl,
      wallet,
      1
    );

    await expect(useCase.execute({ recordId: 'reg-1', ...actor })).rejects.toBeInstanceOf(TargetUrlNotAllowedError);
    expect(repo.record.status).toBe('FAILED');
    expect(wallet.refundReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
  });

  it('erro ao salvar o registro concluído: marca FAILED e estorna sem confirmar', async () => {
    const repo = new InMemoryCaptureRepo();
    let updates = 0;
    repo.update = async (r) => {
      updates++;
      if (updates === 1) throw new Error('falha de conexão no banco');
      repo.record = r;
    };
    const wallet = makeCreditWallet();
    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ SCREENSHOT: okCaptureStrategy(200) }),
      hasher,
      storage,
      allowAll,
      wallet,
      1
    );

    await expect(useCase.execute({ recordId: 'reg-1', ...actor })).rejects.toBeInstanceOf(CaptureFailedError);
    expect(wallet.refundReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
  });

  it('CreditsWalletAdapter reaproveita reserva aberta de captura abandonada e mapeia erros', async () => {
    const fakeWalletRepo: IWalletRepository = {
      getBalance: async () => 0,
      listEntries: async () => ({ entries: [] }),
      grant: async () => { throw new Error('não usado'); },
      reserve: async () => { throw new InsufficientCreditsError(1, 0); },
      findOpenReservationId: async () => null,
      confirm: async () => { throw new Error('não usado'); },
      refund: async () => { throw new Error('não usado'); },
    };

    const adapter = new CreditsWalletAdapter(fakeWalletRepo);
    await expect(adapter.reserveForCapture('org-1', 'reg-1', 1, 'ana')).rejects.toBeInstanceOf(
      InsufficientCaptureCreditsError
    );

    const abandonedAdapter = new CreditsWalletAdapter({
      ...fakeWalletRepo,
      reserve: async () => { throw new CaptureAlreadyReservedError(); },
      findOpenReservationId: async () => 'res-antiga',
    });
    expect(await abandonedAdapter.reserveForCapture('org-1', 'reg-1', 1, 'ana')).toBe('res-antiga');

    const conflictAdapter = new CreditsWalletAdapter({
      ...fakeWalletRepo,
      reserve: async () => { throw new CaptureAlreadyReservedError(); },
      findOpenReservationId: async () => null,
    });
    await expect(conflictAdapter.reserveForCapture('org-1', 'reg-1', 1, 'ana')).rejects.toBeInstanceOf(
      RecordCreditConflictError
    );
  });

  it('RecordsController responde 402 com INSUFFICIENT_CREDITS quando falta saldo', async () => {
    const unused: any = new Proxy({}, { get: () => () => { throw new Error('não usado'); } });
    const controller = new RecordsController(
      unused,
      { execute: async () => { throw new InsufficientCaptureCreditsError(1, 0); } } as any,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused
    );
    const req: any = { params: { recordId: 'reg-1' }, user: actor };
    const res: any = { statusCode: 200 };
    res.status = (code: number) => { res.statusCode = code; return res; };
    res.json = (body: unknown) => { res.body = body; return res; };

    await controller.capture(req, res);
    expect(res.statusCode).toBe(402);
    expect(res.body).toMatchObject({ code: 'INSUFFICIENT_CREDITS' });
    expect(res.body.error).toContain('Saldo insuficiente');
  });
});
