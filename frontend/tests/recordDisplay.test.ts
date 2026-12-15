import { describe, expect, it } from 'vitest';
import { collectionPeriod, isAwaitingRecording } from '../src/services/recordDisplay';

describe('collectionPeriod (D98/D100)', () => {
  it('captura de tela: início e fim da captura no servidor', () => {
    expect(
      collectionPeriod({
        status: 'COMPLETED',
        captureType: 'SCREENSHOT',
        startedAt: '2026-12-10T15:00:00.000Z',
        finishedAt: '2026-12-10T15:00:04.500Z',
        capturedAt: '2026-12-10T15:00:04.500Z',
      })
    ).toEqual({ start: '2026-12-10T15:00:00.000Z', end: '2026-12-10T15:00:04.500Z', clientUpload: false });
  });

  it('vídeo do cliente: início = data declarada, fim = início + duração (não o processamento do envio)', () => {
    expect(
      collectionPeriod({
        status: 'COMPLETED',
        captureType: 'VIDEO',
        startedAt: '2026-12-10T15:05:00.000Z',
        finishedAt: '2026-12-10T15:05:00.040Z',
        capturedAt: '2026-12-10T15:02:30.000Z',
        metadata: { capture: { source: 'CLIENT_UPLOAD', durationMs: 120_000 } },
      })
    ).toEqual({ start: '2026-12-10T15:02:30.000Z', end: '2026-12-10T15:04:30.000Z', clientUpload: true });
  });

  it('vídeo do cliente sem duração guardada: fim desconhecido', () => {
    const period = collectionPeriod({
      status: 'COMPLETED',
      captureType: 'VIDEO',
      capturedAt: '2026-12-10T15:02:30.000Z',
      finishedAt: '2026-12-10T15:05:00.040Z',
      metadata: { capture: { source: 'CLIENT_UPLOAD' } },
    });
    expect(period.end).toBeUndefined();
    expect(period.start).toBe('2026-12-10T15:02:30.000Z');
  });
});

describe('isAwaitingRecording (D105)', () => {
  it.each([
    [{ status: 'PENDING', captureType: 'VIDEO' }, true],
    [{ status: 'PENDING', captureType: 'VIDEO', sha256Hash: 'a'.repeat(64) }, false],
    [{ status: 'PENDING', captureType: 'SCREENSHOT' }, false],
    [{ status: 'CAPTURING', captureType: 'VIDEO' }, false],
    [{ status: 'FAILED', captureType: 'VIDEO' }, false],
    [{ status: 'COMPLETED', captureType: 'VIDEO', sha256Hash: 'a'.repeat(64) }, false],
  ])('%o → %s', (rec, expected) => {
    expect(isAwaitingRecording(rec)).toBe(expected);
  });
});

describe('nível de integridade e coleta pelo usuário (D116-D118)', async () => {
  const { integrityLevelOf, isAwaitingUserCapture, collectionDescription, collectionPeriod } = await import('../src/services/recordDisplay');

  it('integrityLevelOf usa o campo e, sem ele, deduz como a migração', () => {
    expect(integrityLevelOf({ status: 'COMPLETED', captureType: 'SCREENSHOT', integrityLevel: 'LOW' })).toBe('LOW');
    expect(integrityLevelOf({ status: 'COMPLETED', captureType: 'VIDEO', metadata: { capture: { source: 'CLIENT_UPLOAD' } } })).toBe('LOW');
    expect(integrityLevelOf({ status: 'COMPLETED', captureType: 'SCREENSHOT' })).toBe('HIGH');
  });

  it('aguardando a coleta do usuário: vídeo nos dois níveis e tela só na baixa', () => {
    expect(isAwaitingUserCapture({ status: 'PENDING', captureType: 'VIDEO', integrityLevel: 'HIGH' })).toBe(true);
    expect(isAwaitingUserCapture({ status: 'PENDING', captureType: 'SCREENSHOT', integrityLevel: 'LOW' })).toBe(true);
    expect(isAwaitingUserCapture({ status: 'PENDING', captureType: 'SCREENSHOT', integrityLevel: 'HIGH' })).toBe(false);
    expect(isAwaitingUserCapture({ status: 'FAILED', captureType: 'VIDEO', integrityLevel: 'LOW' })).toBe(false);
  });

  it('descrição da coleta por origem e quadro de tela como um instante', () => {
    expect(collectionDescription({ status: 'COMPLETED', captureType: 'VIDEO', metadata: { capture: { source: 'REMOTE_BROWSER' } } })).toMatch(/navegador remoto/);
    expect(collectionDescription({ status: 'COMPLETED', captureType: 'SCREENSHOT', metadata: { capture: { source: 'CLIENT_UPLOAD' } } })).toMatch(/Quadro da tela/);
    expect(collectionDescription({ status: 'COMPLETED', captureType: 'SCREENSHOT' })).toMatch(/servidor/);
    const period = collectionPeriod({
      status: 'COMPLETED',
      captureType: 'SCREENSHOT',
      capturedAt: '2026-12-15T12:00:00.000Z',
      metadata: { capture: { source: 'CLIENT_UPLOAD' } },
    });
    expect(period).toEqual({ start: '2026-12-15T12:00:00.000Z', end: '2026-12-15T12:00:00.000Z', clientUpload: true });
  });
});
