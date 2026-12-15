import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { FrameGrabberSnapshot, ScreenFrameGrabber } from './screenFrameGrabber';

export interface UseScreenFrameGrabber extends FrameGrabberSnapshot {
  supported: boolean;
  start: () => Promise<void>;
  capture: () => Promise<void>;
  discard: () => void;
}

/**
 * D118: liga o ScreenFrameGrabber ao ciclo de vida do componente. Ao desmontar, libera a tela
 * escolhida e esquece a captura.
 */
export function useScreenFrameGrabber(): UseScreenFrameGrabber {
  const grabber = useMemo(() => new ScreenFrameGrabber(), []);
  const snapshot = useSyncExternalStore(grabber.subscribe, grabber.getSnapshot);
  useEffect(() => () => grabber.dispose(), [grabber]);
  return { ...snapshot, supported: grabber.supported, start: grabber.start, capture: grabber.capture, discard: grabber.discard };
}
