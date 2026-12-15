import { describe, expect, it, vi } from 'vitest';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { CaptureStrategyRegistry } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { IRecordingNotifier } from '../../src/modules/records/domain/IRecordingNotifier';
import { IdentityRecordingNotifier } from '../../src/modules/records/infra/IdentityRecordingNotifier';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { ITargetUrlPolicy } from '../../src/modules/records/domain/ITargetUrlPolicy';
import { ICreditWallet } from '../../src/modules/records/domain/ICreditWallet';
import { IUserRepository } from '../../src/modules/identity/domain/IUserRepository';
import { IEmailQueue } from '../../src/modules/identity/domain/IEmailQueue';
import { User } from '../../src/modules/identity/domain/User';

describe('REQ 10 — Confirmar gravação de vídeo por e-mail', () => {
  it('enfileira confirmação por e-mail após concluir captura do tipo VIDEO', async () => {
    const record = new EvidenceRecord({
      id: 'rec-vid-10',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://example.com',
      title: 'Vídeo probatório',
      status: 'PENDING',
      captureType: 'VIDEO',
      // D116: gravação pelo servidor (fallback oculto da D98) é alta integridade
      integrityLevel: 'HIGH',
    });

    const repo = {
      findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })),
      claimForCapture: vi.fn(async () => {
        record.status = 'CAPTURING';
        return record;
      }),
      update: vi.fn(async () => {}),
      findById: vi.fn(async () => record),
    } as unknown as IRecordRepository;

    const storage: IStorageProvider = {
      save: vi.fn(async (name) => name),
      read: vi.fn(async () => Buffer.from('video')),
      exists: vi.fn(async () => true),
    };

    const urlPolicy: ITargetUrlPolicy = {
      assertAllowed: vi.fn(async () => {}),
      isBlockedAddress: vi.fn(() => false),
    };

    const wallet: ICreditWallet = {
      reserveForCapture: vi.fn(async () => 'res-10'),
      confirmReservation: vi.fn(async () => {}),
      refundReservation: vi.fn(async () => {}),
    };

    const notifier: IRecordingNotifier = {
      notifyRecordingCompleted: vi.fn(async () => {}),
    };

    const strategy = {
      capture: vi.fn(async () => ({
        buffer: Buffer.from('webm-data'),
        httpStatus: 200,
        httpStatusText: 'OK',
        finalUrl: 'https://example.com/',
        capturedAt: new Date('2026-12-10T15:30:00.000Z'),
        mimeType: 'video/webm',
      })),
    };

    const useCase = new CaptureEvidenceUseCase(
      repo,
      new CaptureStrategyRegistry({ VIDEO: strategy }),
      new Sha256IntegrityHasher(),
      storage,
      urlPolicy,
      wallet,
      1,
      notifier
    );

    await useCase.execute({ recordId: 'rec-vid-10', userId: 'user-1', organizationId: 'org-1' });

    expect(notifier.notifyRecordingCompleted).toHaveBeenCalledTimes(1);
    expect(notifier.notifyRecordingCompleted).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        recordId: 'rec-vid-10',
        recordTitle: 'Vídeo probatório',
        targetUrl: 'https://example.com',
      })
    );
  });

  it('IdentityRecordingNotifier envia mensagem tipada para a fila C05', async () => {
    const userRepo = {
      findById: vi.fn(async () =>
        new User({
          id: 'user-1',
          name: 'Dra. Beatriz',
          email: 'bia@escritorio.com',
          passwordHash: 'hash',
          accountType: 'lawyer',
          cpf: '12345678901',
          oab: 'BA 54321',
        })
      ),
    } as unknown as IUserRepository;

    const emailQueue: IEmailQueue = { enqueue: vi.fn(async () => {}) };
    const adapter = new IdentityRecordingNotifier(userRepo, emailQueue, 'http://localhost:3000/');

    await adapter.notifyRecordingCompleted({
      userId: 'user-1',
      recordId: 'rec-vid-10',
      recordTitle: 'Vídeo probatório',
      targetUrl: 'https://example.com',
      sha256Hash: 'b'.repeat(64),
      capturedAt: new Date('2026-12-10T15:30:00.000Z'),
      origin: 'REMOTE_BROWSER',
      integrityLevel: 'HIGH',
    });

    expect(emailQueue.enqueue).toHaveBeenCalledWith({
      to: 'bia@escritorio.com',
      template: 'recordingConfirmed',
      data: {
        name: 'Dra. Beatriz',
        recordId: 'rec-vid-10',
        recordTitle: 'Vídeo probatório',
        targetUrl: 'https://example.com',
        sha256Hash: 'b'.repeat(64),
        capturedAt: '2026-12-10T15:30:00.000Z',
        origin: 'REMOTE_BROWSER',
        integrityLevel: 'HIGH',
        recordUrl: 'http://localhost:3000/registros/rec-vid-10',
      },
    });
  });
});
