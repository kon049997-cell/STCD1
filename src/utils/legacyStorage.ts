/**
 * DevVault Pro v2.0.0 — Legacy v1.0.1 Storage Reader
 * Reads existing local snippets from IndexedDB (DevVaultDB_v1) or localStorage (v_db)
 * solely for explicit user-confirmed migration into Google Sheets.
 */

import {
  LEGACY_IDB_NAME,
  LEGACY_IDB_STORE,
  LEGACY_LOCALSTORAGE_KEY,
} from '../config/constants';
import type { LegacySnippetRecord, SnippetInput } from '../types/snippet';
import { normalizeLanguage } from './formatters';

function readIndexedDbRows(): Promise<LegacySnippetRecord[]> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve([]);
      return;
    }

    let opened: IDBOpenDBRequest;
    try {
      opened = window.indexedDB.open(LEGACY_IDB_NAME);
    } catch {
      resolve([]);
      return;
    }

    opened.onerror = () => resolve([]);
    opened.onupgradeneeded = () => {
      // Do not create legacy database if it does not exist
      opened.transaction?.abort();
      resolve([]);
    };
    opened.onsuccess = () => {
      const db = opened.result;
      if (!db.objectStoreNames.contains(LEGACY_IDB_STORE)) {
        db.close();
        resolve([]);
        return;
      }

      try {
        const tx = db.transaction(LEGACY_IDB_STORE, 'readonly');
        const store = tx.objectStore(LEGACY_IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? (req.result as LegacySnippetRecord[]) : [];
          db.close();
          resolve(rows);
        };
        req.onerror = () => {
          db.close();
          resolve([]);
        };
      } catch {
        db.close();
        resolve([]);
      }
    };
  });
}

function readLocalStorageRows(): LegacySnippetRecord[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_LOCALSTORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LegacySnippetRecord[]) : [];
  } catch {
    return [];
  }
}

export async function detectLegacyLocalSnippets(): Promise<Array<SnippetInput & { id?: string; order?: number }>> {
  const idbRows = await readIndexedDbRows();
  const rawRows = idbRows.length > 0 ? idbRows : readLocalStorageRows();

  const normalized: Array<SnippetInput & { id?: string; order?: number }> = [];
  for (const row of rawRows) {
    const title = String(row.title ?? row.t ?? '').trim();
    const code = String(row.code ?? row.c ?? '');
    if (!title || !code.trim()) continue;
    normalized.push({
      id: row.id ? String(row.id) : undefined,
      order: Number.isFinite(Number(row.order)) ? Number(row.order) : undefined,
      title,
      language: normalizeLanguage(row.language ?? row.l),
      code,
    });
  }

  return normalized;
}
