import type { CategoryRecord } from '../../shared/types/catalog';
import type { CreateCategoryInput, UpdateCategoryInput } from '../../shared/validation/catalog.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuthServiceError } from '../services/auth.service';

interface CategoryRow {
  id: number;
  parent_id: number | null;
  parent_name_ar: string | null;
  code: string | null;
  name_ar: string;
  description_ar: string | null;
  sort_order: number;
  is_active: number;
  archived_at: string | null;
  products_count: number;
  children_count: number;
  created_at: string;
  updated_at: string;
}

export class CategoryRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  private mapRow(row: CategoryRow): CategoryRecord {
    return {
      id: Number(row.id),
      parentId: row.parent_id === null ? null : Number(row.parent_id),
      parentNameAr: row.parent_name_ar,
      code: row.code,
      nameAr: row.name_ar,
      descriptionAr: row.description_ar,
      sortOrder: Number(row.sort_order),
      isActive: Number(row.is_active) === 1,
      archivedAt: row.archived_at,
      productsCount: Number(row.products_count ?? 0),
      childrenCount: Number(row.children_count ?? 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public list(options?: { status?: 'active' | 'archived' | 'all'; search?: string }): CategoryRecord[] {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (options?.status === 'active') {
      conditions.push('c.is_active = 1');
    } else if (options?.status === 'archived') {
      conditions.push('c.is_active = 0');
    }

    if (options?.search?.trim()) {
      const like = `%${options.search.trim()}%`;
      conditions.push('(c.name_ar LIKE ? OR COALESCE(c.code, \'\') LIKE ? OR COALESCE(c.description_ar, \'\') LIKE ?)');
      params.push(like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<CategoryRow>(
      `SELECT c.id, c.parent_id, p.name_ar AS parent_name_ar, c.code, c.name_ar,
              c.description_ar, c.sort_order, c.is_active, c.archived_at,
              c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM products pr WHERE pr.category_id = c.id) AS products_count,
              (SELECT COUNT(*) FROM categories ch WHERE ch.parent_id = c.id) AS children_count
       FROM categories c
       LEFT JOIN categories p ON p.id = c.parent_id
       ${whereClause}
       ORDER BY COALESCE(c.parent_id, 0) ASC, c.sort_order ASC, c.name_ar ASC;`,
      params
    );

    return rows.map((row) => this.mapRow(row));
  }

  public findById(id: number): CategoryRecord | null {
    const row = this.db.get<CategoryRow>(
      `SELECT c.id, c.parent_id, p.name_ar AS parent_name_ar, c.code, c.name_ar,
              c.description_ar, c.sort_order, c.is_active, c.archived_at,
              c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM products pr WHERE pr.category_id = c.id) AS products_count,
              (SELECT COUNT(*) FROM categories ch WHERE ch.parent_id = c.id) AS children_count
       FROM categories c
       LEFT JOIN categories p ON p.id = c.parent_id
       WHERE c.id = ?
       LIMIT 1;`,
      [id]
    );
    return row ? this.mapRow(row) : null;
  }

  /**
   * Returns categoryId plus all descendant category IDs for hierarchical product filtering.
   */
  public getDescendantIds(rootId: number): number[] {
    const rows = this.db.all<{ id: number }>(
      `WITH RECURSIVE tree(id) AS (
         SELECT id FROM categories WHERE id = ?
         UNION ALL
         SELECT c.id FROM categories c INNER JOIN tree t ON c.parent_id = t.id
       )
       SELECT id FROM tree;`,
      [rootId]
    );
    return rows.map((r) => Number(r.id));
  }

  private assertValidParent(categoryId: number | null, parentId: number | null): void {
    if (parentId === null) return;
    if (categoryId !== null && categoryId === parentId) {
      throw new AuthServiceError('لا يمكن تعيين التصنيف كأب لنفسه.', 400, 'INVALID_PARENT');
    }
    const parent = this.findById(parentId);
    if (!parent) {
      throw new AuthServiceError('التصنيف الرئيسي المحدد غير موجود.', 404, 'PARENT_NOT_FOUND');
    }
    if (categoryId !== null) {
      const descendants = this.getDescendantIds(categoryId);
      if (descendants.includes(parentId)) {
        throw new AuthServiceError(
          'لا يمكن اختيار تصنيف فرعي كتصنيف رئيسي (تداخل دائري).',
          400,
          'CIRCULAR_CATEGORY'
        );
      }
    }
  }

  public create(input: CreateCategoryInput, userId: number): CategoryRecord {
    const parentId = input.parentId ?? null;
    this.assertValidParent(null, parentId);

    const code = input.code?.trim() || null;
    if (code) {
      const dup = this.db.get<{ id: number }>(
        'SELECT id FROM categories WHERE LOWER(code) = LOWER(?) LIMIT 1;',
        [code]
      );
      if (dup) {
        throw new AuthServiceError('رمز التصنيف مستخدم مسبقاً.', 409, 'DUPLICATE_CATEGORY_CODE');
      }
    }

    const now = new Date().toISOString();
    const res = this.db.run(
      `INSERT INTO categories (parent_id, code, name_ar, description_ar, sort_order, is_active, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?);`,
      [
        parentId,
        code,
        input.nameAr.trim(),
        input.descriptionAr?.trim() || null,
        input.sortOrder ?? 0,
        userId,
        userId,
        now,
        now,
      ]
    );

    const created = this.findById(Number(res.lastInsertRowid));
    if (!created) {
      throw new Error('تعذر قراءة التصنيف بعد إنشائه.');
    }
    return created;
  }

  public update(id: number, input: UpdateCategoryInput, userId: number): CategoryRecord {
    const existing = this.findById(id);
    if (!existing) {
      throw new AuthServiceError('التصنيف غير موجود.', 404, 'CATEGORY_NOT_FOUND');
    }

    const parentId = input.parentId ?? null;
    this.assertValidParent(id, parentId);

    const code = input.code?.trim() || null;
    if (code) {
      const dup = this.db.get<{ id: number }>(
        'SELECT id FROM categories WHERE LOWER(code) = LOWER(?) AND id != ? LIMIT 1;',
        [code, id]
      );
      if (dup) {
        throw new AuthServiceError('رمز التصنيف مستخدم مسبقاً.', 409, 'DUPLICATE_CATEGORY_CODE');
      }
    }

    const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
    const now = new Date().toISOString();
    const archivedAt = nextActive === 0 ? existing.archivedAt ?? now : null;

    this.db.run(
      `UPDATE categories
       SET parent_id = ?, code = ?, name_ar = ?, description_ar = ?, sort_order = ?,
           is_active = ?, archived_at = ?, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [
        parentId,
        code,
        input.nameAr.trim(),
        input.descriptionAr?.trim() || null,
        input.sortOrder ?? existing.sortOrder,
        nextActive,
        archivedAt,
        userId,
        now,
        id,
      ]
    );

    return this.findById(id)!;
  }

  public setArchived(id: number, archived: boolean, userId: number): CategoryRecord {
    const existing = this.findById(id);
    if (!existing) {
      throw new AuthServiceError('التصنيف غير موجود.', 404, 'CATEGORY_NOT_FOUND');
    }
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE categories
       SET is_active = ?, archived_at = ?, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [archived ? 0 : 1, archived ? now : null, userId, now, id]
    );
    return this.findById(id)!;
  }
}
