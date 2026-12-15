/**
 * E-05 (D82): quem recebeu um registro compartilhado só lê e baixa. Capturar e editar o título
 * e a referência continuam sendo de quem capturou. Responde 403 (a pessoa já vê o registro).
 */
export type RecordOwnerAction =
  | 'capturar'
  | 'enviar vídeo'
  | 'enviar a captura de tela'
  | 'gravar'
  | 'editar'
  | 'compartilhar'
  | 'gerenciar compartilhamentos de'
  | 'revogar compartilhamentos de';

export class NotRecordOwnerError extends Error {
  constructor(action: RecordOwnerAction) {
    super(`Este registro foi compartilhado com você: só quem o capturou pode ${action}.`);
    this.name = 'NotRecordOwnerError';
  }
}
