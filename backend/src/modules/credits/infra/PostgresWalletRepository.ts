import { v4 as uuidv4 } from 'uuid';
import { DatabaseError, Pool, PoolClient } from 'pg';
import { IWalletRepository, StatementPage } from '../domain/IWalletRepository';
import { ICreditPurchaseLedger, CreditPurchaseInput } from '../domain/ICreditPurchaseLedger';
import { LedgerEntry } from '../domain/LedgerEntry';
import { Purchase, shortPurchaseNumber } from '../domain/Purchase';
import {
  BalanceCeilingError,
  PurchaseExpiredError,
  PurchaseNotFoundError,
  PurchaseNotPendingError,
} from '../domain/PurchaseErrors';
import { PURCHASE_COLUMNS, toPurchase } from './purchaseRows';
import {
  CaptureAlreadyReservedError,
  CreditValidationError,
  InsufficientCreditsError,
  ReservationNotOpenError,
} from '../domain/CreditErrors';
import { MAX_BALANCE } from '../domain/LedgerEntry';

const ENTRY_COLUMNS = 'e.id, e.type, e.amount, e.record_id, e.reservation_id, e.purchase_id, e.author_id, e.note, e.created_at';

/**
 * E-06 (C09, D64, D86 a D88). As regras do extrato ficam no banco (triggers do E-01):
 * saldo mantido pelo banco, nunca negativo; extrato imutável; uma reserva aberta por registro;
 * cada reserva concluída uma vez; estorno igual ao reservado. Aqui ficam a transação, o
 * bloqueio da carteira e as mensagens claras.
 *
 * REQ 05 (SOLID — I): implementa também o ICreditPurchaseLedger (aprovação da compra + crédito,
 * na mesma transação e com a mesma trava da carteira). Os métodos da carteira não mudaram.
 */
export class PostgresWalletRepository implements IWalletRepository, ICreditPurchaseLedger {
  constructor(private readonly pool: Pool) {}

  public async getBalance(organizationId: string): Promise<number> {
    // D87: um GET não cria a carteira; sem carteira, o saldo é 0
    const res = await this.pool.query('SELECT balance FROM creditos.wallets WHERE organization_id = $1', [organizationId]);
    return res.rows.length === 0 ? 0 : Number(res.rows[0].balance);
  }

  public async listEntries(organizationId: string, options: { limit: number; before?: string }): Promise<StatementPage> {
    const res = await this.pool.query(
      `SELECT ${ENTRY_COLUMNS}
         FROM creditos.ledger_entries e
         JOIN creditos.wallets w ON w.id = e.wallet_id
        WHERE w.organization_id = $1
          AND ($3::text IS NULL OR (e.created_at, e.id) < (
                SELECT c.created_at, c.id FROM creditos.ledger_entries c WHERE c.id = $3 AND c.wallet_id = w.id))
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT $2`,
      [organizationId, options.limit, options.before ?? null]
    );
    return { entries: res.rows.map(toEntry) };
  }

  public async grant(
    organizationId: string,
    amount: number,
    authorId: string,
    note: string
  ): Promise<{ entry: LedgerEntry; balance: number }> {
    return this.inTransaction(async (client) => {
      const wallet = await this.lockWallet(client, organizationId, true);
      if (!wallet) throw new Error('A carteira não foi criada.'); // não acontece: acabou de ser criada
      // D89: o saldo é INTEGER no banco; acima do teto, a concessão é recusada com uma mensagem clara
      if (wallet.balance + amount > MAX_BALANCE) {
        throw new CreditValidationError(
          `A carteira tem ${wallet.balance} créditos e não pode passar de ${MAX_BALANCE}.`
        );
      }
      const entry = await this.insert(client, wallet.id, { type: 'GRANT', amount, authorId, note });
      return { entry, balance: wallet.balance + amount };
    });
  }

  public async reserve(organizationId: string, recordId: string, amount: number, authorId: string): Promise<LedgerEntry> {
    if (!Number.isInteger(amount) || amount < 1) {
      throw new CreditValidationError('A reserva deve ser de um número inteiro positivo de créditos.');
    }
    try {
      return await this.inTransaction(async (client) => {
        // D88: sem carteira, não há saldo; não cria a carteira só para recusar
        const wallet = await this.lockWallet(client, organizationId, false);
        if (!wallet || wallet.balance < amount) throw new InsufficientCreditsError(amount, wallet?.balance ?? 0);
        return this.insert(client, wallet.id, { type: 'RESERVE', amount: -amount, recordId, authorId });
      });
    } catch (err) {
      // Última barreira: o CHECK do saldo (não deveria acontecer com o FOR UPDATE)
      if (err instanceof DatabaseError && err.code === '23514' && err.constraint === 'ck_wallets_balance_not_negative') {
        throw new InsufficientCreditsError(amount, await this.getBalance(organizationId));
      }
      if (isLedgerGuardError(err)) throw new CaptureAlreadyReservedError();
      throw err;
    }
  }

  public async findOpenReservationId(organizationId: string, recordId: string): Promise<string | null> {
    const res = await this.pool.query(
      `SELECT e.id
         FROM creditos.ledger_entries e
         JOIN creditos.wallets w ON w.id = e.wallet_id
        WHERE w.organization_id = $1
          AND e.record_id = $2
          AND e.type = 'RESERVE'
          AND NOT EXISTS (SELECT 1 FROM creditos.ledger_entries c WHERE c.reservation_id = e.id)
        LIMIT 1`,
      [organizationId, recordId]
    );
    return res.rows.length === 0 ? null : res.rows[0].id;
  }

  public confirm(organizationId: string, reservationId: string, authorId: string): Promise<LedgerEntry> {
    return this.settle(organizationId, reservationId, authorId, 'CONFIRM');
  }

  public refund(organizationId: string, reservationId: string, authorId: string): Promise<LedgerEntry> {
    return this.settle(organizationId, reservationId, authorId, 'REFUND');
  }

  private async settle(
    organizationId: string,
    reservationId: string,
    authorId: string,
    type: 'CONFIRM' | 'REFUND'
  ): Promise<LedgerEntry> {
    try {
      return await this.inTransaction(async (client) => {
        const wallet = await this.lockWallet(client, organizationId, false);
        if (!wallet) throw new ReservationNotOpenError();
        const res = await client.query(
          `SELECT record_id, amount FROM creditos.ledger_entries
            WHERE id = $1 AND wallet_id = $2 AND type = 'RESERVE'
              AND NOT EXISTS (SELECT 1 FROM creditos.ledger_entries c WHERE c.reservation_id = $1)`,
          [reservationId, wallet.id]
        );
        if (res.rows.length === 0) throw new ReservationNotOpenError();
        const reserved = Number(res.rows[0].amount);
        return this.insert(client, wallet.id, {
          type,
          amount: type === 'CONFIRM' ? 0 : -reserved,
          recordId: res.rows[0].record_id,
          reservationId,
          authorId,
        });
      });
    } catch (err) {
      // Concluída por outro pedido ao mesmo tempo (índice único por reserva, ou um CONFIRM por registro)
      if (err instanceof DatabaseError && err.code === '23505') throw new ReservationNotOpenError();
      if (isLedgerGuardError(err)) throw new ReservationNotOpenError();
      throw err;
    }
  }

  public async creditPurchase(
    input: CreditPurchaseInput
  ): Promise<{ entry: LedgerEntry; balance: number; purchase: Purchase }> {
    try {
      return await this.inTransaction(async (client) => {
        // Mesma ordem de travas de sempre: primeiro a carteira (D88), depois a compra
        const wallet = await this.lockWallet(client, input.organizationId, true);
        if (!wallet) throw new Error('A carteira não foi criada.'); // não acontece: acabou de ser criada

        // Transição condicional: só uma confirmação passa daqui; a outra vê a compra já aprovada
        const approved = await client.query(
          `UPDATE creditos.purchases
              SET status = 'APPROVED', confirmation_method = 'SELF_DECLARED', resolved_at = $4, resolved_by = $3
            WHERE id = $1 AND organization_id = $2 AND status = 'PENDING' AND expires_at > $4
            RETURNING ${PURCHASE_COLUMNS}`,
          [input.purchaseId, input.organizationId, input.confirmedBy, input.now]
        );
        if (approved.rows.length === 0) {
          const current = await client.query(
            'SELECT status FROM creditos.purchases WHERE id = $1 AND organization_id = $2',
            [input.purchaseId, input.organizationId]
          );
          if (current.rows.length === 0) throw new PurchaseNotFoundError();
          if (current.rows[0].status === 'PENDING') throw new PurchaseExpiredError();
          throw new PurchaseNotPendingError(current.rows[0].status);
        }
        const purchase = toPurchase(approved.rows[0]);

        // D89: teto do saldo (o saldo pode ter mudado desde a criação da compra)
        if (wallet.balance + purchase.credits > MAX_BALANCE) throw new BalanceCeilingError(wallet.balance, MAX_BALANCE);

        const entry = await this.insert(client, wallet.id, {
          type: 'PURCHASE',
          amount: purchase.credits,
          purchaseId: purchase.id,
          authorId: input.confirmedBy,
          note: `Compra nº ${shortPurchaseNumber(purchase.id)} · pacote ${purchase.packageName} (pagamento declarado pelo comprador)`,
        });
        return { entry, balance: wallet.balance + purchase.credits, purchase };
      });
    } catch (err) {
      // Última barreira: o índice único por compra (não deveria acontecer com a transição condicional)
      if (err instanceof DatabaseError && err.code === '23505' && err.constraint === 'uq_ledger_one_purchase') {
        throw new PurchaseNotPendingError('APPROVED');
      }
      throw err;
    }
  }

  /** Bloqueia a carteira da organização (FOR UPDATE), criando-a antes se `create` (D87). */
  private async lockWallet(
    client: PoolClient,
    organizationId: string,
    create: boolean
  ): Promise<{ id: string; balance: number } | null> {
    if (create) {
      await client.query(
        'INSERT INTO creditos.wallets (id, organization_id) VALUES ($1, $2) ON CONFLICT (organization_id) DO NOTHING',
        [uuidv4(), organizationId]
      );
    }
    const res = await client.query('SELECT id, balance FROM creditos.wallets WHERE organization_id = $1 FOR UPDATE', [
      organizationId,
    ]);
    return res.rows.length === 0 ? null : { id: res.rows[0].id, balance: Number(res.rows[0].balance) };
  }

  private async insert(
    client: PoolClient,
    walletId: string,
    e: {
      type: LedgerEntry['type'];
      amount: number;
      authorId: string;
      recordId?: string;
      reservationId?: string;
      purchaseId?: string;
      note?: string;
    }
  ): Promise<LedgerEntry> {
    const res = await client.query(
      // D91: created_at é o momento do INSERT (clock_timestamp), com a carteira já bloqueada, e não o
      // início da transação (o DEFAULT). Assim a ordem do extrato é a ordem em que o saldo mudou, e o
      // cursor não pula um lançamento gravado depois por uma transação que começou antes.
      `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, record_id, reservation_id, purchase_id, author_id, note, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, clock_timestamp())
       RETURNING id, type, amount, record_id, reservation_id, purchase_id, author_id, note, created_at`,
      [
        uuidv4(),
        walletId,
        e.type,
        e.amount,
        e.recordId ?? null,
        e.reservationId ?? null,
        e.purchaseId ?? null,
        e.authorId,
        e.note ?? null,
      ]
    );
    return toEntry(res.rows[0]);
  }

  private async inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {
        broken = true;
      });
      throw err;
    } finally {
      client.release(broken);
    }
  }
}

/** Recusa do trigger creditos.guard_ledger_entry (reserva aberta, já cobrada, conclusão sem reserva). */
function isLedgerGuardError(err: unknown): boolean {
  return err instanceof DatabaseError && err.code === '23000' && Boolean(err.where?.includes('guard_ledger_entry'));
}

function toEntry(row: any): LedgerEntry {
  return {
    id: row.id,
    type: row.type,
    amount: Number(row.amount),
    recordId: row.record_id,
    reservationId: row.reservation_id,
    purchaseId: row.purchase_id ?? null,
    authorId: row.author_id,
    note: row.note,
    createdAt: new Date(row.created_at),
  };
}
