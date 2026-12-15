export interface PixPayloadInput {
  /** Chave PIX do recebedor (e-mail, CPF/CNPJ, telefone ou chave aleatória) */
  key: string;
  /** Até 25 caracteres (o builder tira acentos e corta) */
  receiverName: string;
  /** Até 15 caracteres */
  receiverCity: string;
  amountCents: number;
  /** Identificador da transação: até 25 letras e números */
  transactionId: string;
}

/**
 * REQ 06 (P4, SOLID — S): monta o "copia e cola" do PIX estático (BR Code, padrão EMV do Banco
 * Central). Função pura: sem rede nem relógio, testável com vetores conhecidos.
 */
export interface IPixPayloadBuilder {
  build(input: PixPayloadInput): string;
}
