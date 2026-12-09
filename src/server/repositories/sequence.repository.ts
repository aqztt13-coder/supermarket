import {
  DOCUMENT_SEQUENCE_LABELS_AR,
  type DocumentSequenceRecord,
  type DocumentSequenceResetPolicy,
} from '../../shared/types/settingsBackup';
import { formatSequencePreview } from '../../shared/utils/portabilityUtils';
import type { UpdateDocumentSequenceInput } from '../../shared/validation/settingsBackup.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuthServiceError } from '../services/auth.service';

interface SequenceRow {
  id: number;
  doc_type: string;
  prefix: string;
  current_number: number;
  padding_length: number;
  reset_policy: string;
  updated_at: string;
}

export class SequenceRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  /**
   * Atomically increments and returns the next sequence number & formatted document code.
   * Must be called inside a transaction when paired with dependent writes.
   */
  public next(docType: string, fallbackPrefix = 'DOC', fallbackPadding = 6): {
    number: number;
    formatted: string;
  } {
    const existing = this.db.get<{
      id: number;
      prefix: string;
      current_number: number;
      padding_length: number;
    }>(
      'SELECT id, prefix, current_number, padding_length FROM document_sequences WHERE doc_type = ? LIMIT 1;',
      [docType]
    );

    const now = new Date().toISOString();

    if (!existing) {
      this.db.run(
        `INSERT INTO document_sequences (doc_type, prefix, current_number, padding_length, reset_policy, created_at, updated_at)
         VALUES (?, ?, 1, ?, 'never', ?, ?);`,
        [docType, fallbackPrefix, fallbackPadding, now, now]
      );
      return {
        number: 1,
        formatted: `${fallbackPrefix}-${String(1).padStart(fallbackPadding, '0')}`,
      };
    }

    const nextNum = Number(existing.current_number) + 1;
    this.db.run(
      'UPDATE document_sequences SET current_number = ?, updated_at = ? WHERE id = ?;',
      [nextNum, now, existing.id]
    );

    return {
      number: nextNum,
      formatted: `${existing.prefix}-${String(nextNum).padStart(Number(existing.padding_length), '0')}`,
    };
  }

  public listAll(): DocumentSequenceRecord[] {
    const rows = this.db.all<SequenceRow>(
      `SELECT id, doc_type, prefix, current_number, padding_length, reset_policy, updated_at
       FROM document_sequences
       ORDER BY id ASC;`
    );
    return rows.map((row) => this.mapRow(row));
  }

  public updateSequence(
    docType: string,
    input: UpdateDocumentSequenceInput
  ): DocumentSequenceRecord {
    const existing = this.db.get<SequenceRow>(
      `SELECT id, doc_type, prefix, current_number, padding_length, reset_policy, updated_at
       FROM document_sequences
       WHERE doc_type = ?
       LIMIT 1;`,
      [docType]
    );

    if (!existing) {
      throw new AuthServiceError('تسلسل المستند المطلوب غير موجود.', 404, 'SEQUENCE_NOT_FOUND');
    }

    if (input.currentNumber < Number(existing.current_number)) {
      throw new AuthServiceError(
        `لا يمكن تخفيض الرقم الحالي أقل من (${existing.current_number}) لتجنب تكرار أرقام الفواتير السابقة.`,
        400,
        'SEQUENCE_CANNOT_DECREASE'
      );
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE document_sequences
       SET prefix = ?,
           current_number = ?,
           padding_length = ?,
           reset_policy = ?,
           updated_at = ?
       WHERE doc_type = ?;`,
      [
        input.prefix.toUpperCase(),
        input.currentNumber,
        input.paddingLength,
        input.resetPolicy,
        now,
        docType,
      ]
    );

    const updated = this.db.get<SequenceRow>(
      `SELECT id, doc_type, prefix, current_number, padding_length, reset_policy, updated_at
       FROM document_sequences
       WHERE doc_type = ?
       LIMIT 1;`,
      [docType]
    )!;

    return this.mapRow(updated);
  }

  private mapRow(row: SequenceRow): DocumentSequenceRecord {
    const currentNumber = Number(row.current_number);
    const paddingLength = Number(row.padding_length);
    return {
      id: Number(row.id),
      docType: row.doc_type,
      labelAr: DOCUMENT_SEQUENCE_LABELS_AR[row.doc_type] ?? row.doc_type,
      prefix: row.prefix,
      currentNumber,
      paddingLength,
      resetPolicy: (row.reset_policy as DocumentSequenceResetPolicy) || 'never',
      nextPreview: formatSequencePreview(row.prefix, currentNumber, paddingLength),
      updatedAt: row.updated_at,
    };
  }
}
