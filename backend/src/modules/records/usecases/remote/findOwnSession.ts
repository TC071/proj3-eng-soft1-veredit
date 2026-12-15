import { RecordActor } from '../../domain/RecordActor';
import { IRemoteSessionRegistry, RemoteSessionEntry } from '../../domain/remote/IRemoteSessionRegistry';
import { RemoteSessionNotFoundError } from '../../domain/remote/RemoteSessionErrors';

/**
 * D117: a sessão do usuário, aberta na organização ativa dele. Depois de trocar de organização,
 * a sessão aberta na outra não aparece (e o canal ao vivo é fechado pelo gateway).
 */
export function findOwnSession(registry: IRemoteSessionRegistry, actor: RecordActor): RemoteSessionEntry {
  const entry = registry.findByOwner(actor.userId);
  if (!entry || entry.organizationId !== actor.organizationId) throw new RemoteSessionNotFoundError();
  return entry;
}
