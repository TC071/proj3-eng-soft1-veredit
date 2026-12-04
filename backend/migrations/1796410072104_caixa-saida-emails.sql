-- ========================================================
-- RS-01.1: caixa de saída de e-mails (C05, ADR 8)
-- Os casos de uso gravam o e-mail aqui (status PENDING) e respondem na hora;
-- o EmailOutboxWorker envia em segundo plano, tenta de novo quando o provedor
-- falha e deixa o histórico de cada envio nesta tabela.
--
--   template         nome do template (ex.: passwordReset, passwordChanged)
--   payload          dados do template. O worker apaga os campos sensíveis
--                    (como o link de redefinição de senha) assim que envia
--   status           PENDING  aguardando envio (ou nova tentativa)
--                    SENDING  pego por um worker (locked_at marca quando)
--                    SENT     enviado
--                    FAILED   desistiu depois do número máximo de tentativas
--   attempts         quantas tentativas de envio já foram feitas
--   next_attempt_at  quando o e-mail pode ser pego de novo
--   locked_at        quando um worker pegou o e-mail; um SENDING antigo é de
--                    um processo que caiu no meio e volta para a fila
-- ========================================================

-- Up Migration

CREATE TABLE identidade.email_outbox (
    id VARCHAR(36) PRIMARY KEY,
    recipient VARCHAR(255) NOT NULL,
    template VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    locked_at TIMESTAMP WITH TIME ZONE,
    last_error TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_email_outbox_status_next_attempt
    ON identidade.email_outbox (status, next_attempt_at);

-- Down Migration

DROP TABLE IF EXISTS identidade.email_outbox;
