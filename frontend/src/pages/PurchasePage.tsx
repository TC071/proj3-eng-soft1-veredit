import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { describeRequestError } from '../services/api';
import { ROUTES } from '../routes';
import {
  canResolve,
  cancelPurchase,
  confirmPurchase,
  formatBRL,
  formatRemaining,
  getPurchase,
  isStalePurchaseError,
  purchaseScreen,
  remainingSeconds,
  type Purchase,
} from '../services/purchases';

const outlineButton: React.CSSProperties = {
  padding: '0.85rem 1.5rem',
  backgroundColor: '#ffffff',
  border: '1px solid #111827',
  color: '#111827',
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
};

const blackButton: React.CSSProperties = {
  padding: '0.85rem 1.75rem',
  backgroundColor: '#000000',
  color: '#ffffff',
  border: 'none',
  fontSize: '0.8rem',
  fontWeight: 700,
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
};

const notice = (color: 'red' | 'green' | 'gray'): React.CSSProperties => ({
  backgroundColor: color === 'red' ? '#fee2e2' : color === 'green' ? '#dcfce7' : '#f3f4f6',
  color: color === 'red' ? '#991b1b' : color === 'green' ? '#15803d' : '#374151',
  padding: '0.75rem 1rem',
  borderLeft: `3px solid ${color === 'red' ? '#991b1b' : color === 'green' ? '#15803d' : '#6b7280'}`,
  marginBottom: '1rem',
  fontSize: '0.85rem',
  overflowWrap: 'anywhere',
});

/**
 * R4 (REQ 06, Telas 10 e 11): pagamento por PIX (QR Code e copia e cola) e a confirmação.
 * Simulação (P4): ninguém confere o PIX. "Já paguei" credita a carteira; "Cancelar" cancela.
 */
export const PurchasePage: React.FC = () => {
  const { purchaseId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { refreshBalance, activeOrganization } = useAuth();

  const fromState = (location.state as { purchase?: Purchase } | null)?.purchase;
  const [purchase, setPurchase] = useState<Purchase | null>(fromState?.id === purchaseId ? fromState : null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newBalance, setNewBalance] = useState<number | null>(null);
  const [now, setNow] = useState(() => new Date());

  const reload = useCallback(async () => {
    try {
      setPurchase(await getPurchase(purchaseId));
      setLoadError('');
    } catch (err) {
      setLoadError(describeRequestError(err));
    }
  }, [purchaseId]);

  // Sempre relê do servidor (o state da navegação pode estar velho) e de novo ao trocar de organização
  useEffect(() => {
    reload();
  }, [reload, activeOrganization?.id]);

  // Contagem regressiva da validade
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const screen = purchase ? purchaseScreen(purchase, now) : null;

  const handleCopy = async () => {
    if (!purchase?.payment) return;
    try {
      await navigator.clipboard.writeText(purchase.payment.pixCopyPaste);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setActionError('Não foi possível copiar. Selecione o código e copie manualmente.');
    }
  };

  const resolve = async (action: 'confirm' | 'cancel') => {
    if (!purchase) return;
    const question =
      action === 'confirm'
        ? `Confirma que pagou o PIX de ${formatBRL(purchase.totalCents)}? ${purchase.credits} créditos entram na carteira agora.`
        : 'Cancelar esta compra? Nenhum crédito será adicionado.';
    if (!window.confirm(question)) return;
    setBusy(true);
    setActionError('');
    try {
      if (action === 'confirm') {
        const result = await confirmPurchase(purchase.id);
        setPurchase(result.purchase);
        setNewBalance(result.balance);
        await refreshBalance();
      } else {
        setPurchase(await cancelPurchase(purchase.id));
      }
    } catch (err) {
      setActionError(describeRequestError(err));
      // A compra mudou em outro lugar (ou venceu): mostra o estado atual
      if (isStalePurchaseError(err)) {
        await reload();
        await refreshBalance();
      }
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <div className="toolbar" style={{ borderBottom: '1px solid #111827', paddingBottom: '1rem', marginBottom: '2rem' }}>
      <div style={{ minWidth: 0 }}>
        <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem' }}>
          {screen === 'approved' ? 'Compra confirmada' : 'Pagamento por PIX'}
        </h1>
        {purchase && (
          <p style={{ color: '#6b7280', fontSize: '0.875rem' }}>
            Compra nº <span style={{ fontFamily: 'monospace' }}>{purchase.number}</span> · pacote {purchase.packageName}
          </p>
        )}
      </div>
      <button
        onClick={() => navigate(ROUTES.wallet)}
        style={{ background: 'none', border: 'none', padding: 0, color: '#111827', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'underline' }}
      >
        Ir para a carteira →
      </button>
    </div>
  );

  if (!purchase) {
    return (
      <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto' }}>
        {header}
        {loadError ? <div style={notice('red')}>{loadError}</div> : <p style={{ color: '#6b7280' }}>Carregando compra...</p>}
      </div>
    );
  }

  const summary = (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
      <tbody>
        {[
          ['Pacote', purchase.packageName],
          ['Créditos', purchase.credits.toLocaleString('pt-BR')],
          ['Preço por crédito', formatBRL(purchase.pricePerCreditCents)],
          ['Valor', formatBRL(purchase.totalCents)],
        ].map(([label, value]) => (
          <tr key={label} style={{ borderBottom: '1px solid #e5e7eb' }}>
            <td style={{ padding: '0.6rem 0', color: '#6b7280' }}>{label}</td>
            <td style={{ padding: '0.6rem 0', textAlign: 'right', fontWeight: label === 'Valor' ? 700 : 500 }}>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto' }}>
      {header}
      {actionError && <div style={notice('red')}>{actionError}</div>}

      {screen === 'awaiting-payment' && purchase.payment && (
        <div className="split split--capture">
          <div>
            <img
              src={purchase.payment.qrCodeDataUrl}
              alt="QR Code do PIX"
              width={280}
              height={280}
              style={{ display: 'block', border: '1px solid #111827', marginBottom: '1rem', maxWidth: '100%', height: 'auto' }}
            />
            <label htmlFor="pix-copy-paste" style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
              PIX copia e cola
            </label>
            <textarea
              id="pix-copy-paste"
              readOnly
              value={purchase.payment.pixCopyPaste}
              rows={4}
              onFocus={(e) => e.currentTarget.select()}
              style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.75rem', padding: '0.5rem', border: '1px solid #d1d5db', resize: 'none', wordBreak: 'break-all' }}
            />
            <button type="button" onClick={handleCopy} style={{ ...outlineButton, marginTop: '0.75rem' }}>
              {copied ? 'Copiado ✓' : 'Copiar código PIX'}
            </button>
          </div>

          <div className="aside">
            <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.12em', color: '#6b7280', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
              Válido por
            </span>
            <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '3rem', lineHeight: 1, marginBottom: '1.5rem' }} aria-live="polite">
              {formatRemaining(remainingSeconds(purchase.expiresAt, now))}
            </div>
            {summary}
            <p style={{ fontSize: '0.85rem', color: '#4b5563', marginBottom: '1rem' }}>
              Recebedor: <strong>{purchase.payment.receiverName}</strong>. Pague no aplicativo do seu banco lendo o QR Code
              ou colando o código.
            </p>
            <div style={notice('gray')}>
              Nesta versão o Veridit não confere o pagamento com o banco: a compra é confirmada por você, ao clicar em
              "Já paguei". A confirmação fica registrada como declarada pelo comprador.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
              <button type="button" disabled={!canResolve(screen, busy)} onClick={() => resolve('confirm')} style={{ ...blackButton, opacity: busy ? 0.6 : 1 }}>
                {busy ? 'Aguarde...' : 'Já paguei'}
              </button>
              <button type="button" disabled={!canResolve(screen, busy)} onClick={() => resolve('cancel')} style={{ ...outlineButton, opacity: busy ? 0.6 : 1 }}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'approved' && (
        <div style={{ maxWidth: 560 }}>
          <div style={notice('green')}>
            {purchase.credits.toLocaleString('pt-BR')} créditos adicionados à carteira
            {newBalance !== null ? `. Saldo atual: ${newBalance.toLocaleString('pt-BR')} créditos.` : '.'}
          </div>
          {summary}
          <p style={{ fontSize: '0.85rem', color: '#4b5563', marginBottom: '1.5rem' }}>
            Pagamento declarado pelo comprador. O e-mail de confirmação foi enviado para quem fez a compra.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
            <button type="button" onClick={() => navigate(ROUTES.capture)} style={blackButton}>Capturar agora →</button>
            <button type="button" onClick={() => navigate(ROUTES.wallet)} style={outlineButton}>Ver extrato</button>
          </div>
        </div>
      )}

      {(screen === 'cancelled' || screen === 'expired') && (
        <div style={{ maxWidth: 560 }}>
          <div style={notice('gray')}>
            {screen === 'cancelled'
              ? 'Compra cancelada. Nenhum crédito foi adicionado.'
              : 'O prazo deste PIX acabou e a compra expirou. Nenhum crédito foi adicionado; faça uma nova compra.'}
          </div>
          {summary}
          <button type="button" onClick={() => navigate(ROUTES.buyCredits)} style={blackButton}>Nova compra →</button>
        </div>
      )}
    </div>
  );
};
