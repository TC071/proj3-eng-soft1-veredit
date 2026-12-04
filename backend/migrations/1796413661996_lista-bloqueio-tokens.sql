-- ========================================================
-- E-10 (REQ 04, C03): lista de bloqueio dos tokens de acesso
-- No logout, o identificador do JWT (jti) entra aqui até o token expirar;
-- o validador (C17) recusa tokens que estejam na lista.
-- A arquitetura prevê o Redis para isso; no piloto, uma tabela no Postgres.
--
--   jti         identificador único do token (claim "jti")
--   expires_at  quando o token expira de qualquer forma; depois disso a
--               linha não serve mais e é apagada na limpeza
--   user_id     dono do token, só para consulta (ex.: revogar todas as
--               sessões de um usuário no futuro). Sem chave estrangeira de
--               propósito: a linha é efêmera, e com ON DELETE CASCADE apagar o
--               usuário apagaria as revogações e reativaria os tokens dele
-- ========================================================

-- Up Migration

CREATE TABLE identidade.revoked_tokens (
    jti TEXT PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Limpeza das entradas de tokens que já expiraram
CREATE INDEX idx_revoked_tokens_expires_at ON identidade.revoked_tokens (expires_at);
CREATE INDEX idx_revoked_tokens_user_id ON identidade.revoked_tokens (user_id);

-- Down Migration

DROP TABLE IF EXISTS identidade.revoked_tokens;
