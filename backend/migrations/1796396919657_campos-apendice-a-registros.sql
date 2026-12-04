-- ========================================================
-- C-15: campos do Apêndice A do documento de requisitos (REQ 08, 12 e 13)
--   title        título do registro do conteúdo (obrigatório nos registros novos;
--                fica NULL nos antigos, exibidos como "Sem título")
--   started_at   quando a captura começa
--   finished_at  quando a captura termina, com sucesso ou falha
-- Nenhum desses campos entra no hash SHA-256 da evidência (ADR 7).
-- Registros antigos ficam com NULL: não há como saber o início e o fim reais
-- da captura deles, e estimar valores seria apresentar dado de auditoria inventado.
-- ========================================================

-- Up Migration

ALTER TABLE registros.evidence_records
    ADD COLUMN IF NOT EXISTS title VARCHAR(200),
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS finished_at TIMESTAMP WITH TIME ZONE;

-- Down Migration

ALTER TABLE registros.evidence_records
    DROP COLUMN IF EXISTS finished_at,
    DROP COLUMN IF EXISTS started_at,
    DROP COLUMN IF EXISTS title;
