/** REQ 05: o pacote não existe ou foi desativado entre a tela e o envio. */
export class PackageNotFoundError extends Error {
  constructor() {
    super('Pacote de créditos não encontrado ou indisponível. Atualize a página e escolha outro pacote.');
    this.name = 'PackageNotFoundError';
  }
}

/** A compra não existe, é de outra organização ou a pessoa não pode vê-la (404, padrão D02). */
export class PurchaseNotFoundError extends Error {
  constructor() {
    super('Compra não encontrada.');
    this.name = 'PurchaseNotFoundError';
  }
}

/** Dado de faturamento inválido (Apêndice A). `field` diz qual campo corrigir. */
export class BillingValidationError extends Error {
  constructor(
    public readonly field: string,
    message: string
  ) {
    super(message);
    this.name = 'BillingValidationError';
  }
}

/** A compra já foi aprovada, cancelada ou expirou: não muda mais (409). */
export class PurchaseNotPendingError extends Error {
  constructor(public readonly status: string) {
    super(
      status === 'APPROVED'
        ? 'Esta compra já foi confirmada e os créditos já estão na carteira.'
        : status === 'CANCELLED'
          ? 'Esta compra foi cancelada. Faça uma nova compra.'
          : 'Esta compra não está mais aguardando pagamento.'
    );
    this.name = 'PurchaseNotPendingError';
  }
}

/** A validade do PIX passou (409). */
export class PurchaseExpiredError extends Error {
  constructor() {
    super('A compra expirou; faça uma nova.');
    this.name = 'PurchaseExpiredError';
  }
}

/** D89: os créditos da compra levariam o saldo acima do teto da carteira (409). */
export class BalanceCeilingError extends Error {
  constructor(
    public readonly balance: number,
    public readonly max: number
  ) {
    super(`A carteira tem ${balance} créditos e não pode passar de ${max}. Escolha um pacote menor.`);
    this.name = 'BalanceCeilingError';
  }
}
