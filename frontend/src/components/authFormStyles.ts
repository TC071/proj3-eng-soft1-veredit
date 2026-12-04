import type React from 'react';

/**
 * Estilos das telas de recuperação de senha (REQ 02), copiados do visual do login e do cadastro
 * para que as quatro telas públicas tenham a mesma cara. Ficam num lugar só para as duas
 * telas novas não repetirem os mesmos objetos.
 */

export const eyebrowStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '0.12em',
  color: '#111827',
  marginBottom: '1.5rem',
  textTransform: 'uppercase',
};

export const headlineStyle: React.CSSProperties = {
  fontSize: '3.25rem',
  lineHeight: 1.15,
  fontWeight: 400,
  color: '#000000',
  marginBottom: '1.5rem',
};

export const introStyle: React.CSSProperties = {
  fontSize: '0.95rem',
  color: '#4b5563',
  lineHeight: 1.6,
  maxWidth: '380px',
};

export const formTitleStyle: React.CSSProperties = {
  fontSize: '2rem',
  fontWeight: 400,
  marginBottom: '2rem',
  color: '#000',
};

export const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  marginBottom: '0.5rem',
  color: '#111827',
  textTransform: 'uppercase',
};

export const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.6rem 0',
  border: 'none',
  borderBottom: '1px solid #111827',
  backgroundColor: 'transparent',
  color: '#000000',
  fontSize: '1rem',
  outline: 'none',
};

export const primaryButtonStyle = (loading: boolean): React.CSSProperties => ({
  marginTop: '1rem',
  padding: '1rem',
  backgroundColor: '#000000',
  color: '#ffffff',
  border: 'none',
  fontWeight: 700,
  fontSize: '0.85rem',
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  transition: 'opacity 0.2s',
  opacity: loading ? 0.7 : 1,
  cursor: loading ? 'wait' : 'pointer',
});

/** Botão secundário (contorno), usado em "Voltar ao login" e "Pedir um novo link". */
export const secondaryButtonStyle: React.CSSProperties = {
  display: 'block',
  padding: '1rem',
  backgroundColor: '#ffffff',
  color: '#000000',
  border: '1px solid #111827',
  fontWeight: 700,
  fontSize: '0.85rem',
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  textAlign: 'center',
  textDecoration: 'none',
};

/** Link de texto discreto, como o "Esqueci minha senha" do login. */
export const textLinkStyle: React.CSSProperties = {
  fontSize: '0.8rem',
  color: '#111827',
  textDecoration: 'underline',
};

const alertBase: React.CSSProperties = {
  padding: '0.75rem 1rem',
  marginBottom: '1.5rem',
  fontSize: '0.85rem',
  lineHeight: 1.5,
};

export const errorAlertStyle: React.CSSProperties = {
  ...alertBase,
  backgroundColor: '#fee2e2',
  color: '#991b1b',
  borderLeft: '3px solid #991b1b',
};

export const successAlertStyle: React.CSSProperties = {
  ...alertBase,
  backgroundColor: '#dcfce7',
  color: '#15803d',
  borderLeft: '3px solid #15803d',
};
