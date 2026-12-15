import { ICreditPackageCatalog } from '../domain/CreditPackage';
import { IPurchaseRepository } from '../domain/IPurchaseRepository';
import { IPaymentMethodGateway } from '../domain/IPaymentMethodGateway';
import { IWalletRepository } from '../domain/IWalletRepository';
import { MAX_BALANCE } from '../domain/LedgerEntry';
import { parseBillingDetails } from '../domain/BillingDetails';
import { BalanceCeilingError, PackageNotFoundError } from '../domain/PurchaseErrors';
import { toPurchaseView, PurchaseView } from './purchaseView';

export interface CreatePurchaseDTO {
  /** Organização ativa: a carteira que recebe os créditos (P2). credits:purchase já conferido na rota. */
  organizationId: string;
  buyerId: string;
  packageId: unknown;
  billing: unknown;
}

/**
 * REQ 05 e 06 (P1, P2, P4, SOLID — S): cria a compra PENDING com a cópia do pacote e a validade,
 * e pede ao meio de pagamento as instruções (PIX copia e cola e QR Code). Nada é creditado aqui.
 */
export class CreatePurchaseUseCase {
  constructor(
    private readonly catalog: ICreditPackageCatalog,
    private readonly purchases: IPurchaseRepository,
    private readonly wallet: Pick<IWalletRepository, 'getBalance'>,
    private readonly gateway: IPaymentMethodGateway,
    private readonly options: { expirationMinutes: number },
    private readonly clock: () => Date = () => new Date()
  ) {}

  public async execute(dto: CreatePurchaseDTO): Promise<PurchaseView> {
    // Faturamento primeiro: o erro aponta o campo a corrigir (400)
    const billing = parseBillingDetails(dto.billing);
    if (typeof dto.packageId !== 'string') throw new PackageNotFoundError();
    const pkg = await this.catalog.findActiveById(dto.packageId);
    if (!pkg) throw new PackageNotFoundError();

    // D89: recusa já na criação uma compra que levaria o saldo acima do teto
    const balance = await this.wallet.getBalance(dto.organizationId);
    if (balance + pkg.credits > MAX_BALANCE) throw new BalanceCeilingError(balance, MAX_BALANCE);

    const now = this.clock();
    const payment = await this.gateway.start({ totalCents: pkg.totalCents });
    const purchase = await this.purchases.create({
      organizationId: dto.organizationId,
      buyerId: dto.buyerId,
      packageId: pkg.id,
      packageName: pkg.name,
      credits: pkg.credits,
      pricePerCreditCents: pkg.pricePerCreditCents,
      totalCents: pkg.totalCents,
      billing,
      paymentMethod: this.gateway.method,
      payment,
      expiresAt: new Date(now.getTime() + this.options.expirationMinutes * 60_000),
    });
    return toPurchaseView(purchase, now, await this.gateway.instructions(purchase));
  }
}
