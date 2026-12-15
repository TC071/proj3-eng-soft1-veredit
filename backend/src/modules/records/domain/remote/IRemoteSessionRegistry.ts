import { CaptureClaim } from '../EvidenceCaptureCycle';
import { RemoteBrowserSession } from './IRemoteBrowserLauncher';

/** D117: a sessão é aberta para um registro, na organização ativa de quem abriu. */
export interface RemoteSessionContext {
  recordId: string;
  organizationId: string;
}

/** Gravação em andamento: o registro travado e a reserva de crédito aberta (D119). */
export interface RemoteRecordingInProgress {
  claim: CaptureClaim;
  startedAtMs: number;
}

export interface RemoteSessionEntry extends RemoteSessionContext {
  id: string;
  ownerId: string;
  session: RemoteBrowserSession;
  createdAtMs: number;
  lastActivityAtMs: number;
  recording?: RemoteRecordingInProgress;
}

/**
 * Guarda as sessões abertas (D01, D117).
 * - S (Single Responsibility): só guarda, aplica os limites e diz quem expirou; não abre nem fecha navegador.
 * - L (Liskov): a versão em memória com relógio injetado é trocável por outra (ex.: Redis, R1).
 */
export interface IRemoteSessionRegistry {
  /**
   * Reserva uma vaga para o usuário antes de abrir o navegador (assim duas aberturas simultâneas
   * não passam do limite). Lança RemoteSessionLimitError sem vaga no total, e
   * RemoteSessionAlreadyOpenError se o usuário já tem sessão ou reserva (uma por usuário).
   */
  reserve(ownerId: string, context: RemoteSessionContext): string;
  /** Liga a sessão aberta à reserva. */
  activate(reservationId: string, session: RemoteBrowserSession): RemoteSessionEntry;
  /** Desfaz uma reserva que não chegou a abrir. */
  release(reservationId: string): void;
  /** Sessão ativa do usuário, ou undefined. */
  findByOwner(ownerId: string): RemoteSessionEntry | undefined;
  /** Marca uso (adia o tempo limite por inatividade). */
  touch(sessionId: string): void;
  /** Tira a sessão do registro e a devolve (quem chama fecha o navegador). */
  remove(sessionId: string): RemoteSessionEntry | undefined;
  /** Tira do registro e devolve as sessões vencidas (inatividade, tempo total ou navegador caído). */
  takeExpired(): RemoteSessionEntry[];
  /** Tira do registro e devolve todas as sessões (encerramento do servidor). */
  takeAll(): RemoteSessionEntry[];
  /** Cópia da lista de sessões ativas (para conferir gravações vencidas sem tirá-las do registro). */
  list(): RemoteSessionEntry[];
  size(): number;
}
