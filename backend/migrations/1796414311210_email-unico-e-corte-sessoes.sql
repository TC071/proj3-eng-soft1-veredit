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
-- 2. Versão das sessões (D57): users.session_version sobe a cada redefinição de senha,
--    no mesmo UPDATE que grava o novo hash. O JWT leva a versão lida no login, e o C17
--    recusa o token se ela não for mais a atual: as sessões abertas caem em todos os
--    dispositivos. Sem comparar horários, não há corrida com um login em andamento nem
--    problema com o iat ter precisão de segundos.
-- ========================================================

-- Up Migration

CREATE UNIQUE INDEX uq_users_email_lower ON identidade.users (LOWER(email));
DROP INDEX IF EXISTS identidade.idx_users_email_lower;

ALTER TABLE identidade.users
    ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;

-- Down Migration

ALTER TABLE identidade.users DROP COLUMN IF EXISTS session_version;
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON identidade.users (LOWER(email));
DROP INDEX IF EXISTS identidade.uq_users_email_lower;
