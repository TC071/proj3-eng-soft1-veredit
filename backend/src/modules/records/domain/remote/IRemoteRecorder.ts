import { RemoteRecording } from './RemoteTypes';

/**
 * Gravação do que o próprio navegador remoto renderiza (D01, D117; abordagem 002a do spike).
 * - I (Interface Segregation): só os casos de uso de gravação dependem dela.
 * - D: onde o arquivo temporário fica e como o vídeo é codificado é problema da infra.
 */
export interface IRemoteRecorder {
  isRecording(): boolean;
  /**
   * Começa a gravar. Para sozinha no tempo máximo da sessão (o vídeo fica cortado ali, e a tela
   * recebe o aviso `recording-limit`). Lança RemoteRecordingStateError se já estiver gravando.
   */
  startRecording(): Promise<void>;
  /** Para (se ainda não parou) e devolve o vídeo. Lança RemoteRecordingStateError sem gravação. */
  stopRecording(): Promise<RemoteRecording>;
  /** Para e joga fora a gravação em andamento (cancelamento, tempo limite). Sem gravação, não faz nada. */
  discardRecording(): Promise<void>;
}
