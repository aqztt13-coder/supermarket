import type { UserProfile } from '../../shared/types/domain';
import type {
  CashRegisterOverviewResponse,
  CashSessionDetail,
  CashSessionSummary,
} from '../../shared/types/finance';
import { formatIQD } from '../../shared/utils/formatters';
import type {
  CloseCashSessionInput,
  CreateCashMovementInput,
  OpenCashSessionInput,
  ReopenCashSessionInput,
} from '../../shared/validation/finance.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { CashRegisterRepository } from '../repositories/cashRegister.repository';

export class CashRegisterService {
  private readonly repo: CashRegisterRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter) {
    this.repo = new CashRegisterRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public getOverview(actor: UserProfile): CashRegisterOverviewResponse {
    return this.repo.getOverview(actor);
  }

  public listSessions(filters?: {
    status?: 'all' | 'open' | 'closed';
    fromDate?: string;
    toDate?: string;
    cashierId?: number;
    limit?: number;
  }): CashSessionSummary[] {
    return this.repo.listSessions(filters);
  }

  public getSessionDetail(sessionId: number, actor: UserProfile): CashSessionDetail | null {
    return this.repo.getSessionDetail(sessionId, actor);
  }

  public openSession(input: OpenCashSessionInput, actor: UserProfile): CashSessionDetail {
    const detail = this.repo.openSession(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'cash.session_open',
      actionLabelAr: 'فتح وردية صندوق',
      entityType: 'cash_sessions',
      entityId: String(detail.id),
      summaryAr: `تم فتح وردية الصندوق ${detail.sessionNumber} برصيد افتتاحي ${formatIQD(detail.breakdown.openingBalanceIqd)}`,
    });
    return detail;
  }

  public recordManualMovement(
    sessionId: number,
    input: CreateCashMovementInput,
    actor: UserProfile
  ): CashSessionDetail {
    const detail = this.repo.recordManualMovement(sessionId, input, actor);
    const isDeposit = input.movementType === 'in';
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: isDeposit ? 'cash.deposit' : 'cash.withdrawal',
      actionLabelAr: isDeposit ? 'إيداع نقدي في الصندوق' : 'سحب نقدي من الصندوق',
      entityType: 'cash_sessions',
      entityId: String(detail.id),
      summaryAr: `${isDeposit ? 'إيداع' : 'سحب'} مبلغ ${formatIQD(input.amountIqd)} في الوردية ${detail.sessionNumber} — ${input.notes}`,
    });
    return detail;
  }

  public closeSession(
    sessionId: number,
    input: CloseCashSessionInput,
    actor: UserProfile
  ): CashSessionDetail {
    const detail = this.repo.closeSession(sessionId, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'cash.session_close',
      actionLabelAr: 'إغلاق ومطابقة وردية صندوق',
      entityType: 'cash_sessions',
      entityId: String(detail.id),
      summaryAr: `تم إغلاق الوردية ${detail.sessionNumber} — المتوقع: ${formatIQD(detail.breakdown.expectedClosingIqd)} · الفعلي: ${formatIQD(detail.breakdown.actualClosingIqd ?? 0)} · الحالة: ${detail.breakdown.reconciliationLabelAr}`,
    });
    return detail;
  }

  public reopenSession(
    sessionId: number,
    input: ReopenCashSessionInput,
    actor: UserProfile
  ): CashSessionDetail {
    const detail = this.repo.reopenSession(sessionId, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'cash.session_reopen',
      actionLabelAr: 'إعادة فتح وردية صندوق مغلقة',
      entityType: 'cash_sessions',
      entityId: String(detail.id),
      summaryAr: `تم إعادة فتح الوردية ${detail.sessionNumber} بإذن مخوّل — السبب: ${input.reasonAr}`,
    });
    return detail;
  }
}
