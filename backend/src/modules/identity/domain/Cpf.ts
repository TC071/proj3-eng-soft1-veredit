/**
 * CPF (D62): guardado só com os 11 dígitos. O banco confere o mesmo formato e os dígitos
 * verificadores (identidade.cpf_valido); a aplicação confere antes para responder com uma
 * mensagem clara. A regra mora em shared/domain/cpf.ts, usada também pelo faturamento da
 * compra de créditos; este arquivo só reexporta, para não mudar quem já importa daqui.
 */
export { normalizeCpf, isValidCpf } from '../../../shared/domain/cpf';
