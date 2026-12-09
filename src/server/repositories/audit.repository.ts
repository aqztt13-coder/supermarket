import type { AuditLogEntry } from '../../shared/types/domain';
import {
  AUDIT_MODULE_LABELS_AR,
  type AuditLogSearchFilters,
  type AuditLogSearchResponse,
  type DetailedAuditLogEntry,
} from '../../shared/types/security';
import { inferAuditModuleCode, sanitizeAuditValue } from '../../shared/utils/securityPolicy';
import type { DatabaseAdapter, SqlParam } from '../database/types';

export interface CreateAuditLogParams {
  userId: number | null;
  actorName: string;
  actionCode: string;
  actionLabelAr: string;
  moduleCode?: string;
  entityType: string;
  entityId?: string | null;
  summaryAr: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}

interface AuditRow {
  id: number;
  user_id: number | null;
  actor_name: string;
  username?: string | null;
  action_code: string;
  action_label_ar: string;
  module_code?: string | null;
  entity_type: string;
  entity_id: string | null;
  summary_ar: string;
  before_json?: string | null;
  after_json?: string | null;
  metadata_json?: string | null;
  created_at: string;
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return sanitizeAuditValue(parsed as Record<string, unknown>);
    }
    return null;
  } catch {
    return null;
  }
}

export class AuditRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public record(params: CreateAuditLogParams): void {
    const moduleCode = params.moduleCode || inferAuditModuleCode(params.actionCode, params.entityType);
    const safeMeta = params.metadata ? sanitizeAuditValue(params.metadata) : null;
    const safeBefore = params.before ? sanitizeAuditValue(params.before) : null;
    const safeAfter = params.after ? sanitizeAuditValue(params.after) : null;

    this.db.run(
      `INSERT INTO audit_logs (
        user_id,
        actor_name,
        action_code,
        action_label_ar,
        module_code,
        entity_type,
        entity_id,
        summary_ar,
        before_json,
        after_json,
        metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        params.userId,
        params.actorName,
        params.actionCode,
        params.actionLabelAr,
        moduleCode,
        params.entityType,
        params.entityId ?? null,
        params.summaryAr,
        safeBefore ? JSON.stringify(safeBefore) : null,
        safeAfter ? JSON.stringify(safeAfter) : null,
        safeMeta ? JSON.stringify(safeMeta) : null,
      ]
    );
  }

  public getRecent(limit = 10): AuditLogEntry[] {
    const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
    const rows = this.db.all<AuditRow>(
      `SELECT id, user_id, actor_name, action_code, action_label_ar, entity_type, entity_id, summary_ar, created_at
       FROM audit_logs
       ORDER BY id DESC
       LIMIT ?;`,
      [safeLimit]
    );

    return rows.map((row) => ({
      id: Number(row.id),
      userId: row.user_id === null ? null : Number(row.user_id),
      actorName: row.actor_name,
      actionCode: row.action_code,
      actionLabelAr: row.action_label_ar,
      entityType: row.entity_type,
      entityId: row.entity_id,
      summaryAr: row.summary_ar,
      createdAt: row.created_at,
    }));
  }

  private mapDetailedRow(row: AuditRow): DetailedAuditLogEntry {
    const resolvedModule =
      row.module_code && row.module_code !== 'system'
        ? row.module_code
        : inferAuditModuleCode(row.action_code, row.entity_type);

    return {
      id: Number(row.id),
      userId: row.user_id === null ? null : Number(row.user_id),
      actorName: row.actor_name,
      username: row.username ?? null,
      actionCode: row.action_code,
      actionLabelAr: row.action_label_ar,
      moduleCode: resolvedModule,
      entityType: row.entity_type,
      entityId: row.entity_id,
      summaryAr: row.summary_ar,
      beforeData: safeParseJsonObject(row.before_json),
      afterData: safeParseJsonObject(row.after_json),
      metadata: safeParseJsonObject(row.metadata_json),
      createdAt: row.created_at,
    };
  }

  public getUserRecentActivity(userId: number, limit = 25): DetailedAuditLogEntry[] {
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    const rows = this.db.all<AuditRow>(
      `SELECT a.id, a.user_id, a.actor_name, u.username, a.action_code, a.action_label_ar,
              a.module_code, a.entity_type, a.entity_id, a.summary_ar,
              a.before_json, a.after_json, a.metadata_json, a.created_at
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.user_id = ?
       ORDER BY a.id DESC
       LIMIT ?;`,
      [userId, safeLimit]
    );
    return rows.map((row) => this.mapDetailedRow(row));
  }

  public search(filters: AuditLogSearchFilters): AuditLogSearchResponse {
    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (filters.userId && Number.isInteger(filters.userId) && filters.userId > 0) {
      conditions.push('a.user_id = ?');
      params.push(filters.userId);
    }

    if (filters.actionCode && filters.actionCode.trim()) {
      conditions.push('a.action_code = ?');
      params.push(filters.actionCode.trim());
    }

    if (filters.moduleCode && filters.moduleCode.trim()) {
      conditions.push('a.module_code = ?');
      params.push(filters.moduleCode.trim());
    }

    if (filters.entityId && filters.entityId.trim()) {
      conditions.push('LOWER(COALESCE(a.entity_id, \'\')) LIKE LOWER(?)');
      params.push(`%${filters.entityId.trim()}%`);
    }

    if (filters.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate)) {
      conditions.push('substr(a.created_at, 1, 10) >= ?');
      params.push(filters.fromDate);
    }

    if (filters.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)) {
      conditions.push('substr(a.created_at, 1, 10) <= ?');
      params.push(filters.toDate);
    }

    if (filters.search && filters.search.trim()) {
      const like = `%${filters.search.trim()}%`;
      conditions.push(
        '(LOWER(a.summary_ar) LIKE LOWER(?) OR LOWER(a.actor_name) LIKE LOWER(?) OR LOWER(a.action_label_ar) LIKE LOWER(?) OR LOWER(COALESCE(a.entity_id, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(u.username, \'\')) LIKE LOWER(?))'
      );
      params.push(like, like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(200, Math.trunc(filters.limit ?? 50)));
    const offset = Math.max(0, Math.trunc(filters.offset ?? 0));

    const totalRow = this.db.get<{ total: number }>(
      `SELECT COUNT(*) AS total
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ${whereClause};`,
      params
    );

    const rows = this.db.all<AuditRow>(
      `SELECT a.id, a.user_id, a.actor_name, u.username, a.action_code, a.action_label_ar,
              a.module_code, a.entity_type, a.entity_id, a.summary_ar,
              a.before_json, a.after_json, a.metadata_json, a.created_at
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ${whereClause}
       ORDER BY a.id DESC
       LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );

    const users = this.db.all<{ id: number; username: string; full_name: string }>(
      'SELECT id, username, full_name FROM users ORDER BY full_name ASC;'
    );

    const actionRows = this.db.all<{ action_code: string; action_label_ar: string }>(
      `SELECT action_code, MAX(action_label_ar) AS action_label_ar
       FROM audit_logs
       GROUP BY action_code
       ORDER BY action_code ASC;`
    );

    const moduleRows = this.db.all<{ module_code: string }>(
      `SELECT DISTINCT module_code FROM audit_logs ORDER BY module_code ASC;`
    );

    const moduleSet = new Set<string>(Object.keys(AUDIT_MODULE_LABELS_AR));
    for (const row of moduleRows) {
      if (row.module_code) moduleSet.add(row.module_code);
    }

    return {
      items: rows.map((row) => this.mapDetailedRow(row)),
      total: Number(totalRow?.total ?? 0),
      limit,
      offset,
      filterOptions: {
        users: users.map((u) => ({
          id: Number(u.id),
          username: u.username,
          fullName: u.full_name,
        })),
        actionCodes: actionRows.map((a) => ({
          code: a.action_code,
          labelAr: a.action_label_ar,
        })),
        modules: Array.from(moduleSet).map((code) => ({
          code,
          labelAr: AUDIT_MODULE_LABELS_AR[code] ?? code,
        })),
      },
    };
  }
}
