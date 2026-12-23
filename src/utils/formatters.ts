/**
 * DevVault Pro v2.0.0 — Pure Formatting, Validation & File Utilities
 */

import { MAX_SHEET_CELL_CHARS } from '../config/constants';
import { LANGUAGE_OPTIONS, type SnippetLanguage } from '../types/snippet';

const ALLOWED_LANGUAGES = new Set<string>(LANGUAGE_OPTIONS.map((item) => item.value));

export function getByteSize(text: string): number {
  return new Blob([text]).size;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

export function formatNumberID(value: number): string {
  return new Intl.NumberFormat('id-ID').format(value);
}

export function formatDateTimeWIB(isoString?: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';

  const formatted = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);

  return `${formatted} WIB`;
}

export function sanitizeFileName(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'snippet';
}

export function normalizeLanguage(raw?: string): SnippetLanguage {
  const normalized = (raw || '').trim().toLowerCase();
  if (ALLOWED_LANGUAGES.has(normalized)) {
    return normalized as SnippetLanguage;
  }
  return 'javascript';
}

export function getLanguageLabel(lang: SnippetLanguage): string {
  return LANGUAGE_OPTIONS.find((item) => item.value === lang)?.label ?? lang;
}

export function getLanguageExtension(lang: SnippetLanguage): string {
  return LANGUAGE_OPTIONS.find((item) => item.value === lang)?.extension ?? 'txt';
}

export function isLanguageRunnable(lang: SnippetLanguage): boolean {
  return LANGUAGE_OPTIONS.find((item) => item.value === lang)?.runnable ?? false;
}

/**
 * Splits a string into fixed-size chunks below Google Sheets' 50,000-character cell limit.
 */
export function chunkString(value: string, chunkSize = MAX_SHEET_CELL_CHARS): string[] {
  if (!value) return [];
  const safeSize = Math.max(1000, chunkSize);
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += safeSize) {
    chunks.push(value.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Extracts a Google Spreadsheet ID from either a full Google Sheets URL or a raw ID.
 */
export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{15,})/);
  if (urlMatch?.[1]) return urlMatch[1];

  if (/^[a-zA-Z0-9-_]{15,120}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function createUniqueId(prefix = 'snp'): string {
  const ts = Date.now();
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${ts}_${rand}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted clipboard permissions
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
