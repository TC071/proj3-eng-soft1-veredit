import React, { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest, describeRequestError } from '../services/api';
import { ROLE_LABELS, type OrganizationRole } from '../services/permissions';
import { nextMenuState, type MenuKeyboardState } from './organizationMenuKeyboard';

/** Valor do item "Nova organização" no menu (não é um id de organização). */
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

/** Item do menu: uma organização (com o papel) ou "+ Nova organização". */
interface MenuItem {
  value: string;
  name: string;
  role: OrganizationRole | null;
}

const MENU_CLOSED: MenuKeyboardState = { open: false, activeIndex: -1 };

/**
 * E-09 (F2): seletor da organização ativa, com o papel em cada uma, e a criação de organização.
 * Trocar pede um token novo à API (D73); as telas recarregam os dados ao ver a organização mudar.
 * D108: botão de menu próprio (disclosure + listbox) no estilo do portal, no lugar do <select>;
 * a navegação por teclado vem de `nextMenuState` (função pura, testada à parte).
 */
export const OrganizationSwitcher: React.FC = () => {
  const { activeOrganization, organizations, switchOrganization, refreshSession, organizationLocked } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [enterNow, setEnterNow] = useState(true);
  const [saving, setSaving] = useState(false);

  const [menu, setMenu] = useState<MenuKeyboardState>(MENU_CLOSED);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const baseId = useId();
  const labelId = `${baseId}-rotulo`;
  const listId = `${baseId}-lista`;
  const optionId = (index: number) => `${baseId}-opcao-${index}`;

  const handleSelect = async (value: string) => {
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

  // Mesmos itens e na mesma ordem do antigo <select>
  const items: MenuItem[] = [];
  if (activeOrganization && !activeInList) {
    items.push({ value: activeOrganization.id, name: displayName(activeOrganization), role: activeOrganization.role });
  }
  for (const o of organizations) items.push({ value: o.id, name: displayName(o), role: o.role });
  if (activeOrganization) items.push({ value: NEW_ORGANIZATION, name: '+ Nova organização', role: null });

  const selectedValue = creating ? NEW_ORGANIZATION : activeOrganization?.id ?? '';
  const selectedIndex = items.findIndex((item) => item.value === selectedValue);
  const disabled = switching || saving || !activeOrganization || organizationLocked;

  const closeMenu = (returnFocus: boolean) => {
    setMenu(MENU_CLOSED);
    if (returnFocus) buttonRef.current?.focus();
  };

  const chooseItem = (index: number) => {
    closeMenu(true);
    const item = items[index];
    if (item) handleSelect(item.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    const result = nextMenuState(menu, e.key, items.length, selectedIndex);
    if (result.handled) e.preventDefault();
    if (result.action.type === 'select') chooseItem(result.action.index);
    else if (result.action.type === 'close') closeMenu(true);
    else setMenu(result.state);
  };

  const toggleMenu = () => {
    if (disabled) return;
    if (menu.open) closeMenu(true);
    else setMenu({ open: true, activeIndex: selectedIndex >= 0 ? selectedIndex : items.length > 0 ? 0 : -1 });
  };

  // Aberto: o foco vai para a lista (aria-activedescendant aponta o item destacado)
  useEffect(() => {
    if (menu.open) listRef.current?.focus();
  }, [menu.open]);

  // Mantém o item destacado visível numa lista longa
  useEffect(() => {
    if (menu.open && menu.activeIndex >= 0) {
      document.getElementById(`${baseId}-opcao-${menu.activeIndex}`)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [menu.open, menu.activeIndex, baseId]);

  // Clique fora fecha (sem puxar o foco de volta, para não roubar o clique)
  useEffect(() => {
    if (!menu.open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setMenu(MENU_CLOSED);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [menu.open]);

  // Troca ou captura começou com o menu aberto: fecha
  useEffect(() => {
    if (disabled) setMenu(MENU_CLOSED);
  }, [disabled]);

  const buttonTitle = organizationLocked ? 'Aguarde a captura terminar para trocar de organização' : 'Trocar a organização ativa';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', minWidth: 0, maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', minWidth: 0 }}>
        <span
          id={labelId}
          style={{ fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#6b7280' }}
        >
          Mudar de organização
        </span>
        <div ref={containerRef} style={{ position: 'relative', minWidth: 0, maxWidth: '100%' }}>
          <button
            ref={buttonRef}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={menu.open}
            aria-controls={menu.open ? listId : undefined}
            aria-labelledby={`${labelId} ${baseId}-valor`}
            onClick={toggleMenu}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            title={buttonTitle}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              maxWidth: '100%',
              minWidth: 0,
              padding: '0.3rem 0.6rem',
              border: '1px solid #111827',
              backgroundColor: '#ffffff',
              color: '#111827',
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              opacity: disabled ? 0.5 : 1,
              cursor: switching ? 'wait' : disabled ? 'not-allowed' : 'pointer',
            }}
          >
            <span id={`${baseId}-valor`} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
              {!activeOrganization
                ? 'Carregando...'
                : `${displayName(activeOrganization)}${activeOrganization.role ? ` · ${ROLE_LABELS[activeOrganization.role]}` : ''}`}
            </span>
            <span aria-hidden="true" style={{ fontSize: '0.6rem', flexShrink: 0 }}>{menu.open ? '▲' : '▼'}</span>
          </button>

          {menu.open && (
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-labelledby={labelId}
              aria-activedescendant={menu.activeIndex >= 0 ? optionId(menu.activeIndex) : undefined}
              onKeyDown={handleKeyDown}
              onBlur={(e) => {
                // Tab para fora (ou foco em outro lugar): fecha
                if (!containerRef.current?.contains(e.relatedTarget as Node | null)) setMenu(MENU_CLOSED);
              }}
              style={{
                position: 'absolute',
                top: 'calc(100% + 4px)',
                left: 0,
                zIndex: 50,
                minWidth: '100%',
                width: 'max-content',
                maxWidth: 'min(22rem, 90vw)',
                maxHeight: '18rem',
                overflowY: 'auto',
                margin: 0,
                padding: '0.25rem 0',
                listStyle: 'none',
                backgroundColor: '#ffffff',
                border: '1px solid #111827',
                boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                outline: 'none',
              }}
            >
              {items.map((item, index) => {
                const selected = index === selectedIndex;
                const highlighted = index === menu.activeIndex;
                const isNew = item.value === NEW_ORGANIZATION;
                return (
                  <li
                    key={item.value}
                    id={optionId(index)}
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setMenu((m) => ({ ...m, activeIndex: index }))}
                    // mousedown impede que a lista perca o foco antes do clique
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => chooseItem(index)}
                    style={{
                      padding: '0.5rem 0.9rem',
                      fontSize: '0.8rem',
                      fontWeight: selected || isNew ? 700 : 500,
                      color: selected ? '#000000' : '#374151',
                      backgroundColor: highlighted ? '#f9fafb' : '#ffffff',
                      borderLeft: selected ? '3px solid #000000' : '3px solid transparent',
                      borderTop: isNew && index > 0 ? '1px solid #e5e7eb' : 'none',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.name}
                    {item.role && <span style={{ color: '#6b7280', fontWeight: 400 }}> · {ROLE_LABELS[item.role]}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {switching && <span style={{ color: '#6b7280' }}>Trocando...</span>}
        {organizationLocked && !switching && <span style={{ color: '#6b7280' }}>Captura em andamento...</span>}
      </div>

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
