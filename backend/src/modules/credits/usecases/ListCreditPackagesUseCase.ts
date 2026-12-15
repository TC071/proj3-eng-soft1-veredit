import { CreditPackage, ICreditPackageCatalog } from '../domain/CreditPackage';

/** REQ 05 (Tela 9, SOLID — S): pacotes ativos à venda, na ordem de exibição. */
export class ListCreditPackagesUseCase {
  constructor(private readonly catalog: ICreditPackageCatalog) {}

  public async execute(): Promise<CreditPackage[]> {
    return this.catalog.listActive();
  }
}
