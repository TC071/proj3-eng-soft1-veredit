import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { describeRequestError } from '../services/api';
import { ROUTES } from '../routes';
import {
  BRAZILIAN_STATES,
  billingFieldErrors,
  createPurchase,
  formatBRL,
  initialBilling,
  listPackages,
  maskCep,
  maskCpf,
  maskPhone,
  validateBilling,
  type BillingForm,
  type CreditPackage,
} from '../services/purchases';

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  marginBottom: '0.35rem',
  color: '#111827',
  textTransform: 'uppercase',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.5rem 0',
  border: 'none',
  borderBottom: '1px solid #111827',
  backgroundColor: 'transparent',
  color: '#000000',
  fontSize: '1rem',
  outline: 'none',
};

const errorBox: React.CSSProperties = {
  backgroundColor: '#fee2e2',
  color: '#991b1b',
  padding: '0.75rem 1rem',
  borderLeft: '3px solid #991b1b',
  marginBottom: '1rem',
  fontSize: '0.85rem',
  overflowWrap: 'anywhere',
};

/** Campos do Apêndice A, na ordem do formulário. */
const FIELDS: { key: keyof BillingForm; label: string; mask?: (v: string) => string; type?: string; autoComplete?: string; optional?: boolean; wide?: boolean }[] = [
  { key: 'fullName', label: 'Nome completo', autoComplete: 'name', wide: true },
  { key: 'email', label: 'E-mail', type: 'email', autoComplete: 'email' },
  { key: 'phone', label: 'Telefone', mask: maskPhone, type: 'tel', autoComplete: 'tel' },
  { key: 'cpf', label: 'CPF', mask: maskCpf },
  { key: 'cep', label: 'CEP', mask: maskCep, autoComplete: 'postal-code' },
  { key: 'street', label: 'Endereço', autoComplete: 'address-line1', wide: true },
  { key: 'number', label: 'Número' },
  { key: 'complement', label: 'Complemento', optional: true, autoComplete: 'address-line2' },
  { key: 'district', label: 'Bairro' },
  { key: 'city', label: 'Cidade', autoComplete: 'address-level2' },
];

/**
 * R4 (REQ 05, Tela 9): escolher o pacote e informar o faturamento. Só o administrador da organização
 * ativa compra (P2); os créditos vão para a carteira da organização. Ao enviar, abre a tela do PIX.
 */
export const BuyCreditsPage: React.FC = () => {
  const { user, activeOrganization, canDo } = useAuth();
  const navigate = useNavigate();
  const canPurchase = canDo('credits:purchase');
  const organizationId = activeOrganization?.id;

  const [packages, setPackages] = useState<CreditPackage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [billing, setBilling] = useState<BillingForm>(() => initialBilling(user));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof BillingForm, string>>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const latestRequest = useRef(0);

  useEffect(() => {
    const requestId = ++latestRequest.current;
    setPackages([]);
    setSelectedId(null);
    setLoadError('');
    if (!organizationId || !canPurchase) return;
    setLoading(true);
    listPackages()
      .then((list) => {
        if (requestId === latestRequest.current) setPackages(list);
      })
      .catch((err) => {
        if (requestId === latestRequest.current) setLoadError(describeRequestError(err));
      })
      .finally(() => {
        if (requestId === latestRequest.current) setLoading(false);
      });
  }, [organizationId, canPurchase]);

  const selected = packages.find((p) => p.id === selectedId) ?? null;

  const update = (key: keyof BillingForm, mask?: (v: string) => string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = mask ? mask(e.target.value) : e.target.value;
    setBilling((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!selected) {
      setSubmitError('Escolha um pacote.');
      return;
    }
    const errors = validateBilling(billing);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError('Confira os campos destacados.');
      return;
    }
    setSubmitting(true);
    try {
      const purchase = await createPurchase(selected.id, billing);
      navigate(ROUTES.purchase(purchase.id), { state: { purchase } });
    } catch (err) {
      setFieldErrors(billingFieldErrors(err));
      setSubmitError(describeRequestError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeOrganization) {
    return <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto', textAlign: 'center', color: '#6b7280' }}>Carregando organização...</div>;
  }

  const organizationLabel = activeOrganization.personal ? 'sua organização pessoal' : `"${activeOrganization.name}"`;

  return (
    <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto' }}>
      <div className="toolbar" style={{ borderBottom: '1px solid #111827', paddingBottom: '1rem', marginBottom: '2rem' }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem' }}>Comprar créditos</h1>
          <p style={{ color: '#6b7280', fontSize: '0.875rem', overflowWrap: 'anywhere' }}>
            Os créditos entram na carteira de {organizationLabel} e servem a todos os membros.
          </p>
        </div>
        <button
          onClick={() => navigate(ROUTES.wallet)}
          style={{ background: 'none', border: 'none', padding: 0, color: '#111827', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'underline' }}
        >
          ← Voltar à carteira
        </button>
      </div>

      {!canPurchase ? (
        <p style={{ color: '#4b5563' }}>Só o administrador da organização compra créditos. Fale com ele para receber créditos.</p>
      ) : (
        <>
          {/* Passo 1: pacote (Apêndice A: nome, créditos, valor por crédito e benefícios) */}
          <span style={{ ...labelStyle, color: '#6b7280', fontSize: '0.75rem', letterSpacing: '0.12em', marginBottom: '1rem' }}>1. Escolha o pacote</span>
          {loadError && <div style={errorBox}>Não foi possível carregar os pacotes: {loadError}</div>}
          {loading && <p style={{ color: '#6b7280' }}>Carregando pacotes...</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.5rem', marginBottom: '3rem' }} role="radiogroup" aria-label="Pacotes de créditos">
            {packages.map((p) => {
              const active = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedId(p.id)}
                  style={{
                    textAlign: 'left',
                    padding: '1.5rem',
                    border: active ? '2px solid #000000' : '1px solid #d1d5db',
                    backgroundColor: active ? '#f9fafb' : '#ffffff',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#6b7280' }}>{p.name}</span>
                  <span style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '2.5rem', lineHeight: 1, color: '#000000' }}>
                    {p.credits.toLocaleString('pt-BR')} <span style={{ fontSize: '1rem', color: '#4b5563' }}>créditos</span>
                  </span>
                  <span style={{ fontSize: '0.85rem', color: '#4b5563' }}>{formatBRL(p.pricePerCreditCents)} por crédito</span>
                  <span style={{ fontSize: '1.25rem', fontWeight: 700, color: '#000000' }}>{formatBRL(p.totalCents)}</span>
                  <span style={{ fontSize: '0.8rem', color: '#4b5563' }}>{p.benefits}</span>
                </button>
              );
            })}
          </div>

          {/* Passo 2: faturamento (Apêndice A) */}
          <form onSubmit={handleSubmit} noValidate>
            <span style={{ ...labelStyle, color: '#6b7280', fontSize: '0.75rem', letterSpacing: '0.12em', marginBottom: '1rem' }}>2. Dados de faturamento</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.5rem 2rem', marginBottom: '2rem' }}>
              {FIELDS.map((f) => (
                <div key={f.key} style={f.wide ? { gridColumn: '1 / -1' } : undefined}>
                  <label style={labelStyle} htmlFor={`billing-${f.key}`}>
                    {f.label}
                    {f.optional ? ' (opcional)' : ''}
                  </label>
                  <input
                    id={`billing-${f.key}`}
                    type={f.type ?? 'text'}
                    inputMode={f.mask ? 'numeric' : undefined}
                    autoComplete={f.autoComplete}
                    value={billing[f.key]}
                    onChange={update(f.key, f.mask)}
                    aria-invalid={Boolean(fieldErrors[f.key])}
                    style={{ ...inputStyle, borderBottomColor: fieldErrors[f.key] ? '#991b1b' : '#111827' }}
                  />
                  {fieldErrors[f.key] && <span style={{ display: 'block', color: '#991b1b', fontSize: '0.75rem', marginTop: '0.25rem' }}>{fieldErrors[f.key]}</span>}
                </div>
              ))}
              <div>
                <label style={labelStyle} htmlFor="billing-state">Estado</label>
                <select
                  id="billing-state"
                  value={billing.state}
                  onChange={update('state')}
                  aria-invalid={Boolean(fieldErrors.state)}
                  style={{ ...inputStyle, borderBottomColor: fieldErrors.state ? '#991b1b' : '#111827' }}
                >
                  <option value="">Escolha</option>
                  {BRAZILIAN_STATES.map((uf) => (
                    <option key={uf} value={uf}>{uf}</option>
                  ))}
                </select>
                {fieldErrors.state && <span style={{ display: 'block', color: '#991b1b', fontSize: '0.75rem', marginTop: '0.25rem' }}>{fieldErrors.state}</span>}
              </div>
            </div>

            {submitError && <div style={errorBox}>{submitError}</div>}

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '1.5rem', borderTop: '2px solid #111827', paddingTop: '1.5rem' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                {selected ? (
                  <span style={{ fontSize: '0.95rem' }}>
                    Pacote <strong>{selected.name}</strong>: {selected.credits.toLocaleString('pt-BR')} créditos por{' '}
                    <strong>{formatBRL(selected.totalCents)}</strong>, pagos por PIX.
                  </span>
                ) : (
                  <span style={{ color: '#6b7280', fontSize: '0.9rem' }}>Escolha um pacote acima.</span>
                )}
              </div>
              <button
                type="submit"
                disabled={submitting || !selected}
                style={{ padding: '1rem 2rem', backgroundColor: '#000000', color: '#ffffff', border: 'none', fontWeight: 700, fontSize: '0.8rem', letterSpacing: '0.1em', textTransform: 'uppercase', opacity: submitting || !selected ? 0.6 : 1 }}
              >
                {submitting ? 'Gerando PIX...' : 'Gerar PIX →'}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
};
