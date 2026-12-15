import type { CaptureType } from './EvidenceRecord';

/**
 * D116: nível de integridade do registro, escolhido na criação junto com o tipo.
 * - HIGH: quem coleta é o servidor do Veridit (captura de tela pelo servidor; gravação pelo
 *   navegador remoto). IP, cabeçalhos e horário são os do servidor.
 * - LOW: a coleta é feita no navegador do próprio usuário e enviada ao servidor. Data, endereço
 *   e conteúdo são declarados pelo usuário; o servidor garante só a integridade dali em diante.
 */
export type IntegrityLevel = 'HIGH' | 'LOW';

export const INTEGRITY_LEVELS: readonly IntegrityLevel[] = ['HIGH', 'LOW'];

/**
 * Nível usado quando quem cria o registro não informa (clientes da API anteriores à D116):
 * o modo que existia antes para cada tipo. A tela sempre envia o nível (padrão: alta).
 */
export function defaultIntegrityLevel(captureType: CaptureType): IntegrityLevel {
  return captureType === 'VIDEO' ? 'LOW' : 'HIGH';
}

/** Selo e linha de explicação exibidos na tela, no PDF e no ZIP. */
export const INTEGRITY_LEVEL_LABELS: Record<IntegrityLevel, { label: string; explanation: string }> = {
  HIGH: {
    label: 'Alta integridade',
    explanation:
      'Coletada pelo servidor do Veridit: endereço, IP, cabeçalhos e horário foram registrados pelo próprio servidor.',
  },
  LOW: {
    label: 'Baixa integridade',
    explanation:
      'Coletada no navegador do usuário: data, endereço e conteúdo são declarados por ele; o Veridit garante a integridade do arquivo a partir do envio.',
  },
};

/**
 * D116: a rota de captura recebeu um registro de outro nível (ou tipo). Cada rota só atende a sua
 * combinação, e a recusa vem antes de travar o registro e de reservar crédito. Responde 400.
 */
export class WrongIntegrityLevelError extends Error {
  constructor(captureType: CaptureType, integrityLevel: IntegrityLevel, expected: string) {
    const level = INTEGRITY_LEVEL_LABELS[integrityLevel].label.toLowerCase();
    const kind = captureType === 'VIDEO' ? 'gravação de vídeo' : 'captura de tela';
    super(`Este registro é de ${kind} em ${level}: ${expected}`);
    this.name = 'WrongIntegrityLevelError';
  }
}
