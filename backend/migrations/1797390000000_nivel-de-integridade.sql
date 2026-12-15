-- ========================================================
-- D116: nível de integridade do registro (alta ou baixa), escolhido na criação.
--   HIGH  quem coleta é o servidor do Veridit (captura de tela pelo servidor,
--         gravação pelo navegador remoto)
--   LOW   a coleta é feita no navegador do próprio usuário e enviada ao servidor
--         (gravação de tela do D98, quadro da tela escolhida pelo usuário)
--
-- Registros que já existem: os vídeos enviados pelo navegador (CLIENT_UPLOAD) e os
-- vídeos ainda não concluídos (desde a D98 só podiam ser concluídos pelo envio) ficam
-- LOW; o resto fica HIGH. O valor é preenchido uma vez só, quando a coluna é criada:
-- rodar a migração de novo (C-05) não muda o nível de registros novos.
--
-- O nível faz parte da prova: num registro concluído ele não muda, como o capture_type
-- (a função de guarda passa a conferir a coluna).
-- ========================================================

-- Up Migration

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'registros' AND table_name = 'evidence_records' AND column_name = 'integrity_level'
    ) THEN
        ALTER TABLE registros.evidence_records
            ADD COLUMN integrity_level VARCHAR(4) NOT NULL DEFAULT 'HIGH';

        UPDATE registros.evidence_records
           SET integrity_level = 'LOW'
         WHERE capture_type = 'VIDEO'
           AND (metadata -> 'capture' ->> 'source' = 'CLIENT_UPLOAD' OR status <> 'COMPLETED');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_records_integrity_level'
    ) THEN
        ALTER TABLE registros.evidence_records
            ADD CONSTRAINT ck_records_integrity_level CHECK (integrity_level IN ('HIGH', 'LOW'));
    END IF;
END
$$;

-- Mesma função da migração 1796431402796 (a versão em vigor), com integrity_level entre as
-- colunas imutáveis depois da conclusão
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
        OR NEW.integrity_level IS DISTINCT FROM OLD.integrity_level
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

-- Down Migration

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

ALTER TABLE registros.evidence_records
    DROP CONSTRAINT IF EXISTS ck_records_integrity_level,
    DROP COLUMN IF EXISTS integrity_level;
