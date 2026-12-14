import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest, describeRequestError } from '../services/api';
import { ROLE_LABELS, ROLE_OPTIONS, type OrganizationRole } from '../services/permissions';
import { ROUTES } from '../routes';

/** Um membro na lista (E-02, D70). Sem CPF nem OAB. */
interface Member {
  userId: string;
  name: string;
  email: string;
  role: OrganizationRole;
  since: string;
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  marginBottom: '0.35rem',
  color: '#111827',
  textTransform: 'uppercase'
};

const primaryButton: React.CSSProperties = {
  padding: '0.75rem 1.5rem',
  backgroundColor: '#000000',
  color: '#ffffff',
  border: 'none',
  fontWeight: 700,
  fontSize: '0.8rem',
  letterSpacing: '0.08em',
  textTransform: 'uppercase'
};

const thStyle: React.CSSProperties = { padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em' };
const tdStyle: React.CSSProperties = { padding: '1rem 1.25rem' };

const formatDate = (value: string) => new Date(value).toLocaleDateString('pt-BR');

const sectionTitle: React.CSSProperties = {
  fontSize: '0.8rem',
  fontWeight: 700,
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  color: '#111827',
  margin: '0 0 1rem 0'
};

const subsectionTitle: React.CSSProperties = {
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: '#6b7280',
  margin: '0 0 0.75rem 0'
};

const errorBox: React.CSSProperties = {
  backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.75rem 1rem', borderLeft: '3px solid #991b1b',
  marginBottom: '1.5rem', fontSize: '0.85rem', overflowWrap: 'anywhere'
};

const successBox: React.CSSProperties = {
  backgroundColor: '#dcfce7', color: '#15803d', padding: '0.75rem 1rem', borderLeft: '3px solid #15803d',
  marginBottom: '1.5rem', fontSize: '0.85rem', overflowWrap: 'anywhere'
};

const formatMemberCount = (count: number) => `${count.toLocaleString('pt-BR')} ${count === 1 ? 'membro' : 'membros'}`;

/**
 * E-09 (F3, D108): tela "Organização" (antes "Membros"), da organização ativa (não na pessoal, D68).
 * Todo membro vê o cabeçalho (nome, papel, número de membros), a lista (D70) e pode sair dela (D69).
 * O administrador vê também "Configurações da organização": renomear (D107) e a gestão de membros
 * (adicionar por e-mail de conta já cadastrada, D67; mudar papel e remover). As regras (último
 * administrador, D69; e-mail sem conta; limite de adições; nome) são do backend: a tela mostra a
 * mensagem que ele devolve.
 */
export const OrganizationPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, activeOrganization, organizations, canDo, refreshSession, switchOrganization } = useAuth();
  const organizationId = activeOrganization?.id;
  const isTeamOrganization = !!activeOrganization && !activeOrganization.personal;
  const isAdmin = canDo('members:manage');
  const manageable = isTeamOrganization && isAdmin;
  // D107: renomear é outra operação (organizations:manage); hoje também só do administrador
  const canRename = isTeamOrganization && canDo('organizations:manage');

  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrganizationRole>('RECORDER');
  const [adding, setAdding] = useState(false);
  // Membro com uma alteração em andamento (papel ou remoção)
  const [busyId, setBusyId] = useState<string | null>(null);
  // Renomear a organização (D107)
  const [newName, setNewName] = useState(activeOrganization?.name ?? '');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState('');
  const [renameSuccess, setRenameSuccess] = useState('');

  /**
   * As rotas de membros não mandam os códigos da D76 (D78): 403 é "não é mais administrador" e
   * 404 é "não é mais membro". Nos dois casos, relê a sessão: a tela se ajusta ao papel novo, e
   * papel nulo volta para a organização pessoal (D72).
   */
  const handleRequestError = useCallback(
    (err: unknown, show: (message: string) => void) => {
      show(describeRequestError(err));
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) refreshSession();
    },
    [refreshSession]
  );

  // Só a resposta do pedido mais recente vale (troca de organização com a lista a caminho)
  const latestRequest = useRef(0);

  const fetchMembers = useCallback(async () => {
    if (!organizationId) return;
    const requestId = ++latestRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await apiRequest(`/identity/organizations/${organizationId}/members`);
      if (requestId !== latestRequest.current) return;
      setMembers(data.members || []);
    } catch (err) {
      if (requestId !== latestRequest.current) return;
      handleRequestError(err, setLoadError);
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [organizationId, handleRequestError]);

  // Recarrega ao trocar de organização (ou de papel)
  useEffect(() => {
    latestRequest.current++;
    setMembers([]);
    setLoading(false);
    setLoadError('');
    setError('');
    setSuccess('');
    if (isTeamOrganization) fetchMembers();
  }, [organizationId, isTeamOrganization, isAdmin, fetchMembers]);

  // O campo acompanha o nome da sessão (troca de organização ou renomeação por outro administrador)
  const currentName = activeOrganization?.name ?? '';
  useEffect(() => {
    setNewName(currentName);
  }, [organizationId, currentName]);

  useEffect(() => {
    setRenameError('');
    setRenameSuccess('');
  }, [organizationId]);

  const trimmedName = newName.trim();
  const renameUnchanged = !trimmedName || trimmedName === currentName;

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || renameUnchanged || renaming) return;
    setRenaming(true);
    setRenameError('');
    setRenameSuccess('');
    try {
      const data = await apiRequest(`/identity/organizations/${organizationId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: trimmedName }),
      });
      setRenameSuccess(`A organização agora se chama "${data.organization?.name ?? trimmedName}".`);
      // O nome da organização ativa vem da sessão: relê para a sub-barra e o seletor mostrarem o novo
      await refreshSession();
    } catch (err) {
      handleRequestError(err, setRenameError);
    } finally {
      setRenaming(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !email.trim()) return;
    setAdding(true);
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest(`/identity/organizations/${organizationId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), role }),
      });
      setSuccess(`${data.member?.name ?? 'Membro'} foi adicionado(a) como ${ROLE_LABELS[role]}.`);
      setEmail('');
      setRole('RECORDER');
      await fetchMembers();
      // Atualiza a contagem de membros na lista de organizações
      refreshSession();
    } catch (err) {
      handleRequestError(err, setError);
    } finally {
      setAdding(false);
    }
  };

  const handleChangeRole = async (member: Member, newRole: OrganizationRole) => {
    if (!organizationId || newRole === member.role) return;
    const isSelf = member.userId === user?.id;
    if (
      isSelf &&
      newRole !== 'ADMIN' &&
      !window.confirm(`Deixar de ser administrador(a)? Você passará a ${ROLE_LABELS[newRole]} e não poderá mais gerenciar os membros.`)
    ) {
      return;
    }
    setBusyId(member.userId);
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/identity/organizations/${organizationId}/members/${member.userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      setSuccess(`Papel de ${member.name} alterado para ${ROLE_LABELS[newRole]}.`);
      if (isSelf) {
        // O próprio papel mudou: a sessão relida esconde esta tela e as ações que o papel não permite
        await refreshSession();
      } else {
        await fetchMembers();
      }
    } catch (err) {
      handleRequestError(err, setError);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (member: Member) => {
    if (!organizationId || !activeOrganization) return;
    const isSelf = member.userId === user?.id;
    const question = isSelf
      ? `Sair da organização "${activeOrganization.name}"? Você perderá o acesso aos registros dela e voltará para a sua organização pessoal.`
      : `Remover ${member.name} (${member.email}) da organização? A pessoa perde o acesso aos registros dela. Os registros que ela capturou continuam na organização.`;
    if (!window.confirm(question)) return;

    setBusyId(member.userId);
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/identity/organizations/${organizationId}/members/${member.userId}`, { method: 'DELETE' });
      if (isSelf) {
        // D69/D72: quem sai continua logado; volta para a organização pessoal
        const personal = organizations.find((o) => o.personal);
        if (personal) await switchOrganization(personal.id);
        else await refreshSession();
        navigate(ROUTES.records, { replace: true });
        return;
      }
      setSuccess(`${member.name} foi removido(a) da organização.`);
      await fetchMembers();
      refreshSession();
    } catch (err) {
      handleRequestError(err, setError);
    } finally {
      setBusyId(null);
    }
  };

  // Número de membros: a lista carregada é a fonte mais nova; antes dela, o da sessão (GET /organizations)
  const summaryCount = organizations.find((o) => o.id === organizationId)?.memberCount;
  const memberCount = members.length > 0 ? members.length : summaryCount ?? null;

  if (!activeOrganization) {
    return (
      <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto', textAlign: 'center', color: '#6b7280' }}>
        Carregando organização...
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto' }}>
      <div className="toolbar" style={{ borderBottom: '1px solid #111827', paddingBottom: '1rem', marginBottom: '2rem' }}>
        <div style={{ minWidth: 0 }}>
          {activeOrganization.personal ? (
            <>
              <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem' }}>
                Organização
              </h1>
              <p style={{ color: '#6b7280', fontSize: '0.875rem' }}>Organização pessoal</p>
            </>
          ) : (
            <>
              <span style={{ ...labelStyle, color: '#6b7280' }}>Organização</span>
              <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem', overflowWrap: 'anywhere' }}>
                {activeOrganization.name}
              </h1>
              <p style={{ color: '#6b7280', fontSize: '0.875rem' }}>
                {activeOrganization.role ? (
                  <>Seu papel: <strong style={{ color: '#111827' }}>{ROLE_LABELS[activeOrganization.role]}</strong></>
                ) : (
                  'Você não é mais membro desta organização'
                )}
                {memberCount !== null && <> · {formatMemberCount(memberCount)}</>}
              </p>
            </>
          )}
        </div>
      </div>

      {activeOrganization.personal ? (
        /* D68: a organização pessoal não recebe membros */
        <div style={{ textAlign: 'center', padding: '4rem 0', color: '#4b5563' }}>
          <p style={{ fontSize: '1.1rem', marginBottom: '0.5rem', color: '#111827' }}>
            A organização pessoal é só sua.
          </p>
          <p style={{ fontSize: '0.9rem' }}>
            Ela não tem membros nem configurações. Para trabalhar em equipe, crie uma organização em "Mudar de
            organização", logo abaixo do menu, e adicione os membros nela.
          </p>
        </div>
      ) : (
        <>
          {!manageable && (
            <p style={{ fontSize: '0.85rem', color: '#4b5563', marginBottom: '1.5rem' }}>
              {activeOrganization.role ? `Seu papel aqui é ${ROLE_LABELS[activeOrganization.role]}. ` : ''}
              Só o administrador da organização muda o nome dela e adiciona, remove e muda o papel dos membros.
              Você pode sair da organização na sua linha da tabela.
            </p>
          )}

          {/* D108: configurações só para o administrador, antes da lista de membros */}
          {(canRename || manageable) && (
            <section
              aria-labelledby="organization-settings-title"
              style={{ marginBottom: '2.5rem' }}
            >
              <h2 id="organization-settings-title" style={sectionTitle}>Configurações da organização</h2>

              {/* D107: renomear (organização pessoal não chega aqui, D68) */}
              {canRename && (
                <div style={{ marginBottom: '1.75rem' }}>
                  <h3 style={subsectionTitle}>Nome da organização</h3>
                  <form
                    onSubmit={handleRename}
                    style={{ border: '1px solid #111827', padding: '1.25rem', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '1.25rem' }}
                  >
                    <div style={{ flex: '2 1 16rem', minWidth: 0 }}>
                      <label style={labelStyle} htmlFor="organization-name">Nome</label>
                      <input
                        id="organization-name"
                        type="text"
                        required
                        maxLength={255}
                        value={newName}
                        disabled={renaming}
                        onChange={(e) => {
                          setNewName(e.target.value);
                          setRenameSuccess('');
                        }}
                        style={{ width: '100%', padding: '0.5rem 0', border: 'none', borderBottom: '1px solid #111827', backgroundColor: 'transparent', color: '#000000', fontSize: '1rem', outline: 'none' }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={renaming || renameUnchanged}
                      title={renameUnchanged && !renaming ? 'Digite um nome diferente do atual' : undefined}
                      style={{ ...primaryButton, opacity: renaming || renameUnchanged ? 0.5 : 1, cursor: renaming ? 'wait' : renameUnchanged ? 'not-allowed' : 'pointer' }}
                    >
                      {renaming ? 'Salvando...' : 'Salvar nome'}
                    </button>
                  </form>
                  {renameError && <div style={{ ...errorBox, marginTop: '0.75rem', marginBottom: 0 }}>{renameError}</div>}
                  {renameSuccess && <div style={{ ...successBox, marginTop: '0.75rem', marginBottom: 0 }}>{renameSuccess}</div>}
                </div>
              )}

              {manageable && (
                <div>
                  <h3 style={subsectionTitle}>Gestão de membros</h3>
                  {/* Adicionar membro (D67): conta já cadastrada, papel padrão registrador */}
                  <form
                    onSubmit={handleAdd}
                    style={{ border: '1px solid #111827', padding: '1.25rem', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '1.25rem' }}
                  >
                    <div style={{ flex: '2 1 16rem', minWidth: 0 }}>
                      <label style={labelStyle} htmlFor="member-email">E-mail da pessoa</label>
                      <input
                        id="member-email"
                        type="email"
                        required
                        maxLength={255}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="pessoa@escritorio.com.br"
                        style={{ width: '100%', padding: '0.5rem 0', border: 'none', borderBottom: '1px solid #111827', backgroundColor: 'transparent', color: '#000000', fontSize: '1rem', outline: 'none' }}
                      />
                    </div>
                    <div style={{ flex: '1 1 10rem', minWidth: 0 }}>
                      <label style={labelStyle} htmlFor="member-role">Papel</label>
                      <select
                        id="member-role"
                        value={role}
                        onChange={(e) => setRole(e.target.value as OrganizationRole)}
                        style={{ width: '100%', padding: '0.45rem 0.4rem', border: '1px solid #111827', backgroundColor: '#ffffff', fontSize: '0.9rem' }}
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </select>
                    </div>
                    <button type="submit" disabled={adding} style={{ ...primaryButton, opacity: adding ? 0.7 : 1 }}>
                      {adding ? 'Adicionando...' : '+ Adicionar membro'}
                    </button>
                    <p style={{ flexBasis: '100%', fontSize: '0.75rem', color: '#6b7280', margin: 0 }}>
                      A pessoa precisa ter conta no Veridit. Administrador gerencia membros e créditos; Registrador captura e
                      edita os próprios registros; Consulta só vê e baixa o que for compartilhado com ela.
                    </p>
                  </form>
                  <p style={{ fontSize: '0.8rem', color: '#4b5563', margin: '0.75rem 0 0 0' }}>
                    Para mudar o papel ou remover alguém, use a coluna "Papel" e a ação na lista de membros abaixo.
                  </p>
                </div>
              )}
            </section>
          )}

          <h2 style={sectionTitle}>Membros</h2>

          {error && (
            <div style={errorBox}>{error}</div>
          )}
          {success && (
            <div style={successBox}>{success}</div>
          )}

          {loadError ? (
            <div style={{ textAlign: 'center', padding: '4rem 0', color: '#991b1b' }}>
              <p style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>Não foi possível carregar os membros: {loadError}</p>
              <button
                onClick={fetchMembers}
                style={{ padding: '0.75rem 1.5rem', backgroundColor: '#ffffff', border: '1px solid #111827', color: '#111827', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}
              >
                Tentar novamente
              </button>
            </div>
          ) : loading && members.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem 0', color: '#6b7280' }}>Carregando membros...</div>
          ) : (
            <div className="table-scroll" style={{ border: '1px solid #111827' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f9fafb', borderBottom: '1px solid #111827', textAlign: 'left' }}>
                    <th style={thStyle}>NOME</th>
                    <th style={thStyle}>E-MAIL</th>
                    <th style={thStyle}>PAPEL</th>
                    <th style={{ ...thStyle, whiteSpace: 'nowrap' }}>DESDE</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>AÇÃO</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => {
                    const isSelf = member.userId === user?.id;
                    const busy = busyId === member.userId;
                    return (
                      <tr key={member.userId} style={{ borderBottom: '1px solid #e5e7eb', opacity: busy ? 0.6 : 1 }}>
                        <td style={{ ...tdStyle, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
                          {member.name}
                          {isSelf && <span style={{ fontWeight: 400, color: '#6b7280' }}> (você)</span>}
                        </td>
                        <td style={{ ...tdStyle, color: '#4b5563', overflowWrap: 'anywhere' }}>{member.email}</td>
                        <td style={tdStyle}>
                          {!manageable ? (
                            <span style={{ color: '#111827' }}>{ROLE_LABELS[member.role]}</span>
                          ) : (
                            <select
                              value={member.role}
                              disabled={busy}
                              aria-label={`Papel de ${member.name}`}
                              onChange={(e) => handleChangeRole(member, e.target.value as OrganizationRole)}
                              style={{ padding: '0.3rem 0.4rem', border: '1px solid #111827', backgroundColor: '#ffffff', fontSize: '0.8rem' }}
                            >
                              {ROLE_OPTIONS.map((r) => (
                                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td style={{ ...tdStyle, color: '#4b5563', whiteSpace: 'nowrap' }}>{formatDate(member.since)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {(manageable || isSelf) && (
                            <button
                              onClick={() => handleRemove(member)}
                              disabled={busy}
                              style={{ background: 'none', border: 'none', padding: 0, color: '#991b1b', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'underline' }}
                            >
                              {isSelf ? 'Sair da organização' : 'Remover'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};
