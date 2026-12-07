import { IWalletRepository } from '../domain/IWalletRepository';
import { IMemberDirectory } from '../domain/IMemberDirectory';
import { LedgerEntry } from '../domain/LedgerEntry';

export interface StatementItem extends Omit<LedgerEntry, 'authorId'> {
  /** name é null se a conta não existe mais. */
  author: { id: string; name: string | null };
}

export interface StatementResult {
  entries: StatementItem[];
  /** Cursor para a próxima página (o `before`), ou null se esta é a última. */
  nextCursor: string | null;
}

export const DEFAULT_STATEMENT_LIMIT = 50;
export const MAX_STATEMENT_LIMIT = 200;

/** E-06 (D85, C09): extrato da carteira da organização ativa, do mais novo para o mais antigo. Só o ADMIN. */
export class ListStatementUseCase {
  constructor(
    private readonly walletRepository: IWalletRepository,
    private readonly memberDirectory: IMemberDirectory
  ) {}

  public async execute(organizationId: string, options: { limit: number; before?: string }): Promise<StatementResult> {
    const { entries } = await this.walletRepository.listEntries(organizationId, options);
    const names = await this.memberDirectory.findNames([...new Set(entries.map((e) => e.authorId))]);
    return {
      entries: entries.map(({ authorId, ...rest }) => ({ ...rest, author: { id: authorId, name: names.get(authorId) ?? null } })),
      nextCursor: entries.length === options.limit ? entries[entries.length - 1].id : null,
    };
  }
}
