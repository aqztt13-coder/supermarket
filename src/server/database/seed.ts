import type { DatabaseAdapter } from './types';

const SYSTEM_ROLES = [
  { code: 'admin', nameAr: 'مدير النظام', descriptionAr: 'صلاحيات كاملة لإدارة المتجر والمستخدمين والأدوار والإعدادات والنسخ الاحتياطي' },
  { code: 'manager', nameAr: 'مدير المتجر', descriptionAr: 'إدارة المبيعات والمشتريات والمخزون والخصومات والمرتجعات والصندوق والتقارير' },
  { code: 'cashier', nameAr: 'أمين الصندوق', descriptionAr: 'تشغيل نقطة البيع والوردية وإصدار الإيصالات واستلام مقبوضات العملاء' },
  { code: 'inventory', nameAr: 'مسؤول المخزون', descriptionAr: 'إدارة المنتجات والتصنيفات والدفعات والجرد وحركات المخزون والمشتريات' },
  { code: 'accountant', nameAr: 'محاسب', descriptionAr: 'مراجعة المصروفات والأرباح والذمم وكشوفات الحساب والتقارير المالية والتدقيق' },
  { code: 'viewer', nameAr: 'مراقب (للقراءة فقط)', descriptionAr: 'صلاحية الاطلاع والمراقبة على السجلات والتقارير دون إمكانية التعديل أو الإضافة أو الحذف' },
];

const SYSTEM_PERMISSIONS = [
  // Dashboard
  { code: 'dashboard.view', moduleCode: 'dashboard', nameAr: 'عرض لوحة التحكم' },

  // Products & Categories & Printing
  { code: 'products.view', moduleCode: 'products', nameAr: 'عرض المنتجات والأسعار' },
  { code: 'products.create', moduleCode: 'products', nameAr: 'إضافة منتجات جديدة' },
  { code: 'products.edit', moduleCode: 'products', nameAr: 'تعديل المنتجات والباركود والصور' },
  { code: 'products.archive', moduleCode: 'products', nameAr: 'أرشفة واستعادة المنتجات' },
  { code: 'products.view_cost', moduleCode: 'products', nameAr: 'عرض تكاليف الشراء وهوامش الربح' },
  { code: 'categories.view', moduleCode: 'categories', nameAr: 'عرض التصنيفات' },
  { code: 'categories.manage', moduleCode: 'categories', nameAr: 'إضافة وتعديل وأرشفة التصنيفات' },
  { code: 'printing.manage', moduleCode: 'printing', nameAr: 'إدارة الطباعة والباركود' },

  // Inventory
  { code: 'inventory.view', moduleCode: 'inventory', nameAr: 'عرض المخزون والدفعات والتنبيهات' },
  { code: 'inventory.adjust', moduleCode: 'inventory', nameAr: 'تسجيل حركات المخزون والجرد والتسويات' },

  // Purchases & Suppliers
  { code: 'purchases.view', moduleCode: 'purchases', nameAr: 'عرض فواتير المشتريات' },
  { code: 'purchases.create', moduleCode: 'purchases', nameAr: 'إنشاء وتعديل فواتير المشتريات' },
  { code: 'purchases.confirm', moduleCode: 'purchases', nameAr: 'اعتماد وترحيل فواتير المشتريات' },
  { code: 'purchases.cancel', moduleCode: 'purchases', nameAr: 'إلغاء وعكس فواتير المشتريات' },
  { code: 'purchases.return', moduleCode: 'purchases', nameAr: 'معالجة مرتجعات المشتريات' },
  { code: 'suppliers.view', moduleCode: 'suppliers', nameAr: 'عرض الموردين وكشوفاتهم' },
  { code: 'suppliers.manage', moduleCode: 'suppliers', nameAr: 'إضافة وتعديل وأرشفة الموردين' },
  { code: 'suppliers.payment', moduleCode: 'suppliers', nameAr: 'تسجيل دفعات الموردين' },

  // POS, Sales & Returns
  { code: 'pos.operate', moduleCode: 'pos', nameAr: 'تشغيل نقطة البيع وإنشاء فواتير المبيعات' },
  { code: 'pos.discount', moduleCode: 'pos', nameAr: 'منح خصومات على فواتير وبنود المبيعات' },
  { code: 'sales.view', moduleCode: 'sales', nameAr: 'عرض فواتير المبيعات' },
  { code: 'sales.void', moduleCode: 'sales', nameAr: 'إلغاء وعكس فواتير المبيعات' },
  { code: 'returns.view', moduleCode: 'returns', nameAr: 'عرض مرتجعات المبيعات' },
  { code: 'returns.manage', moduleCode: 'returns', nameAr: 'معالجة وتسجيل مرتجعات المبيعات' },

  // Customers
  { code: 'customers.view', moduleCode: 'customers', nameAr: 'عرض العملاء وكشوفات الحساب' },
  { code: 'customers.manage', moduleCode: 'customers', nameAr: 'إضافة وتعديل وأرشفة العملاء' },
  { code: 'customers.payment', moduleCode: 'customers', nameAr: 'تسجيل مقبوضات العملاء' },

  // Cash Register, Expenses & Accounting
  { code: 'cash.manage', moduleCode: 'cash_register', nameAr: 'فتح وإغلاق ورديات الصندوق وعرضها' },
  { code: 'cash.withdraw', moduleCode: 'cash_register', nameAr: 'السحب والإيداع النقدي اليدوي في الصندوق' },
  { code: 'cash.reopen', moduleCode: 'cash_register', nameAr: 'إعادة فتح ورديات الصندوق المغلقة' },
  { code: 'expenses.view', moduleCode: 'expenses', nameAr: 'عرض المصروفات التشغيلية' },
  { code: 'expenses.create', moduleCode: 'expenses', nameAr: 'إضافة وتسجيل المصروفات' },
  { code: 'expenses.void', moduleCode: 'expenses', nameAr: 'إلغاء المصروفات المسجلة' },
  { code: 'expenses.manage', moduleCode: 'expenses', nameAr: 'إدارة المصروفات التشغيلية (شامل)' },
  { code: 'expenses.categories', moduleCode: 'expenses', nameAr: 'إدارة تصنيفات المصروفات' },
  { code: 'accounting.view', moduleCode: 'accounting', nameAr: 'عرض المحاسبة التشغيلية' },
  { code: 'profits.view', moduleCode: 'accounting', nameAr: 'عرض تقارير الأرباح والهوامش' },

  // Reports
  { code: 'reports.view', moduleCode: 'reports', nameAr: 'عرض التقارير التحليلية' },
  { code: 'reports.export', moduleCode: 'reports', nameAr: 'تصدير وطباعة التقارير' },

  // Administration, Audit, Backup & Settings
  { code: 'users.manage', moduleCode: 'employees', nameAr: 'إدارة الموظفين والمستخدمين' },
  { code: 'roles.manage', moduleCode: 'employees', nameAr: 'إدارة الأدوار ومصفوفة الصلاحيات' },
  { code: 'audit.view', moduleCode: 'employees', nameAr: 'عرض وبحث سجل التدقيق والنشاطات' },
  { code: 'backup.manage', moduleCode: 'backup', nameAr: 'إنشاء النسخ الاحتياطية' },
  { code: 'backup.restore', moduleCode: 'backup', nameAr: 'استعادة النسخ الاحتياطية' },
  { code: 'settings.manage', moduleCode: 'settings', nameAr: 'تعديل إعدادات المتجر' },
];

const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  manager: [
    'dashboard.view',
    'pos.operate',
    'pos.discount',
    'products.view',
    'products.create',
    'products.edit',
    'products.archive',
    'products.view_cost',
    'categories.view',
    'categories.manage',
    'inventory.view',
    'inventory.adjust',
    'printing.manage',
    'sales.view',
    'sales.void',
    'returns.view',
    'returns.manage',
    'purchases.view',
    'purchases.create',
    'purchases.confirm',
    'purchases.cancel',
    'purchases.return',
    'suppliers.view',
    'suppliers.manage',
    'suppliers.payment',
    'customers.view',
    'customers.manage',
    'customers.payment',
    'cash.manage',
    'cash.withdraw',
    'cash.reopen',
    'expenses.view',
    'expenses.create',
    'expenses.void',
    'expenses.manage',
    'expenses.categories',
    'accounting.view',
    'profits.view',
    'reports.view',
    'reports.export',
    'audit.view',
  ],
  cashier: [
    'dashboard.view',
    'pos.operate',
    'products.view',
    'sales.view',
    'returns.view',
    'returns.manage',
    'customers.view',
    'customers.manage',
    'customers.payment',
    'cash.manage',
  ],
  inventory: [
    'dashboard.view',
    'products.view',
    'products.create',
    'products.edit',
    'products.archive',
    'products.view_cost',
    'categories.view',
    'categories.manage',
    'inventory.view',
    'inventory.adjust',
    'printing.manage',
    'purchases.view',
    'purchases.create',
    'purchases.confirm',
    'purchases.return',
    'suppliers.view',
    'suppliers.manage',
    'reports.view',
  ],
  accountant: [
    'dashboard.view',
    'products.view',
    'products.view_cost',
    'sales.view',
    'returns.view',
    'purchases.view',
    'suppliers.view',
    'suppliers.payment',
    'customers.view',
    'customers.payment',
    'cash.manage',
    'expenses.view',
    'expenses.create',
    'expenses.void',
    'expenses.manage',
    'expenses.categories',
    'accounting.view',
    'profits.view',
    'reports.view',
    'reports.export',
    'audit.view',
  ],
  viewer: [
    'dashboard.view',
    'products.view',
    'categories.view',
    'inventory.view',
    'sales.view',
    'returns.view',
    'purchases.view',
    'suppliers.view',
    'customers.view',
    'expenses.view',
    'reports.view',
  ],
};

const DEFAULT_EXPENSE_CATEGORIES = [
  { code: 'rent', nameAr: 'إيجار', descriptionAr: 'إيجار مبنى السوبرماركت والمستودعات' },
  { code: 'electricity', nameAr: 'كهرباء', descriptionAr: 'فواتير الكهرباء الوطنية والمولدات' },
  { code: 'water', nameAr: 'ماء', descriptionAr: 'فواتير المياه والخدمات البلدية' },
  { code: 'salaries', nameAr: 'رواتب', descriptionAr: 'رواتب وأجور الموظفين والكاشير' },
  { code: 'transportation', nameAr: 'نقل ومواصلات', descriptionAr: 'أجور النقل والتوصيل والوقود' },
  { code: 'maintenance', nameAr: 'صيانة', descriptionAr: 'صيانة أجهزة التبريد والمعدات والكاشير' },
  { code: 'other', nameAr: 'مصروفات أخرى', descriptionAr: 'المصروفات التشغيلية والنثريات العامة' },
];

const BASE_UNITS = [
  { code: 'piece', nameAr: 'قطعة', symbolAr: 'قطعة', allowsDecimal: 0 },
  { code: 'kg', nameAr: 'كيلوغرام', symbolAr: 'كغم', allowsDecimal: 1 },
  { code: 'gram', nameAr: 'غرام', symbolAr: 'غم', allowsDecimal: 1 },
  { code: 'liter', nameAr: 'لتر', symbolAr: 'لتر', allowsDecimal: 1 },
  { code: 'ml', nameAr: 'ملليلتر', symbolAr: 'مل', allowsDecimal: 1 },
  { code: 'box', nameAr: 'علبة', symbolAr: 'علبة', allowsDecimal: 0 },
  { code: 'carton', nameAr: 'كرتون', symbolAr: 'كرتون', allowsDecimal: 0 },
  { code: 'pack', nameAr: 'عبوة', symbolAr: 'عبوة', allowsDecimal: 0 },
];

const DOCUMENT_SEQUENCES = [
  { docType: 'sales_invoice', prefix: 'SAL', paddingLength: 6 },
  { docType: 'purchase_invoice', prefix: 'PUR', paddingLength: 6 },
  { docType: 'sales_return', prefix: 'RET', paddingLength: 6 },
  { docType: 'cash_session', prefix: 'CSH', paddingLength: 5 },
  { docType: 'expense', prefix: 'EXP', paddingLength: 6 },
  { docType: 'supplier_payment', prefix: 'SPY', paddingLength: 6 },
  { docType: 'customer_receipt', prefix: 'CRC', paddingLength: 6 },
  { docType: 'stock_count', prefix: 'STK', paddingLength: 5 },
  { docType: 'product_sku', prefix: 'PRD', paddingLength: 5 },
  { docType: 'internal_barcode', prefix: '200', paddingLength: 9 },
  { docType: 'product_batch', prefix: 'BCH', paddingLength: 5 },
  { docType: 'supplier_code', prefix: 'SUP', paddingLength: 4 },
  { docType: 'customer_code', prefix: 'CUS', paddingLength: 4 },
  { docType: 'purchase_return', prefix: 'PRT', paddingLength: 6 },
];

/**
 * Seeds only required structural system defaults (roles, permissions, IQD store profile, units, expense categories, sequences).
 * Never inserts fabricated sales, inventory, or customer statistics.
 */
export function seedSystemDefaults(db: DatabaseAdapter): void {
  db.transaction(() => {
    for (const role of SYSTEM_ROLES) {
      db.run(
        `INSERT OR IGNORE INTO roles (code, name_ar, description_ar, is_system)
         VALUES (?, ?, ?, 1);`,
        [role.code, role.nameAr, role.descriptionAr]
      );
    }

    for (const perm of SYSTEM_PERMISSIONS) {
      db.run(
        `INSERT OR IGNORE INTO permissions (code, module_code, name_ar)
         VALUES (?, ?, ?);`,
        [perm.code, perm.moduleCode, perm.nameAr]
      );
    }

    // Grant all permissions to admin role
    const adminRole = db.get<{ id: number }>('SELECT id FROM roles WHERE code = ?;', ['admin']);
    if (adminRole) {
      const allPermissions = db.all<{ id: number }>('SELECT id FROM permissions;');
      for (const perm of allPermissions) {
        db.run(
          `INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
           VALUES (?, ?);`,
          [adminRole.id, perm.id]
        );
      }
    }

    // Grant role-scoped default permissions for non-admin operational roles
    for (const [roleCode, permCodes] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
      const roleRow = db.get<{ id: number }>('SELECT id FROM roles WHERE code = ?;', [roleCode]);
      if (!roleRow) continue;
      for (const permCode of permCodes) {
        const permRow = db.get<{ id: number }>('SELECT id FROM permissions WHERE code = ?;', [
          permCode,
        ]);
        if (!permRow) continue;
        db.run(
          `INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
           VALUES (?, ?);`,
          [roleRow.id, permRow.id]
        );
      }
    }

    // Seed single independent store profile with Iraqi Dinar, Asia/Baghdad, Gregorian calendar, 0% default tax
    db.run(
      `INSERT OR IGNORE INTO store_settings (
        id,
        store_name,
        currency_code,
        currency_symbol_ar,
        currency_smallest_unit_factor,
        timezone,
        calendar_type,
        default_tax_rate_bps,
        receipt_header,
        receipt_footer,
        low_stock_threshold_default
      ) VALUES (1, ?, 'IQD', 'د.ع', 1, 'Asia/Baghdad', 'gregorian', 0, ?, ?, 5.0);`,
      [
        'ماركت برو — متجر جديد',
        'أهلاً بكم في متجرنا',
        'شكراً لتسوقكم معنا',
      ]
    );

    for (const unit of BASE_UNITS) {
      db.run(
        `INSERT OR IGNORE INTO units (code, name_ar, symbol_ar, allows_decimal, is_active)
         VALUES (?, ?, ?, ?, 1);`,
        [unit.code, unit.nameAr, unit.symbolAr, unit.allowsDecimal]
      );
    }

    for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO expense_categories (code, name_ar, description_ar, is_system, is_active)
         VALUES (?, ?, ?, 1, 1);`,
        [cat.code, cat.nameAr, cat.descriptionAr]
      );
    }

    for (const seq of DOCUMENT_SEQUENCES) {
      db.run(
        `INSERT OR IGNORE INTO document_sequences (doc_type, prefix, current_number, padding_length, reset_policy)
         VALUES (?, ?, 0, ?, 'never');`,
        [seq.docType, seq.prefix, seq.paddingLength]
      );
    }
  });
}
