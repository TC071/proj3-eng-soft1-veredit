import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { apiRequest, describeRequestError } from '../services/api';
import { ROUTES } from '../routes';
import { describeLedgerReference } from '../services/purchases';

/** Tipos de lançamento da carteira (E-06, C09). */
type LedgerEntryType = 'GRANT' | 'RESERVE' | 'CONFIRM' | 'REFUND' | 'PURCHASE';

/** Um lançamento do extrato (GET /credits/wallet/entries, D90). */
interface StatementEntry {
  id: string;
  type: LedgerEntryType;
  amount: number;
  recordId: string | null;
  reservationId: string | null;
  /** R4: compra que um PURCHASE credita */
  purchaseId?: string | null;
  note: string | null;
  createdAt: string;
  /** name é null se a conta não existe mais. */
  author: { id: string; name: string | null };
}

const TYPE_LABELS: Readonly<Record<LedgerEntryType, string>> = {
  GRANT: 'Concessão',
  RESERVE: 'Reserva (captura)',
  CONFIRM: 'Captura confirmada',
  REFUND: 'Estorno',
  PURCHASE: 'Compra (PIX declarado)',
};

/** Itens por página do extrato ("Carregar mais" pede a próxima com o cursor `before`). */
const PAGE_SIZE = 20;
/** D89: limites da concessão (os mesmos do backend, que confere de novo). */
const MAX_GRANT_AMOUNT = 10_000;
const NOTE_MIN_LENGTH = 3;
const NOTE_MAX_LENGTH = 500;

/** Data e hora em UTC, como no livro de registros (D07). */
const formatUtc = (value: string) =>
  `${new Date(value).toLocaleDateString('pt-BR', { timeZone: 'UTC' })} ${new Date(value).toLocaleTimeString('pt-BR', { timeZone: 'UTC' })}`;

const formatAmount = (amount: number) =>
  amount > 0 ? `+${amount.toLocaleString('pt-BR')}` : amount < 0 ? `−${Math.abs(amount).toLocaleString('pt-BR')}` : '0';

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  marginBottom: '0.35rem',
  color: '#111827',
  textTransform: 'uppercase'
};

const outlineButton: React.CSSProperties = {
  padding: '0.75rem 1.5rem',
  backgroundColor: '#ffffff',
  border: '1px solid #111827',
  color: '#111827',
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase'
};

const thStyle: React.CSSProperties = { padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em', whiteSpace: 'nowrap' };
const tdStyle: React.CSSProperties = { padding: '1rem 1.25rem' };

/**
 * E-09 (F6): carteira de créditos da organização ativa (D90).
 * Saldo para todos os papéis; extrato e concessão só para o administrador (D85, D84).
 */
export const WalletPage: React.FC = () => {
  const { activeOrganization, canDo, balance, refreshBalance } = useAuth();
  const navigate = useNavigate();
  const organizationId = activeOrganization?.id;
  const canSeeStatement = canDo('credits:statement');
  const canPurchase = canDo('credits:purchase');
  // P3: a concessão manual pode estar desligada no ambiente (o backend é quem garante, com 403)
  const [manualGrantEnabled, setManualGrantEnabled] = useState(false);
  const canGrant = canDo('credits:grant') && manualGrantEnabled;

  const [entries, setEntries] = useState<StatementEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingEntries, setLoadingEntries] = useState(false);
  const [entriesError, setEntriesError] = useState('');

  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [granting, setGranting] = useState(false);
  const [grantError, setGrantError] = useState('');
  const [grantSuccess, setGrantSuccess] = useState('');

  // Só a resposta do pedido mais recente vale (troca de organização com uma página a caminho)
  const latestRequest = useRef(0);

  /** Carrega uma página do extrato. Sem `before`, recomeça do lançamento mais novo. */
  const loadEntries = useCallback(async (before?: string) => {
    const requestId = ++latestRequest.current;
    setLoadingEntries(true);
    setEntriesError('');
    try {
      const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (before) query.set('before', before);
      const data = await apiRequest(`/credits/wallet/entries?${query}`);
      if (requestId !== latestRequest.current) return;
      const page: StatementEntry[] = data.entries || [];
      setEntries((current) => (before ? [...current, ...page] : page));
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
      if (requestId === latestRequest.current) setEntriesError(describeRequestError(err));
    } finally {
      if (requestId === latestRequest.current) setLoadingEntries(false);
    }
  }, []);

  // Recarrega saldo e extrato ao abrir a tela e ao trocar de organização
  useEffect(() => {
    latestRequest.current++;
    setLoadingEntries(false);
    setEntries([]);
    setNextCursor(null);
    setGrantError('');
    setGrantSuccess('');
    if (!organizationId) return;
    refreshBalance();
    if (canSeeStatement) loadEntries();
  }, [organizationId, canSeeStatement, refreshBalance, loadEntries]);

  // P3: a carteira diz se a concessão manual está ligada neste ambiente
  useEffect(() => {
    let current = true;
    if (!organizationId) return;
    apiRequest('/credits/wallet')
      .then((data) => {
        if (current) setManualGrantEnabled(data.manualGrantEnabled === true);
      })
      .catch(() => {
        if (current) setManualGrantEnabled(false);
      });
    return () => {
      current = false;
    };
  }, [organizationId]);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setGrantError('');
    setGrantSuccess('');

    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1 || value > MAX_GRANT_AMOUNT) {
      setGrantError(`A quantidade deve ser um número inteiro de 1 a ${MAX_GRANT_AMOUNT.toLocaleString('pt-BR')}.`);
      return;
    }
    const reason = note.trim();
    if (reason.length < NOTE_MIN_LENGTH || reason.length > NOTE_MAX_LENGTH) {
      setGrantError(`Informe o motivo da concessão (de ${NOTE_MIN_LENGTH} a ${NOTE_MAX_LENGTH} caracteres).`);
      return;
    }

    setGranting(true);
    try {
      const data = await apiRequest('/credits/wallet/grants', {
        method: 'POST',
        body: JSON.stringify({ amount: value, note: reason }),
      });
      setGrantSuccess(
        `${value.toLocaleString('pt-BR')} ${value === 1 ? 'crédito concedido' : 'créditos concedidos'}. ` +
          (typeof data.balance === 'number' ? `Saldo atual: ${data.balance.toLocaleString('pt-BR')}.` : '')
      );
      setAmount('');
      setNote('');
      // Saldo da tela e da barra (o mesmo do contexto) e o extrato desde o mais novo
      await Promise.all([refreshBalance(), canSeeStatement ? loadEntries() : Promise.resolve()]);
    } catch (err) {
      setGrantError(describeRequestError(err));
    } finally {
      setGranting(false);
    }
  };

  if (!activeOrganization) {
    return (
      <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto', textAlign: 'center', color: '#6b7280' }}>
        Carregando organização...
      </div>
    );
  }

  const organizationLabel = activeOrganization.personal ? 'sua organização pessoal' : `"${activeOrganization.name}"`;

  return (
    <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto' }}>
      <div className="toolbar" style={{ borderBottom: '1px solid #111827', paddingBottom: '1rem', marginBottom: '2rem' }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem' }}>
            Carteira de créditos
          </h1>
          <p style={{ color: '#6b7280', fontSize: '0.875rem', overflowWrap: 'anywhere' }}>
            Créditos de {organizationLabel}, usados pelas capturas de todos os membros.
          </p>
        </div>
      </div>

      <div className={canGrant ? 'split split--capture' : undefined}>
        {/* Saldo (D85: todos os papéis) */}
        <div>
          <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.12em', color: '#6b7280', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
            Saldo atual
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
            <span style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '4rem', lineHeight: 1, color: '#000000' }}>
              {balance === null ? '—' : balance.toLocaleString('pt-BR')}
            </span>
            <span style={{ fontSize: '1rem', color: '#4b5563' }}>{balance === 1 ? 'crédito' : 'créditos'}</span>
          </div>
          <p style={{ fontSize: '0.85rem', color: '#6b7280', marginBottom: '1rem' }}>
            {canPurchase
              ? 'O saldo é de toda a organização.'
              : 'O saldo é de toda a organização. Para receber créditos, fale com o administrador.'}
          </p>
          {canPurchase && (
            <button
              type="button"
              onClick={() => navigate(ROUTES.buyCredits)}
              style={{ display: 'block', padding: '0.9rem 1.75rem', backgroundColor: '#000000', color: '#ffffff', border: 'none', fontWeight: 700, fontSize: '0.8rem', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '1rem' }}
            >
              Comprar créditos →
            </button>
          )}
          <button onClick={refreshBalance} style={{ background: 'none', border: 'none', padding: 0, color: '#111827', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'underline' }}>
            Atualizar saldo
          </button>
        </div>

        {/* Concessão (D84, D89): só o administrador */}
        {canGrant && (
          <div className="aside">
            <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.12em', color: '#6b7280', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
              Administrador
            </span>
            <h2 style={{ fontSize: '2rem', fontWeight: 400, color: '#000000', marginBottom: '1.25rem' }}>
              Conceder créditos
            </h2>

            {grantError && (
              <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.75rem 1rem', borderLeft: '3px solid #991b1b', marginBottom: '1rem', fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
                {grantError}
              </div>
            )}
            {grantSuccess && (
              <div style={{ backgroundColor: '#dcfce7', color: '#15803d', padding: '0.75rem 1rem', borderLeft: '3px solid #15803d', marginBottom: '1rem', fontSize: '0.85rem' }}>
                {grantSuccess}
              </div>
            )}

            <form onSubmit={handleGrant} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={labelStyle} htmlFor="grant-amount">Quantidade (1 a 10.000)</label>
                <input
                  id="grant-amount"
                  type="number"
                  required
                  min={1}
                  max={MAX_GRANT_AMOUNT}
                  step={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Ex.: 50"
                  style={{ width: '100%', padding: '0.5rem 0', border: 'none', borderBottom: '1px solid #111827', backgroundColor: 'transparent', color: '#000000', fontSize: '1rem', outline: 'none' }}
                />
              </div>
              <div>
                <label style={labelStyle} htmlFor="grant-note">Motivo</label>
                <input
                  id="grant-note"
                  type="text"
                  required
                  minLength={NOTE_MIN_LENGTH}
                  maxLength={NOTE_MAX_LENGTH}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex.: Pacote mensal do escritório"
                  style={{ width: '100%', padding: '0.5rem 0', border: 'none', borderBottom: '1px solid #111827', backgroundColor: 'transparent', color: '#000000', fontSize: '1rem', outline: 'none' }}
                />
              </div>
              <p style={{ fontSize: '0.75rem', color: '#6b7280', margin: 0 }}>
                A concessão fica registrada no extrato, com quem concedeu e o motivo.
              </p>
              <button
                type="submit"
                disabled={granting}
                style={{ padding: '1rem', backgroundColor: '#000000', color: '#ffffff', border: 'none', fontWeight: 700, fontSize: '0.8rem', letterSpacing: '0.1em', textTransform: 'uppercase', opacity: granting ? 0.7 : 1 }}
              >
                {granting ? 'Concedendo...' : 'Conceder créditos →'}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Extrato (D85, D90): só o administrador, do mais novo para o mais antigo */}
      {canSeeStatement && (
        <div style={{ borderTop: '2px solid #111827', paddingTop: '1.5rem', marginTop: '3rem' }}>
          <h3 style={{ fontSize: '1.5rem', fontWeight: 400, marginBottom: '1rem', color: '#000000' }}>Extrato</h3>

          {entriesError && (
            <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.75rem 1rem', borderLeft: '3px solid #991b1b', marginBottom: '1rem', fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
              Não foi possível carregar o extrato: {entriesError}
            </div>
          )}

          {entries.length === 0 && !entriesError ? (
            <div style={{ textAlign: 'center', padding: '3rem 0', color: '#6b7280' }}>
              {loadingEntries ? 'Carregando extrato...' : 'Nenhum lançamento na carteira.'}
            </div>
          ) : entries.length > 0 && (
            <div className="table-scroll" style={{ border: '1px solid #111827' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f9fafb', borderBottom: '1px solid #111827', textAlign: 'left' }}>
                    <th style={thStyle}>DATA (UTC)</th>
                    <th style={thStyle}>TIPO</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>QUANTIDADE</th>
                    <th style={thStyle}>AUTOR</th>
                    <th style={thStyle}>MOTIVO</th>
                    <th style={thStyle}>REFERÊNCIA</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                      <td style={{ ...tdStyle, color: '#4b5563', whiteSpace: 'nowrap' }}>{formatUtc(entry.createdAt)}</td>
                      <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: 'nowrap' }}>{TYPE_LABELS[entry.type] ?? entry.type}</td>
                      <td style={{
                        ...tdStyle,
                        textAlign: 'right',
                        fontFamily: 'monospace',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        color: entry.amount > 0 ? '#15803d' : entry.amount < 0 ? '#991b1b' : '#4b5563'
                      }}>
                        {formatAmount(entry.amount)}
                      </td>
                      <td style={{ ...tdStyle, overflowWrap: 'anywhere', color: entry.author.name ? '#111827' : '#9ca3af' }}>
                        {entry.author.name || 'Usuário removido'}
                      </td>
                      <td style={{ ...tdStyle, color: '#4b5563', maxWidth: '320px', overflowWrap: 'anywhere' }}>{entry.note || '—'}</td>
                      {/* Só o número: o administrador pode não ter acesso ao registro (D80). Compra: número da compra */}
                      <td style={{ ...tdStyle, fontFamily: 'monospace', fontSize: '0.75rem', whiteSpace: 'nowrap' }} title={entry.recordId ?? entry.purchaseId ?? undefined}>
                        {describeLedgerReference(entry)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {nextCursor && (
            <div style={{ textAlign: 'center', marginTop: '1.5rem' }}>
              <button
                onClick={() => loadEntries(nextCursor)}
                disabled={loadingEntries}
                style={{ ...outlineButton, opacity: loadingEntries ? 0.7 : 1 }}
              >
                {loadingEntries ? 'Carregando...' : 'Carregar mais'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
