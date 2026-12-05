-- ========================================================
-- E-01.3: registros pertencem à organização e podem ser compartilhados (N2, N3, D65)
--
-- registros.evidence_records
--   organization_id  organização dona do registro (Q6). Esquema identidade:
--                    sem chave estrangeira (ADR 4). Nunca muda
--   user_id          continua sendo quem capturou: o "usuário responsável
--                    pelo registro" do Apêndice A
--
-- registros.evidence_shares (compartilhamento explícito, E-08)
--   shared_with_user_id  com quem foi compartilhado; NULL = a organização inteira
--   shared_by            quem compartilhou
--   revoked_at           quando deixou de ser compartilhado. Nada é apagado,
--                        para o histórico de quem compartilhou com quem e quando
--   Compartilhar não copia o arquivo nem muda o hash: é o mesmo registro (ADR 7).
-- ========================================================

-- Up Migration

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM registros.evidence_records) THEN
        RAISE EXCEPTION 'O E-01 não migra dados: este banco já tem registros. Recrie o banco de desenvolvimento e rode as migrations de novo.';
    END IF;
END
$$;

ALTER TABLE registros.evidence_records
    ADD COLUMN organization_id VARCHAR(36) NOT NULL;

-- Listagem dos registros da organização, do mais novo para o mais antigo (E-05)
CREATE INDEX idx_records_organization_created
    ON registros.evidence_records (organization_id, created_at DESC);

-- O registro nunca muda de organização (nem de quem capturou)
CREATE FUNCTION registros.guard_record_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'Registro %: a organização e quem capturou não mudam.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_records_owner
    BEFORE UPDATE ON registros.evidence_records
    FOR EACH ROW EXECUTE FUNCTION registros.guard_record_owner();

CREATE TABLE registros.evidence_shares (
    id VARCHAR(36) PRIMARY KEY,
    record_id VARCHAR(36) NOT NULL REFERENCES registros.evidence_records (id),
    shared_with_user_id VARCHAR(36),
    shared_by VARCHAR(36) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_shares_not_with_self CHECK (shared_with_user_id IS DISTINCT FROM shared_by),
    CONSTRAINT ck_shares_revoked_after_created CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

-- Sem compartilhamento ativo repetido: um por pessoa, e um "com a organização inteira"
CREATE UNIQUE INDEX uq_shares_active_with_user
    ON registros.evidence_shares (record_id, shared_with_user_id)
    WHERE revoked_at IS NULL AND shared_with_user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_shares_active_with_organization
    ON registros.evidence_shares (record_id)
    WHERE revoked_at IS NULL AND shared_with_user_id IS NULL;

-- "Compartilhados comigo" (E-08)
CREATE INDEX idx_shares_with_user ON registros.evidence_shares (shared_with_user_id) WHERE revoked_at IS NULL;

-- Um compartilhamento só pode ser revogado; o resto não muda
CREATE FUNCTION registros.guard_share() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Compartilhamentos não são apagados: use revoked_at.'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.record_id IS DISTINCT FROM OLD.record_id
        OR NEW.shared_with_user_id IS DISTINCT FROM OLD.shared_with_user_id
        OR NEW.shared_by IS DISTINCT FROM OLD.shared_by
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
        OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
        RAISE EXCEPTION 'Compartilhamento %: só pode ser revogado, uma vez.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_shares_guard
    BEFORE UPDATE OR DELETE ON registros.evidence_shares
    FOR EACH ROW EXECUTE FUNCTION registros.guard_share();

-- Down Migration

DROP TABLE IF EXISTS registros.evidence_shares;
DROP FUNCTION IF EXISTS registros.guard_share();
DROP TRIGGER IF EXISTS trg_records_owner ON registros.evidence_records;
DROP FUNCTION IF EXISTS registros.guard_record_owner();
DROP INDEX IF EXISTS registros.idx_records_organization_created;
ALTER TABLE registros.evidence_records DROP COLUMN IF EXISTS organization_id;
