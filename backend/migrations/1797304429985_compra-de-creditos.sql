-- ========================================================
-- R4 (REQ 05, 06 e 07): compra de créditos simulada com PIX (P1 a P6).
--
-- creditos.credit_packages   catálogo dos pacotes (Apêndice A, D2). Valores em centavos
-- creditos.purchases         compras, com a cópia do pacote no momento da compra,
--                            o faturamento (Apêndice A) e o PIX gerado
-- creditos.ledger_entries    novo tipo PURCHASE (amount > 0), ligado à compra por
--                            purchase_id, com índice único: uma compra credita uma vez
--
-- Regras garantidas aqui:
--   - total = créditos × preço por crédito;
--   - a compra só sai de PENDING, uma vez; o que foi comprado (pacote, valor, CPF,
--     PIX) não muda; compras não são apagadas (comprovante);
--   - telefone e endereço só podem ser apagados em compras canceladas ou expiradas (P5);
--   - um lançamento PURCHASE exige a compra APROVADA, da mesma organização da carteira,
--     com exatamente os créditos da compra.
--
-- Idempotente: pode rodar de novo sobre um banco que já a tem (IF NOT EXISTS, ON CONFLICT,
-- DROP ... IF EXISTS antes de cada ADD CONSTRAINT).
-- ========================================================

-- Up Migration

CREATE TABLE IF NOT EXISTS creditos.credit_packages (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE CONSTRAINT ck_packages_code CHECK (code ~ '^[A-Z][A-Z0-9_]{1,19}$'),
    name VARCHAR(60) NOT NULL,
    credits INTEGER NOT NULL CONSTRAINT ck_packages_credits CHECK (credits > 0),
    price_per_credit_cents INTEGER NOT NULL CONSTRAINT ck_packages_price CHECK (price_per_credit_cents > 0),
    benefits VARCHAR(500) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- P1: básico, médio e premium (D2). Ids fixos: a migração pode rodar de novo sem duplicar
INSERT INTO creditos.credit_packages (id, code, name, credits, price_per_credit_cents, benefits, sort_order) VALUES
    ('7a1f0000-0000-4000-8000-000000000001', 'BASIC', 'Básico', 10, 500,
     'Para começar: 10 capturas de tela com hash SHA-256, manifesto e relatório PDF.', 1),
    ('7a1f0000-0000-4000-8000-000000000002', 'MEDIUM', 'Médio', 50, 450,
     'Para o dia a dia do escritório: 50 capturas, 10% mais barato por crédito que o Básico.', 2),
    ('7a1f0000-0000-4000-8000-000000000003', 'PREMIUM', 'Premium', 200, 400,
     'Para alto volume: 200 capturas, 20% mais barato por crédito que o Básico.', 3)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS creditos.purchases (
    id VARCHAR(36) PRIMARY KEY,
    -- Esquema identidade: sem chave estrangeira (ADR 4)
    organization_id VARCHAR(36) NOT NULL,
    buyer_id VARCHAR(36) NOT NULL,
    package_id VARCHAR(36) NOT NULL REFERENCES creditos.credit_packages (id),
    -- Cópia do pacote no momento da compra
    package_name VARCHAR(60) NOT NULL,
    credits INTEGER NOT NULL CONSTRAINT ck_purchases_credits CHECK (credits > 0),
    price_per_credit_cents INTEGER NOT NULL CONSTRAINT ck_purchases_price CHECK (price_per_credit_cents > 0),
    total_cents INTEGER NOT NULL,
    -- Faturamento (Apêndice A). Telefone e endereço podem ser apagados (P5)
    billing_full_name VARCHAR(120) NOT NULL,
    billing_email VARCHAR(254) NOT NULL,
    billing_cpf CHAR(11) NOT NULL CONSTRAINT ck_purchases_cpf CHECK (billing_cpf ~ '^[0-9]{11}$'),
    billing_phone VARCHAR(11) CONSTRAINT ck_purchases_phone CHECK (billing_phone ~ '^[0-9]{10,11}$'),
    billing_cep CHAR(8) CONSTRAINT ck_purchases_cep CHECK (billing_cep ~ '^[0-9]{8}$'),
    billing_street VARCHAR(120),
    billing_number VARCHAR(10),
    billing_complement VARCHAR(60),
    billing_district VARCHAR(60),
    billing_city VARCHAR(60),
    billing_state CHAR(2),
    billing_purged_at TIMESTAMP WITH TIME ZONE,
    -- Pagamento (P4)
    payment_method VARCHAR(10) NOT NULL CONSTRAINT ck_purchases_method CHECK (payment_method IN ('PIX')),
    pix_txid VARCHAR(25) NOT NULL CONSTRAINT ck_purchases_txid CHECK (pix_txid ~ '^[A-Za-z0-9]{1,25}$'),
    pix_copy_paste VARCHAR(512) NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'PENDING'
        CONSTRAINT ck_purchases_status CHECK (status IN ('PENDING', 'APPROVED', 'CANCELLED', 'EXPIRED')),
    confirmation_method VARCHAR(20) CONSTRAINT ck_purchases_confirmation CHECK (confirmation_method IN ('SELF_DECLARED')),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP WITH TIME ZONE,
    resolved_by VARCHAR(36),
    CONSTRAINT ck_purchases_total CHECK (total_cents = credits * price_per_credit_cents),
    -- Só a compra aprovada tem forma de confirmação
    CONSTRAINT ck_purchases_confirmed_only_if_approved CHECK ((status = 'APPROVED') = (confirmation_method IS NOT NULL)),
    -- Pendente não foi resolvida; as outras foram
    CONSTRAINT ck_purchases_resolved CHECK ((status = 'PENDING') = (resolved_at IS NULL)),
    -- P5: faturamento completo, a não ser numa compra não aprovada cujos dados foram apagados
    CONSTRAINT ck_purchases_billing_complete CHECK (
        (billing_purged_at IS NULL AND billing_phone IS NOT NULL AND billing_cep IS NOT NULL
            AND billing_street IS NOT NULL AND billing_number IS NOT NULL AND billing_district IS NOT NULL
            AND billing_city IS NOT NULL AND billing_state IS NOT NULL)
        OR (billing_purged_at IS NOT NULL AND status IN ('CANCELLED', 'EXPIRED')
            AND billing_phone IS NULL AND billing_cep IS NULL AND billing_street IS NULL
            AND billing_number IS NULL AND billing_complement IS NULL AND billing_district IS NULL
            AND billing_city IS NULL AND billing_state IS NULL)
    )
);

-- Compras da organização, das mais novas para as mais antigas
CREATE INDEX IF NOT EXISTS idx_purchases_org_created ON creditos.purchases (organization_id, created_at DESC);
-- Rotina de expiração (pendentes vencidas) e de retenção (P5)
CREATE INDEX IF NOT EXISTS idx_purchases_pending_expiration ON creditos.purchases (expires_at) WHERE status = 'PENDING';

-- A compra só sai de PENDING, uma vez; o que foi comprado não muda; o faturamento só é apagado (P5)
CREATE OR REPLACE FUNCTION creditos.guard_purchase_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Compras não são apagadas (comprovante).'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.status <> 'PENDING' AND NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Compra %: já saiu de PENDING (%).', OLD.id, OLD.status
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.status <> 'PENDING' AND (NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
            OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
            OR NEW.confirmation_method IS DISTINCT FROM OLD.confirmation_method) THEN
        RAISE EXCEPTION 'Compra %: a resolução não muda.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
        OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id
        OR NEW.package_id IS DISTINCT FROM OLD.package_id
        OR NEW.package_name IS DISTINCT FROM OLD.package_name
        OR NEW.credits IS DISTINCT FROM OLD.credits
        OR NEW.price_per_credit_cents IS DISTINCT FROM OLD.price_per_credit_cents
        OR NEW.total_cents IS DISTINCT FROM OLD.total_cents
        OR NEW.billing_full_name IS DISTINCT FROM OLD.billing_full_name
        OR NEW.billing_email IS DISTINCT FROM OLD.billing_email
        OR NEW.billing_cpf IS DISTINCT FROM OLD.billing_cpf
        OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
        OR NEW.pix_txid IS DISTINCT FROM OLD.pix_txid
        OR NEW.pix_copy_paste IS DISTINCT FROM OLD.pix_copy_paste
        OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
        OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Compra %: o que foi comprado não muda.', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- Faturamento: só pode ser apagado (nunca trocado), e o CHECK ck_purchases_billing_complete
    -- garante que isso só acontece em compra cancelada ou expirada
    IF (NEW.billing_phone IS DISTINCT FROM OLD.billing_phone AND NEW.billing_phone IS NOT NULL)
        OR (NEW.billing_cep IS DISTINCT FROM OLD.billing_cep AND NEW.billing_cep IS NOT NULL)
        OR (NEW.billing_street IS DISTINCT FROM OLD.billing_street AND NEW.billing_street IS NOT NULL)
        OR (NEW.billing_number IS DISTINCT FROM OLD.billing_number AND NEW.billing_number IS NOT NULL)
        OR (NEW.billing_complement IS DISTINCT FROM OLD.billing_complement AND NEW.billing_complement IS NOT NULL)
        OR (NEW.billing_district IS DISTINCT FROM OLD.billing_district AND NEW.billing_district IS NOT NULL)
        OR (NEW.billing_city IS DISTINCT FROM OLD.billing_city AND NEW.billing_city IS NOT NULL)
        OR (NEW.billing_state IS DISTINCT FROM OLD.billing_state AND NEW.billing_state IS NOT NULL) THEN
        RAISE EXCEPTION 'Compra %: o faturamento não muda; só pode ser apagado (P5).', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_purchases_guard ON creditos.purchases;
CREATE TRIGGER trg_purchases_guard
    BEFORE UPDATE OR DELETE ON creditos.purchases
    FOR EACH ROW EXECUTE FUNCTION creditos.guard_purchase_change();

-- --------------------------------------------------------
-- creditos.ledger_entries: tipo PURCHASE
-- --------------------------------------------------------
ALTER TABLE creditos.ledger_entries
    ADD COLUMN IF NOT EXISTS purchase_id VARCHAR(36) REFERENCES creditos.purchases (id);

ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_type;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_type CHECK (type IN ('GRANT', 'RESERVE', 'CONFIRM', 'REFUND', 'PURCHASE'));

ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_amount_sign;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_amount_sign CHECK (
        (type = 'GRANT' AND amount > 0)
        OR (type = 'RESERVE' AND amount < 0)
        OR (type = 'CONFIRM' AND amount = 0)
        OR (type = 'REFUND' AND amount > 0)
        OR (type = 'PURCHASE' AND amount > 0)
    );

-- record_id nulo se e somente se GRANT ou PURCHASE
ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_record_only_for_captures;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_record_only_for_captures CHECK ((type IN ('GRANT', 'PURCHASE')) = (record_id IS NULL));

-- purchase_id preenchido se e somente se PURCHASE
ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_purchase_only_for_purchases;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_purchase_only_for_purchases CHECK ((type = 'PURCHASE') = (purchase_id IS NOT NULL));

-- Barreira final contra crédito em dobro: uma compra credita uma vez
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_one_purchase
    ON creditos.ledger_entries (purchase_id)
    WHERE type = 'PURCHASE';

-- Guarda dos lançamentos: igual à da revisão E-01, mais a conferência do PURCHASE
CREATE OR REPLACE FUNCTION creditos.guard_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    reservation RECORD;
    bought RECORD;
BEGIN
    IF NEW.type = 'GRANT' THEN
        RETURN NEW;
    END IF;

    IF NEW.type = 'PURCHASE' THEN
        SELECT p.status, p.credits, p.organization_id INTO bought
          FROM creditos.purchases p WHERE p.id = NEW.purchase_id;
        IF NOT FOUND OR bought.status <> 'APPROVED' THEN
            RAISE EXCEPTION 'Compra %: só uma compra aprovada credita a carteira.', NEW.purchase_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        IF NEW.amount <> bought.credits THEN
            RAISE EXCEPTION 'Compra %: o crédito (%) deve ser exatamente o comprado (%).', NEW.purchase_id, NEW.amount, bought.credits
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM creditos.wallets w WHERE w.id = NEW.wallet_id AND w.organization_id = bought.organization_id
        ) THEN
            RAISE EXCEPTION 'Compra %: a carteira não é da organização que comprou.', NEW.purchase_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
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

-- Lançamentos PURCHASE impedem voltar (o extrato é imutável): a volta só funciona sem compras creditadas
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

DROP INDEX IF EXISTS creditos.uq_ledger_one_purchase;
ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_purchase_only_for_purchases;
ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_record_only_for_captures;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_record_only_for_captures CHECK ((type = 'GRANT') = (record_id IS NULL));
ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_amount_sign;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_amount_sign CHECK (
        (type = 'GRANT' AND amount > 0)
        OR (type = 'RESERVE' AND amount < 0)
        OR (type = 'CONFIRM' AND amount = 0)
        OR (type = 'REFUND' AND amount > 0)
    );
ALTER TABLE creditos.ledger_entries DROP CONSTRAINT IF EXISTS ck_ledger_type;
ALTER TABLE creditos.ledger_entries
    ADD CONSTRAINT ck_ledger_type CHECK (type IN ('GRANT', 'RESERVE', 'CONFIRM', 'REFUND'));
ALTER TABLE creditos.ledger_entries DROP COLUMN IF EXISTS purchase_id;

DROP TABLE IF EXISTS creditos.purchases;
DROP FUNCTION IF EXISTS creditos.guard_purchase_change();
DROP TABLE IF EXISTS creditos.credit_packages;
