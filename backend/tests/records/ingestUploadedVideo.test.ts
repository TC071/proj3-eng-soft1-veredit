import { describe, expect, it, vi } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import {
  ICreditWallet,
  InsufficientCaptureCreditsError,
} from '../../src/modules/records/domain/ICreditWallet';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { NotRecordOwnerError } from '../../src/modules/records/domain/NotRecordOwnerError';
import { RecordAlreadyCompletedError, RecordBusyError } from '../../src/modules/records/domain/RecordBusyError';
import {
  EmptyVideoError,
  RecordedAtOutOfRangeError,
  UnsupportedVideoMimeTypeError,
  VideoContentNotWebmError,
  VideoDurationOutOfRangeError,
  VideoTooLargeError,
  WrongCaptureTypeForUploadError,
} from '../../src/modules/records/domain/VideoUploadErrors';
import { readManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { readCaptureInfo } from '../../src/modules/records/domain/CaptureInfo';
import { IngestUploadedVideoUseCase, IngestUploadedVideoDTO } from '../../src/modules/records/usecases/IngestUploadedVideoUseCase';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';

function makeRecord(overrides: Partial<ConstructorParameters<typeof EvidenceRecord>[0]> = {}): EvidenceRecord {
  return new EvidenceRecord({
    id: 'reg-1',
    userId: 'ana',
    organizationId: 'org-1',
    targetUrl: 'https://exemplo.com',
    status: 'PENDING',
    captureType: 'VIDEO',
    title: 'Gravação',
    // criado há 10 min: a gravação (há 1 min) cabe na janela da D99
    createdAt: new Date(Date.now() - 10 * 60 * 1000),
    ...overrides,
  });
}

class InMemoryRepo implements IRecordRepository {
  constructor(public record: EvidenceRecord) {}
  async save(r: EvidenceRecord) { this.record = r; }
  async update(r: EvidenceRecord) { this.record = r; }
  /** Mesma regra do UPDATE do PostgresRecordRepository (D65): PENDING/FAILED, ou CAPTURING abandonado. */
  async claimForCapture(id: string, startedAt: Date, abandonedBefore: Date): Promise<EvidenceRecord | null> {
    if (this.record.id !== id) return null;
    const { status } = this.record;
    const abandoned = status === 'CAPTURING' && !!this.record.startedAt && this.record.startedAt < abandonedBefore;
    if (status !== 'PENDING' && status !== 'FAILED' && !abandoned) return null;
    this.record.status = 'CAPTURING';
    this.record.startedAt = startedAt;
    this.record.finishedAt = undefined;
    return this.record;
  }
  async findById(id: string) { return this.record.id === id ? this.record : null; }
  async findAccessible(id: string, actor: { userId: string; organizationId: string }) {
    if (this.record.id !== id || this.record.organizationId !== actor.organizationId) return null;
    return { record: this.record, access: (this.record.userId === actor.userId ? 'OWNER' : 'SHARED') as 'OWNER' | 'SHARED' };
  }
  async listAccessible() { return []; }
  async updateAnnotations() { return true; }
}

function makeStorage() {
  const files = new Map<string, Buffer>();
  return {
    files,
    save: vi.fn(async (name: string, content: Buffer) => { files.set(name, content); return name; }),
    read: async (path: string) => files.get(path)!,
    exists: async (path: string) => files.has(path),
  };
}

function makeWallet(overrides: Partial<ICreditWallet> = {}): ICreditWallet {
  return {
    reserveForCapture: vi.fn(async () => 'res-1'),
    confirmReservation: vi.fn(async () => {}),
    refundReservation: vi.fn(async () => {}),
    ...overrides,
  };
}

const hasher = new Sha256IntegrityHasher();
/** D99: começa com a assinatura EBML do WebM (0x1A 0x45 0xDF 0xA3). */
const WEBM_SIGNATURE = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const VIDEO = Buffer.concat([WEBM_SIGNATURE, Buffer.from('webm-bytes-de-teste'.repeat(10000))]);
const MINUTE = 60 * 1000;
const RECORDED_AT = new Date(Date.now() - MINUTE);

function dto(overrides: Partial<IngestUploadedVideoDTO> = {}): IngestUploadedVideoDTO {
  return {
    recordId: 'reg-1',
    userId: 'ana',
    organizationId: 'org-1',
    buffer: VIDEO,
    mimeType: 'video/webm',
    sizeBytes: VIDEO.length,
    declaredDurationMs: 30_000,
    recordedAtUtc: RECORDED_AT,
    clientUserAgent: 'Mozilla/5.0 (teste)',
    clientIp: '203.0.113.7',
    ...overrides,
  };
}

function setup(opts: { record?: EvidenceRecord; wallet?: ICreditWallet; storage?: ReturnType<typeof makeStorage>; notifier?: any } = {}) {
  const repo = new InMemoryRepo(opts.record ?? makeRecord());
  const storage = opts.storage ?? makeStorage();
  const wallet = opts.wallet ?? makeWallet();
  const notifier = opts.notifier ?? { notifyRecordingCompleted: vi.fn(async () => {}) };
  const useCase = new IngestUploadedVideoUseCase(repo, hasher, storage, wallet, 1, notifier);
  return { repo, storage, wallet, notifier, useCase };
}

describe('IngestUploadedVideoUseCase (D98)', () => {
  it('sucesso: grava o vídeo e o manifesto CLIENT_UPLOAD, confirma o crédito e notifica', async () => {
    const { useCase, repo, storage, wallet, notifier } = setup();

    const result = await useCase.execute(dto());

    expect(result.status).toBe('COMPLETED');
    expect(wallet.reserveForCapture).toHaveBeenCalledWith('org-1', 'reg-1', 1, 'ana');
    expect(wallet.confirmReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.refundReservation).not.toHaveBeenCalled();
    expect(notifier.notifyRecordingCompleted).toHaveBeenCalledTimes(1);

    // vídeo salvo e hash confere com o arquivo
    expect(repo.record.filePath).toMatch(/^evidence_reg-1_\d+\.webm$/);
    const saved = storage.files.get(repo.record.filePath!)!;
    expect(saved.equals(VIDEO)).toBe(true);
    expect(repo.record.sha256Hash).toBe(hasher.calculateHash(VIDEO));
    // D100: o IP de quem enviou não vai para server_ip (IP do servidor da página); fica no CaptureInfo
    expect(repo.record.serverIp).toBeUndefined();
    expect(readCaptureInfo(repo.record)?.uploadedFromIp).toBe('203.0.113.7');
    expect(readCaptureInfo(repo.record)?.durationMs).toBe(30_000);
    expect(repo.record.capturedAt?.toISOString()).toBe(RECORDED_AT.toISOString());
    expect(readCaptureInfo(repo.record)?.source).toBe('CLIENT_UPLOAD');

    // manifesto variante CLIENT_UPLOAD, com o hash do vídeo; hash do manifesto confere
    const manifestInfo = readManifestInfo(repo.record)!;
    const manifestBytes = storage.files.get(manifestInfo.filePath)!;
    expect(manifestInfo.sha256).toBe(hasher.calculateHash(manifestBytes));
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    expect(manifest.source).toBe('CLIENT_UPLOAD');
    expect(manifest.evidence.sha256).toBe(repo.record.sha256Hash);
    expect(manifest.evidence.mimeType).toBe('video/webm');
    expect(manifest.evidence.sizeBytes).toBe(VIDEO.length);
    expect(manifest.uploadedFromIp).toBe('203.0.113.7');
    expect(manifest.clientUserAgent).toBe('Mozilla/5.0 (teste)');
    expect(manifest.durationMs).toBe(30_000);
    expect(manifest.declaredTargetUrl).toBe('https://exemplo.com');
    // D102: o CLIENT_UPLOAD não repete o endereço em requestedUrl (o servidor não o abriu)
    expect(manifest).not.toHaveProperty('requestedUrl');
    expect(manifest.uploadedAtUtc).toBeTruthy();
    for (const absent of ['serverIp', 'httpStatus', 'httpStatusText', 'finalUrl', 'requestHeaders', 'responseHeaders']) {
      expect(manifest).not.toHaveProperty(absent);
    }
  });

  it('saldo insuficiente: lança InsufficientCaptureCreditsError, registro vira FAILED e nada é gravado nem estornado', async () => {
    const wallet = makeWallet({
      reserveForCapture: vi.fn(async () => { throw new InsufficientCaptureCreditsError(1, 0); }),
    });
    const { useCase, repo, storage } = setup({ wallet });

    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(InsufficientCaptureCreditsError);

    expect(repo.record.status).toBe('FAILED');
    expect(storage.save).not.toHaveBeenCalled();
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
    expect(wallet.refundReservation).not.toHaveBeenCalled();
  });

  it('mime diferente de video/webm: UnsupportedVideoMimeTypeError, sem reservar crédito', async () => {
    const { useCase, wallet, repo } = setup();
    await expect(useCase.execute(dto({ mimeType: 'video/mp4' }))).rejects.toBeInstanceOf(UnsupportedVideoMimeTypeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('PENDING');
  });

  it('tamanho acima de 50 MiB: VideoTooLargeError', async () => {
    const { useCase, wallet } = setup();
    await expect(useCase.execute(dto({ sizeBytes: 52_428_801 }))).rejects.toBeInstanceOf(VideoTooLargeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('exatamente 50 MiB declarados passa na validação de tamanho', async () => {
    const { useCase } = setup();
    const result = await useCase.execute(dto({ sizeBytes: 52_428_800 }));
    expect(result.status).toBe('COMPLETED');
  });

  it.each([120_001, 0, -5, Number.NaN])('duração %s ms fora do intervalo: VideoDurationOutOfRangeError', async (declaredDurationMs) => {
    const { useCase, wallet } = setup();
    await expect(useCase.execute(dto({ declaredDurationMs }))).rejects.toBeInstanceOf(VideoDurationOutOfRangeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('falha no storage depois de reservar: estorna, marca FAILED e lança CaptureFailedError com mensagem genérica (C-03)', async () => {
    const storage = makeStorage();
    const internal = new Error("ENOENT: no such file or directory, open '/var/veridit/storage/evidence_reg-1.webm'");
    storage.save.mockImplementation(async () => { throw internal; });
    const { useCase, repo, wallet } = setup({ storage });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const error = await useCase.execute(dto()).catch((e) => e);

    expect(error).toBeInstanceOf(CaptureFailedError);
    expect(error.message).not.toContain('ENOENT');
    expect(error.message).not.toContain('/var/veridit');
    expect(wallet.refundReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('FAILED');
    // o motivo exibido na tela de detalhes também não carrega o detalhe interno
    expect(readCaptureInfo(repo.record)?.failureReason).toBe(error.message);
    // o detalhe fica no log
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('reg-1'), internal);
    logged.mockRestore();
  });

  it('falha interna da carteira ao reservar: FAILED e CaptureFailedError genérico, sem detalhe interno', async () => {
    const wallet = makeWallet({
      reserveForCapture: vi.fn(async () => { throw new Error('duplicate key value violates unique constraint "ledger_pkey"'); }),
    });
    const { useCase, repo } = setup({ wallet });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const error = await useCase.execute(dto()).catch((e) => e);

    expect(error).toBeInstanceOf(CaptureFailedError);
    expect(error.message).not.toContain('ledger_pkey');
    expect(repo.record.status).toBe('FAILED');
    expect(readCaptureInfo(repo.record)?.failureReason).not.toContain('ledger_pkey');
    expect(logged).toHaveBeenCalled();
    expect(wallet.refundReservation).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it('arquivo vazio: EmptyVideoError, sem travar o registro nem reservar crédito', async () => {
    const empty = Buffer.alloc(0);
    const { useCase, wallet, repo, storage } = setup();
    await expect(useCase.execute(dto({ buffer: empty, sizeBytes: 0 }))).rejects.toBeInstanceOf(EmptyVideoError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
    expect(storage.save).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('PENDING');
  });

  it.each([
    ['PDF com mime video/webm', Buffer.from('%PDF-1.4 conteudo qualquer')],
    ['menos de 4 bytes', Buffer.from([0x1a, 0x45])],
    ['assinatura quase certa', Buffer.from([0x1a, 0x45, 0xdf, 0xa4, 0x00])],
  ])('conteúdo que não é WebM (%s): VideoContentNotWebmError, sem reservar crédito', async (_label, buffer) => {
    const { useCase, wallet, repo } = setup();
    await expect(useCase.execute(dto({ buffer, sizeBytes: buffer.length }))).rejects.toBeInstanceOf(VideoContentNotWebmError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('PENDING');
  });

  it.each([
    ['no futuro', () => new Date(Date.now() + 10 * MINUTE), 30_000],
    ['ano 9999', () => new Date('9999-01-01T00:00:00.000Z'), 30_000],
    ['antes da criação do registro', () => new Date(Date.now() - 20 * MINUTE), 30_000],
    ['data inválida', () => new Date(Number.NaN), 30_000],
    // o início (4 min à frente) cabe na tolerância de 5 min, mas o fim (início + 2 min) passa dela
    ['fim da gravação depois de agora', () => new Date(Date.now() + 4 * MINUTE), 120_000],
  ])('recordedAtUtc fora da janela (%s): RecordedAtOutOfRangeError, sem reservar crédito', async (_label, at, declaredDurationMs) => {
    const { useCase, wallet, repo } = setup();
    await expect(useCase.execute(dto({ recordedAtUtc: at(), declaredDurationMs }))).rejects.toBeInstanceOf(RecordedAtOutOfRangeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('PENDING');
  });

  it('recordedAtUtc dentro da tolerância de 5 min (relógio do navegador adiantado ou registro recém-criado) é aceito', async () => {
    const createdAt = new Date();
    const { useCase } = setup({ record: makeRecord({ createdAt }) });
    // relógio do navegador 3 min atrasado: a gravação "começou" antes da criação do registro
    const behind = await setup({ record: makeRecord({ createdAt }) }).useCase.execute(
      dto({ recordedAtUtc: new Date(createdAt.getTime() - 3 * MINUTE), declaredDurationMs: 120_000 })
    );
    expect(behind.status).toBe('COMPLETED');
    // relógio do navegador 2 min adiantado: início e fim um pouco no futuro
    const ahead = await useCase.execute(dto({ recordedAtUtc: new Date(Date.now() + 2 * MINUTE), declaredDurationMs: 30_000 }));
    expect(ahead.status).toBe('COMPLETED');
  });

  it('falha no update final (banco fora): estorna primeiro, tenta marcar FAILED e lança CaptureFailedError', async () => {
    const order: string[] = [];
    const wallet = makeWallet({
      refundReservation: vi.fn(async () => { order.push('refund'); }),
    });
    const { useCase, repo } = setup({ wallet });
    repo.update = vi.fn(async () => { order.push('update'); throw new Error('conexão com o banco perdida'); });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(CaptureFailedError);

    // update da conclusão falhou → estorno → tentativa de FAILED (também falha, só vai para o log)
    expect(order).toEqual(['update', 'refund', 'update']);
    expect(wallet.refundReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
    // D119: o aviso sai do EvidenceCaptureCycle, comum aos modos de coleta
    expect(logged).toHaveBeenCalledWith('Erro ao marcar o registro reg-1 como FAILED:', expect.any(Error));
    logged.mockRestore();
  });

  it('dois envios simultâneos do mesmo registro: um conclui, o outro recebe RecordBusyError sem reservar crédito', async () => {
    // a reserva demora: o segundo envio chega à trava enquanto o primeiro ainda está CAPTURING
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const wallet = makeWallet({ reserveForCapture: vi.fn(async () => { await gate; return 'res-1'; }) });
    const { useCase, repo, storage } = setup({ wallet });

    const first = useCase.execute(dto());
    const second = useCase.execute(dto());
    const secondResult = await second.catch((e) => e);
    release();
    const firstResult = await first;

    expect(secondResult).toBeInstanceOf(RecordBusyError);
    expect(firstResult.status).toBe('COMPLETED');
    expect(wallet.reserveForCapture).toHaveBeenCalledTimes(1);
    expect(wallet.confirmReservation).toHaveBeenCalledTimes(1);
    expect(wallet.refundReservation).not.toHaveBeenCalled();
    // só um vídeo e um manifesto gravados
    expect(storage.save).toHaveBeenCalledTimes(2);
    expect(repo.record.status).toBe('COMPLETED');
  });

  it('envio sobre um CAPTURING abandonado (> 10 min) retoma o registro', async () => {
    const stale = makeRecord({ status: 'CAPTURING', startedAt: new Date(Date.now() - 11 * MINUTE) });
    const { useCase, wallet } = setup({ record: stale });
    const result = await useCase.execute(dto());
    expect(result.status).toBe('COMPLETED');
    expect(wallet.reserveForCapture).toHaveBeenCalledTimes(1);
  });

  it('registro de outra organização: RecordNotFoundError (404)', async () => {
    const { useCase, wallet } = setup();
    await expect(useCase.execute(dto({ organizationId: 'org-2' }))).rejects.toBeInstanceOf(RecordNotFoundError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('registro compartilhado (não é o dono): NotRecordOwnerError', async () => {
    const { useCase } = setup();
    await expect(useCase.execute(dto({ userId: 'bia' }))).rejects.toBeInstanceOf(NotRecordOwnerError);
  });

  it('registro já COMPLETED: RecordAlreadyCompletedError', async () => {
    const { useCase, wallet } = setup({ record: makeRecord({ status: 'COMPLETED' }) });
    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(RecordAlreadyCompletedError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('registro SCREENSHOT: WrongCaptureTypeForUploadError', async () => {
    const { useCase, wallet } = setup({ record: makeRecord({ captureType: 'SCREENSHOT' }) });
    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(WrongCaptureTypeForUploadError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('falha ao notificar por e-mail não derruba o upload', async () => {
    const notifier = { notifyRecordingCompleted: vi.fn(async () => { throw new Error('smtp fora'); }) };
    const { useCase } = setup({ notifier });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await useCase.execute(dto());
    expect(result.status).toBe('COMPLETED');
  });
});
