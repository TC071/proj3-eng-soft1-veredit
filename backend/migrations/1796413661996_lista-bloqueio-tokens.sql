-- ========================================================
-- E-10 (REQ 04, C03): lista de bloqueio dos tokens de acesso
-- No logout, o identificador do JWT (jti) entra aqui até o token expirar;
-- o validador (C17) recusa tokens que estejam na lista.
-- A arquitetura prevê o Redis para isso; no piloto, uma tabela no Postgres.
--
--   jti         identificador único do token (claim "jti")
--   expires_at  quando o token expira de qualquer forma; depois disso a
--               linha não serve mais e é apagada na limpeza
-- ========================================================

-- Up Migration

CREATE TABLE identidade.revoked_tokens (
    jti VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES identidade.users (id) ON DELETE CASCADE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Limpeza das entradas de tokens que já expiraram
CREATE INDEX idx_revoked_tokens_expires_at ON identidade.revoked_tokens (expires_at);

-- Down Migration

DROP TABLE IF EXISTS identidade.revoked_tokens;
