import { RemoteRecordingResult } from './RemoteTypes';

/**
 * Gravação do que o próprio navegador remoto renderiza (spike D01, pergunta 002).
 * - I (Interface Segregation): só os casos de uso de gravação dependem dela.
 */
export interface IRemoteRecorder {
  isRecording(): boolean;
  /** Começa a gravar na pasta indicada. Lança RemoteRecordingStateError se já estiver gravando. */
  startRecording(outputDir: string): Promise<void>;
  /** Para e devolve o arquivo. Lança RemoteRecordingStateError se não estiver gravando. */
  stopRecording(): Promise<RemoteRecordingResult>;
}
