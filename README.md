# ماركت برو (MARKET PRO) — الأساس المعماري لنظام إدارة السوبرماركت

نظام تجاري احترافي لإدارة السوبرماركت يعمل **محلياً دون اتصال بالإنترنت (Offline-First)**، مصمم بواجهة عربية كاملة (**RTL**) وقاعدة بيانات محلية **SQLite**، ومُجهز للتغليف كبرنامج سطح مكتب لنظام ويندوز عبر **Electron**.

---

## 1. المبادئ المعمارية

- **استقلالية كاملة دون إنترنت**: لا يعتمد التطبيق في تشغيله اليومي على أي قواعد بيانات سحابية أو خطوط خارجية أو خدمات تتبع. الخطوط العربية (`IBM Plex Sans Arabic` و `Cairo`) مدمجة محلياً ضمن الحزمة.
- **فصل صارم للطبقات**:
  - **الواجهة (`src/client`)**: React + TypeScript + Tailwind CSS، لا تملك أي وصول مباشر إلى قاعدة البيانات أو ملفات النظام.
  - **الخادم المحلي (`src/server`)**: Express + طبقة خدمات (`services`) + طبقة مستودعات (`repositories`) + طبقة تجريد لقاعدة البيانات (`database/drivers`).
  - **المشترك (`src/shared`)**: الأنواع الموحدة، مخططات التحقق باستخدام `Zod`، ومنسقات العملة العراقية والتقويم الميلادي.
- **طبقة تجريد قاعدة البيانات (Database Abstraction Layer)**:
  - `NodeSqliteDriver`: مشغل SQLite حقيقي مدمج عبر `node:sqlite` يعمل محلياً مع وضع `WAL` وتفعيل المفاتيح الأجنبية وفحص السلامة.
  - `BetterSqlite3Driver`: محوّل جاهز لبيئة إنتاج ويندوز داخل Electron (`MARKET_PRO_DB_DRIVER=better-sqlite3`).
  - `PreviewSqliteDriver`: محوّل ذاكرة منفصل (`:memory:`) مخصص للاختبارات الآلية أو المعاينة المعزولة دون استخدام `localStorage` أبداً.
- **جاهزية Electron الآمنة (`electron/`)**:
  - تفعيل `contextIsolation: true` و `sandbox: true` وتعطيل `nodeIntegration: false` مع جسر `preload.cjs` مقيد للقراءة فقط.

---

## 2. القواعد المالية والتوطين

| الخاصية | القيمة الافتراضية |
| :--- | :--- |
| اللغة والاتجاه | العربية الكاملة (من اليمين إلى اليسار `RTL`) |
| العملة الافتراضية | الدينار العراقي (`IQD` / `د.ع`) |
| تمثيل المبالغ المالية | أعداد صحيحة (`INTEGER`) بأصغر وحدة نقدية لمنع أخطاء التقريب العشري |
| تمثيل الكميات | أعداد عشرية (`REAL`) لدعم الأصناف المباعة بالوزن (مثل الكيلوغرام والغرام) |
| المنطقة الزمنية | `Asia/Baghdad` |
| التقويم | الميلادي باللغة العربية |
| نسبة الضريبة الافتراضية | `0%` (قابلة للتعديل من شاشة الإعدادات) |
| مسار البيانات الإنتاجي على ويندوز | `%LOCALAPPDATA%/MarketPro/data/` (منفصل عن مجلد التثبيت) |

---

## 3. التشغيل والتطوير المحلي

### المتطلبات
- Node.js إصدار 22 أو أحدث.

### أوامر التشغيل
```bash
# تثبيت الاعتماديات
npm install

# تشغيل بيئة التطوير (الخادم المحلي + واجهة Vite على المنفذ 3000)
npm run dev

# فحص الأنواع (TypeScript)
npm run lint

# تشغيل الاختبارات الآلية لقاعدة البيانات والمنسقات والمصادقة
npm test

# بناء نسخة الإنتاج للواجهة
npm run build
```

### متغيرات البيئة الاختيارية (انظر `.env.example`)
- `PORT`: منفذ الخادم المحلي (الافتراضي `3000`).
- `MARKET_PRO_DB_DRIVER`: مشغل قاعدة البيانات (`node-sqlite` أو `better-sqlite3` أو `preview-memory`).
- `MARKET_PRO_DATA_DIR`: تخصيص مسار حفظ قاعدة البيانات والنسخ الاحتياطية.
- `MARKET_PRO_SESSION_HOURS`: مدة جلسة المستخدم بالساعات (الافتراضي `12`).

---

## 4. قاعدة البيانات المحلية (SQLite)

يتم تنفيذ الترحيلات تلقائياً عند الإقلاع مع تتبع الإصدار في جدول `schema_migrations` وفحص سلامة دوري (`PRAGMA integrity_check` و `PRAGMA foreign_key_check`) وتفعيل `PRAGMA foreign_keys = ON` ووضع `WAL`.

### الجداول الـ 27 المُهيأة بالكامل
`users`, `roles`, `permissions` (+ `role_permissions`), `store_settings`, `products`, `categories`, `units`, `product_barcodes`, `suppliers`, `customers`, `purchase_invoices`, `purchase_items`, `sales_invoices`, `sales_items`, `sales_payments`, `sales_returns`, `sales_return_items`, `product_batches`, `stock_movements`, `stock_counts` (+ `stock_count_items`), `cash_sessions`, `cash_movements`, `expenses`, `supplier_payments`, `customer_receipts`, `audit_logs`, `document_sequences` (إضافة إلى `user_sessions` و `schema_migrations`).

---

## 5. قائمة الملفات المُنشأة ومسؤولياتها

### ملفات الإعداد ونقطة الدخول
- `server.ts`: نقطة دخول خادم Express المحلي ودمج واجهة Vite وإدارة الإغلاق الآمن لقاعدة البيانات.
- `index.html`: مستند HTML الأساسي باللغة العربية واتجاه `dir="rtl"`.
- `src/index.css`: إعداد Tailwind CSS v4 ومتغيرات الخطوط والألوان والوضع الداكن (`@custom-variant dark`).
- `src/main.tsx`: نقطة دخول React مع استيراد الخطوط العربية المدمجة محلياً.
- `src/App.tsx`: الجذر التطبيقي المنسّق بين شاشة التهيئة/الدخول وهيكل التطبيق الرئيسي.
- `.env.example`: توثيق متغيرات البيئة المحلية.

### طبقة التغليف المكتبي (`electron/`)
- `electron/main.cjs`: العملية الرئيسية لتطبيق Electron على ويندوز وإدارة مسار `%LOCALAPPDATA%/MarketPro/data/`.
- `electron/preload.cjs`: جسر تواصل معزول ومقيد للقراءة فقط دون كشف Node.js للواجهة.
- `electron/builder.config.json`: إعدادات بناء المثبت لنظام ويندوز (NSIS).

### الطبقة المشتركة (`src/shared/`)
- `src/shared/types/domain.ts`: واجهات TypeScript الموحدة بين الخادم والواجهة.
- `src/shared/constants/modules.ts`: سجل الوحدات الـ 18 باللغة العربية وأسماء الجداول المترجمة.
- `src/shared/utils/formatters.ts`: منسقات الدينار العراقي والكميات الوزنية وتاريخ وتوقيت بغداد الميلادي.
- `src/shared/utils/formatters.test.ts`: اختبارات الوحدة للمنسقات ومخططات التحقق.
- `src/shared/validation/auth.schema.ts`: مخططات Zod للتهيئة الأولية للمدير وتسجيل الدخول.
- `src/shared/validation/store.schema.ts`: مخطط Zod لتحديث إعدادات المتجر.

### طبقة الخادم وقاعدة البيانات (`src/server/`)
- `src/server/config/paths.ts`: تحديد مجلد البيانات المحلي (بما في ذلك مجلد صور المنتجات المحلي `media/products`) وحماية المسارات من التجاوز.
- `src/server/database/types.ts`: واجهة طبقة التجريد (`DatabaseAdapter`).
- `src/server/database/drivers/node-sqlite.driver.ts`: مشغل SQLite المحلي عبر `node:sqlite`.
- `src/server/database/drivers/better-sqlite3.driver.ts`: محوّل `better-sqlite3` لإنتاج Electron.
- `src/server/database/drivers/preview.driver.ts`: محوّل SQLite بالذاكرة للاختبارات والمعاينة المعزولة.
- `src/server/database/migrations/001_initial_schema.ts`: الترحيل التأسيسي الكامل لكافة الجداول والفهارس.
- `src/server/database/migrations/002_products_inventory_extensions.ts`: توسعة المنتجات والتصنيفات ووحدات التحويل (`product_unit_conversions`) والباركودات والدفعات وحركات المخزون والجرد المخزني.
- `src/server/database/migrations/003_suppliers_purchases_extensions.ts`: توسعة الموردين وفواتير المشتريات ومدفوعات الموردين وإضافة جداول `purchase_returns` و `purchase_return_items` و `supplier_ledger_entries` وفهارس منع التكرار.
- `src/server/database/migrations/004_pos_sales_returns_extensions.ts`: توسعة فواتير المبيعات وبنودها ومدفوعاتها ومرتجعاتها (المعلقات، حالة الدفع، اللقطات التاريخية، مفتاح منع التكرار `idempotency_key`، تصنيف المرتجع قابل للبيع/تالف) وإضافة جدول `customer_ledger_entries` وفهرس مسح الباركود السريع.
- `src/server/database/migrations/index.ts`: محرك تنفيذ وإدارة إصدارات الترحيلات ضمن معاملات ذرية (إصدار المخطط الحالي: `4`).
- `src/server/database/seed.ts`: بذر البيانات الهيكلية الأساسية فقط (الأدوار، الصلاحيات، وحدات القياس الـ 8، تسلسل المستندات، إعدادات المتجر الافتراضية).
- `src/server/database/connection.ts`: مصنع الاتصال الموحد وفحص السلامة عند التشغيل.
- `src/server/database/database.test.ts`: اختبارات تكامل لقاعدة البيانات والمصادقة ولوحة التحكم والبحث.
- `src/server/security/password.ts`: تجزئة كلمات المرور عبر `scrypt` والتحقق بزمن ثابت.
- `src/server/security/session.ts`: توليد وتجزئة رموز الجلسات المحلية.
- `src/server/repositories/*.ts`: مستودعات الاستعلامات المعلمية (`audit`, `auth`, `store`, `dashboard`, `search`, `notification`, `sequence`, `unit`, `category`, `product`, `inventory`, `supplier`, `purchase`, `customer`, `sales`).
- `src/server/services/*.ts`: طبقة منطق الأعمال (`auth`, `store`, `dashboard`, `media`, `catalog`, `inventory`, `supplier`, `purchase`, `sales`) واختباراتها في `catalogInventory.test.ts` و `purchasing.test.ts` و `sales.test.ts`.
- `src/server/middleware/*.ts`: وسطاء التحقق من الجلسة والصلاحيات ومعالجة الأخطاء.
- `src/server/routes/*.ts`: توجيه نقاط نهاية API تحت `/api/*` (`index.ts`, `catalog.routes.ts`, `inventory.routes.ts`, `purchasing.routes.ts`, `sales.routes.ts`).

### طبقة الواجهة العربية (`src/client/`)
- `src/client/api/httpClient.ts`: عميل HTTP يحفظ رمز الجلسة في الذاكرة فقط (دون `localStorage`).
- `src/client/context/ThemeContext.tsx`: إدارة المظهر الفاتح والداكن.
- `src/client/context/AuthContext.tsx`: إدارة حالة التهيئة الأولية والدخول والخروج وملف المتجر.
- `src/client/components/ui/*.tsx`: مكتبة المكونات القابلة لإعادة الاستخدام (`Button`, `Card`, `Input`, `Select`, `Table`, `Dialog`, `EmptyState`, `Alert`, `Skeleton`).
- `src/client/components/layout/*.tsx`: هيكل التطبيق (`Sidebar`, `TopBar`, `AppShell`, `ModuleIcon`).
- `src/client/modules/auth/LoginPage.tsx`: شاشة الإعداد الأولي لمدير النظام وتسجيل الدخول.
- `src/client/modules/dashboard/DashboardPage.tsx`: لوحة التحكم المتصلة بقاعدة البيانات مع حالات فراغ صادقة ورسوم Recharts وسجل التدقيق.
- `src/client/modules/categories/CategoriesPage.tsx`: إدارة التصنيفات الهرمية (رئيسي/فرعي) والأرشفة والاستعادة.
- `src/client/modules/products/`: إدارة المنتجات والأسعار وهوامش الربح والباركودات المتعددة ووحدات التحويل وصور المنتجات المحلية (`ProductsPage`, `ProductFormView`, `ProductDetailsView`).
- `src/client/modules/inventory/`: إدارة المخزون والتقييم بمتوسط التكلفة المرجّح والدفعات (الأقرب انتهاءً أولاً) والجرد وسجل الحركات وتنبيهات الصلاحية (`InventoryPage`, `StockCountPanel`, `StockMovementDialog`).
- `src/client/modules/pos/`: شاشة نقطة البيع العربية السريعة مع دعم ماسح الباركود، البيع بالوزن، الدفع المقسّم، الفواتير المعلقة، وإيصالات الطباعة (`PosPage`, `HeldInvoicesDialog`, `QuickCustomerDialog`, `ReceiptPrintDialog`).
- `src/client/modules/sales/`: أرشيف فواتير المبيعات، تفاصيل الفاتورة باللقطات التاريخية، الإلغاء والعكس المحكوم، وتقارير المبيعات التحليلية (`SalesPage`, `SalesInvoiceDetailsView`, `SalesReportsTab`).
- `src/client/modules/returns/`: معالجة مرتجعات المبيعات وفصل القابل لإعادة البيع عن التالف وطباعة إشعارات المرتجع (`ReturnsPage`, `CreateSalesReturnDialog`).
- `src/client/modules/settings/StoreSettingsPage.tsx`: شاشة تخصيص بيانات المتجر والإيصالات والضريبة.
- `src/client/modules/workspace/ModuleWorkspacePage.tsx`: شاشة التأسيس للوحدات المتبقية المرتبطة بجداولها المهيأة.
