/**
 * DevVault Pro v2.0.0 — Global Configuration & Constants
 * Upgraded from v1.0.1 (IndexedDB/localStorage) to Google Sheets API v4 + Drive (drive.file).
 */

export const APP_NAME = 'STCD';
export const APP_VERSION = 'v5.1.0';

/** Minimum-privilege OAuth scopes authorized for Google Sheets database operations */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

/** Structured spreadsheet tab names */
export const SHEET_TABS = {
  SNIPPETS: 'Snippets',
  CHUNKS: 'SnippetChunks',
  AUDIT_LOG: 'AuditLog',
} as const;

/** Strict column header contracts (order matters for row serialization) */
export const SNIPPETS_HEADERS = [
  'id',
  'order',
  'title',
  'language',
  'code',
  'sizeBytes',
  'chunkCount',
  'createdAt',
  'updatedAt',
] as const;

export const CHUNKS_HEADERS = ['chunkId', 'snippetId', 'chunkIndex', 'content'] as const;

export const AUDIT_LOG_HEADERS = [
  'logId',
  'timestamp',
  'action',
  'targetId',
  'detail',
  'actorEmail',
] as const;

/**
 * Google Sheets enforces a hard 50,000 character cap per cell.
 * We keep a 5,000 char safety buffer and overflow longer snippets into SnippetChunks.
 */
export const MAX_SHEET_CELL_CHARS = 45_000;

/** Guard against main-thread freeze / OOM during syntax highlighting */
export const PRISM_SAFE_LIMIT = 200_000;

/** Default client-side pagination size */
export const SNIPPETS_PAGE_SIZE = 20;

/** Network resilience defaults */
export const API_TIMEOUT_MS = 25_000;
export const API_MAX_RETRIES = 2;
export const API_RETRY_BASE_MS = 600;

/** Sandboxed JS/HTML execution timeout to prevent infinite-loop tab freeze */
export const RUNNER_TIMEOUT_MS = 4_000;

/** Maximum rows written per chunked API request */
export const IMPORT_BATCH_SIZE = 200;

/** Preference-only storage key (stores spreadsheet ID pointer, NEVER tokens or secrets) */
export const PREF_SPREADSHEET_ID_KEY = 'devvault_active_spreadsheet_id';

/** Legacy v1.0.1 storage identifiers for optional one-way migration */
export const LEGACY_IDB_NAME = 'DevVaultDB_v1';
export const LEGACY_IDB_STORE = 'snippets';
export const LEGACY_LOCALSTORAGE_KEY = 'v_db';

export const DEFAULT_SPREADSHEET_TITLE = 'STCD Database';
