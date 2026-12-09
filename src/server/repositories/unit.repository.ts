import type { UnitRecord } from '../../shared/types/catalog';
import type { CreateUnitInput, UpdateUnitInput } from '../../shared/validation/settingsBackup.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuthServiceError } from '../services/auth.service';

interface UnitRow {
  id: number;
  code: string;
  name_ar: string;
  symbol_ar: string;
  allows_decimal: number;
  is_active: number;
}

export class UnitRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public listAll(): UnitRecord[] {
    const rows = this.db.all<UnitRow>(
      `SELECT id, code, name_ar, symbol_ar, allows_decimal, is_active
       FROM units
       WHERE is_active = 1
       ORDER BY id ASC;`
    );
    return rows.map((row) => this.mapRow(row));
  }

  public listAllIncludingInactive(): UnitRecord[] {
    const rows = this.db.all<UnitRow>(
      `SELECT id, code, name_ar, symbol_ar, allows_decimal, is_active
       FROM units
       ORDER BY is_active DESC, id ASC;`
    );
    return rows.map((row) => this.mapRow(row));
  }

  public findById(id: number): UnitRecord | null {
    const row = this.db.get<UnitRow>(
      'SELECT id, code, name_ar, symbol_ar, allows_decimal, is_active FROM units WHERE id = ? LIMIT 1;',
      [id]
    );
    if (!row) return null;
    return this.mapRow(row);
  }

  public findByNameOrCode(query: string): UnitRecord | null {
    const trimmed = query.trim();
    if (!trimmed) return null;
    const row = this.db.get<UnitRow>(
      `SELECT id, code, name_ar, symbol_ar, allows_decimal, is_active
       FROM units
       WHERE LOWER(code) = LOWER(?) OR name_ar = ? OR symbol_ar = ?
       LIMIT 1;`,
      [trimmed, trimmed, trimmed]
    );
    return row ? this.mapRow(row) : null;
  }

  public create(input: CreateUnitInput): UnitRecord {
    const normalizedCode = input.code.trim().toLowerCase();
    const existingCode = this.db.get<{ id: number }>(
      'SELECT id FROM units WHERE LOWER(code) = LOWER(?) LIMIT 1;',
      [normalizedCode]
    );
    if (existingCode) {
      throw new AuthServiceError('الرمز البرمجي للوحدة مستخدم مسبقاً.', 409, 'UNIT_CODE_EXISTS');
    }

    const existingName = this.db.get<{ id: number }>(
      'SELECT id FROM units WHERE name_ar = ? LIMIT 1;',
      [input.nameAr.trim()]
    );
    if (existingName) {
      throw new AuthServiceError('اسم وحدة القياس مسجل مسبقاً.', 409, 'UNIT_NAME_EXISTS');
    }

    const now = new Date().toISOString();
    const res = this.db.run(
      `INSERT INTO units (code, name_ar, symbol_ar, allows_decimal, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?);`,
      [normalizedCode, input.nameAr.trim(), input.symbolAr.trim(), input.allowsDecimal ? 1 : 0, now, now]
    );

    return this.findById(Number(res.lastInsertRowid))!;
  }

  public update(id: number, input: UpdateUnitInput): UnitRecord {
    const existing = this.findById(id);
    if (!existing) {
      throw new AuthServiceError('وحدة القياس غير موجودة.', 404, 'UNIT_NOT_FOUND');
    }

    const dupName = this.db.get<{ id: number }>(
      'SELECT id FROM units WHERE name_ar = ? AND id != ? LIMIT 1;',
      [input.nameAr.trim(), id]
    );
    if (dupName) {
      throw new AuthServiceError('يوجد وحدة قياس أخرى بنفس الاسم.', 409, 'UNIT_NAME_EXISTS');
    }

    if (!input.isActive) {
      const activeCount = this.db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM units WHERE is_active = 1 AND id != ?;',
        [id]
      );
      if (Number(activeCount?.cnt ?? 0) === 0) {
        throw new AuthServiceError(
          'لا يمكن تعطيل آخر وحدة قياس نشطة في النظام.',
          400,
          'LAST_ACTIVE_UNIT'
        );
      }
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE units
       SET name_ar = ?,
           symbol_ar = ?,
           allows_decimal = ?,
           is_active = ?,
           updated_at = ?
       WHERE id = ?;`,
      [
        input.nameAr.trim(),
        input.symbolAr.trim(),
        input.allowsDecimal ? 1 : 0,
        input.isActive ? 1 : 0,
        now,
        id,
      ]
    );

    return this.findById(id)!;
  }

  private mapRow(row: UnitRow): UnitRecord {
    return {
      id: Number(row.id),
      code: row.code,
      nameAr: row.name_ar,
      symbolAr: row.symbol_ar,
      allowsDecimal: Number(row.allows_decimal) === 1,
      isActive: Number(row.is_active) === 1,
    };
  }
}
