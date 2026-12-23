/**
 * DevVault Pro v2.1.0 — Responsive Google Sheets Data Table
 * Displays live snippet records fetched from the connected Google Sheets backend
 * with live search, language filtering, column sorting, pagination, and row actions.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  type DataViewState,
  type SnippetLanguage,
  type SnippetRecord,
} from '../types/snippet';
import {
  copyTextToClipboard,
  formatBytes,
  formatDateTimeWIB,
  formatNumberID,
  getLanguageLabel,
} from '../utils/formatters';
import { CodeBlock } from './CodeBlock';

interface SnippetDataTableProps {
  snippets: SnippetRecord[];
  state: DataViewState;
  errorMessage: string | null;
  hasDatabase: boolean;
  onRefresh: () => void;
  onEdit: (snippet: SnippetRecord) => void;
  onDelete: (snippet: SnippetRecord) => void;
  onOpenDatabase: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

type SortKey = 'title' | 'language' | 'sizeBytes' | 'chunkCount' | 'updatedAt';
type SortDirection = 'asc' | 'desc';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export function SnippetDataTable({
  snippets,
  state,
  errorMessage,
  hasDatabase,
  onRefresh,
  onEdit,
  onDelete,
  onOpenDatabase,
  onNotify,
}: SnippetDataTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState<'all' | SnippetLanguage>('all');
  const [sortKey, setSortKey] = useState<SortKey>('updatedAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewSnippet, setPreviewSnippet] = useState<SnippetRecord | null>(null);

  useEffect(() => {
    if (!previewSnippet) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewSnippet(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewSnippet]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'title' || key === 'language' ? 'asc' : 'desc');
    }
    setCurrentPage(1);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-sky-400" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-sky-400" />
    );
  };

  const filteredAndSorted = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = snippets.filter((row) => {
      if (languageFilter !== 'all' && row.language !== languageFilter) return false;
      if (!query) return true;
      return (
        row.title.toLowerCase().includes(query) ||
        row.id.toLowerCase().includes(query) ||
        row.language.toLowerCase().includes(query) ||
        row.code.toLowerCase().includes(query)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'title') {
        cmp = a.title.localeCompare(b.title, 'id');
      } else if (sortKey === 'language') {
        cmp = a.language.localeCompare(b.language, 'id');
      } else if (sortKey === 'sizeBytes') {
        cmp = a.sizeBytes - b.sizeBytes;
      } else if (sortKey === 'chunkCount') {
        cmp = a.chunkCount - b.chunkCount;
      } else {
        cmp = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [snippets, searchQuery, languageFilter, sortKey, sortDir]);

  const totalRows = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalRows);
  const pageRows = filteredAndSorted.slice(startIndex, endIndex);

  const handleCopy = async (snippet: SnippetRecord) => {
    const ok = await copyTextToClipboard(snippet.code);
    if (ok) {
      setCopiedId(snippet.id);
      onNotify('success', 'Kode berhasil disalin', snippet.title);
      window.setTimeout(() => setCopiedId((prev) => (prev === snippet.id ? null : prev)), 1800);
    } else {
      onNotify('error', 'Gagal menyalin otomatis', 'Buka pratinjau untuk menyalin secara manual.');
    }
  };

  if (!hasDatabase) {
    return (
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-100">Tabel Data Belum Tersedia</h2>
        <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">
          Hubungkan database Google Sheets terlebih dahulu untuk menampilkan data dalam tabel.
        </p>
        <button
          type="button"
          onClick={onOpenDatabase}
          className="mt-5 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer"
        >
          Kelola Database Sheet
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        {/* Toolbar: search, language filter, page size & refresh */}
        <div className="border-b border-slate-800 px-4 sm:px-6 py-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Cari ID, judul, bahasa, atau kode..."
              aria-label="Cari data tabel"
              className="w-full rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-10 pr-4 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={languageFilter}
              onChange={(e) => {
                setLanguageFilter(e.target.value as 'all' | SnippetLanguage);
                setCurrentPage(1);
              }}
              aria-label="Filter bahasa"
              className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            >
              <option value="all">Semua Bahasa</option>
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              aria-label="Baris per halaman"
              className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 font-mono tabular-nums focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size} baris / hal
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onRefresh}
              disabled={state === 'loading'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${state === 'loading' ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
          </div>
        </div>

        {/* Loading skeleton */}
        {state === 'loading' ? (
          <div className="divide-y divide-slate-800/80" aria-busy="true" aria-label="Memuat tabel">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-4 px-6 py-3.5 animate-pulse">
                <div className="col-span-4 h-4 rounded bg-slate-800" />
                <div className="col-span-2 h-4 rounded bg-slate-800" />
                <div className="col-span-2 h-4 rounded bg-slate-800 ml-auto w-16" />
                <div className="col-span-2 h-4 rounded bg-slate-800 ml-auto w-24" />
                <div className="col-span-2 h-4 rounded bg-slate-800 ml-auto w-20" />
              </div>
            ))}
          </div>
        ) : null}

        {/* Error state */}
        {state === 'error' ? (
          <div className="px-6 py-12 text-center">
            <AlertCircle className="h-6 w-6 text-rose-400 mx-auto mb-2" />
            <p className="text-sm text-rose-300 max-w-md mx-auto">
              {errorMessage || 'Gagal mengambil data dari Google Sheets.'}
            </p>
            <button
              type="button"
              onClick={onRefresh}
              className="mt-4 rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : null}

        {/* Empty state */}
        {state !== 'loading' && state !== 'error' && totalRows === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-slate-300 font-medium">
              {snippets.length === 0
                ? 'Belum ada baris data di tab Snippets.'
                : 'Tidak ada baris yang cocok dengan pencarian Anda.'}
            </p>
            {snippets.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setLanguageFilter('all');
                  setCurrentPage(1);
                }}
                className="mt-3 rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                Reset Filter
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Populated responsive data table */}
        {state !== 'loading' && state !== 'error' && totalRows > 0 ? (
          <>
            <div className="dev-scroll overflow-x-auto max-h-[600px]">
              <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-[#161F30] text-xs font-semibold text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-6 py-3 text-left w-[30%]">
                      <button
                        type="button"
                        onClick={() => handleSort('title')}
                        className="inline-flex items-center gap-1.5 hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        Judul &amp; ID
                        {renderSortIcon('title')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left w-[14%]">
                      <button
                        type="button"
                        onClick={() => handleSort('language')}
                        className="inline-flex items-center gap-1.5 hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        Bahasa
                        {renderSortIcon('language')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right w-[12%]">
                      <button
                        type="button"
                        onClick={() => handleSort('sizeBytes')}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        Ukuran
                        {renderSortIcon('sizeBytes')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right w-[9%]">
                      <button
                        type="button"
                        onClick={() => handleSort('chunkCount')}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        Chunk
                        {renderSortIcon('chunkCount')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right w-[18%]">
                      <button
                        type="button"
                        onClick={() => handleSort('updatedAt')}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        Diperbarui
                        {renderSortIcon('updatedAt')}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-center w-[17%]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {pageRows.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="px-6 py-3.5 max-w-[260px]">
                        <p className="font-medium text-slate-100 truncate" title={row.title}>
                          {row.title}
                        </p>
                        <p
                          className="mt-0.5 text-[11px] font-mono text-slate-500 truncate"
                          title={row.id}
                        >
                          {row.id}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-300 whitespace-nowrap">
                        {getLanguageLabel(row.language)}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono text-slate-300 tabular-nums text-right whitespace-nowrap">
                        {formatBytes(row.sizeBytes)}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono text-slate-400 tabular-nums text-right whitespace-nowrap">
                        {formatNumberID(row.chunkCount)}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono text-slate-400 tabular-nums text-right whitespace-nowrap">
                        {formatDateTimeWIB(row.updatedAt)}
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewSnippet(row)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-400 transition-colors cursor-pointer"
                            title="Pratinjau kode"
                            aria-label={`Pratinjau ${row.title}`}
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopy(row)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-400 transition-colors cursor-pointer"
                            title="Salin kode"
                            aria-label={`Salin ${row.title}`}
                          >
                            {copiedId === row.id ? (
                              <Check className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(row)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-400 transition-colors cursor-pointer"
                            title="Ubah snippet"
                            aria-label={`Ubah ${row.title}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(row)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 transition-colors cursor-pointer"
                            title="Hapus snippet"
                            aria-label={`Hapus ${row.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination footer */}
            <div className="border-t border-slate-800 px-4 sm:px-6 py-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-400 tabular-nums">
                Menampilkan {formatNumberID(startIndex + 1)}–{formatNumberID(endIndex)} dari{' '}
                {formatNumberID(totalRows)} baris
                {totalRows !== snippets.length
                  ? ` (disaring dari ${formatNumberID(snippets.length)})`
                  : ''}
              </p>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Sebelumnya
                </button>

                <span className="px-2 text-xs font-mono text-slate-300 tabular-nums whitespace-nowrap">
                  Hal {formatNumberID(safePage)} / {formatNumberID(totalPages)}
                </span>

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  Berikutnya
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* Code preview modal */}
      {previewSnippet ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewSnippet(null);
          }}
        >
          <div className="w-full max-w-3xl rounded-xl border border-slate-700 bg-[#111827] overflow-hidden shadow-2xl">
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-800">
              <div className="min-w-0">
                <h3
                  id="preview-modal-title"
                  className="text-base font-semibold text-slate-100 truncate"
                >
                  {previewSnippet.title}
                </h3>
                <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                  {getLanguageLabel(previewSnippet.language)} ·{' '}
                  {formatBytes(previewSnippet.sizeBytes)} · {previewSnippet.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSnippet(null)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
                aria-label="Tutup pratinjau"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <CodeBlock code={previewSnippet.code} language={previewSnippet.language} />

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-800 bg-[#0D1424]">
              <button
                type="button"
                onClick={() => void handleCopy(previewSnippet)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Kode
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = previewSnippet;
                  setPreviewSnippet(null);
                  onEdit(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
                Ubah di Editor
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
