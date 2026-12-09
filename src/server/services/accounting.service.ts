import type { OperationalAccountingReport } from '../../shared/types/finance';
import type { DatabaseAdapter } from '../database/types';
import { AccountingRepository } from '../repositories/accounting.repository';

export class AccountingService {
  private readonly repo: AccountingRepository;

  constructor(db: DatabaseAdapter) {
    this.repo = new AccountingRepository(db);
  }

  public getOperationalReport(options?: {
    fromDate?: string;
    toDate?: string;
  }): OperationalAccountingReport {
    return this.repo.getOperationalReport(options);
  }
}
