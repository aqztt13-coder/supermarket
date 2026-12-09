import type { DashboardSummaryResponse } from '../../shared/types/domain';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { DashboardRepository } from '../repositories/dashboard.repository';

export class DashboardService {
  private readonly dashboardRepo: DashboardRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter, schemaVersion: number) {
    this.dashboardRepo = new DashboardRepository(db, schemaVersion);
    this.auditRepo = new AuditRepository(db);
  }

  public getSummary(): DashboardSummaryResponse {
    return {
      metrics: this.dashboardRepo.getMetrics(),
      weeklyFlow: this.dashboardRepo.getWeeklyFlow(),
      recentAuditLogs: this.auditRepo.getRecent(8),
      systemHealth: this.dashboardRepo.getSystemHealth(),
    };
  }
}
