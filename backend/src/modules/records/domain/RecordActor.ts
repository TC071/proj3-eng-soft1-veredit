import { EvidenceRecord } from './EvidenceRecord';

/**
 * Quem age sobre um registro: o usuário do token e a organização ativa da sessão (E-03).
 * O papel já foi conferido antes, nas rotas (E-04, `authorize`).
 */
export interface RecordActor {
  userId: string;
  organizationId: string;
}

/**
 * E-05 (D80): por que o usuário enxerga o registro.
 * - OWNER: foi ele quem capturou (o "usuário responsável", Apêndice A).
 * - SHARED: alguém compartilhou com ele, ou com a organização inteira (ADR 11). Só lê e baixa.
 */
export type RecordAccess = 'OWNER' | 'SHARED';

export interface AccessibleRecord {
  record: EvidenceRecord;
  access: RecordAccess;
}
