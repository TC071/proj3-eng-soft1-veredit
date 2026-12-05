-- ========================================================
-- E-01.0: regras de integridade no próprio banco (D61, D62)
--
-- A aplicação continua validando (para responder com mensagens claras); o banco
-- passa a ser a última barreira, que nenhum bug nem INSERT manual atravessa.
--
-- identidade.users
--   role -> account_type   'lawyer' ou 'common', sem valor padrão. O nome "role"
--                          fica só para o papel na organização (memberships)
--   cpf                    só os 11 dígitos, com dígito verificador conferido.
--                          Antes, "123.456.789-09" e "12345678909" passavam como
--                          CPFs diferentes no UNIQUE
--   oab                    obrigatória para advogado, no formato NÚMERO/UF
--   email                  em minúsculas e sem espaços (D58)
--
-- registros.evidence_records (a prova, ADR 7)
--   status e capture_type  só os valores conhecidos
--   transições             PENDING -> CAPTURING -> COMPLETED ou FAILED;
--                          FAILED -> CAPTURING (tentar de novo)
--   prova concluída        tem arquivo, hash e data; não muda nem é apagada.
--                          Só título e referência interna continuam editáveis
--
-- Sem migração de dados (D61): a migration recusa um banco que já tenha usuários
-- ou registros. Para aplicá-la, recrie o banco de desenvolvimento.
-- ========================================================

-- Up Migration

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM identidade.users) OR EXISTS (SELECT 1 FROM registros.evidence_records) THEN
        RAISE EXCEPTION 'O E-01 não migra dados: este banco já tem usuários ou registros. Recrie o banco de desenvolvimento e rode as migrations de novo.';
    END IF;
END
$$;

-- --------------------------------------------------------
-- updated_at mantido pelo banco (uma função por esquema: cada serviço só mexe no seu, ADR 4)
-- --------------------------------------------------------
CREATE FUNCTION identidade.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END
$$;

CREATE FUNCTION registros.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END
$$;

-- --------------------------------------------------------
-- CPF: dígitos verificadores (módulo 11). Recusa também os de dígitos repetidos.
-- --------------------------------------------------------
CREATE FUNCTION identidade.cpf_valido(cpf TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
    soma INTEGER;
    resto INTEGER;
    i INTEGER;
BEGIN
    IF cpf !~ '^[0-9]{11}$' OR cpf ~ '^(.)\1{10}$' THEN
        RETURN FALSE;
    END IF;
    soma := 0;
    FOR i IN 1..9 LOOP
        soma := soma + substr(cpf, i, 1)::INTEGER * (11 - i);
    END LOOP;
    resto := (soma * 10) % 11;
    IF resto = 10 THEN resto := 0; END IF;
    IF resto <> substr(cpf, 10, 1)::INTEGER THEN
        RETURN FALSE;
    END IF;
    soma := 0;
    FOR i IN 1..10 LOOP
        soma := soma + substr(cpf, i, 1)::INTEGER * (12 - i);
    END LOOP;
    resto := (soma * 10) % 11;
    IF resto = 10 THEN resto := 0; END IF;
    RETURN resto = substr(cpf, 11, 1)::INTEGER;
END
$$;

-- --------------------------------------------------------
-- identidade.users
-- --------------------------------------------------------
ALTER TABLE identidade.users RENAME COLUMN role TO account_type;
ALTER TABLE identidade.users
    ALTER COLUMN account_type DROP DEFAULT,
    ALTER COLUMN account_type TYPE VARCHAR(20),
    ALTER COLUMN cpf TYPE VARCHAR(11),
    ALTER COLUMN created_at SET NOT NULL,
    ALTER COLUMN updated_at SET NOT NULL,
    ADD CONSTRAINT ck_users_account_type CHECK (account_type IN ('lawyer', 'common')),
    ADD CONSTRAINT ck_users_lawyer_has_oab CHECK (account_type <> 'lawyer' OR oab IS NOT NULL),
    ADD CONSTRAINT ck_users_oab_format CHECK (oab IS NULL OR oab ~ '^[0-9]{1,6}/[A-Z]{2}$'),
    ADD CONSTRAINT ck_users_cpf_valid CHECK (identidade.cpf_valido(cpf)),
    ADD CONSTRAINT ck_users_email_normalized CHECK (email = lower(btrim(email))),
    ADD CONSTRAINT ck_users_name_not_blank CHECK (btrim(name) <> '');

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON identidade.users
    FOR EACH ROW EXECUTE FUNCTION identidade.set_updated_at();

-- --------------------------------------------------------
-- identidade.password_reset_tokens
-- --------------------------------------------------------
ALTER TABLE identidade.password_reset_tokens
    ADD CONSTRAINT ck_password_reset_tokens_expiry CHECK (expires_at > created_at);

-- --------------------------------------------------------
-- registros.evidence_records
-- --------------------------------------------------------
ALTER TABLE registros.evidence_records
    ALTER COLUMN created_at SET NOT NULL,
    ALTER COLUMN updated_at SET NOT NULL,
    ADD CONSTRAINT ck_records_status CHECK (status IN ('PENDING', 'CAPTURING', 'COMPLETED', 'FAILED')),
    ADD CONSTRAINT ck_records_capture_type CHECK (capture_type IN ('SCREENSHOT', 'VIDEO')),
    ADD CONSTRAINT ck_records_sha256_format CHECK (sha256_hash IS NULL OR sha256_hash ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT ck_records_completed_has_proof CHECK (
        status <> 'COMPLETED'
        OR (sha256_hash IS NOT NULL AND file_path IS NOT NULL AND captured_at IS NOT NULL)
    ),
    ADD CONSTRAINT ck_records_finished_after_started CHECK (
        finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at
    );

CREATE TRIGGER trg_records_updated_at
    BEFORE UPDATE ON registros.evidence_records
    FOR EACH ROW EXECUTE FUNCTION registros.set_updated_at();

-- Transições de status e prova imutável depois de concluída
CREATE FUNCTION registros.guard_evidence_record() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE TRIGGER trg_records_guard
    BEFORE UPDATE OR DELETE ON registros.evidence_records
    FOR EACH ROW EXECUTE FUNCTION registros.guard_evidence_record();

-- Down Migration

DROP TRIGGER IF EXISTS trg_records_guard ON registros.evidence_records;
DROP FUNCTION IF EXISTS registros.guard_evidence_record();
DROP TRIGGER IF EXISTS trg_records_updated_at ON registros.evidence_records;
ALTER TABLE registros.evidence_records
    DROP CONSTRAINT IF EXISTS ck_records_finished_after_started,
    DROP CONSTRAINT IF EXISTS ck_records_completed_has_proof,
    DROP CONSTRAINT IF EXISTS ck_records_sha256_format,
    DROP CONSTRAINT IF EXISTS ck_records_capture_type,
    DROP CONSTRAINT IF EXISTS ck_records_status,
    ALTER COLUMN updated_at DROP NOT NULL,
    ALTER COLUMN created_at DROP NOT NULL;

ALTER TABLE identidade.password_reset_tokens DROP CONSTRAINT IF EXISTS ck_password_reset_tokens_expiry;

DROP TRIGGER IF EXISTS trg_users_updated_at ON identidade.users;
ALTER TABLE identidade.users
    DROP CONSTRAINT IF EXISTS ck_users_name_not_blank,
    DROP CONSTRAINT IF EXISTS ck_users_email_normalized,
    DROP CONSTRAINT IF EXISTS ck_users_cpf_valid,
    DROP CONSTRAINT IF EXISTS ck_users_oab_format,
    DROP CONSTRAINT IF EXISTS ck_users_lawyer_has_oab,
    DROP CONSTRAINT IF EXISTS ck_users_account_type,
    ALTER COLUMN updated_at DROP NOT NULL,
    ALTER COLUMN created_at DROP NOT NULL,
    ALTER COLUMN cpf TYPE VARCHAR(14),
    ALTER COLUMN account_type TYPE VARCHAR(50),
    ALTER COLUMN account_type SET DEFAULT 'common';
ALTER TABLE identidade.users RENAME COLUMN account_type TO role;

DROP FUNCTION IF EXISTS identidade.cpf_valido(TEXT);
DROP FUNCTION IF EXISTS registros.set_updated_at();
DROP FUNCTION IF EXISTS identidade.set_updated_at();
