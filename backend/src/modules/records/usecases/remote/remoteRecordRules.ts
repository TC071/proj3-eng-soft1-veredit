import { EvidenceRecord } from '../../domain/EvidenceRecord';
import { WrongIntegrityLevelError } from '../../domain/IntegrityLevel';
import { RecordAlreadyCompletedError } from '../../domain/RecordBusyError';
import { WrongCaptureTypeForRemoteRecordingError } from '../../domain/remote/RemoteSessionErrors';

/**
 * D116/D117: o navegador remoto só grava registro de vídeo em alta integridade, ainda não concluído.
 * A recusa vem antes de abrir o navegador, de travar o registro e de reservar crédito.
 */
export function assertRemoteRecordable(record: EvidenceRecord): void {
  if (record.captureType !== 'VIDEO') throw new WrongCaptureTypeForRemoteRecordingError();
  if (record.integrityLevel !== 'HIGH') {
    throw new WrongIntegrityLevelError(
      record.captureType,
      record.integrityLevel,
      'a gravação é feita pelo seu navegador e enviada ao Veridit, não pelo navegador remoto.'
    );
  }
  if (record.status === 'COMPLETED') throw new RecordAlreadyCompletedError();
}
