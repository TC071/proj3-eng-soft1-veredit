/** O registro está sendo capturado agora e não pode ser alterado. O controller responde 409. */
export class RecordBusyError extends Error {
  constructor() {
    super('A captura deste registro ainda está em andamento. Tente novamente quando ela terminar.');
    this.name = 'RecordBusyError';
  }
}
