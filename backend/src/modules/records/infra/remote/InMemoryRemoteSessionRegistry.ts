import { randomUUID } from 'node:crypto';
import { IClock, systemClock } from '../../domain/remote/IClock';
import { RemoteBrowserSession } from '../../domain/remote/IRemoteBrowserLauncher';
import { IRemoteSessionRegistry, RemoteSessionEntry } from '../../domain/remote/IRemoteSessionRegistry';
import {
  RemoteSessionAlreadyOpenError,
  RemoteSessionLimitError,
} from '../../domain/remote/RemoteSessionErrors';

export interface RemoteSessionLimits {
  maxSessions: number;
  idleTimeoutMs: number;
  maxLifetimeMs: number;
}

export const DEFAULT_REMOTE_SESSION_LIMITS: RemoteSessionLimits = {
  maxSessions: 3,
  idleTimeoutMs: 5 * 60_000,
  maxLifetimeMs: 15 * 60_000,
};

/**
 * Spike D01: sessões abertas em memória (um processo só; sem fila nem Redis, fora do escopo).
 * - S: guarda, limita e diz quem venceu; não abre nem fecha navegador.
 * - L: implementa IRemoteSessionRegistry; relógio injetado (IClock) para testar o tempo limite.
 */
export class InMemoryRemoteSessionRegistry implements IRemoteSessionRegistry {
  private readonly entries = new Map<string, RemoteSessionEntry>();
  /** Reservas: id → dono, para contar no limite enquanto o navegador abre. */
  private readonly reservations = new Map<string, string>();

  constructor(
    private readonly limits: RemoteSessionLimits = DEFAULT_REMOTE_SESSION_LIMITS,
    private readonly clock: IClock = systemClock,
    private readonly newId: () => string = randomUUID
  ) {}

  reserve(ownerId: string): string {
    if (this.findByOwner(ownerId) || [...this.reservations.values()].includes(ownerId)) {
      throw new RemoteSessionAlreadyOpenError();
    }
    if (this.entries.size + this.reservations.size >= this.limits.maxSessions) {
      throw new RemoteSessionLimitError(this.limits.maxSessions);
    }
    const id = this.newId();
    this.reservations.set(id, ownerId);
    return id;
  }

  activate(reservationId: string, session: RemoteBrowserSession): RemoteSessionEntry {
    const ownerId = this.reservations.get(reservationId);
    if (!ownerId) throw new Error('Reserva de sessão remota desconhecida.');
    this.reservations.delete(reservationId);
    const now = this.clock.nowMs();
    const entry: RemoteSessionEntry = { id: reservationId, ownerId, session, createdAtMs: now, lastActivityAtMs: now };
    this.entries.set(reservationId, entry);
    return entry;
  }

  release(reservationId: string): void {
    this.reservations.delete(reservationId);
  }

  findByOwner(ownerId: string): RemoteSessionEntry | undefined {
    for (const entry of this.entries.values()) {
      if (entry.ownerId === ownerId) return entry;
    }
    return undefined;
  }

  touch(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (entry) entry.lastActivityAtMs = this.clock.nowMs();
  }

  remove(sessionId: string): RemoteSessionEntry | undefined {
    const entry = this.entries.get(sessionId);
    this.entries.delete(sessionId);
    return entry;
  }

  takeExpired(): RemoteSessionEntry[] {
    const now = this.clock.nowMs();
    const expired: RemoteSessionEntry[] = [];
    for (const entry of this.entries.values()) {
      const idle = now - entry.lastActivityAtMs >= this.limits.idleTimeoutMs;
      const tooOld = now - entry.createdAtMs >= this.limits.maxLifetimeMs;
      // Sessão que fechou sozinha (navegador caiu) também sai do registro
      if (idle || tooOld || entry.session.isClosed()) expired.push(entry);
    }
    for (const entry of expired) this.entries.delete(entry.id);
    return expired;
  }

  takeAll(): RemoteSessionEntry[] {
    const all = [...this.entries.values()];
    this.entries.clear();
    return all;
  }

  size(): number {
    return this.entries.size;
  }
}
