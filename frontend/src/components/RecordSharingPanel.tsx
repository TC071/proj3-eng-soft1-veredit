import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, describeRequestError } from '../services/api';
import { ROLE_LABELS, type OrganizationRole } from '../services/permissions';

interface ShareItem {
  id: string;
  recordId: string;
  sharedWithUserId: string | null;
  sharedWithUser: { id: string; name: string | null } | null;
  sharedBy: string;
  createdAt: string;
}

interface OrgMember {
  userId: string;
  name: string;
  email: string;
  role: OrganizationRole;
}

const WHOLE_ORG = '__organization__';

const formatUtc = (value: string) =>
  `${new Date(value).toLocaleDateString('pt-BR', { timeZone: 'UTC' })} ${new Date(value).toLocaleTimeString('pt-BR', { timeZone: 'UTC' })}`;

/**
 * E-09 (E-08, N2, ADR 11): painel de compartilhamento explícito na tela de detalhes.
 * Exibido apenas para o responsável pelo registro (OWNER) em organizações de equipe.
 */
export const RecordSharingPanel: React.FC<{ recordId: string }> = ({ recordId }) => {
  const { user, activeOrganization } = useAuth();
  const organizationId = activeOrganization?.id;

  const [shares, setShares] = useState<ShareItem[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<string>(WHOLE_ORG);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    setError('');
    try {
      const [sharesRes, membersRes] = await Promise.all([
        apiRequest(`/records/${recordId}/shares`),
        apiRequest(`/identity/organizations/${organizationId}/members`),
      ]);
      setShares(sharesRes.shares || []);
      const others = ((membersRes.members || []) as OrgMember[]).filter((m) => m.userId !== user?.id);
      setMembers(others);
    } catch (err) {
      setError(describeRequestError(err));
    } finally {
      setLoading(false);
    }
  }, [recordId, organizationId, user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      const sharedWithUserId = selectedTarget === WHOLE_ORG ? null : selectedTarget;
      await apiRequest(`/records/${recordId}/shares`, {
        method: 'POST',
        body: JSON.stringify({ sharedWithUserId }),
      });
      setSuccess(
        sharedWithUserId === null
          ? 'Evidência compartilhada com toda a organização.'
          : 'Evidência compartilhada com o membro selecionado.'
      );
      await loadData();
    } catch (err) {
      setError(describeRequestError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    setRevokingId(shareId);
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/records/${recordId}/shares/${shareId}`, { method: 'DELETE' });
      setSuccess('Compartilhamento revogado.');
      await loadData();
    } catch (err) {
      setError(describeRequestError(err));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div style={{ borderTop: '2px solid #111827', paddingTop: '1.5rem', marginTop: '2rem' }}>
      <h3 style={{ fontSize: '1.25rem', fontWeight: 400, marginBottom: '0.35rem', color: '#000000' }}>
        Compartilhamento na organização
      </h3>
      <p style={{ fontSize: '0.8rem', color: '#6b7280', marginBottom: '1rem' }}>
        Compartilhe esta evidência com membros específicos ou com toda a organização. Quem recebe pode visualizar e
        baixar, sem alterar o arquivo nem o hash SHA-256.
      </p>

      {error && (
        <div
          style={{
            backgroundColor: '#fee2e2',
            color: '#991b1b',
            padding: '0.65rem 0.9rem',
            borderLeft: '3px solid #991b1b',
            marginBottom: '1rem',
            fontSize: '0.8rem',
          }}
        >
          {error}
        </div>
      )}
      {success && (
        <div
          style={{
            backgroundColor: '#dcfce7',
            color: '#15803d',
            padding: '0.65rem 0.9rem',
            borderLeft: '3px solid #15803d',
            marginBottom: '1rem',
            fontSize: '0.8rem',
          }}
        >
          {success}
        </div>
      )}

      <form
        onSubmit={handleShare}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.75rem',
          alignItems: 'center',
          marginBottom: '1.25rem',
        }}
      >
        <select
          aria-label="Destinatário do compartilhamento"
          value={selectedTarget}
          onChange={(e) => setSelectedTarget(e.target.value)}
          disabled={submitting}
          style={{
            flex: '1 1 16rem',
            padding: '0.55rem 0.6rem',
            border: '1px solid #111827',
            backgroundColor: '#ffffff',
            fontSize: '0.85rem',
          }}
        >
          <option value={WHOLE_ORG}>Toda a organização ({activeOrganization?.name})</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name} ({m.email}) — {ROLE_LABELS[m.role]}
            </option>
          ))}
        </select>

        <button
          type="submit"
          disabled={submitting}
          style={{
            padding: '0.6rem 1.2rem',
            backgroundColor: '#111827',
            border: '1px solid #111827',
            color: '#ffffff',
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            cursor: submitting ? 'not-allowed' : 'pointer',
            opacity: submitting ? 0.7 : 1,
          }}
        >
          {submitting ? 'Compartilhando...' : 'Compartilhar'}
        </button>
      </form>

      {loading && shares.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: '#6b7280' }}>Carregando compartilhamentos...</p>
      ) : shares.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: '#6b7280' }}>
          Nenhum compartilhamento ativo. Apenas você vê este registro nesta organização.
        </p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #111827' }}>
              <th style={{ padding: '0.5rem 0', fontWeight: 700, textTransform: 'uppercase' }}>COMPARTILHADO COM</th>
              <th style={{ padding: '0.5rem 0', fontWeight: 700, textTransform: 'uppercase' }}>DESDE (UTC)</th>
              <th style={{ padding: '0.5rem 0', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>AÇÃO</th>
            </tr>
          </thead>
          <tbody>
            {shares.map((share) => (
              <tr key={share.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '0.65rem 0', fontWeight: 600, color: '#111827' }}>
                  {share.sharedWithUserId === null
                    ? 'Toda a organização'
                    : share.sharedWithUser?.name || 'Usuário removido'}
                </td>
                <td style={{ padding: '0.65rem 0', color: '#4b5563', whiteSpace: 'nowrap' }}>
                  {formatUtc(share.createdAt)}
                </td>
                <td style={{ padding: '0.65rem 0', textAlign: 'right' }}>
                  <button
                    type="button"
                    disabled={revokingId === share.id}
                    onClick={() => handleRevoke(share.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: '#991b1b',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      textDecoration: 'underline',
                      cursor: revokingId === share.id ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {revokingId === share.id ? 'Revogando...' : 'Revogar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};
