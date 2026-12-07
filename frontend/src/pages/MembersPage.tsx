import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest, describeRequestError } from '../services/api';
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

/**
 * E-09 (F3): membros da organização ativa. Só para o administrador de uma organização que não é
 * a pessoal (D68). Adicionar por e-mail de uma conta já cadastrada (D67), mudar o papel e remover.
 * As regras (último administrador, D69; e-mail sem conta; limite de adições) são do backend:
 * a tela mostra a mensagem que ele devolve.
 */
export const MembersPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, activeOrganization, organizations, canDo, refreshSession, switchOrganization } = useAuth();
  const organizationId = activeOrganization?.id;
  const manageable = !!activeOrganization && !activeOrganization.personal && canDo('members:manage');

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

  const fetchMembers = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    try {
      const data = await apiRequest(`/identity/organizations/${organizationId}/members`);
      setMembers(data.members || []);
      setLoadError('');
    } catch (err) {
      setLoadError(describeRequestError(err));
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  // Recarrega ao trocar de organização
  useEffect(() => {
    setMembers([]);
    setError('');
    setSuccess('');
    if (manageable) fetchMembers();
  }, [organizationId, manageable, fetchMembers]);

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
      setError(describeRequestError(err));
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
      setError(describeRequestError(err));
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
      setError(describeRequestError(err));
    } finally {
      setBusyId(null);
    }
  };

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
          <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem' }}>
            Membros
          </h1>
          <p style={{ color: '#6b7280', fontSize: '0.875rem', overflowWrap: 'anywhere' }}>
            {activeOrganization.personal
              ? 'Organização pessoal'
              : `Quem faz parte de "${activeOrganization.name}" e o papel de cada um.`}
          </p>
        </div>
      </div>

      {activeOrganization.personal ? (
        /* D68: a organização pessoal não recebe membros */
        <div style={{ textAlign: 'center', padding: '4rem 0', color: '#4b5563' }}>
          <p style={{ fontSize: '1.1rem', marginBottom: '0.5rem', color: '#111827' }}>
            A organização pessoal é só sua.
          </p>
          <p style={{ fontSize: '0.9rem' }}>
            Para trabalhar em equipe, crie uma organização no seletor "Organização", logo abaixo do menu, e adicione os membros nela.
          </p>
        </div>
      ) : !manageable ? (
        <div style={{ textAlign: 'center', padding: '4rem 0', color: '#4b5563' }}>
          <p style={{ fontSize: '1.1rem', marginBottom: '1.5rem', color: '#111827' }}>
            Só o administrador da organização gerencia os membros.
          </p>
          <button onClick={() => navigate(ROUTES.records)} style={primaryButton}>
            Ver livro de registros →
          </button>
        </div>
      ) : (
        <>
          {/* Adicionar membro (D67): conta já cadastrada, papel padrão registrador */}
          <form
            onSubmit={handleAdd}
            style={{ border: '1px solid #111827', padding: '1.25rem', marginBottom: '2rem', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '1.25rem' }}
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

          {error && (
            <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.75rem 1rem', borderLeft: '3px solid #991b1b', marginBottom: '1.5rem', fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
              {error}
            </div>
          )}
          {success && (
            <div style={{ backgroundColor: '#dcfce7', color: '#15803d', padding: '0.75rem 1rem', borderLeft: '3px solid #15803d', marginBottom: '1.5rem', fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
              {success}
            </div>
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
                        </td>
                        <td style={{ ...tdStyle, color: '#4b5563', whiteSpace: 'nowrap' }}>{formatDate(member.since)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            onClick={() => handleRemove(member)}
                            disabled={busy}
                            style={{ background: 'none', border: 'none', padding: 0, color: '#991b1b', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'underline' }}
                          >
                            {isSelf ? 'Sair da organização' : 'Remover'}
                          </button>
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
