import { NodeSqliteDriver } from './node-sqlite.driver';

/**
 * Isolated in-memory SQLite preview/test adapter.
 * Used for automated tests or ephemeral preview environments without touching localStorage.
 */
export class PreviewSqliteDriver extends NodeSqliteDriver {
  constructor() {
    super(':memory:', 'preview-memory-sqlite');
  }
}
