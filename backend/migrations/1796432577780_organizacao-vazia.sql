-- ========================================================
-- E-02 (D69): o último membro pode sair, e a organização fica vazia.
--
-- Antes: "nunca uma organização sem administrador". Quem fosse adicionado como
-- administrador sem querer (D67 não pede o aceite) e ficasse sozinho não conseguia
-- sair. Agora: "nunca uma organização COM MEMBROS e sem administrador". Uma
-- organização vazia fica sem acesso de ninguém; os registros e a carteira dela
-- continuam guardados (provas são permanentes, ADR 7).
-- A organização pessoal continua nunca ficando vazia (só sai junto com o usuário, D63).
-- ========================================================

-- Up Migration

CREATE OR REPLACE FUNCTION identidade.ensure_organization_has_admin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    org_id VARCHAR(36);
    is_personal BOOLEAN;
BEGIN
    org_id := CASE WHEN TG_OP = 'INSERT' THEN NEW.organization_id ELSE OLD.organization_id END;
    -- Trava a organização: outra transação que também remova um administrador espera
    -- esta terminar, e a consulta seguinte já vê a remoção dela.
    -- Organização apagada (os membros vão junto em cascata): nada a conferir
    SELECT personal INTO is_personal FROM identidade.organizations WHERE id = org_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM identidade.memberships WHERE organization_id = org_id) THEN
        -- Todos saíram: a organização fica vazia, sem acesso de ninguém, e os registros
        -- dela continuam guardados (D69). A pessoal nunca fica vazia
        IF is_personal THEN
            RAISE EXCEPTION 'A organização pessoal % não fica sem o seu usuário.', org_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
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

-- Down Migration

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
