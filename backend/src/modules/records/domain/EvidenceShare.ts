/**
 * E-08 (N2, ADR 7, ADR 11): compartilhamento explícito de um registro de evidência.
 * Compartilhar não copia arquivos nem altera o hash SHA-256.
 * `sharedWithUserId === null` significa compartilhado com toda a organização dona do registro.
 */
export interface EvidenceShare {
  id: string;
  recordId: string;
  sharedWithUserId: string | null;
  sharedBy: string;
  createdAt: Date;
  revokedAt: Date | null;
}

/** Já existe compartilhamento ativo igual (mesmo membro ou toda a organização). */
export class EvidenceAlreadySharedError extends Error {
  constructor(withOrganization: boolean) {
    super(
      withOrganization
        ? 'Este registro já está compartilhado com toda a organização.'
        : 'Este registro já está compartilhado com este membro.'
    );
    this.name = 'EvidenceAlreadySharedError';
  }
}

/** Compartilhamento inexistente ou já revogado. */
export class ShareNotFoundError extends Error {
  constructor() {
    super('Compartilhamento não encontrado ou já revogado.');
    this.name = 'ShareNotFoundError';
  }
}

/** Destinatário inválido (organização pessoal, próprio usuário ou pessoa fora da organização). */
export class InvalidShareTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidShareTargetError';
  }
}
