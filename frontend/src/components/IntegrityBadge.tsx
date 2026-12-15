import React from 'react';
import { INTEGRITY_TEXTS, IntegrityLevel } from '../services/captureOptions';

/**
 * D116: selo do nível de integridade (livro de registros e detalhes). Só exibe (S).
 * Alta em verde-escuro, baixa em âmbar: a diferença tem de ser visível de relance.
 */
export const IntegrityBadge: React.FC<{ level: IntegrityLevel; withExplanation?: boolean }> = ({ level, withExplanation }) => {
  const high = level === 'HIGH';
  const text = INTEGRITY_TEXTS[level];
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '0.25rem' }}>
      <span
        title={text.description}
        style={{
          display: 'inline-block',
          alignSelf: 'flex-start',
          padding: '0.1rem 0.45rem',
          border: `1px solid ${high ? '#166534' : '#b45309'}`,
          color: high ? '#166534' : '#92400e',
          backgroundColor: high ? '#f0fdf4' : '#fffbeb',
          fontSize: '0.65rem',
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          whiteSpace: 'nowrap',
        }}
      >
        {text.badge}
      </span>
      {withExplanation && <span style={{ fontSize: '0.75rem', color: '#4b5563', fontWeight: 400 }}>{text.description}</span>}
    </span>
  );
};
