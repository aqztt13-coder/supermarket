import fs from 'node:fs';
import type { UnitRecord } from '../../shared/types/catalog';
import type { StoreSettings, UserProfile } from '../../shared/types/domain';
import type {
  DocumentSequenceRecord,
  StorageProtectionInfo,
} from '../../shared/types/settingsBackup';
import type {
  CreateUnitInput,
  UpdateDocumentSequenceInput,
  UpdateUnitInput,
  UploadStoreLogoInput,
} from '../../shared/validation/settingsBackup.schema';
import type { UpdateStoreSettingsInput } from '../../shared/validation/store.schema';
import type { DataPaths } from '../config/paths';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { SequenceRepository } from '../repositories/sequence.repository';
import { StoreRepository } from '../repositories/store.repository';
import { UnitRepository } from '../repositories/unit.repository';
import { assertPermission } from '../security/permissions';
import { LocalMediaService } from './media.service';

export class StoreService {
  private readonly storeRepo: StoreRepository;
  private readonly sequenceRepo: SequenceRepository;
  private readonly unitRepo: UnitRepository;
  private readonly auditRepo: AuditRepository;
  private readonly mediaService: LocalMediaService | null;

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly paths?: DataPaths
  ) {
    this.storeRepo = new StoreRepository(db);
    this.sequenceRepo = new SequenceRepository(db);
    this.unitRepo = new UnitRepository(db);
    this.auditRepo = new AuditRepository(db);
    this.mediaService = paths ? new LocalMediaService(paths) : null;
  }

  public getSettings(): StoreSettings {
    return this.storeRepo.getSettings();
  }

  public updateSettings(input: UpdateStoreSettingsInput, actor: UserProfile): StoreSettings {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية تعديل إعدادات المتجر.');
    const before = this.storeRepo.getSettings();
    const updated = this.storeRepo.updateSettings(input, actor.id);

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'store.settings_updated',
      actionLabelAr: 'تحديث الإعدادات',
      moduleCode: 'settings',
      entityType: 'store_settings',
      entityId: '1',
      summaryAr: `تم تحديث بيانات وإعدادات المتجر "${updated.storeName}"`,
      before: {
        storeName: before.storeName,
        phone: before.phone,
        email: before.email,
        city: before.city,
        defaultTaxRateBps: before.defaultTaxRateBps,
        lowStockThresholdDefault: before.lowStockThresholdDefault,
        negativeStockPolicy: before.negativeStockPolicy,
        expiryWarningDays: before.expiryWarningDays,
        defaultTheme: before.defaultTheme,
      },
      after: {
        storeName: updated.storeName,
        phone: updated.phone,
        email: updated.email,
        city: updated.city,
        defaultTaxRateBps: updated.defaultTaxRateBps,
        lowStockThresholdDefault: updated.lowStockThresholdDefault,
        negativeStockPolicy: updated.negativeStockPolicy,
        expiryWarningDays: updated.expiryWarningDays,
        defaultTheme: updated.defaultTheme,
      },
    });

    return updated;
  }

  public uploadStoreLogo(input: UploadStoreLogoInput, actor: UserProfile): StoreSettings {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية تغيير شعار المتجر.');
    if (!this.mediaService) {
      throw new Error('خدمة الوسائط المحلية غير مهيأة.');
    }
    const before = this.storeRepo.getSettings();
    const filename = this.mediaService.saveStoreLogo(input);
    const updated = this.storeRepo.setLogoFilename(filename, actor.id);
    if (before.logoFilename && before.logoFilename !== filename) {
      this.mediaService.deleteStoreLogo(before.logoFilename);
    }

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'store.logo_updated',
      actionLabelAr: 'تحديث شعار المتجر',
      moduleCode: 'settings',
      entityType: 'store_settings',
      entityId: '1',
      summaryAr: `تم رفع شعار جديد للمتجر "${updated.storeName}"`,
      after: { logoFilename: filename },
    });

    return updated;
  }

  public removeStoreLogo(actor: UserProfile): StoreSettings {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية إزالة شعار المتجر.');
    const before = this.storeRepo.getSettings();
    const updated = this.storeRepo.setLogoFilename(null, actor.id);
    if (before.logoFilename && this.mediaService) {
      this.mediaService.deleteStoreLogo(before.logoFilename);
    }

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'store.logo_removed',
      actionLabelAr: 'إزالة شعار المتجر',
      moduleCode: 'settings',
      entityType: 'store_settings',
      entityId: '1',
      summaryAr: `تمت إزالة شعار المتجر "${updated.storeName}"`,
    });

    return updated;
  }

  public resolveStoreLogo(filename: string): { fullPath: string; contentType: string } | null {
    return this.mediaService ? this.mediaService.resolveStoreLogoFile(filename) : null;
  }

  // Document Sequences
  public listSequences(actor: UserProfile): DocumentSequenceRecord[] {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية عرض إعدادات ترقيم الفواتير.');
    return this.sequenceRepo.listAll();
  }

  public updateSequence(
    docType: string,
    input: UpdateDocumentSequenceInput,
    actor: UserProfile
  ): DocumentSequenceRecord {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية تعديل تسلسل الفواتير.');
    const updated = this.sequenceRepo.updateSequence(docType, input);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'settings.sequence_updated',
      actionLabelAr: 'تحديث ترقيم المستندات',
      moduleCode: 'settings',
      entityType: 'document_sequences',
      entityId: docType,
      summaryAr: `تم تحديث ترقيم "${updated.labelAr}" ليصبح التالي ${updated.nextPreview}`,
      after: {
        prefix: updated.prefix,
        currentNumber: updated.currentNumber,
        paddingLength: updated.paddingLength,
        resetPolicy: updated.resetPolicy,
      },
    });
    return updated;
  }

  // Product Units Management
  public listUnits(actor: UserProfile): UnitRecord[] {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية إدارة وحدات القياس.');
    return this.unitRepo.listAllIncludingInactive();
  }

  public createUnit(input: CreateUnitInput, actor: UserProfile): UnitRecord {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية إضافة وحدات قياس جديدة.');
    const created = this.unitRepo.create(input);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'settings.unit_created',
      actionLabelAr: 'إضافة وحدة قياس',
      moduleCode: 'settings',
      entityType: 'units',
      entityId: String(created.id),
      summaryAr: `تمت إضافة وحدة القياس "${created.nameAr}" (${created.symbolAr})`,
      after: { code: created.code, nameAr: created.nameAr, allowsDecimal: created.allowsDecimal },
    });
    return created;
  }

  public updateUnit(id: number, input: UpdateUnitInput, actor: UserProfile): UnitRecord {
    assertPermission(actor, 'settings.manage', 'ليست لديك صلاحية تعديل وحدات القياس.');
    const updated = this.unitRepo.update(id, input);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'settings.unit_updated',
      actionLabelAr: 'تعديل وحدة قياس',
      moduleCode: 'settings',
      entityType: 'units',
      entityId: String(updated.id),
      summaryAr: `تم تحديث وحدة القياس "${updated.nameAr}" (${updated.isActive ? 'نشطة' : 'معطلة'})`,
      after: { nameAr: updated.nameAr, symbolAr: updated.symbolAr, isActive: updated.isActive },
    });
    return updated;
  }

  public getStorageProtectionInfo(schemaVersion: number): StorageProtectionInfo {
    const settings = this.storeRepo.getSettings();
    const integrity = this.db.checkIntegrity();
    const dbPath = this.db.filePath !== ':memory:' ? this.db.filePath : this.paths?.databaseFile ?? ':memory:';
    let databaseSizeBytes = 0;
    if (dbPath !== ':memory:' && fs.existsSync(dbPath)) {
      try {
        databaseSizeBytes = fs.statSync(dbPath).size;
      } catch {
        databaseSizeBytes = 0;
      }
    }

    const defaultBackupsDir = this.paths?.backupsDir ?? '';
    const activeBackupsDir = settings.backupCustomDir?.trim() || defaultBackupsDir;

    return {
      dataDir: this.paths?.dataDir ?? '',
      databaseFile: dbPath,
      defaultBackupsDir,
      activeBackupsDir,
      mediaStoreDir: this.paths?.mediaStoreDir ?? '',
      windowsProductionTemplate:
        this.paths?.windowsProductionTemplate ?? '%LOCALAPPDATA%/MarketPro/data/',
      databaseSizeBytes,
      schemaVersion,
      driverName: this.db.driverName,
      journalMode: integrity.journalMode,
      foreignKeysEnabled: integrity.foreignKeysEnabled,
      integrityOk: integrity.ok,
    };
  }
}
