import type { MigrationDefinition } from '../types';

export const migration006RbacSecurityAudit: MigrationDefinition = {
  version: 6,
  name: '006_rbac_security_audit_enhancements',
  sql: `
-- ============================================================================
-- 1. Account Security & Lockout Tracking on Users
-- ============================================================================
ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TEXT;
ALTER TABLE users ADD COLUMN password_changed_at TEXT;
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1));

-- ============================================================================
-- 2. Structured Module & Before/After Snapshots on Audit Logs
-- ============================================================================
ALTER TABLE audit_logs ADD COLUMN module_code TEXT NOT NULL DEFAULT 'system';
ALTER TABLE audit_logs ADD COLUMN before_json TEXT;
ALTER TABLE audit_logs ADD COLUMN after_json TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_code ON audit_logs(action_code);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module_code ON audit_logs(module_code);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_id ON audit_logs(entity_id);

-- ============================================================================
-- 3. Offline Administrator Recovery Keys (Hashed Only — Never Plaintext)
-- ============================================================================
CREATE TABLE IF NOT EXISTS admin_recovery_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  created_by INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_recovery_keys_active ON admin_recovery_keys(is_active);
`,
};
