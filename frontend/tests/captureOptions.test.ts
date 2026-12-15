import { describe, expect, it } from 'vitest';
import {
  BrowserCapabilities,
  MOBILE_REASON,
  NO_DISPLAY_CAPTURE_REASON,
  NO_SCREEN_RECORDING_REASON,
  ServerCaptureMode,
  decideCaptureOption,
  isMobileDevice,
  preferredIntegrityLevel,
  startButtonLabel,
  userCaptureCustody,
} from '../src/services/captureOptions';

/** D116: o que a tela de nova captura oferece (servidor + navegador). */

const desktop: BrowserCapabilities = { displayCapture: true, screenRecording: true, mobile: false };
const allOn: ServerCaptureMode[] = [
  { captureType: 'SCREENSHOT', integrityLevel: 'HIGH', available: true },
  { captureType: 'SCREENSHOT', integrityLevel: 'LOW', available: true },
  { captureType: 'VIDEO', integrityLevel: 'HIGH', available: true },
  { captureType: 'VIDEO', integrityLevel: 'LOW', available: true },
];
const remoteOff = allOn.map((m) =>
  m.captureType === 'VIDEO' && m.integrityLevel === 'HIGH' ? { ...m, available: false, unavailableReason: 'Navegador remoto desligado.' } : m
);

describe('decideCaptureOption (D116)', () => {
  it('tudo disponível num computador com o servidor completo', () => {
    for (const m of allOn) expect(decideCaptureOption(m.captureType, m.integrityLevel, allOn, desktop)).toEqual({ available: true });
  });

  it('navegador remoto desligado no servidor: vídeo em alta indisponível com o motivo do servidor', () => {
    expect(decideCaptureOption('VIDEO', 'HIGH', remoteOff, desktop)).toEqual({ available: false, reason: 'Navegador remoto desligado.' });
    expect(decideCaptureOption('VIDEO', 'LOW', remoteOff, desktop).available).toBe(true);
  });

  it('celular: baixa integridade indisponível (sem getDisplayMedia), alta continua', () => {
    const phone = { displayCapture: false, screenRecording: false, mobile: true };
    expect(decideCaptureOption('SCREENSHOT', 'LOW', allOn, phone)).toEqual({ available: false, reason: MOBILE_REASON });
    expect(decideCaptureOption('VIDEO', 'LOW', allOn, phone)).toEqual({ available: false, reason: MOBILE_REASON });
    expect(decideCaptureOption('VIDEO', 'HIGH', allOn, phone).available).toBe(true);
    expect(decideCaptureOption('SCREENSHOT', 'HIGH', allOn, phone).available).toBe(true);
  });

  it('navegador sem captura ou sem gravação local', () => {
    const noDisplay = { displayCapture: false, screenRecording: false, mobile: false };
    expect(decideCaptureOption('SCREENSHOT', 'LOW', allOn, noDisplay).reason).toBe(NO_DISPLAY_CAPTURE_REASON);
    const noRecorder = { displayCapture: true, screenRecording: false, mobile: false };
    expect(decideCaptureOption('SCREENSHOT', 'LOW', allOn, noRecorder).available).toBe(true);
    expect(decideCaptureOption('VIDEO', 'LOW', allOn, noRecorder).reason).toBe(NO_SCREEN_RECORDING_REASON);
  });

  it('sem a lista do servidor: só as combinações de antes (tela alta, vídeo baixo)', () => {
    expect(decideCaptureOption('SCREENSHOT', 'HIGH', null, desktop).available).toBe(true);
    expect(decideCaptureOption('VIDEO', 'LOW', null, desktop).available).toBe(true);
    expect(decideCaptureOption('SCREENSHOT', 'LOW', null, desktop).available).toBe(false);
    expect(decideCaptureOption('VIDEO', 'HIGH', null, desktop).available).toBe(false);
  });

  it('nível padrão: alta quando possível; senão a baixa', () => {
    expect(preferredIntegrityLevel('VIDEO', allOn, desktop)).toBe('HIGH');
    expect(preferredIntegrityLevel('VIDEO', remoteOff, desktop)).toBe('LOW');
    expect(preferredIntegrityLevel('SCREENSHOT', allOn, { ...desktop, mobile: true })).toBe('HIGH');
  });
});

describe('detecção de celular', () => {
  it('Android, iPhone e iPad (inclusive o que se apresenta como Mac com toque)', () => {
    expect(isMobileDevice('Mozilla/5.0 (Linux; Android 14) Mobile Safari')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5)).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 0)).toBe(false);
    expect(isMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130')).toBe(false);
  });
});

describe('textos por combinação', () => {
  it('botão de iniciar e cadeia de custódia', () => {
    expect(startButtonLabel('SCREENSHOT', 'HIGH', false)).toBe('REGISTRAR AGORA →');
    expect(startButtonLabel('VIDEO', 'HIGH', false)).toContain('NAVEGADOR REMOTO');
    expect(startButtonLabel('SCREENSHOT', 'LOW', true)).toBe('CRIANDO REGISTRO...');
    expect(userCaptureCustody('SCREENSHOT', 'HIGH')).toBeNull();
    expect(userCaptureCustody('VIDEO', 'HIGH')!.note).toMatch(/^Alta integridade/);
    expect(userCaptureCustody('SCREENSHOT', 'LOW')!.note).toMatch(/^Baixa integridade/);
    expect(userCaptureCustody('VIDEO', 'LOW')!.steps).toHaveLength(4);
  });
});
