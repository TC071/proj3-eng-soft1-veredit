import { RemoteBrowserSession } from './IRemoteBrowserLauncher';

export interface RemoteSessionEntry {
  id: string;
  ownerId: string;
  session: RemoteBrowserSession;
  createdAtMs: number;
  lastActivityAtMs: number;
}

/**
 * Guarda as sessões abertas (spike D01).
 * - S (Single Responsibility): só guarda, aplica o limite e diz quem expirou; não abre nem fecha navegador.
 * - L (Liskov): a versão em memória com relógio injetado é trocável por outra (ex.: Redis, R1).
 */
export interface IRemoteSessionRegistry {
  /**
   * Reserva uma vaga para o usuário antes de abrir o navegador (assim duas aberturas simultâneas
   * não passam do limite). Lança RemoteSessionLimitError sem vaga, e RemoteSessionAlreadyOpenError
   * se o usuário já tem sessão (ou reserva).
   */
  reserve(ownerId: string): string;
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
  /** Tira do registro e devolve as sessões vencidas (inatividade ou tempo total). */
  takeExpired(): RemoteSessionEntry[];
  /** Tira do registro e devolve todas as sessões (encerramento do servidor). */
  takeAll(): RemoteSessionEntry[];
  size(): number;
}
