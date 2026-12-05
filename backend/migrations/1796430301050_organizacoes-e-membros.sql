-- ========================================================
-- E-01.1: organizações e membros (N1, D63)
--
-- identidade.organizations
--   personal     organização criada no cadastro, só com o próprio usuário.
--                Todo usuário tem exatamente uma
--   created_by   quem criou
--
-- identidade.memberships
--   role         papel do usuário NA ORGANIZAÇÃO (Q2 da sprint):
--                ADMIN     administrador: gerencia membros e créditos
--                RECORDER  membro registrador: captura e consulta
--                VIEWER    membro consulta: só consulta
--                Não confundir com users.account_type (advogado ou comum)
--
-- Regras garantidas aqui:
--   - nunca uma organização sem administrador. Conferido no FIM da transação
--     (trigger adiado), para permitir trocar o administrador numa transação só
--     e para valer também com duas remoções simultâneas;
--   - organização pessoal tem um único membro, que é ADMIN;
--   - um usuário tem no máximo uma organização pessoal.
-- ========================================================

-- Up Migration

CREATE TABLE identidade.organizations (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL CONSTRAINT ck_organizations_name_not_blank CHECK (btrim(name) <> ''),
    personal BOOLEAN NOT NULL DEFAULT FALSE,
    created_by VARCHAR(36) NOT NULL REFERENCES identidade.users (id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Uma organização pessoal por usuário
CREATE UNIQUE INDEX uq_organizations_one_personal_per_user
    ON identidade.organizations (created_by)
    WHERE personal;

CREATE TABLE identidade.memberships (
    organization_id VARCHAR(36) NOT NULL REFERENCES identidade.organizations (id) ON DELETE CASCADE,
    user_id VARCHAR(36) NOT NULL REFERENCES identidade.users (id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CONSTRAINT ck_memberships_role CHECK (role IN ('ADMIN', 'RECORDER', 'VIEWER')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (organization_id, user_id)
);

-- "Minhas organizações" (login e troca de organização, E-03)
CREATE INDEX idx_memberships_user ON identidade.memberships (user_id);

-- Organização pessoal: um único membro, ADMIN, que é quem a criou
CREATE FUNCTION identidade.guard_personal_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    org RECORD;
BEGIN
    SELECT personal, created_by INTO org FROM identidade.organizations WHERE id = NEW.organization_id;
    IF org.personal AND (NEW.user_id <> org.created_by OR NEW.role <> 'ADMIN') THEN
        RAISE EXCEPTION 'A organização pessoal % tem só o próprio usuário, como administrador.', NEW.organization_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_memberships_personal
    BEFORE INSERT OR UPDATE ON identidade.memberships
    FOR EACH ROW EXECUTE FUNCTION identidade.guard_personal_membership();

-- Nunca uma organização sem administrador (conferido no fim da transação)
CREATE FUNCTION identidade.ensure_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE CONSTRAINT TRIGGER trg_memberships_admin_on_change
    AFTER UPDATE OR DELETE ON identidade.memberships
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION identidade.ensure_organization_has_admin();

-- Uma organização nova precisa nascer com um administrador na mesma transação
CREATE FUNCTION identidade.ensure_new_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE CONSTRAINT TRIGGER trg_organizations_admin_on_create
    AFTER INSERT ON identidade.organizations
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION identidade.ensure_new_organization_has_admin();

-- Down Migration

DROP TABLE IF EXISTS identidade.memberships;
DROP TABLE IF EXISTS identidade.organizations;
DROP FUNCTION IF EXISTS identidade.ensure_new_organization_has_admin();
DROP FUNCTION IF EXISTS identidade.ensure_organization_has_admin();
DROP FUNCTION IF EXISTS identidade.guard_personal_membership();
