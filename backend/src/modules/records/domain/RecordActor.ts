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
 * E-04 (D79): por enquanto, só o dono do registro (D02) age sobre ele, e só com a organização
 * dona do registro ativa. Assim o papel conferido na rota é sempre o da organização do registro:
 * quem foi rebaixado a consulta numa organização não captura nem edita os registros dela
 * trocando para outra organização. O E-05 troca "ser o dono" por "ser membro".
 * Fora disso, o registro responde como inexistente (404).
 */
export function canActOnRecord(record: EvidenceRecord, actor: RecordActor): boolean {
  return record.userId === actor.userId && record.organizationId === actor.organizationId;
}
