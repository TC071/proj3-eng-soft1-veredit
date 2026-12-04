/** Dado do registro inválido (ex.: título vazio). O controller responde 400. */
export class RecordValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecordValidationError';
  }
}
