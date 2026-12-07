import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest, describeRequestError } from '../services/api';
import { ROLE_LABELS } from '../services/permissions';

/** Valor da opção "Nova organização" no seletor (não é um id de organização). */
const NEW_ORGANIZATION = '__nova__';

/** Nome exibido: a organização pessoal leva o nome do usuário (D63); aqui aparece como "Pessoal". */
const displayName = (organization: { name: string; personal: boolean }) =>
  organization.personal ? 'Pessoal' : organization.name;

const smallButton: React.CSSProperties = {
  padding: '0.35rem 0.75rem',
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  border: '1px solid #111827',
  cursor: 'pointer',
};

/**
 * E-09 (F2): seletor da organização ativa, com o papel em cada uma, e a criação de organização.
 * Trocar pede um token novo à API (D73); as telas recarregam os dados ao ver a organização mudar.
 */
export const OrganizationSwitcher: React.FC = () => {
  const { activeOrganization, organizations, switchOrganization, refreshSession, organizationLocked } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [enterNow, setEnterNow] = useState(true);
  const [saving, setSaving] = useState(false);

  const handleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    setError('');
    if (value === NEW_ORGANIZATION) {
      setCreating(true);
      return;
    }
    // Escolheu uma organização com o formulário de criação aberto: fecha o formulário
    if (creating) cancelCreate();
    if (!activeOrganization || value === activeOrganization.id) return;
    setSwitching(true);
    try {
      await switchOrganization(value);
    } catch (err) {
      setError(describeRequestError(err));
      // 404: a pessoa não é mais membro dela (D66). Relê a sessão para a lista sair do seletor
      if (err instanceof ApiError && err.status === 404) refreshSession();
    } finally {
      setSwitching(false);
    }
  };

  const cancelCreate = () => {
    setCreating(false);
    setNewName('');
    setEnterNow(true);
    setError('');
  };

  // E-02: quem cria vira o administrador; depois, entra nela (se marcado) ou só atualiza a lista
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    setError('');
    try {
      const data = await apiRequest('/identity/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim() }),
      });
      if (enterNow) {
        await switchOrganization(data.organization.id);
      } else {
        await refreshSession();
      }
      cancelCreate();
    } catch (err) {
      setError(describeRequestError(err));
    } finally {
      setSaving(false);
    }
  };

  // A organização ativa pode não estar na lista (a pessoa acabou de sair dela, D72)
  const activeInList = activeOrganization && organizations.some((o) => o.id === activeOrganization.id);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', minWidth: 0, maxWidth: '100%' }}>
      <label style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', minWidth: 0 }}>
        <span style={{ fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#6b7280' }}>
          Organização
        </span>
        <select
          value={creating ? NEW_ORGANIZATION : activeOrganization?.id ?? ''}
          onChange={handleChange}
          disabled={switching || saving || !activeOrganization || organizationLocked}
          title={organizationLocked ? 'Aguarde a captura terminar para trocar de organização' : 'Trocar a organização ativa'}
          style={{
            maxWidth: '100%',
            minWidth: 0,
            padding: '0.25rem 0.4rem',
            border: '1px solid #111827',
            backgroundColor: '#ffffff',
            color: '#111827',
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: switching ? 'wait' : 'pointer',
          }}
        >
          {!activeOrganization && <option value="">Carregando...</option>}
          {activeOrganization && !activeInList && (
            <option value={activeOrganization.id}>
              {displayName(activeOrganization)}
              {activeOrganization.role ? ` · ${ROLE_LABELS[activeOrganization.role]}` : ''}
            </option>
          )}
          {organizations.map((o) => (
            <option key={o.id} value={o.id}>
              {displayName(o)} · {ROLE_LABELS[o.role]}
            </option>
          ))}
          {activeOrganization && <option value={NEW_ORGANIZATION}>+ Nova organização...</option>}
        </select>
        {switching && <span style={{ color: '#6b7280' }}>Trocando...</span>}
        {organizationLocked && !switching && <span style={{ color: '#6b7280' }}>Captura em andamento...</span>}
      </label>

      {creating && (
        <form
          onSubmit={handleCreate}
          style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', minWidth: 0 }}
        >
          <input
            type="text"
            autoFocus
            required
            maxLength={255}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nome da organização (ex.: escritório)"
            style={{
              flex: '1 1 12rem',
              minWidth: 0,
              padding: '0.3rem 0',
              border: 'none',
              borderBottom: '1px solid #111827',
              backgroundColor: 'transparent',
              color: '#000000',
              fontSize: '0.8rem',
              outline: 'none',
            }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={enterNow} onChange={(e) => setEnterNow(e.target.checked)} />
            Entrar nela agora
          </label>
          <button
            type="submit"
            disabled={saving || (enterNow && organizationLocked)}
            title={enterNow && organizationLocked ? 'Aguarde a captura terminar para entrar na nova organização' : undefined}
            style={{ ...smallButton, backgroundColor: '#111827', color: '#ffffff', opacity: saving || (enterNow && organizationLocked) ? 0.7 : 1 }}
          >
            {saving ? 'Criando...' : 'Criar'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={cancelCreate}
            style={{ ...smallButton, backgroundColor: '#ffffff', color: '#111827' }}
          >
            Cancelar
          </button>
        </form>
      )}

      {error && (
        <div style={{ color: '#991b1b', fontSize: '0.75rem', overflowWrap: 'anywhere' }}>{error}</div>
      )}
    </div>
  );
};
