/** Spike D01: erros do navegador remoto. */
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
    super('Já existe uma sessão de navegador remoto aberta (ou abrindo) para este usuário.');
    this.name = 'RemoteSessionAlreadyOpenError';
  }
}

export class RemoteRecordingStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteRecordingStateError';
  }
}
