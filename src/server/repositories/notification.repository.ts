import type { NotificationItem } from '../../shared/types/domain';
import type { DatabaseAdapter } from '../database/types';
import { InventoryRepository } from './inventory.repository';
import { StoreRepository } from './store.repository';

export class NotificationRepository {
  private readonly inventoryRepo: InventoryRepository;

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly storeRepo: StoreRepository
  ) {
    this.inventoryRepo = new InventoryRepository(db);
  }

  public getActiveNotifications(): NotificationItem[] {
    const items: NotificationItem[] = [];
    const now = new Date().toISOString();
    const store = this.storeRepo.getSettings();
    const alerts = this.inventoryRepo.getAlerts();

    if (alerts.expiredBatches.length > 0) {
      items.push({
        id: 'expired-batches-alert',
        severity: 'warning',
        titleAr: 'تنبيه دفعات منتهية الصلاحية',
        messageAr: `يوجد ${alerts.expiredBatches.length} دفعة منتهية الصلاحية ما زالت مسجلة في المخزون وتتطلب إتلافاً فورياً.`,
        targetModule: 'inventory',
        createdAt: now,
      });
    }

    if (alerts.expiringSoonBatches.length > 0) {
      items.push({
        id: 'expiring-soon-batches-alert',
        severity: 'warning',
        titleAr: 'منتجات تقترب صلاحيتها من الانتهاء',
        messageAr: `يوجد ${alerts.expiringSoonBatches.length} دفعة تنتهي صلاحيتها خلال ${alerts.expiryAlertDays} يوماً أو أقل.`,
        targetModule: 'inventory',
        createdAt: now,
      });
    }

    if (alerts.lowStockProducts.length > 0) {
      items.push({
        id: 'low-stock-alert',
        severity: 'warning',
        titleAr: 'تنبيه نقص المخزون وإعادة الطلب',
        messageAr: `يوجد ${alerts.lowStockProducts.length} صنف وصل إلى الحد الأدنى أو نفد من المخزون.`,
        targetModule: 'inventory',
        createdAt: now,
      });
    }

    if (alerts.overstockProducts.length > 0) {
      items.push({
        id: 'overstock-alert',
        severity: 'info',
        titleAr: 'تنبيه فائض في المخزون',
        messageAr: `يوجد ${alerts.overstockProducts.length} صنف تجاوز الحد الأقصى المحدد للتخزين.`,
        targetModule: 'inventory',
        createdAt: now,
      });
    }

    if (!store.phone || !store.address) {
      items.push({
        id: 'store-profile-incomplete',
        severity: 'info',
        titleAr: 'استكمال بيانات المتجر',
        messageAr: 'يرجى إضافة رقم الهاتف وعنوان المتجر في الإعدادات لتظهر تلقائياً على الفواتير.',
        targetModule: 'settings',
        createdAt: store.updatedAt || now,
      });
    }

    const openSessions = this.db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM cash_sessions WHERE status = 'open';"
    );
    if (Number(openSessions?.count ?? 0) === 0) {
      items.push({
        id: 'no-open-cash-session',
        severity: 'info',
        titleAr: 'لا توجد وردية صندوق مفتوحة',
        messageAr: 'لم يتم فتح أي وردية صندوق حالياً. ستتطلب عمليات البيع النقدي فتح وردية جديدة.',
        targetModule: 'cash_register',
        createdAt: now,
      });
    }

    const integrity = this.db.checkIntegrity();
    if (integrity.ok) {
      items.push({
        id: 'db-integrity-ok',
        severity: 'success',
        titleAr: 'قاعدة البيانات المحلية سليمة',
        messageAr: 'تم التحقق من سلامة الجداول والقيود المرجعية المحلية بنجاح.',
        targetModule: 'dashboard',
        createdAt: now,
      });
    }

    return items;
  }
}
