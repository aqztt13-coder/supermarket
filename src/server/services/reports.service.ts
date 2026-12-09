import type {
  FinancialBIReport,
  InventoryAnalyticsBIReport,
  ProfitBIReport,
  PurchaseBIReport,
  ReportFilterOptionsResponse,
  ReportFilterParams,
  SalesAnalyticsBIReport,
} from '../../shared/types/reports';
import type { DatabaseAdapter } from '../database/types';
import { ReportsRepository } from '../repositories/reports.repository';

export class ReportsService {
  private readonly repo: ReportsRepository;

  constructor(db: DatabaseAdapter) {
    this.repo = new ReportsRepository(db);
  }

  public getFilterOptions(): ReportFilterOptionsResponse {
    return this.repo.getFilterOptions();
  }

  public getSalesAnalytics(filters?: ReportFilterParams): SalesAnalyticsBIReport {
    return this.repo.getSalesAnalytics(filters);
  }

  public getInventoryAnalytics(filters?: ReportFilterParams): InventoryAnalyticsBIReport {
    return this.repo.getInventoryAnalytics(filters);
  }

  public getProfitReport(filters?: ReportFilterParams): ProfitBIReport {
    return this.repo.getProfitReport(filters);
  }

  public getPurchaseReport(filters?: ReportFilterParams): PurchaseBIReport {
    return this.repo.getPurchaseReport(filters);
  }

  public getFinancialReport(filters?: ReportFilterParams): FinancialBIReport {
    return this.repo.getFinancialReport(filters);
  }
}
