import { EvidenceRecord, EvidenceRecordProps } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { ICreditWallet, InsufficientCaptureCreditsError } from '../../src/modules/records/domain/ICreditWallet';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { IRecordingNotifier, RecordingCompletedNotification } from '../../src/modules/records/domain/IRecordingNotifier';
import {
  IScreenCaptureNotifier,
  ScreenCaptureCompletedNotification,
} from '../../src/modules/records/domain/IScreenCaptureNotifier';
import { AccessibleRecord, RecordActor } from '../../src/modules/records/domain/RecordActor';

/** Dublês em memória do módulo de registros (L: trocam repositório, carteira, storage e notificador). */

export function makeRecord(overrides: Partial<EvidenceRecordProps> = {}): EvidenceRecord {
  return new EvidenceRecord({
    id: 'reg-1',
    userId: 'ana',
    organizationId: 'org-1',
    targetUrl: 'https://exemplo.com',
    status: 'PENDING',
    captureType: 'SCREENSHOT',
    title: 'Prova',
    createdAt: new Date(Date.now() - 10 * 60 * 1000),
    ...overrides,
  });
}

/** Repositório de um registro só, com a regra do UPDATE de trava do PostgreSQL (D65). */
export class InMemoryRecordRepo implements IRecordRepository {
  updates: string[] = [];
  failUpdates = false;
  claims = 0;
  constructor(public record: EvidenceRecord) {}
  async save(r: EvidenceRecord) {
    this.record = r;
  }
  async update(r: EvidenceRecord) {
    if (this.failUpdates) throw new Error('banco fora do ar');
    this.updates.push(r.status);
    this.record = r;
  }
  async claimForCapture(id: string, startedAt: Date, abandonedBefore: Date): Promise<EvidenceRecord | null> {
    this.claims++;
    if (this.record.id !== id) return null;
    const { status } = this.record;
    const abandoned = status === 'CAPTURING' && !!this.record.startedAt && this.record.startedAt < abandonedBefore;
    if (status !== 'PENDING' && status !== 'FAILED' && !abandoned) return null;
    this.record.status = 'CAPTURING';
    this.record.startedAt = startedAt;
    this.record.finishedAt = undefined;
    return this.record;
  }
  async findById(id: string) {
    return this.record.id === id ? this.record : null;
  }
  async findAccessible(id: string, actor: RecordActor): Promise<AccessibleRecord | null> {
    if (this.record.id !== id || this.record.organizationId !== actor.organizationId) return null;
    return { record: this.record, access: this.record.userId === actor.userId ? 'OWNER' : 'SHARED' };
  }
  async listAccessible() {
    return [];
  }
  async updateAnnotations() {
    return true;
  }
}

/** Carteira que registra a ordem das chamadas; `balance` 0 recusa a reserva. */
export class FakeWallet implements ICreditWallet {
  calls: string[] = [];
  balance = 5;
  failReserve?: Error;
  async reserveForCapture(_org: string, recordId: string, cost: number) {
    this.calls.push(`reserve:${recordId}`);
    if (this.failReserve) throw this.failReserve;
    if (this.balance < cost) throw new InsufficientCaptureCreditsError(cost, this.balance);
    this.balance -= cost;
    return `res-${recordId}`;
  }
  async confirmReservation(_org: string, reservationId: string) {
    this.calls.push(`confirm:${reservationId}`);
  }
  async refundReservation(_org: string, reservationId: string) {
    this.calls.push(`refund:${reservationId}`);
    this.balance += 1;
  }
}

export class MemoryStorage implements IStorageProvider {
  files = new Map<string, Buffer>();
  failSave = false;
  async save(name: string, content: Buffer) {
    if (this.failSave) throw new Error('disco cheio em /srv/evidencias');
    this.files.set(name, content);
    return `/storage/${name}`;
  }
  async read(path: string) {
    return this.files.get(path.replace('/storage/', '')) ?? Buffer.alloc(0);
  }
  async exists(path: string) {
    return this.files.has(path.replace('/storage/', ''));
  }
}

export class FakeNotifier implements IRecordingNotifier {
  sent: RecordingCompletedNotification[] = [];
  fail = false;
  async notifyRecordingCompleted(data: RecordingCompletedNotification) {
    if (this.fail) throw new Error('caixa de saída fora');
    this.sent.push(data);
  }
}

export class FakeScreenCaptureNotifier implements IScreenCaptureNotifier {
  sent: ScreenCaptureCompletedNotification[] = [];
  fail = false;
  async notifyScreenCaptureCompleted(data: ScreenCaptureCompletedNotification) {
    if (this.fail) throw new Error('caixa de saída fora');
    this.sent.push(data);
  }
}
