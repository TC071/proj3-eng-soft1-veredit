import { EvidenceShare } from './EvidenceShare';

/**
 * E-08 (N2, ADR 11): persistência de compartilhamentos explícitos (schema `registros`).
 * Compartilhamentos nunca são apagados: apenas revogados (`revoked_at`), preservando trilha de auditoria.
 */
export interface IEvidenceShareRepository {
  /** @throws EvidenceAlreadySharedError se já houver compartilhamento ativo igual */
  create(input: {
    id: string;
    recordId: string;
    sharedWithUserId: string | null;
    sharedBy: string;
  }): Promise<EvidenceShare>;

  /** Compartilhamentos ativos de um registro, do mais novo para o mais antigo. */
  listActiveByRecord(recordId: string): Promise<EvidenceShare[]>;

  /** Revoga um compartilhamento ativo do registro. Devolve false se não existir ou já estiver revogado. */
  revoke(recordId: string, shareId: string): Promise<boolean>;

  /**
   * D81: revoga os compartilhamentos individuais ativos de um usuário numa organização
   * quando ele sai ou é removido, para que um reingresso futuro não reative acessos antigos.
   */
  revokeAllForUserInOrganization(organizationId: string, userId: string): Promise<number>;
}
