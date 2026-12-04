-- ========================================================
-- Pendências da recuperação de senha (REQ 02)
--
-- 1. E-mail único sem diferenciar maiúsculas (D49, Q-RS7): o cadastro passa a gravar o
--    e-mail em minúsculas e o login a buscar sem diferenciar maiúsculas. Este índice
--    impede "Maria@x.com" e "maria@x.com" como contas diferentes e substitui o índice
--    simples criado para a busca do pedido de redefinição (S13).
--    Se já houver e-mails repetidos com maiúsculas diferentes, a migration falha: as
--    contas precisam ser unificadas à mão antes.
--
-- 2. Corte de sessões (D48): ao redefinir a senha, os tokens de acesso emitidos até
--    esse momento deixam de valer, em todos os dispositivos.
--      not_before   tokens com iat (emissão) até este instante são recusados pelo C17
--    Uma linha por usuário; um novo corte substitui o anterior.
-- ========================================================

-- Up Migration

CREATE UNIQUE INDEX uq_users_email_lower ON identidade.users (LOWER(email));
DROP INDEX IF EXISTS identidade.idx_users_email_lower;

CREATE TABLE identidade.session_cutoffs (
    user_id VARCHAR(36) PRIMARY KEY REFERENCES identidade.users (id) ON DELETE CASCADE,
    not_before TIMESTAMP WITH TIME ZONE NOT NULL
);

-- Down Migration

DROP TABLE IF EXISTS identidade.session_cutoffs;
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON identidade.users (LOWER(email));
DROP INDEX IF EXISTS identidade.uq_users_email_lower;
