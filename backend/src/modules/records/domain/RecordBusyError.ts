/** O registro está sendo capturado agora e não pode ser alterado. O controller responde 409. */
export class RecordBusyError extends Error {
  constructor() {
    super('A captura deste registro ainda está em andamento. Tente novamente quando ela terminar.');
    this.name = 'RecordBusyError';
  }
}

/** A prova deste registro já foi concluída: não é capturada de novo (ADR 7). O controller responde 409. */
export class RecordAlreadyCompletedError extends Error {
  constructor() {
    super('Este registro já foi capturado e a prova não pode ser refeita. Crie um novo registro para capturar de novo.');
    this.name = 'RecordAlreadyCompletedError';
  }
}
