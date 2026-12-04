-- ========================================================
-- RS-01.2: tokens de redefinição de senha (C04, REQ 02)
--
--   token_hash    SHA-256 (hexadecimal) do token enviado por e-mail. O token
--                 em si nunca é guardado: quem lê o banco não consegue
--                 redefinir senhas (regra S3 do plano)
--   expires_at    fim da validade do link (30 min por padrão, S4)
--   used_at       quando o link foi usado, ou quando foi invalidado por um
--                 pedido mais novo ou pela troca da senha (S5, S6).
--                 NULL = ainda válido, se não tiver expirado
--   requested_ip  IP de quem pediu o link, para auditoria
-- Ao excluir o usuário, os tokens dele vão junto.
-- ========================================================

-- Up Migration

CREATE TABLE identidade.password_reset_tokens (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES identidade.users (id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    requested_ip VARCHAR(45),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Contagem dos pedidos recentes de um usuário (limite por e-mail, S7)
CREATE INDEX idx_password_reset_tokens_user_created
    ON identidade.password_reset_tokens (user_id, created_at);

-- S6 garantido pelo próprio banco: no máximo um link não usado por usuário
CREATE UNIQUE INDEX uq_password_reset_tokens_one_unused_per_user
    ON identidade.password_reset_tokens (user_id)
    WHERE used_at IS NULL;

-- S13: a busca do pedido compara LOWER(email); sem este índice, ela percorreria a tabela inteira
CREATE INDEX IF NOT EXISTS idx_users_email_lower
    ON identidade.users (LOWER(email));

-- Down Migration

DROP INDEX IF EXISTS identidade.idx_users_email_lower;
DROP TABLE IF EXISTS identidade.password_reset_tokens;
