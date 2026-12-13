import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { RecorderSnapshot, RecorderState, ScreenRecorder } from './screenRecorder';

export type { RecorderState } from './screenRecorder';

export interface UseScreenRecorder {
  state: RecorderState;
  durationMs: number;
  blob: Blob | null;
  mimeType: string | null;
  recordedAt: Date | null;
  stream: MediaStream | null;
  error: string | null;
  /** O navegador consegue gravar (getDisplayMedia + MediaRecorder com WebM). */
  supported: boolean;
  start: () => Promise<void>;
  stop: () => void;
  discard: () => void;
}

/**
 * REQ 09 (D98, D103): gravação da tela no navegador. Só grava: o envio fica em
 * `services/recordUpload.ts` e a exibição no `VideoRecorderPanel` (S do SOLID).
 * Ao desmontar (sair da tela, fechar o painel), para as tracks e descarta a gravação.
 */
export function useScreenRecorder(): UseScreenRecorder {
  const recorder = useMemo(() => new ScreenRecorder(), []);
  const snapshot: RecorderSnapshot = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot);

  useEffect(() => () => recorder.dispose(), [recorder]);

  return {
    ...snapshot,
    supported: recorder.supported,
    start: recorder.start,
    stop: recorder.stop,
    discard: recorder.discard,
  };
}
