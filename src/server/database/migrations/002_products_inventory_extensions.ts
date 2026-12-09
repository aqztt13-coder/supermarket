import type { MigrationDefinition } from '../types';

export const migration002ProductsInventory: MigrationDefinition = {
  version: 2,
  name: '002_products_inventory_extensions',
  sql: `
-- ============================================================================
-- 1. Extend categories with archive timestamp
-- ============================================================================
ALTER TABLE categories ADD COLUMN archived_at TEXT;
CREATE INDEX IF NOT EXISTS idx_categories_is_active ON categories(is_active);

-- ============================================================================
-- 2. Extend store_settings with configurable expiry alert window (days)
-- ============================================================================
ALTER TABLE store_settings ADD COLUMN expiry_alert_days INTEGER NOT NULL DEFAULT 30 CHECK (expiry_alert_days >= 1 AND expiry_alert_days <= 365);

-- ============================================================================
-- 3. Extend products with full commercial catalog & inventory valuation fields
-- ============================================================================
ALTER TABLE products ADD COLUMN description_ar TEXT;
ALTER TABLE products ADD COLUMN brand TEXT;
ALTER TABLE products ADD COLUMN manufacturer TEXT;
ALTER TABLE products ADD COLUMN max_stock_qty REAL CHECK (max_stock_qty IS NULL OR max_stock_qty >= 0);
ALTER TABLE products ADD COLUMN reorder_qty REAL CHECK (reorder_qty IS NULL OR reorder_qty >= 0);
ALTER TABLE products ADD COLUMN image_path TEXT;
ALTER TABLE products ADD COLUMN weighted_avg_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (weighted_avg_cost_iqd >= 0);
ALTER TABLE products ADD COLUMN allow_negative_stock INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative_stock IN (0, 1));
ALTER TABLE products ADD COLUMN archived_at TEXT;

CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand);
CREATE INDEX IF NOT EXISTS idx_products_stock_qty ON products(current_stock_qty);

-- ============================================================================
-- 4. Product Unit Conversions (multi-unit pricing & factor to base unit)
-- ============================================================================
CREATE TABLE IF NOT EXISTS product_unit_conversions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  unit_id INTEGER NOT NULL,
  factor_to_base REAL NOT NULL CHECK (factor_to_base > 0),
  sale_price_iqd INTEGER CHECK (sale_price_iqd IS NULL OR sale_price_iqd >= 0),
  wholesale_price_iqd INTEGER CHECK (wholesale_price_iqd IS NULL OR wholesale_price_iqd >= 0),
  is_default_sale INTEGER NOT NULL DEFAULT 0 CHECK (is_default_sale IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (product_id, unit_id),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_product_unit_conversions_product_id ON product_unit_conversions(product_id);

-- ============================================================================
-- 5. Extend product_barcodes with alias label and internal generation flag
-- ============================================================================
ALTER TABLE product_barcodes ADD COLUMN label_ar TEXT;
ALTER TABLE product_barcodes ADD COLUMN is_internal INTEGER NOT NULL DEFAULT 0 CHECK (is_internal IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_product_barcodes_barcode ON product_barcodes(barcode);

-- ============================================================================
-- 6. Extend product_batches with purchase_date, status, notes & FEFO index
-- ============================================================================
ALTER TABLE product_batches ADD COLUMN purchase_date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d', 'now'));
ALTER TABLE product_batches ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'depleted', 'expired', 'damaged'));
ALTER TABLE product_batches ADD COLUMN notes TEXT;

CREATE INDEX IF NOT EXISTS idx_product_batches_fefo ON product_batches(product_id, status, expiry_date, purchase_date, id);

-- ============================================================================
-- 7. Rebuild stock_movements with expanded types (damaged, expired, inflow, outflow)
--    and audit / unit conversion / weighted cost tracking, preserving existing rows
-- ============================================================================
CREATE TABLE stock_movements_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  batch_id INTEGER,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN (
      'opening',
      'purchase',
      'inflow',
      'sale',
      'outflow',
      'return',
      'adjustment_in',
      'adjustment_out',
      'count_variance',
      'damaged',
      'expired'
    )
  ),
  unit_id INTEGER,
  conversion_factor REAL NOT NULL DEFAULT 1.0 CHECK (conversion_factor > 0),
  entered_quantity REAL NOT NULL DEFAULT 0,
  quantity_delta REAL NOT NULL,
  quantity_after REAL NOT NULL,
  unit_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_iqd >= 0),
  total_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_iqd >= 0),
  admin_override INTEGER NOT NULL DEFAULT 0 CHECK (admin_override IN (0, 1)),
  reference_type TEXT,
  reference_id INTEGER,
  reason_ar TEXT,
  notes TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  FOREIGN KEY (batch_id) REFERENCES product_batches(id) ON DELETE SET NULL,
  FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO stock_movements_v2 (
  id, product_id, batch_id, movement_type, conversion_factor, entered_quantity,
  quantity_delta, quantity_after, unit_cost_iqd, total_cost_iqd,
  reference_type, reference_id, notes, created_by, created_at, updated_at
)
SELECT
  id, product_id, batch_id, movement_type, 1.0, ABS(quantity_delta),
  quantity_delta, quantity_after, unit_cost_iqd,
  CAST(ROUND(ABS(quantity_delta) * unit_cost_iqd) AS INTEGER),
  reference_type, reference_id, notes, created_by, created_at, updated_at
FROM stock_movements;

DROP TABLE stock_movements;
ALTER TABLE stock_movements_v2 RENAME TO stock_movements;

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_id ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_batch_id ON stock_movements(batch_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_type ON stock_movements(movement_type);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at ON stock_movements(created_at DESC);

-- ============================================================================
-- 8. Extend stock_counts with category scope & summary metadata
-- ============================================================================
ALTER TABLE stock_counts ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL;
ALTER TABLE stock_counts ADD COLUMN completed_at TEXT;
ALTER TABLE stock_count_items ADD COLUMN unit_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_iqd >= 0);
ALTER TABLE stock_count_items ADD COLUMN variance_value_iqd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stock_count_items ADD COLUMN notes TEXT;
`,
};
