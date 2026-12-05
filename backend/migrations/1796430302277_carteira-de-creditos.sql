-- ========================================================
-- E-01.2: carteira de créditos por organização (C09, N2, D64)
--
-- creditos.wallets
--   organization_id  dona da carteira (esquema identidade: sem chave estrangeira,
--                    ADR 4). Uma carteira por organização
--   balance          saldo. É um cache mantido PELO BANCO: o trigger soma cada
--                    lançamento novo. Nunca negativo
--
-- creditos.ledger_entries (extrato, imutável)
--   type     GRANT    concessão (administrador; depois, compra)      amount > 0
--            RESERVE  reserva ao iniciar uma captura                 amount < 0
--            CONFIRM  captura concluída: a reserva vira consumo      amount = 0
--            REFUND   captura falhou: devolve exatamente o reservado amount > 0
--   record_id  registro da captura (esquema registros, sem chave estrangeira).
--              Obrigatório em RESERVE, CONFIRM e REFUND; nulo em GRANT
--   author_id  quem fez o lançamento (usuário)
--
-- Regras garantidas aqui (ADR 3: "uma captura que falha não pode consumir créditos"):
--   - uma reserva por registro, e no máximo uma conclusão (CONFIRM ou REFUND);
--   - CONFIRM e REFUND só depois da reserva, na mesma carteira;
--   - reserva sem saldo falha no próprio INSERT (o saldo ficaria negativo);
--   - lançamentos não mudam nem são apagados.
--
-- A carteira é criada pelo módulo de créditos (E-06) quando a organização a usa
-- pela primeira vez: o cadastro, do serviço de identidade, não escreve aqui (ADR 4).
-- ========================================================

-- Up Migration

CREATE TABLE creditos.wallets (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL UNIQUE,
    balance INTEGER NOT NULL DEFAULT 0 CONSTRAINT ck_wallets_balance_not_negative CHECK (balance >= 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE creditos.ledger_entries (
    id VARCHAR(36) PRIMARY KEY,
    wallet_id VARCHAR(36) NOT NULL REFERENCES creditos.wallets (id),
    type VARCHAR(10) NOT NULL CONSTRAINT ck_ledger_type CHECK (type IN ('GRANT', 'RESERVE', 'CONFIRM', 'REFUND')),
    amount INTEGER NOT NULL,
    record_id VARCHAR(36),
    author_id VARCHAR(36) NOT NULL,
    note VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_ledger_amount_sign CHECK (
        (type = 'GRANT' AND amount > 0)
        OR (type = 'RESERVE' AND amount < 0)
        OR (type = 'CONFIRM' AND amount = 0)
        OR (type = 'REFUND' AND amount > 0)
    ),
    CONSTRAINT ck_ledger_record_only_for_captures CHECK ((type = 'GRANT') = (record_id IS NULL))
);

-- Extrato da carteira, do mais novo para o mais antigo
CREATE INDEX idx_ledger_wallet_created ON creditos.ledger_entries (wallet_id, created_at);

-- Uma reserva por registro (impede reservar duas vezes)
CREATE UNIQUE INDEX uq_ledger_one_reserve_per_record
    ON creditos.ledger_entries (record_id)
    WHERE type = 'RESERVE';

-- No máximo uma conclusão por registro (nunca confirmar E estornar)
CREATE UNIQUE INDEX uq_ledger_one_settlement_per_record
    ON creditos.ledger_entries (record_id)
    WHERE type IN ('CONFIRM', 'REFUND');

-- CONFIRM e REFUND só depois da reserva; REFUND devolve exatamente o reservado
CREATE FUNCTION creditos.guard_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE TRIGGER trg_ledger_guard
    BEFORE INSERT ON creditos.ledger_entries
    FOR EACH ROW EXECUTE FUNCTION creditos.guard_ledger_entry();

-- Saldo mantido pelo banco: cada lançamento soma o seu valor na carteira.
-- Com o CHECK de saldo não negativo, uma reserva sem saldo falha aqui.
CREATE FUNCTION creditos.apply_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE creditos.wallets SET balance = balance + NEW.amount WHERE id = NEW.wallet_id;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_ledger_apply
    AFTER INSERT ON creditos.ledger_entries
    FOR EACH ROW EXECUTE FUNCTION creditos.apply_ledger_entry();

-- Extrato imutável (C09)
CREATE FUNCTION creditos.forbid_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Lançamentos de crédito não podem ser alterados nem apagados.'
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE TRIGGER trg_ledger_immutable
    BEFORE UPDATE OR DELETE ON creditos.ledger_entries
    FOR EACH ROW EXECUTE FUNCTION creditos.forbid_ledger_change();

CREATE TRIGGER trg_ledger_no_truncate
    BEFORE TRUNCATE ON creditos.ledger_entries
    FOR EACH STATEMENT EXECUTE FUNCTION creditos.forbid_ledger_change();

-- O saldo só muda pelos lançamentos
CREATE FUNCTION creditos.guard_wallet_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.balance <> 0 THEN
            RAISE EXCEPTION 'Uma carteira nasce com saldo 0: os créditos entram por lançamentos.'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.balance IS DISTINCT FROM OLD.balance AND pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'O saldo da carteira só muda por lançamentos no extrato.'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
        RAISE EXCEPTION 'A carteira não muda de organização.'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_wallets_guard
    BEFORE INSERT OR UPDATE ON creditos.wallets
    FOR EACH ROW EXECUTE FUNCTION creditos.guard_wallet_balance();

-- Down Migration

DROP TABLE IF EXISTS creditos.ledger_entries;
DROP TABLE IF EXISTS creditos.wallets;
DROP FUNCTION IF EXISTS creditos.guard_wallet_balance();
DROP FUNCTION IF EXISTS creditos.forbid_ledger_change();
DROP FUNCTION IF EXISTS creditos.apply_ledger_entry();
DROP FUNCTION IF EXISTS creditos.guard_ledger_entry();
