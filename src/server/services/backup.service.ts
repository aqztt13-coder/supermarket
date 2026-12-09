import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { UserProfile } from '../../shared/types/domain';
import type {
  BackupInspectionSummary,
  BackupOverviewResponse,
  BackupRecord,
  BackupTriggerType,
  RestoreBackupResult,
} from '../../shared/types/settingsBackup';
import {
  formatBytesAr,
  generateBackupFilename,
  validateBackupFileExtension,
} from '../../shared/utils/portabilityUtils';
import type {
  InspectUploadedBackupInput,
  RestoreBackupInput,
  UpdateBackupScheduleInput,
} from '../../shared/validation/settingsBackup.schema';
import { assertConfinedPath, type DataPaths } from '../config/paths';
import { runMigrations } from '../database/migrations';
import { seedSystemDefaults } from '../database/seed';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { BackupRepository } from '../repositories/backup.repository';
import { StoreRepository } from '../repositories/store.repository';
import { verifyPassword } from '../security/password';
import { assertPermission } from '../security/permissions';
import { AuthServiceError } from './auth.service';
import { StoreService } from './store.service';

const SQLITE_HEADER_MAGIC = 'SQLite format 3\0';
const MAX_UPLOAD_BACKUP_BYTES = 80 * 1024 * 1024; // 80 MB

const REQUIRED_MARKET_PRO_TABLES = [
  'schema_migrations',
  'roles',
  'permissions',
  'users',
  'store_settings',
  'categories',
  'units',
  'products',
  'suppliers',
  'customers',
  'purchase_invoices',
  'sales_invoices',
  'cash_sessions',
  'expenses',
  'audit_logs',
  'document_sequences',
];

const BLOCKED_SYSTEM_PATHS = ['/etc', '/proc', '/sys', '/dev', '/boot', 'c:\\windows'];

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

function removeWalSidecars(dbFilePath: string): void {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const sidecar = `${dbFilePath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      try {
        fs.unlinkSync(sidecar);
      } catch {
        // Ignore if already removed
      }
    }
  }
}

export class BackupService {
  private readonly backupRepo: BackupRepository;
  private readonly storeRepo: StoreRepository;
  private readonly storeService: StoreService;
  private readonly auditRepo: AuditRepository;
  private currentSchemaVersion: number;

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly paths: DataPaths,
    schemaVersion: number
  ) {
    this.backupRepo = new BackupRepository(db);
    this.storeRepo = new StoreRepository(db);
    this.storeService = new StoreService(db, paths);
    this.auditRepo = new AuditRepository(db);
    this.currentSchemaVersion = schemaVersion;
  }

  public resolveTargetBackupDir(customDir?: string | null): string {
    const raw = (customDir ?? this.storeRepo.getSettings().backupCustomDir ?? '').trim();
    if (!raw) {
      fs.mkdirSync(this.paths.backupsDir, { recursive: true });
      return this.paths.backupsDir;
    }

    if (raw.includes('\0')) {
      throw new AuthServiceError('مسار مجلد النسخ الاحتياطي غير صالح.', 400, 'INVALID_BACKUP_DIR');
    }

    const resolved = path.resolve(raw);
    const lower = resolved.toLowerCase();
    for (const blocked of BLOCKED_SYSTEM_PATHS) {
      if (lower === blocked || lower.startsWith(`${blocked}${path.sep}`)) {
        throw new AuthServiceError(
          'لا يُسمح باختيار مجلد نظام حساس كموقع للنسخ الاحتياطي.',
          400,
          'RESTRICTED_BACKUP_DIR'
        );
      }
    }

    try {
      fs.mkdirSync(resolved, { recursive: true });
      fs.accessSync(resolved, fs.constants.W_OK | fs.constants.R_OK);
    } catch {
      throw new AuthServiceError(
        `تعذر الوصول إلى مجلد النسخ الاحتياطي المحدد أو الكتابة فيه: ${resolved}`,
        400,
        'UNWRITABLE_BACKUP_DIR'
      );
    }

    return resolved;
  }

  public getOverview(actor: UserProfile): BackupOverviewResponse {
    assertPermission(
      actor,
      ['backup.manage', 'backup.restore'],
      'ليست لديك صلاحية عرض سجل النسخ الاحتياطي.'
    );
    const settings = this.storeRepo.getSettings();
    const storageInfo = this.storeService.getStorageProtectionInfo(this.currentSchemaVersion);
    const backups = this.backupRepo.listAll(100);

    return {
      activeBackupsDir: settings.backupCustomDir?.trim() || this.paths.backupsDir,
      defaultBackupsDir: this.paths.backupsDir,
      autoBackupEnabled: settings.autoBackupEnabled,
      autoBackupIntervalMinutes: settings.autoBackupIntervalMinutes,
      autoBackupRetentionCount: settings.autoBackupRetentionCount,
      lastAutoBackupAt: settings.lastAutoBackupAt,
      backups,
      storageInfo,
    };
  }

  public updateSchedule(input: UpdateBackupScheduleInput, actor: UserProfile): BackupOverviewResponse {
    assertPermission(actor, 'backup.manage', 'ليست لديك صلاحية تعديل جدولة أو مسار النسخ الاحتياطي.');
    const normalizedDir = input.backupCustomDir?.trim() || null;
    if (normalizedDir) {
      this.resolveTargetBackupDir(normalizedDir);
    }

    const updated = this.storeRepo.updateBackupSchedule(
      {
        ...input,
        backupCustomDir: normalizedDir,
      },
      actor.id
    );

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'backup.schedule_updated',
      actionLabelAr: 'تحديث جدولة النسخ الاحتياطي',
      moduleCode: 'backup',
      entityType: 'store_settings',
      entityId: '1',
      summaryAr: updated.autoBackupEnabled
        ? `تم تفعيل النسخ التلقائي كل ${updated.autoBackupIntervalMinutes} دقيقة مع الاحتفاظ بـ ${updated.autoBackupRetentionCount} نسخة`
        : 'تم إيقاف النسخ الاحتياطي التلقائي المجدول',
      after: {
        autoBackupEnabled: updated.autoBackupEnabled,
        autoBackupIntervalMinutes: updated.autoBackupIntervalMinutes,
        autoBackupRetentionCount: updated.autoBackupRetentionCount,
        backupCustomDir: updated.backupCustomDir,
      },
    });

    return this.getOverview(actor);
  }

  /**
   * Creates a consistent WAL-safe SQLite snapshot, computes SHA-256, immediately validates
   * integrity, logs metadata in backup_records + audit_logs, and prunes old scheduled generations.
   */
  public createBackup(
    options: {
      triggerType: BackupTriggerType;
      notesAr?: string | null;
      overrideDir?: string | null;
    },
    actor: UserProfile | null
  ): BackupRecord {
    if (actor && options.triggerType === 'manual') {
      assertPermission(actor, 'backup.manage', 'ليست لديك صلاحية إنشاء نسخة احتياطية.');
    }

    const targetDir = options.overrideDir
      ? this.resolveTargetBackupDir(options.overrideDir)
      : options.triggerType === 'pre_restore'
        ? this.resolveTargetBackupDir(this.paths.backupsDir)
        : this.resolveTargetBackupDir();

    let filename = generateBackupFilename(options.triggerType);
    let destPath = assertConfinedPath(targetDir, filename);
    if (fs.existsSync(destPath)) {
      const uniqueSuffix = crypto.randomBytes(2).toString('hex');
      filename = filename.replace(/\.sqlite$/i, `_${uniqueSuffix}.sqlite`);
      destPath = assertConfinedPath(targetDir, filename);
    }

    this.db.backupToFile(destPath);

    // Immediately verify integrity & structure of the newly generated snapshot
    const inspection = this.inspectBackupFile(destPath, filename);
    if (!inspection.valid) {
      try {
        fs.unlinkSync(destPath);
      } catch {
        // Ignore cleanup error
      }
      throw new AuthServiceError(
        inspection.errorAr || 'فشل التحقق من سلامة النسخة الاحتياطية بعد إنشائها.',
        500,
        'BACKUP_VERIFICATION_FAILED'
      );
    }

    const now = new Date().toISOString();
    const record = this.backupRepo.createRecord({
      filename,
      filePath: destPath,
      triggerType: options.triggerType,
      sizeBytes: inspection.sizeBytes,
      sha256: inspection.sha256,
      schemaVersion: inspection.schemaVersion || this.currentSchemaVersion,
      status: 'verified',
      verifiedAt: now,
      notesAr: options.notesAr?.trim() || null,
      createdBy: actor?.id ?? null,
      createdByName: actor?.fullName ?? 'النظام التلقائي',
    });

    if (options.triggerType === 'scheduled') {
      this.storeRepo.touchLastAutoBackup(now);
      const retention = this.storeRepo.getSettings().autoBackupRetentionCount;
      this.pruneScheduledBackups(retention);
    }

    this.auditRepo.record({
      userId: actor?.id ?? null,
      actorName: actor?.fullName ?? 'النظام التلقائي',
      actionCode: 'backup.created',
      actionLabelAr:
        options.triggerType === 'scheduled'
          ? 'نسخة احتياطية تلقائية'
          : options.triggerType === 'pre_restore'
            ? 'نسخة أمان قبل الاستعادة'
            : 'إنشاء نسخة احتياطية',
      moduleCode: 'backup',
      entityType: 'backup_records',
      entityId: String(record.id),
      summaryAr: `تم إنشاء والتحقق من النسخة الاحتياطية "${filename}" بحجم ${formatBytesAr(record.sizeBytes)}`,
      after: {
        filename: record.filename,
        triggerType: record.triggerType,
        sizeBytes: record.sizeBytes,
        sha256: record.sha256.slice(0, 16),
      },
    });

    return record;
  }

  private pruneScheduledBackups(keepCount: number): void {
    const excess = this.backupRepo.listExcessScheduled(Math.max(1, keepCount));
    for (const old of excess) {
      try {
        if (
          fs.existsSync(old.filePath) &&
          path.resolve(old.filePath) !== path.resolve(this.db.filePath)
        ) {
          fs.unlinkSync(old.filePath);
        }
      } catch {
        // Ignore individual deletion failure
      }
      this.backupRepo.deleteRecord(old.id);
    }
  }

  /**
   * Inspects an arbitrary SQLite candidate file in strict read-only isolation without
   * modifying the live database. Rejects non-SQLite, corrupted, or non-MARKET-PRO databases.
   */
  public inspectBackupFile(filePath: string, displayName?: string): BackupInspectionSummary {
    const filename = displayName || path.basename(filePath);
    const emptyCounts = {
      products: 0,
      categories: 0,
      salesInvoices: 0,
      purchaseInvoices: 0,
      customers: 0,
      suppliers: 0,
      users: 0,
    };

    if (!fs.existsSync(filePath)) {
      return {
        valid: false,
        filename,
        sizeBytes: 0,
        sha256: '',
        integrityOk: false,
        integrityMessages: ['الملف غير موجود على القرص'],
        foreignKeyViolations: 0,
        schemaVersion: 0,
        storeName: null,
        missingRequiredTables: REQUIRED_MARKET_PRO_TABLES,
        counts: emptyCounts,
        errorAr: 'ملف النسخة الاحتياطية غير موجود في المسار المحدد.',
      };
    }

    const stat = fs.statSync(filePath);
    if (stat.size < 4096) {
      return {
        valid: false,
        filename,
        sizeBytes: stat.size,
        sha256: computeFileSha256(filePath),
        integrityOk: false,
        integrityMessages: ['حجم الملف أصغر من قاعدة بيانات SQLite صالحة'],
        foreignKeyViolations: 0,
        schemaVersion: 0,
        storeName: null,
        missingRequiredTables: REQUIRED_MARKET_PRO_TABLES,
        counts: emptyCounts,
        errorAr: 'الملف تالف أو فارغ ولا يمثل قاعدة بيانات SQLite صالحة.',
      };
    }

    // Check 16-byte SQLite header magic bytes before opening
    const fd = fs.openSync(filePath, 'r');
    const headerBuf = Buffer.alloc(16);
    try {
      fs.readSync(fd, headerBuf, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }

    const sha256 = computeFileSha256(filePath);
    if (headerBuf.toString('utf8') !== SQLITE_HEADER_MAGIC) {
      return {
        valid: false,
        filename,
        sizeBytes: stat.size,
        sha256,
        integrityOk: false,
        integrityMessages: ['ترويسة ملف غير مطابقة لصيغة SQLite'],
        foreignKeyViolations: 0,
        schemaVersion: 0,
        storeName: null,
        missingRequiredTables: REQUIRED_MARKET_PRO_TABLES,
        counts: emptyCounts,
        errorAr: 'الملف المختار ليس قاعدة بيانات SQLite صالحة (ترويسة الملف غير مطابقة).',
      };
    }

    let probeDb: DatabaseSync | null = null;
    try {
      probeDb = new DatabaseSync(filePath, { readOnly: true });

      const integrityRows = probeDb
        .prepare('PRAGMA integrity_check;')
        .all() as Array<{ integrity_check: string }>;
      const integrityMessages = integrityRows.map((r) => String(r.integrity_check));
      const integrityOk =
        integrityMessages.length === 1 && integrityMessages[0].toLowerCase() === 'ok';

      const fkRows = probeDb.prepare('PRAGMA foreign_key_check;').all();
      const foreignKeyViolations = fkRows.length;

      const tableRows = probeDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table';")
        .all() as Array<{ name: string }>;
      const existingTables = new Set(tableRows.map((r) => r.name));
      const missingRequiredTables = REQUIRED_MARKET_PRO_TABLES.filter(
        (tbl) => !existingTables.has(tbl)
      );

      if (!integrityOk || foreignKeyViolations > 0 || missingRequiredTables.length > 0) {
        const reason = !integrityOk
          ? `فشل فحص سلامة قاعدة البيانات (${integrityMessages.join(' | ')}).`
          : foreignKeyViolations > 0
            ? `توجد ${foreignKeyViolations} مخالفة في القيود المرجعية داخل ملف النسخة.`
            : `الملف لا يطابق هيكل جداول ماركت برو (جداول ناقصة: ${missingRequiredTables.slice(0, 4).join(', ')}).`;

        return {
          valid: false,
          filename,
          sizeBytes: stat.size,
          sha256,
          integrityOk,
          integrityMessages,
          foreignKeyViolations,
          schemaVersion: 0,
          storeName: null,
          missingRequiredTables,
          counts: emptyCounts,
          errorAr: reason,
        };
      }

      const versionRow = probeDb
        .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations;')
        .get() as { version?: number } | undefined;
      const storeRow = probeDb
        .prepare('SELECT store_name FROM store_settings WHERE id = 1 LIMIT 1;')
        .get() as { store_name?: string } | undefined;

      const countOf = (tableName: string): number => {
        const row = probeDb!.prepare(`SELECT COUNT(*) AS cnt FROM ${tableName};`).get() as
          | { cnt?: number }
          | undefined;
        return Number(row?.cnt ?? 0);
      };

      return {
        valid: true,
        filename,
        sizeBytes: stat.size,
        sha256,
        integrityOk: true,
        integrityMessages,
        foreignKeyViolations: 0,
        schemaVersion: Number(versionRow?.version ?? 0),
        storeName: storeRow?.store_name ?? null,
        missingRequiredTables: [],
        counts: {
          products: countOf('products'),
          categories: countOf('categories'),
          salesInvoices: countOf('sales_invoices'),
          purchaseInvoices: countOf('purchase_invoices'),
          customers: countOf('customers'),
          suppliers: countOf('suppliers'),
          users: countOf('users'),
        },
        errorAr: null,
      };
    } catch {
      return {
        valid: false,
        filename,
        sizeBytes: stat.size,
        sha256,
        integrityOk: false,
        integrityMessages: ['تعذر قراءة بنية SQLite الداخلية'],
        foreignKeyViolations: 0,
        schemaVersion: 0,
        storeName: null,
        missingRequiredTables: REQUIRED_MARKET_PRO_TABLES,
        counts: emptyCounts,
        errorAr: 'الملف تالف ولا يمكن فتحه كقاعدة بيانات SQLite صالحة.',
      };
    } finally {
      if (probeDb) {
        try {
          probeDb.close();
        } catch {
          // Ignore close errors on probe handle
        }
      }
    }
  }

  public verifyBackupRecord(
    backupId: number,
    actor: UserProfile
  ): { record: BackupRecord; inspection: BackupInspectionSummary } {
    assertPermission(
      actor,
      ['backup.manage', 'backup.restore'],
      'ليست لديك صلاحية فحص سلامة النسخ الاحتياطية.'
    );
    const existing = this.backupRepo.findById(backupId);
    if (!existing) {
      throw new AuthServiceError('سجل النسخة الاحتياطية غير موجود.', 404, 'BACKUP_NOT_FOUND');
    }

    if (!fs.existsSync(existing.filePath)) {
      const updated = this.backupRepo.updateStatus(backupId, 'missing', null)!;
      return {
        record: updated,
        inspection: this.inspectBackupFile(existing.filePath, existing.filename),
      };
    }

    const inspection = this.inspectBackupFile(existing.filePath, existing.filename);
    const hashMismatch = Boolean(existing.sha256 && inspection.sha256 !== existing.sha256);
    const isValid = inspection.valid && !hashMismatch;

    if (hashMismatch && inspection.valid) {
      inspection.valid = false;
      inspection.errorAr =
        'تم تعديل ملف النسخة الاحتياطية أو تعرض للتلف بعد إنشائه (بصمة SHA-256 غير مطابقة).';
    }

    const now = new Date().toISOString();
    const updated = this.backupRepo.updateStatus(
      backupId,
      isValid ? 'verified' : 'corrupted',
      isValid ? now : null
    )!;

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'backup.verified',
      actionLabelAr: 'فحص سلامة نسخة احتياطية',
      moduleCode: 'backup',
      entityType: 'backup_records',
      entityId: String(backupId),
      summaryAr: isValid
        ? `تم التحقق بنجاح من سلامة النسخة "${existing.filename}"`
        : `تحذير: فشل فحص سلامة النسخة "${existing.filename}"`,
      after: { valid: isValid, hashMismatch },
    });

    return { record: updated, inspection };
  }

  public inspectUploadedBackup(
    input: InspectUploadedBackupInput,
    actor: UserProfile
  ): BackupInspectionSummary {
    assertPermission(
      actor,
      ['backup.manage', 'backup.restore'],
      'ليست لديك صلاحية فحص ملفات النسخ الاحتياطية.'
    );

    if (!validateBackupFileExtension(input.filename)) {
      throw new AuthServiceError(
        'يجب اختيار ملف بامتداد .sqlite أو .db أو .sqlite3 فقط.',
        400,
        'INVALID_BACKUP_EXTENSION'
      );
    }

    const stagedPath = this.stageUploadedBackupBuffer(input.dataBase64);
    try {
      return this.inspectBackupFile(stagedPath, input.filename);
    } finally {
      this.cleanupTempFile(stagedPath);
    }
  }

  public resolveDownloadableBackup(
    backupId: number,
    actor: UserProfile
  ): { fullPath: string; filename: string } {
    assertPermission(
      actor,
      ['backup.manage', 'backup.restore'],
      'ليست لديك صلاحية تنزيل ملفات النسخ الاحتياطية.'
    );
    const record = this.backupRepo.findById(backupId);
    if (!record) {
      throw new AuthServiceError('النسخة الاحتياطية غير موجودة.', 404, 'BACKUP_NOT_FOUND');
    }
    if (!fs.existsSync(record.filePath)) {
      this.backupRepo.updateStatus(backupId, 'missing', null);
      throw new AuthServiceError(
        'ملف النسخة الاحتياطية غير موجود على القرص.',
        404,
        'BACKUP_FILE_MISSING'
      );
    }
    return { fullPath: record.filePath, filename: record.filename };
  }

  public deleteBackup(backupId: number, actor: UserProfile): void {
    assertPermission(actor, 'backup.manage', 'ليست لديك صلاحية حذف النسخ الاحتياطية.');
    const record = this.backupRepo.findById(backupId);
    if (!record) {
      throw new AuthServiceError('النسخة الاحتياطية غير موجودة.', 404, 'BACKUP_NOT_FOUND');
    }

    if (
      fs.existsSync(record.filePath) &&
      path.resolve(record.filePath) !== path.resolve(this.db.filePath)
    ) {
      try {
        fs.unlinkSync(record.filePath);
      } catch {
        // Ignore if file already missing
      }
    }

    this.backupRepo.deleteRecord(backupId);

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'backup.deleted',
      actionLabelAr: 'حذف نسخة احتياطية',
      moduleCode: 'backup',
      entityType: 'backup_records',
      entityId: String(backupId),
      summaryAr: `تم حذف النسخة الاحتياطية "${record.filename}"`,
    });
  }

  /**
   * Safe transactional restore flow:
   * 1. Enforces backup.restore RBAC + verifies current admin password.
   * 2. Validates candidate backup BEFORE touching live DB (rejects corrupt/foreign files cleanly).
   * 3. Automatically creates a pre_restore safety backup of the current working DB.
   * 4. Closes live DB, removes WAL sidecars, replaces DB file, reopens handle in-place.
   * 5. Runs migrations + post-restore PRAGMA integrity_check.
   * 6. Automatically rolls back from safety backup if anything fails after replacement.
   */
  public restoreBackup(input: RestoreBackupInput, actor: UserProfile): RestoreBackupResult {
    assertPermission(actor, 'backup.restore', 'ليست لديك صلاحية استعادة قاعدة البيانات.');

    // Verify admin password for high-impact restore confirmation
    const actorRow = this.db.get<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1;',
      [actor.id]
    );
    if (!actorRow || !verifyPassword(input.confirmAdminPassword, actorRow.password_hash)) {
      throw new AuthServiceError(
        'كلمة مرور التأكيد غير صحيحة. تم إلغاء عملية الاستعادة.',
        401,
        'INVALID_RESTORE_PASSWORD'
      );
    }

    if (this.db.isInMemory) {
      throw new AuthServiceError(
        'عملية الاستعادة تتطلب قاعدة بيانات محلية محفوظة على القرص.',
        400,
        'IN_MEMORY_RESTORE_UNSUPPORTED'
      );
    }

    const liveDbPath = path.resolve(this.db.filePath);
    let sourcePath: string;
    let sourceFilename: string;
    let tempStagedPath: string | null = null;

    if (input.backupId) {
      const record = this.backupRepo.findById(input.backupId);
      if (!record) {
        throw new AuthServiceError('النسخة الاحتياطية المختارة غير موجودة.', 404, 'BACKUP_NOT_FOUND');
      }
      if (!fs.existsSync(record.filePath)) {
        throw new AuthServiceError(
          'ملف النسخة الاحتياطية المختارة غير موجود على القرص.',
          404,
          'BACKUP_FILE_MISSING'
        );
      }
      sourcePath = path.resolve(record.filePath);
      sourceFilename = record.filename;
    } else {
      if (!input.uploadedFilename || !validateBackupFileExtension(input.uploadedFilename)) {
        throw new AuthServiceError(
          'يجب رفع ملف نسخة احتياطية بامتداد .sqlite أو .db أو .sqlite3 فقط.',
          400,
          'INVALID_BACKUP_EXTENSION'
        );
      }
      tempStagedPath = this.stageUploadedBackupBuffer(input.uploadedDataBase64!);
      sourcePath = tempStagedPath;
      sourceFilename = input.uploadedFilename;
    }

    try {
      // Step 2: Strict pre-restore validation BEFORE modifying live database
      const inspection = this.inspectBackupFile(sourcePath, sourceFilename);
      if (!inspection.valid) {
        throw new AuthServiceError(
          inspection.errorAr ||
            'ملف النسخة الاحتياطية غير صالح أو تالف. لم يتم إجراء أي تعديل على قاعدة البيانات الحالية.',
          400,
          'INVALID_BACKUP_FILE'
        );
      }

      // Step 3: Mandatory safety backup of the current live database before replacement
      const safetyBackup = this.createBackup(
        {
          triggerType: 'pre_restore',
          notesAr: `نسخة أمان تلقائية قبل استعادة "${sourceFilename}"`,
          overrideDir: this.paths.backupsDir,
        },
        actor
      );

      // Step 4 & 5: Atomic file replacement + hot reopen + migration + integrity verification
      try {
        this.db.close();
        removeWalSidecars(liveDbPath);
        fs.copyFileSync(sourcePath, liveDbPath);
        this.db.reopen(liveDbPath);

        const migrated = runMigrations(this.db);
        seedSystemDefaults(this.db);
        this.currentSchemaVersion = migrated.currentVersion;

        const postIntegrity = this.db.checkIntegrity();
        if (!postIntegrity.ok) {
          throw new Error(`فشل الفحص بعد الاستعادة: ${postIntegrity.messages.join(' | ')}`);
        }
      } catch (restoreErr) {
        // Step 6: Automatic rollback from safety backup so working DB is NEVER lost
        try {
          this.db.close();
          removeWalSidecars(liveDbPath);
          fs.copyFileSync(safetyBackup.filePath, liveDbPath);
          this.db.reopen(liveDbPath);
        } catch {
          // Best-effort rollback
        }
        throw new AuthServiceError(
          `تعذرت استعادة قاعدة البيانات وتمت استعادة النسخة السابقة تلقائياً لحماية بياناتك. (${
            restoreErr instanceof Error ? restoreErr.message : 'خطأ غير متوقع'
          })`,
          500,
          'RESTORE_ROLLED_BACK'
        );
      }

      // Preserve the safety backup entry inside the restored DB's backup_records if not already present
      const existingSafety = this.db.get<{ id: number }>(
        'SELECT id FROM backup_records WHERE filename = ? LIMIT 1;',
        [safetyBackup.filename]
      );
      if (!existingSafety) {
        this.backupRepo.createRecord({
          filename: safetyBackup.filename,
          filePath: safetyBackup.filePath,
          triggerType: 'pre_restore',
          sizeBytes: safetyBackup.sizeBytes,
          sha256: safetyBackup.sha256,
          schemaVersion: safetyBackup.schemaVersion,
          status: 'verified',
          verifiedAt: safetyBackup.verifiedAt,
          notesAr: safetyBackup.notesAr,
          createdBy: null,
          createdByName: actor.fullName,
        });
      }

      const restoredStore = this.storeRepo.getSettings();
      const restoredAt = new Date().toISOString();

      this.auditRepo.record({
        userId: null,
        actorName: actor.fullName,
        actionCode: 'backup.restored',
        actionLabelAr: 'استعادة قاعدة البيانات',
        moduleCode: 'backup',
        entityType: 'database',
        entityId: sourceFilename,
        summaryAr: `تمت استعادة قاعدة البيانات بنجاح من "${sourceFilename}" (نسخة الأمان: ${safetyBackup.filename})`,
        after: {
          restoredFrom: sourceFilename,
          safetyBackup: safetyBackup.filename,
          schemaVersion: this.currentSchemaVersion,
        },
      });

      return {
        ok: true,
        restoredFromFilename: sourceFilename,
        safetyBackup,
        postRestoreIntegrityOk: true,
        schemaVersion: this.currentSchemaVersion,
        storeName: restoredStore.storeName,
        restoredAt,
      };
    } finally {
      if (tempStagedPath) {
        this.cleanupTempFile(tempStagedPath);
      }
    }
  }

  private stageUploadedBackupBuffer(dataBase64: string): string {
    const cleaned = dataBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BACKUP_BYTES) {
      throw new AuthServiceError(
        'حجم ملف النسخة الاحتياطية غير صالح أو يتجاوز الحد الأقصى المسموح به (80 ميغابايت).',
        400,
        'BACKUP_SIZE_INVALID'
      );
    }
    fs.mkdirSync(this.paths.tempDir, { recursive: true });
    const tempFilename = `upload_probe_${crypto.randomUUID()}.sqlite`;
    const tempPath = assertConfinedPath(this.paths.tempDir, tempFilename);
    fs.writeFileSync(tempPath, buffer);
    return tempPath;
  }

  private cleanupTempFile(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

/**
 * Lightweight offline background backup scheduler running inside the local server process.
 * Executes scheduled consistent SQLite snapshots whenever the configured interval has elapsed.
 */
export class BackupScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly backupService: BackupService,
    private readonly storeRepo: StoreRepository
  ) {}

  public start(checkIntervalMs = 60_000): void {
    if (this.timer || this.db.isInMemory) {
      return;
    }
    this.timer = setInterval(() => {
      this.tick();
    }, checkIntervalMs);
    this.timer.unref();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public tick(): boolean {
    if (this.running || this.db.isInMemory) {
      return false;
    }
    this.running = true;
    try {
      const settings = this.storeRepo.getSettings();
      if (!settings.autoBackupEnabled) {
        return false;
      }
      const intervalMs = Math.max(15, settings.autoBackupIntervalMinutes) * 60_000;
      const lastRunMs = settings.lastAutoBackupAt ? Date.parse(settings.lastAutoBackupAt) : 0;
      const nowMs = Date.now();
      if (lastRunMs > 0 && nowMs - lastRunMs < intervalMs) {
        return false;
      }
      this.backupService.createBackup(
        {
          triggerType: 'scheduled',
          notesAr: 'نسخة احتياطية تلقائية مجدولة',
        },
        null
      );
      return true;
    } catch (error) {
      console.error('[MarketPro] Scheduled backup failed:', error);
      return false;
    } finally {
      this.running = false;
    }
  }
}
