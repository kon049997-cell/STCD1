/**
 * DevVault Pro v2.0.0 — Domain Types & Contracts
 */

export type SnippetLanguage = 'javascript' | 'python' | 'cpp' | 'html' | 'css';

export interface LanguageOption {
  value: SnippetLanguage;
  label: string;
  extension: string;
  runnable: boolean;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { value: 'javascript', label: 'JavaScript', extension: 'js', runnable: true },
  { value: 'python', label: 'Python', extension: 'py', runnable: false },
  { value: 'cpp', label: 'C++ / MQL5', extension: 'cpp', runnable: false },
  { value: 'html', label: 'HTML', extension: 'html', runnable: true },
  { value: 'css', label: 'CSS', extension: 'css', runnable: true },
] as const;

export interface SnippetRecord {
  id: string;
  order: number;
  title: string;
  language: SnippetLanguage;
  code: string;
  sizeBytes: number;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SnippetInput {
  title: string;
  language: SnippetLanguage;
  code: string;
}

export interface LegacySnippetRecord {
  id?: string | number;
  order?: number;
  t?: string;
  l?: string;
  c?: string;
  title?: string;
  language?: string;
  code?: string;
}

export interface SpreadsheetFileInfo {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface ConnectedDatabase {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  tabs: SheetTabMeta[];
  snippetRowCount: number;
  chunkRowCount: number;
  auditRowCount: number;
}

export type AuditAction =
  | 'CREATE_DB'
  | 'CONNECT_DB'
  | 'CREATE_SNIPPET'
  | 'UPDATE_SNIPPET'
  | 'DELETE_SNIPPET'
  | 'IMPORT_JSON'
  | 'MIGRATE_LOCAL'
  | 'EXPORT_JSON';

export interface AuditLogRecord {
  logId: string;
  timestamp: string;
  action: AuditAction | string;
  targetId: string;
  detail: string;
  actorEmail: string;
}

export type DataViewState = 'idle' | 'loading' | 'error' | 'empty' | 'ready';

export type ActiveNavView = 'snippets' | 'table' | 'editor' | 'logs' | 'database' | 'account';

export interface RunnerOutputEntry {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

export interface RunnerExecutionState {
  status: 'idle' | 'running' | 'done';
  entries: RunnerOutputEntry[];
  previewHtml?: string;
  executedAt?: string;
}

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
}

export interface ConfirmDialogState {
  open: boolean;
  title: string;
  message: string;
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger' | 'warning';
  isProcessing?: boolean;
  onConfirm: () => Promise<void> | void;
}
