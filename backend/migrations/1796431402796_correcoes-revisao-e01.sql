-- ========================================================
-- Correções da revisão do E-01 (PR #30). D63, D64, D65.
--
-- registros.evidence_records
--   - todo registro nasce PENDING: nenhuma prova é inserida já concluída;
--   - o id nunca muda (liga o registro aos arquivos, ao manifesto e ao extrato);
--   - TRUNCATE recusado (apagaria as provas concluídas).
--
-- identidade.organizations
--   - personal e created_by não mudam (desmarcar "personal", pôr outro membro e
--     marcar de novo burlava a regra da organização pessoal);
--   - a organização pessoal só é apagada junto com o usuário, na mesma transação:
--     a chave de created_by passa a ser conferida no fim da transação;
--   - a conferência "nunca sem administrador" trava a organização, para duas
--     remoções simultâneas de administradores diferentes não passarem juntas;
--   - organização criada e apagada na mesma transação não acusa falta de administrador.
--
-- creditos.ledger_entries
--   - uma reserva POR TENTATIVA de captura, não por registro: a captura que falhou
--     é estornada e pode ser tentada de novo (FAILED -> CAPTURING) com reserva nova;
--   - reservation_id: CONFIRM e REFUND apontam a reserva que concluem, uma vez só;
--   - uma reserva aberta por registro de cada vez; nenhuma depois de cobrado (CONFIRM).
-- ========================================================

-- Up Migration

-- --------------------------------------------------------
-- registros.evidence_records
-- --------------------------------------------------------
CREATE OR REPLACE FUNCTION registros.guard_evidence_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- Uma prova só existe depois de passar pela captura
        IF NEW.status <> 'PENDING' THEN
            RAISE EXCEPTION 'Registro %: um registro novo nasce PENDING.', NEW.id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'COMPLETED' THEN
            RAISE EXCEPTION 'Registro % concluído: a prova não pode ser apagada.', OLD.id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN OLD;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Registro %: o identificador não muda.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.status = 'PENDING' AND NEW.status = 'CAPTURING')
        OR (OLD.status = 'CAPTURING' AND NEW.status IN ('COMPLETED', 'FAILED'))
        OR (OLD.status = 'FAILED' AND NEW.status = 'CAPTURING')
    ) THEN
        RAISE EXCEPTION 'Registro %: mudança de status % -> % não permitida.', OLD.id, OLD.status, NEW.status
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF OLD.status = 'COMPLETED' AND (
        NEW.target_url IS DISTINCT FROM OLD.target_url
        OR NEW.capture_type IS DISTINCT FROM OLD.capture_type
        OR NEW.file_path IS DISTINCT FROM OLD.file_path
        OR NEW.sha256_hash IS DISTINCT FROM OLD.sha256_hash
        OR NEW.server_ip IS DISTINCT FROM OLD.server_ip
        OR NEW.captured_at IS DISTINCT FROM OLD.captured_at
        OR NEW.http_headers IS DISTINCT FROM OLD.http_headers
        OR NEW.started_at IS DISTINCT FROM OLD.started_at
        OR NEW.finished_at IS DISTINCT FROM OLD.finished_at
        OR NEW.user_id IS DISTINCT FROM OLD.user_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
        -- a referência interna (C-13) fica em metadata e continua editável
        OR (COALESCE(NEW.metadata, '{}'::jsonb) - 'internalReference')
            IS DISTINCT FROM (COALESCE(OLD.metadata, '{}'::jsonb) - 'internalReference')
    ) THEN
        RAISE EXCEPTION 'Registro % concluído: a prova não pode ser alterada.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN NEW;
END
$$;

DROP TRIGGER trg_records_guard ON registros.evidence_records;
CREATE TRIGGER trg_records_guard
    BEFORE INSERT OR UPDATE OR DELETE ON registros.evidence_records
    FOR EACH ROW EXECUTE FUNCTION registros.guard_evidence_record();

CREATE FUNCTION registros.forbid_records_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Registros não são apagados em massa: as provas concluídas são permanentes.'
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE TRIGGER trg_records_no_truncate
    BEFORE TRUNCATE ON registros.evidence_records
    FOR EACH STATEMENT EXECUTE FUNCTION registros.forbid_records_truncate();

-- --------------------------------------------------------
-- identidade.organizations
-- --------------------------------------------------------
ALTER TABLE identidade.organizations
    ALTER CONSTRAINT organizations_created_by_fkey DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION identidade.guard_organization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.personal AND EXISTS (SELECT 1 FROM identidade.users WHERE id = OLD.created_by) THEN
            RAISE EXCEPTION 'A organização pessoal % só é apagada junto com o usuário.', OLD.id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN OLD;
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.personal IS DISTINCT FROM OLD.personal
        OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'Organização %: identificador, tipo (pessoal) e criador não mudam.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_organizations_guard
    BEFORE UPDATE OR DELETE ON identidade.organizations
    FOR EACH ROW EXECUTE FUNCTION identidade.guard_organization();

CREATE OR REPLACE FUNCTION identidade.ensure_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    org_id VARCHAR(36);
BEGIN
    org_id := CASE WHEN TG_OP = 'INSERT' THEN NEW.organization_id ELSE OLD.organization_id END;
    -- Trava a organização: outra transação que também remova um administrador espera
    -- esta terminar, e a consulta seguinte já vê a remoção dela.
    -- Organização apagada (os membros vão junto em cascata): nada a conferir
    PERFORM 1 FROM identidade.organizations WHERE id = org_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM identidade.memberships WHERE organization_id = org_id AND role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'A organização % ficaria sem administrador.', org_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION identidade.ensure_new_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- Criada e apagada na mesma transação: nada a conferir
    IF NOT EXISTS (SELECT 1 FROM identidade.organizations WHERE id = NEW.id) THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM identidade.memberships WHERE organization_id = NEW.id AND role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'A organização % foi criada sem administrador.', NEW.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$;

-- --------------------------------------------------------
-- creditos.ledger_entries (vazio até o E-06: as conferências abaixo não acham linhas antigas)
-- --------------------------------------------------------
ALTER TABLE creditos.ledger_entries
    ADD COLUMN reservation_id VARCHAR(36) REFERENCES creditos.ledger_entries (id),
    ADD CONSTRAINT ck_ledger_reservation_only_for_settlements
        CHECK ((type IN ('CONFIRM', 'REFUND')) = (reservation_id IS NOT NULL));

DROP INDEX creditos.uq_ledger_one_reserve_per_record;
DROP INDEX creditos.uq_ledger_one_settlement_per_record;

-- Cada reserva é concluída uma vez só (nunca confirmar E estornar)
CREATE UNIQUE INDEX uq_ledger_one_settlement_per_reservation
    ON creditos.ledger_entries (reservation_id);

-- Um registro é cobrado uma vez só
CREATE UNIQUE INDEX uq_ledger_one_confirm_per_record
    ON creditos.ledger_entries (record_id)
    WHERE type = 'CONFIRM';

CREATE OR REPLACE FUNCTION creditos.guard_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    reservation RECORD;
BEGIN
    IF NEW.type = 'GRANT' THEN
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('creditos.ledger_entries:' || NEW.record_id));

    IF NEW.type = 'RESERVE' THEN
        IF EXISTS (
            SELECT 1 FROM creditos.ledger_entries r
             WHERE r.record_id = NEW.record_id AND r.type = 'RESERVE'
               AND NOT EXISTS (SELECT 1 FROM creditos.ledger_entries c WHERE c.reservation_id = r.id)
        ) THEN
            RAISE EXCEPTION 'Registro %: já há uma reserva aberta.', NEW.record_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        IF EXISTS (SELECT 1 FROM creditos.ledger_entries WHERE record_id = NEW.record_id AND type = 'CONFIRM') THEN
            RAISE EXCEPTION 'Registro %: a captura já foi cobrada.', NEW.record_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN NEW;
    END IF;

    SELECT wallet_id, record_id, type, amount INTO reservation
      FROM creditos.ledger_entries WHERE id = NEW.reservation_id;
    IF NOT FOUND OR reservation.type <> 'RESERVE'
        OR reservation.wallet_id <> NEW.wallet_id OR reservation.record_id <> NEW.record_id THEN
        RAISE EXCEPTION 'Registro %: % sem a reserva correspondente nesta carteira.', NEW.record_id, NEW.type
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.type = 'REFUND' AND NEW.amount <> -reservation.amount THEN
        RAISE EXCEPTION 'Registro %: o estorno (%) deve devolver exatamente o reservado (%).', NEW.record_id, NEW.amount, -reservation.amount
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION creditos.guard_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    reserved INTEGER;
BEGIN
    IF NEW.type IN ('CONFIRM', 'REFUND') THEN
        SELECT amount INTO reserved
          FROM creditos.ledger_entries
         WHERE record_id = NEW.record_id AND wallet_id = NEW.wallet_id AND type = 'RESERVE';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Registro %: % sem reserva nesta carteira.', NEW.record_id, NEW.type
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        IF NEW.type = 'REFUND' AND NEW.amount <> -reserved THEN
            RAISE EXCEPTION 'Registro %: o estorno (%) deve devolver exatamente o reservado (%).', NEW.record_id, NEW.amount, -reserved
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
    END IF;
    RETURN NEW;
END
$$;

DROP INDEX IF EXISTS creditos.uq_ledger_one_confirm_per_record;
DROP INDEX IF EXISTS creditos.uq_ledger_one_settlement_per_reservation;
CREATE UNIQUE INDEX uq_ledger_one_reserve_per_record
    ON creditos.ledger_entries (record_id)
    WHERE type = 'RESERVE';
CREATE UNIQUE INDEX uq_ledger_one_settlement_per_record
    ON creditos.ledger_entries (record_id)
    WHERE type IN ('CONFIRM', 'REFUND');
ALTER TABLE creditos.ledger_entries
    DROP CONSTRAINT IF EXISTS ck_ledger_reservation_only_for_settlements,
    DROP COLUMN IF EXISTS reservation_id;

CREATE OR REPLACE FUNCTION identidade.ensure_new_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM identidade.memberships WHERE organization_id = NEW.id AND role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'A organização % foi criada sem administrador.', NEW.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION identidade.ensure_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    org_id VARCHAR(36);
BEGIN
    org_id := CASE WHEN TG_OP = 'INSERT' THEN NEW.organization_id ELSE OLD.organization_id END;
    -- Organização apagada (os membros vão junto em cascata): nada a conferir
    IF NOT EXISTS (SELECT 1 FROM identidade.organizations WHERE id = org_id) THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM identidade.memberships WHERE organization_id = org_id AND role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'A organização % ficaria sem administrador.', org_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS trg_organizations_guard ON identidade.organizations;
DROP FUNCTION IF EXISTS identidade.guard_organization();
ALTER TABLE identidade.organizations
    ALTER CONSTRAINT organizations_created_by_fkey NOT DEFERRABLE;

DROP TRIGGER IF EXISTS trg_records_no_truncate ON registros.evidence_records;
DROP FUNCTION IF EXISTS registros.forbid_records_truncate();
DROP TRIGGER IF EXISTS trg_records_guard ON registros.evidence_records;
CREATE TRIGGER trg_records_guard
    BEFORE UPDATE OR DELETE ON registros.evidence_records
    FOR EACH ROW EXECUTE FUNCTION registros.guard_evidence_record();
CREATE OR REPLACE FUNCTION registros.guard_evidence_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'COMPLETED' THEN
            RAISE EXCEPTION 'Registro % concluído: a prova não pode ser apagada.', OLD.id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN OLD;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.status = 'PENDING' AND NEW.status = 'CAPTURING')
        OR (OLD.status = 'CAPTURING' AND NEW.status IN ('COMPLETED', 'FAILED'))
        OR (OLD.status = 'FAILED' AND NEW.status = 'CAPTURING')
    ) THEN
        RAISE EXCEPTION 'Registro %: mudança de status % -> % não permitida.', OLD.id, OLD.status, NEW.status
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF OLD.status = 'COMPLETED' AND (
        NEW.target_url IS DISTINCT FROM OLD.target_url
        OR NEW.capture_type IS DISTINCT FROM OLD.capture_type
        OR NEW.file_path IS DISTINCT FROM OLD.file_path
        OR NEW.sha256_hash IS DISTINCT FROM OLD.sha256_hash
        OR NEW.server_ip IS DISTINCT FROM OLD.server_ip
        OR NEW.captured_at IS DISTINCT FROM OLD.captured_at
        OR NEW.http_headers IS DISTINCT FROM OLD.http_headers
        OR NEW.started_at IS DISTINCT FROM OLD.started_at
        OR NEW.finished_at IS DISTINCT FROM OLD.finished_at
        OR NEW.user_id IS DISTINCT FROM OLD.user_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
        -- a referência interna (C-13) fica em metadata e continua editável
        OR (COALESCE(NEW.metadata, '{}'::jsonb) - 'internalReference')
            IS DISTINCT FROM (COALESCE(OLD.metadata, '{}'::jsonb) - 'internalReference')
    ) THEN
        RAISE EXCEPTION 'Registro % concluído: a prova não pode ser alterada.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN NEW;
END
$$;
