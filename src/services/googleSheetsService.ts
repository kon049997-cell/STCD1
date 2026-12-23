/**
 * DevVault Pro v2.0.0 — Google Sheets Database Repository
 * Uses Google Sheets API v4 + Drive API v3 (drive.file scope only).
 *
 * Key guarantees:
 * - valueInputOption=RAW to prevent spreadsheet formula injection (=, +, -, @)
 * - Deterministic chunking across SnippetChunks tab for code > 45,000 chars
 * - Immutable ID-based row lookup (never relies on stale client array indexes)
 * - Bounded exponential retry + jitter for 429/5xx + AbortController timeout
 * - Strict UnauthorizedError signaling on 401 so UI triggers clean re-auth
 */

import {
  API_MAX_RETRIES,
  API_RETRY_BASE_MS,
  API_TIMEOUT_MS,
  AUDIT_LOG_HEADERS,
  CHUNKS_HEADERS,
  DEFAULT_SPREADSHEET_TITLE,
  IMPORT_BATCH_SIZE,
  MAX_SHEET_CELL_CHARS,
  SHEET_TABS,
  SNIPPETS_HEADERS,
} from '../config/constants';
import type {
  AuditAction,
  AuditLogRecord,
  ConnectedDatabase,
  SheetTabMeta,
  SnippetInput,
  SnippetRecord,
  SpreadsheetFileInfo,
} from '../types/snippet';
import {
  chunkString,
  createUniqueId,
  getByteSize,
  normalizeLanguage,
} from '../utils/formatters';

const SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';

export class GoogleApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
    this.code = code;
  }
}

export class UnauthorizedError extends GoogleApiError {
  constructor(message = 'Sesi akses Google telah berakhir. Silakan masuk kembali.') {
    super(message, 401, 'UNAUTHORIZED');
    this.name = 'UnauthorizedError';
  }
}

interface SpreadsheetMetadataResponse {
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
  }>;
}

interface BatchGetResponse {
  valueRanges?: Array<{
    range?: string;
    values?: string[][];
  }>;
}

interface DriveListResponse {
  files?: SpreadsheetFileInfo[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

async function fetchGoogleJson<T>(
  url: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= API_MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(options.headers ?? {}),
        },
      });

      if (response.status === 401) {
        throw new UnauthorizedError();
      }

      if (!response.ok) {
        let errorMessage = `Permintaan gagal (HTTP ${response.status}).`;
        let errorStatus: string | undefined;
        try {
          const errorBody = (await response.json()) as {
            error?: { message?: string; status?: string };
          };
          if (errorBody.error?.message) {
            errorMessage = errorBody.error.message;
          }
          errorStatus = errorBody.error?.status;
        } catch {
          // Keep generic HTTP message if response is non-JSON
        }

        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < API_MAX_RETRIES) {
          const jitter = Math.floor(Math.random() * 250);
          await sleep(API_RETRY_BASE_MS * Math.pow(2, attempt) + jitter);
          continue;
        }

        if (response.status === 403) {
          throw new GoogleApiError(
            `Akses ditolak ke Google Sheets/Drive: ${errorMessage}`,
            403,
            errorStatus
          );
        }

        if (response.status === 404) {
          throw new GoogleApiError(
            'Spreadsheet tidak ditemukan atau sudah dihapus.',
            404,
            errorStatus
          );
        }

        throw new GoogleApiError(errorMessage, response.status, errorStatus);
      }

      if (response.status === 204) {
        return undefined as T;
      }

      return (await response.json()) as T;
    } catch (error) {
      lastError = error;

      if (error instanceof UnauthorizedError || error instanceof GoogleApiError) {
        throw error;
      }

      const isAbort = error instanceof DOMException && error.name === 'AbortError';
      if (attempt < API_MAX_RETRIES) {
        const jitter = Math.floor(Math.random() * 250);
        await sleep(API_RETRY_BASE_MS * Math.pow(2, attempt) + jitter);
        continue;
      }

      if (isAbort) {
        throw new GoogleApiError(
          'Waktu koneksi ke Google Sheets habis. Periksa jaringan dan coba kembali.',
          408,
          'TIMEOUT'
        );
      }

      throw new GoogleApiError(
        error instanceof Error ? error.message : 'Gagal terhubung ke Google Sheets.',
        0,
        'NETWORK_ERROR'
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new GoogleApiError('Permintaan gagal setelah beberapa percobaan.', 0);
}

function buildSnippetChunks(snippetId: string, code: string): {
  inlineCode: string;
  chunkRows: string[][];
} {
  if (code.length <= MAX_SHEET_CELL_CHARS) {
    return { inlineCode: code, chunkRows: [] };
  }

  const parts = chunkString(code, MAX_SHEET_CELL_CHARS);
  const chunkRows = parts.map((content, idx) => [
    `${snippetId}_c${idx}`,
    snippetId,
    String(idx),
    content,
  ]);
  return { inlineCode: '', chunkRows };
}

function mapSpreadsheetTabs(meta: SpreadsheetMetadataResponse): SheetTabMeta[] {
  return (meta.sheets ?? []).map((sheet) => ({
    sheetId: sheet.properties?.sheetId ?? 0,
    title: sheet.properties?.title ?? 'Sheet',
    rowCount: sheet.properties?.gridProperties?.rowCount ?? 0,
    columnCount: sheet.properties?.gridProperties?.columnCount ?? 0,
  }));
}

export async function listAppSpreadsheets(token: string): Promise<SpreadsheetFileInfo[]> {
  const query = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const orderBy = encodeURIComponent('modifiedTime desc');

  const data = await fetchGoogleJson<DriveListResponse>(
    `${DRIVE_FILES_URL}?q=${query}&fields=${fields}&orderBy=${orderBy}&pageSize=50`,
    token
  );
  return Array.isArray(data.files) ? data.files : [];
}

async function fetchSpreadsheetMetadata(
  token: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadataResponse> {
  const fields = encodeURIComponent(
    'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,gridProperties)'
  );
  return fetchGoogleJson<SpreadsheetMetadataResponse>(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}?fields=${fields}`,
    token
  );
}

async function writeHeadersIfNeeded(
  token: string,
  spreadsheetId: string,
  tabName: string,
  headers: readonly string[]
): Promise<void> {
  const endCol = String.fromCharCode(64 + headers.length);
  const range = `${quoteSheetName(tabName)}!A1:${endCol}1`;
  const existing = await fetchGoogleJson<{ values?: string[][] }>(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    token
  );

  const firstRow = existing.values?.[0] ?? [];
  const matches = headers.every((col, idx) => (firstRow[idx] ?? '').trim() === col);
  if (matches) return;

  await fetchGoogleJson(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}?valueInputOption=RAW`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [Array.from(headers)] }),
    }
  );
}

export async function ensureDatabaseSchema(
  token: string,
  spreadsheetId: string
): Promise<ConnectedDatabase> {
  let meta = await fetchSpreadsheetMetadata(token, spreadsheetId);
  let tabs = mapSpreadsheetTabs(meta);
  const existingNames = new Set(tabs.map((tab) => tab.title));

  const requiredTabs: Array<{ title: string; columns: number }> = [
    { title: SHEET_TABS.SNIPPETS, columns: SNIPPETS_HEADERS.length },
    { title: SHEET_TABS.CHUNKS, columns: CHUNKS_HEADERS.length },
    { title: SHEET_TABS.AUDIT_LOG, columns: AUDIT_LOG_HEADERS.length },
  ];

  const requests = requiredTabs
    .filter((req) => !existingNames.has(req.title))
    .map((req) => ({
      addSheet: {
        properties: {
          title: req.title,
          gridProperties: {
            rowCount: 1000,
            columnCount: req.columns,
            frozenRowCount: 1,
          },
        },
      },
    }));

  if (requests.length > 0) {
    await fetchGoogleJson(
      `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
    meta = await fetchSpreadsheetMetadata(token, spreadsheetId);
    tabs = mapSpreadsheetTabs(meta);
  }

  await Promise.all([
    writeHeadersIfNeeded(token, spreadsheetId, SHEET_TABS.SNIPPETS, SNIPPETS_HEADERS),
    writeHeadersIfNeeded(token, spreadsheetId, SHEET_TABS.CHUNKS, CHUNKS_HEADERS),
    writeHeadersIfNeeded(token, spreadsheetId, SHEET_TABS.AUDIT_LOG, AUDIT_LOG_HEADERS),
  ]);

  const counts = await fetchTabRowCounts(token, spreadsheetId);

  return {
    spreadsheetId: meta.spreadsheetId,
    title: meta.properties?.title || DEFAULT_SPREADSHEET_TITLE,
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`,
    tabs,
    ...counts,
  };
}

async function fetchTabRowCounts(
  token: string,
  spreadsheetId: string
): Promise<{ snippetRowCount: number; chunkRowCount: number; auditRowCount: number }> {
  const ranges = [
    `${quoteSheetName(SHEET_TABS.SNIPPETS)}!A:A`,
    `${quoteSheetName(SHEET_TABS.CHUNKS)}!A:A`,
    `${quoteSheetName(SHEET_TABS.AUDIT_LOG)}!A:A`,
  ];
  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const res = await fetchGoogleJson<BatchGetResponse>(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}`,
    token
  );

  const countDataRows = (idx: number) => Math.max(0, (res.valueRanges?.[idx]?.values?.length ?? 0) - 1);
  return {
    snippetRowCount: countDataRows(0),
    chunkRowCount: countDataRows(1),
    auditRowCount: countDataRows(2),
  };
}

async function styleDatabaseHeaders(
  token: string,
  spreadsheetId: string,
  tabs: SheetTabMeta[]
): Promise<void> {
  const targetTitles = new Set<string>([
    SHEET_TABS.SNIPPETS,
    SHEET_TABS.CHUNKS,
    SHEET_TABS.AUDIT_LOG,
  ]);
  const requests: Array<Record<string, unknown>> = [];

  for (const tab of tabs) {
    if (!targetTitles.has(tab.title)) continue;
    const colCount =
      tab.title === SHEET_TABS.SNIPPETS
        ? SNIPPETS_HEADERS.length
        : tab.title === SHEET_TABS.CHUNKS
          ? CHUNKS_HEADERS.length
          : AUDIT_LOG_HEADERS.length;

    requests.push({
      repeatCell: {
        range: {
          sheetId: tab.sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.067, green: 0.094, blue: 0.153 },
            horizontalAlignment: 'LEFT',
            verticalAlignment: 'MIDDLE',
            textFormat: {
              foregroundColor: { red: 0.945, green: 0.961, blue: 0.976 },
              fontSize: 10,
              bold: true,
            },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)',
      },
    });

    const widths =
      tab.title === SHEET_TABS.SNIPPETS
        ? [170, 120, 240, 110, 360, 100, 95, 190, 190]
        : tab.title === SHEET_TABS.CHUNKS
          ? [180, 170, 95, 420]
          : [170, 190, 150, 170, 320, 200];

    widths.forEach((pixelSize, idx) => {
      requests.push({
        updateDimensionProperties: {
          range: {
            sheetId: tab.sheetId,
            dimension: 'COLUMNS',
            startIndex: idx,
            endIndex: idx + 1,
          },
          properties: { pixelSize },
          fields: 'pixelSize',
        },
      });
    });
  }

  if (requests.length === 0) return;
  try {
    await fetchGoogleJson(
      `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
  } catch {
    // Header styling is visual-only; never block database creation if styling fails
  }
}

export async function createDatabaseSpreadsheet(
  token: string,
  title: string,
  actorEmail: string,
  options?: { includeStarterRow?: boolean }
): Promise<ConnectedDatabase> {
  const safeTitle = title.trim() || DEFAULT_SPREADSHEET_TITLE;
  const includeStarterRow = options?.includeStarterRow ?? true;

  const payload = {
    properties: { title: safeTitle },
    sheets: [
      {
        properties: {
          title: SHEET_TABS.SNIPPETS,
          gridProperties: { rowCount: 1000, columnCount: SNIPPETS_HEADERS.length, frozenRowCount: 1 },
        },
      },
      {
        properties: {
          title: SHEET_TABS.CHUNKS,
          gridProperties: { rowCount: 1000, columnCount: CHUNKS_HEADERS.length, frozenRowCount: 1 },
        },
      },
      {
        properties: {
          title: SHEET_TABS.AUDIT_LOG,
          gridProperties: { rowCount: 1000, columnCount: AUDIT_LOG_HEADERS.length, frozenRowCount: 1 },
        },
      },
    ],
  };

  const created = await fetchGoogleJson<SpreadsheetMetadataResponse>(SHEETS_BASE_URL, token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const dbInfo = await ensureDatabaseSchema(token, created.spreadsheetId);
  await styleDatabaseHeaders(token, created.spreadsheetId, dbInfo.tabs);

  let snippetRowCount = 0;
  if (includeStarterRow) {
    await createSnippetInSheet(
      token,
      created.spreadsheetId,
      {
        title: 'Contoh Awal — Database STCD Siap',
        language: 'javascript',
        code: `// Contoh data awal dari STCD\n// Anda bisa mengedit atau menghapus baris ini kapan saja.\nconst status = {\n  app: 'STCD',\n  database: 'Google Sheets',\n  ready: true,\n};\nconsole.log(status);`,
      },
      actorEmail
    );
    snippetRowCount = 1;
  }

  await appendAuditLog(token, created.spreadsheetId, {
    action: 'CREATE_DB',
    targetId: created.spreadsheetId,
    detail: includeStarterRow
      ? `Database "${safeTitle}" dibuat dengan 3 tab, header terformat, dan 1 contoh awal`
      : `Database "${safeTitle}" dibuat dengan skema Snippets, SnippetChunks, AuditLog`,
    actorEmail,
  });

  return {
    ...dbInfo,
    snippetRowCount,
    auditRowCount: includeStarterRow ? 2 : 1,
  };
}

export async function fetchAllSnippets(
  token: string,
  spreadsheetId: string
): Promise<SnippetRecord[]> {
  const ranges = [
    `${quoteSheetName(SHEET_TABS.SNIPPETS)}!A2:I`,
    `${quoteSheetName(SHEET_TABS.CHUNKS)}!A2:D`,
  ];
  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const data = await fetchGoogleJson<BatchGetResponse>(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}`,
    token
  );

  const snippetRows = data.valueRanges?.[0]?.values ?? [];
  const chunkRows = data.valueRanges?.[1]?.values ?? [];

  const chunkMap = new Map<string, Array<{ index: number; content: string }>>();
  for (const row of chunkRows) {
    const snippetId = String(row[1] ?? '').trim();
    const index = Number.parseInt(String(row[2] ?? '0'), 10);
    const content = String(row[3] ?? '');
    if (!snippetId || Number.isNaN(index)) continue;

    const bucket = chunkMap.get(snippetId) ?? [];
    bucket.push({ index, content });
    chunkMap.set(snippetId, bucket);
  }

  const records: SnippetRecord[] = [];
  for (const row of snippetRows) {
    const id = String(row[0] ?? '').trim();
    if (!id) continue;

    const order = Number(row[1] ?? 0);
    const title = String(row[2] ?? '').trim() || 'Tanpa Judul';
    const language = normalizeLanguage(row[3]);
    const inlineCode = String(row[4] ?? '');
    const chunkCount = Number.parseInt(String(row[6] ?? '0'), 10) || 0;

    let code = inlineCode;
    if (chunkCount > 0) {
      const parts = chunkMap.get(id) ?? [];
      parts.sort((a, b) => a.index - b.index);
      if (parts.length > 0) {
        code = parts.map((p) => p.content).join('');
      }
    }

    const storedSize = Number.parseInt(String(row[5] ?? '0'), 10);
    const sizeBytes = storedSize > 0 ? storedSize : getByteSize(code);
    const createdAt = String(row[7] ?? '') || new Date(order || Date.now()).toISOString();
    const updatedAt = String(row[8] ?? '') || createdAt;

    records.push({
      id,
      order: Number.isFinite(order) && order > 0 ? order : Date.now(),
      title,
      language,
      code,
      sizeBytes,
      chunkCount,
      createdAt,
      updatedAt,
    });
  }

  records.sort((a, b) => b.order - a.order);
  return records;
}

export async function appendAuditLog(
  token: string,
  spreadsheetId: string,
  entry: { action: AuditAction; targetId: string; detail: string; actorEmail: string }
): Promise<void> {
  const row = [
    createUniqueId('log'),
    new Date().toISOString(),
    entry.action,
    entry.targetId,
    entry.detail.slice(0, 1000),
    entry.actorEmail,
  ];
  const range = `${quoteSheetName(SHEET_TABS.AUDIT_LOG)}!A:F`;
  await fetchGoogleJson(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ values: [row] }),
    }
  );
}

export async function fetchAuditLogs(
  token: string,
  spreadsheetId: string,
  limit = 100
): Promise<AuditLogRecord[]> {
  const range = `${quoteSheetName(SHEET_TABS.AUDIT_LOG)}!A2:F`;
  const data = await fetchGoogleJson<{ values?: string[][] }>(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    token
  );

  const rows = data.values ?? [];
  const logs: AuditLogRecord[] = rows
    .filter((row) => String(row[0] ?? '').trim().length > 0)
    .map((row) => ({
      logId: String(row[0] ?? ''),
      timestamp: String(row[1] ?? ''),
      action: String(row[2] ?? ''),
      targetId: String(row[3] ?? ''),
      detail: String(row[4] ?? ''),
      actorEmail: String(row[5] ?? ''),
    }));

  logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return logs.slice(0, limit);
}

async function appendRowsInBatches(
  token: string,
  spreadsheetId: string,
  range: string,
  rows: string[][]
): Promise<void> {
  for (let i = 0; i < rows.length; i += IMPORT_BATCH_SIZE) {
    const slice = rows.slice(i, i + IMPORT_BATCH_SIZE);
    await fetchGoogleJson(
      `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ values: slice }),
      }
    );
  }
}

async function deleteRowsByIndexes(
  token: string,
  spreadsheetId: string,
  sheetId: number,
  zeroBasedRowIndexes: number[]
): Promise<void> {
  if (zeroBasedRowIndexes.length === 0) return;

  // Delete strictly bottom-to-top so earlier deletions never shift subsequent row indexes
  const sortedDesc = Array.from(new Set(zeroBasedRowIndexes)).sort((a, b) => b - a);
  const requests = sortedDesc.map((rowIdx) => ({
    deleteDimension: {
      range: {
        sheetId,
        dimension: 'ROWS',
        startIndex: rowIdx,
        endIndex: rowIdx + 1,
      },
    },
  }));

  await fetchGoogleJson(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );
}

async function findMatchingRowIndexes(
  token: string,
  spreadsheetId: string,
  tabName: string,
  columnLetter: string,
  targetValue: string
): Promise<number[]> {
  const range = `${quoteSheetName(tabName)}!${columnLetter}:${columnLetter}`;
  const data = await fetchGoogleJson<{ values?: string[][] }>(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    token
  );
  const rows = data.values ?? [];
  const matches: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i]?.[0] ?? '').trim() === targetValue) {
      matches.push(i);
    }
  }
  return matches;
}

export async function createSnippetInSheet(
  token: string,
  spreadsheetId: string,
  input: SnippetInput,
  actorEmail: string
): Promise<SnippetRecord> {
  const nowIso = new Date().toISOString();
  const order = Date.now();
  const id = createUniqueId('snp');
  const sizeBytes = getByteSize(input.code);
  const { inlineCode, chunkRows } = buildSnippetChunks(id, input.code);

  // Write chunks first so the Snippets row never points to missing chunks
  if (chunkRows.length > 0) {
    await appendRowsInBatches(
      token,
      spreadsheetId,
      `${quoteSheetName(SHEET_TABS.CHUNKS)}!A:D`,
      chunkRows
    );
  }

  const row = [
    id,
    String(order),
    input.title.trim(),
    input.language,
    inlineCode,
    String(sizeBytes),
    String(chunkRows.length),
    nowIso,
    nowIso,
  ];

  try {
    await appendRowsInBatches(
      token,
      spreadsheetId,
      `${quoteSheetName(SHEET_TABS.SNIPPETS)}!A:I`,
      [row]
    );
  } catch (err) {
    // Best-effort cleanup of orphan chunks if main append failed
    if (chunkRows.length > 0) {
      try {
        const meta = await fetchSpreadsheetMetadata(token, spreadsheetId);
        const chunksTab = mapSpreadsheetTabs(meta).find((t) => t.title === SHEET_TABS.CHUNKS);
        if (chunksTab) {
          const orphanIndexes = await findMatchingRowIndexes(
            token,
            spreadsheetId,
            SHEET_TABS.CHUNKS,
            'B',
            id
          );
          await deleteRowsByIndexes(token, spreadsheetId, chunksTab.sheetId, orphanIndexes);
        }
      } catch {
        // Swallow cleanup error to preserve root failure cause
      }
    }
    throw err;
  }

  await appendAuditLog(token, spreadsheetId, {
    action: 'CREATE_SNIPPET',
    targetId: id,
    detail: `Menambah snippet "${input.title.trim()}" (${input.language}, ${sizeBytes} byte, ${chunkRows.length} chunk)`,
    actorEmail,
  });

  return {
    id,
    order,
    title: input.title.trim(),
    language: input.language,
    code: input.code,
    sizeBytes,
    chunkCount: chunkRows.length,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateSnippetInSheet(
  token: string,
  spreadsheetId: string,
  existing: SnippetRecord,
  input: SnippetInput,
  actorEmail: string
): Promise<SnippetRecord> {
  const rowIndexes = await findMatchingRowIndexes(
    token,
    spreadsheetId,
    SHEET_TABS.SNIPPETS,
    'A',
    existing.id
  );
  if (rowIndexes.length === 0) {
    throw new GoogleApiError(
      'Snippet tidak ditemukan lagi di Google Sheets. Silakan muat ulang data.',
      404,
      'NOT_FOUND'
    );
  }

  const targetRowNumber = rowIndexes[0] + 1;
  const updatedAt = new Date().toISOString();
  const sizeBytes = getByteSize(input.code);
  const { inlineCode, chunkRows } = buildSnippetChunks(existing.id, input.code);

  // Replace existing chunks for this snippet cleanly
  const meta = await fetchSpreadsheetMetadata(token, spreadsheetId);
  const chunksTab = mapSpreadsheetTabs(meta).find((t) => t.title === SHEET_TABS.CHUNKS);
  if (chunksTab) {
    const oldChunkIndexes = await findMatchingRowIndexes(
      token,
      spreadsheetId,
      SHEET_TABS.CHUNKS,
      'B',
      existing.id
    );
    if (oldChunkIndexes.length > 0) {
      await deleteRowsByIndexes(token, spreadsheetId, chunksTab.sheetId, oldChunkIndexes);
    }
  }

  if (chunkRows.length > 0) {
    await appendRowsInBatches(
      token,
      spreadsheetId,
      `${quoteSheetName(SHEET_TABS.CHUNKS)}!A:D`,
      chunkRows
    );
  }

  const updatedRow = [
    existing.id,
    String(existing.order),
    input.title.trim(),
    input.language,
    inlineCode,
    String(sizeBytes),
    String(chunkRows.length),
    existing.createdAt,
    updatedAt,
  ];

  const updateRange = `${quoteSheetName(SHEET_TABS.SNIPPETS)}!A${targetRowNumber}:I${targetRowNumber}`;
  await fetchGoogleJson(
    `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      updateRange
    )}?valueInputOption=RAW`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [updatedRow] }),
    }
  );

  await appendAuditLog(token, spreadsheetId, {
    action: 'UPDATE_SNIPPET',
    targetId: existing.id,
    detail: `Memperbarui snippet "${input.title.trim()}" (${input.language}, ${sizeBytes} byte, ${chunkRows.length} chunk)`,
    actorEmail,
  });

  return {
    ...existing,
    title: input.title.trim(),
    language: input.language,
    code: input.code,
    sizeBytes,
    chunkCount: chunkRows.length,
    updatedAt,
  };
}

export async function deleteSnippetFromSheet(
  token: string,
  spreadsheetId: string,
  snippet: SnippetRecord,
  actorEmail: string
): Promise<void> {
  const meta = await fetchSpreadsheetMetadata(token, spreadsheetId);
  const tabs = mapSpreadsheetTabs(meta);
  const snippetsTab = tabs.find((t) => t.title === SHEET_TABS.SNIPPETS);
  const chunksTab = tabs.find((t) => t.title === SHEET_TABS.CHUNKS);

  if (!snippetsTab) {
    throw new GoogleApiError('Tab "Snippets" tidak ditemukan di spreadsheet.', 404);
  }

  const snippetIndexes = await findMatchingRowIndexes(
    token,
    spreadsheetId,
    SHEET_TABS.SNIPPETS,
    'A',
    snippet.id
  );
  if (snippetIndexes.length > 0) {
    await deleteRowsByIndexes(token, spreadsheetId, snippetsTab.sheetId, snippetIndexes);
  }

  if (chunksTab) {
    const chunkIndexes = await findMatchingRowIndexes(
      token,
      spreadsheetId,
      SHEET_TABS.CHUNKS,
      'B',
      snippet.id
    );
    if (chunkIndexes.length > 0) {
      await deleteRowsByIndexes(token, spreadsheetId, chunksTab.sheetId, chunkIndexes);
    }
  }

  await appendAuditLog(token, spreadsheetId, {
    action: 'DELETE_SNIPPET',
    targetId: snippet.id,
    detail: `Menghapus snippet "${snippet.title}" (${snippet.language})`,
    actorEmail,
  });
}

export async function bulkImportSnippetsToSheet(
  token: string,
  spreadsheetId: string,
  existingSnippets: SnippetRecord[],
  incoming: Array<SnippetInput & { id?: string; order?: number }>,
  actorEmail: string,
  action: 'IMPORT_JSON' | 'MIGRATE_LOCAL'
): Promise<{ importedCount: number; skippedDuplicates: number }> {
  const existingIds = new Set(existingSnippets.map((item) => item.id));
  const snippetRows: string[][] = [];
  const chunkRows: string[][] = [];
  let skippedDuplicates = 0;

  const baseOrder = Date.now();
  incoming.forEach((item, idx) => {
    const candidateId = item.id?.trim() || createUniqueId('imp');
    if (existingIds.has(candidateId)) {
      skippedDuplicates += 1;
      return;
    }
    existingIds.add(candidateId);

    const nowIso = new Date().toISOString();
    const order = item.order && item.order > 0 ? item.order : baseOrder - idx;
    const sizeBytes = getByteSize(item.code);
    const chunked = buildSnippetChunks(candidateId, item.code);

    snippetRows.push([
      candidateId,
      String(order),
      item.title.trim(),
      item.language,
      chunked.inlineCode,
      String(sizeBytes),
      String(chunked.chunkRows.length),
      nowIso,
      nowIso,
    ]);
    chunkRows.push(...chunked.chunkRows);
  });

  if (chunkRows.length > 0) {
    await appendRowsInBatches(
      token,
      spreadsheetId,
      `${quoteSheetName(SHEET_TABS.CHUNKS)}!A:D`,
      chunkRows
    );
  }

  if (snippetRows.length > 0) {
    await appendRowsInBatches(
      token,
      spreadsheetId,
      `${quoteSheetName(SHEET_TABS.SNIPPETS)}!A:I`,
      snippetRows
    );

    await appendAuditLog(token, spreadsheetId, {
      action,
      targetId: spreadsheetId,
      detail: `${
        action === 'MIGRATE_LOCAL' ? 'Migrasi data lokal' : 'Impor JSON'
      }: ${snippetRows.length} snippet ditambahkan, ${skippedDuplicates} duplikat dilewati`,
      actorEmail,
    });
  }

  return { importedCount: snippetRows.length, skippedDuplicates };
}

export async function refreshDatabaseStats(
  token: string,
  spreadsheetId: string
): Promise<ConnectedDatabase> {
  return ensureDatabaseSchema(token, spreadsheetId);
}
