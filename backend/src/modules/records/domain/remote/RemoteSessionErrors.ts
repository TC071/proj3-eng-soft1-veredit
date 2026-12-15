/** D01, D117: erros do navegador remoto. */
export class RemoteSessionLimitError extends Error {
  constructor(limit: number) {
    super(`Limite de ${limit} sessões de navegador remoto simultâneas atingido. Tente de novo em alguns minutos.`);
    this.name = 'RemoteSessionLimitError';
  }
}

export class RemoteSessionNotFoundError extends Error {
  constructor() {
    super('Nenhuma sessão de navegador remoto aberta para este usuário.');
    this.name = 'RemoteSessionNotFoundError';
  }
}

export class RemoteSessionAlreadyOpenError extends Error {
  constructor() {
    super('Você já tem uma sessão de navegador remoto abrindo. Aguarde alguns segundos e tente de novo.');
    this.name = 'RemoteSessionAlreadyOpenError';
  }
}

export class RemoteRecordingStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteRecordingStateError';
  }
}

/** D117: o navegador remoto grava só registros de vídeo em alta integridade. Responde 400. */
export class WrongCaptureTypeForRemoteRecordingError extends Error {
  constructor() {
    super('Este registro não é de gravação de vídeo: o navegador remoto grava só registros de vídeo.');
    this.name = 'WrongCaptureTypeForRemoteRecordingError';
  }
}
