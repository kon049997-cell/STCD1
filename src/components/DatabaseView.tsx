import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  HardDriveUpload,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { DEFAULT_SPREADSHEET_TITLE } from '../config/constants';
import type { ConnectedDatabase, SpreadsheetFileInfo } from '../types/snippet';
import {
  copyTextToClipboard,
  formatDateTimeWIB,
  formatNumberID,
  parseSpreadsheetId,
} from '../utils/formatters';

interface DatabaseViewProps {
  activeDb: ConnectedDatabase | null;
  availableSheets: SpreadsheetFileInfo[];
  isLoadingList: boolean;
  isBusy: boolean;
  legacyLocalCount: number;
  snippetCount: number;
  onCreateDatabase: (title: string, includeStarterRow: boolean) => void;
  onConnectSpreadsheet: (spreadsheetId: string, label?: string) => void;
  onRefreshDatabase: () => void;
  onRefreshList: () => void;
  onExportJson: () => void;
  onImportJsonFile: (file: File) => void;
  onMigrateLegacy: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function DatabaseView({
  activeDb,
  availableSheets,
  isLoadingList,
  isBusy,
  legacyLocalCount,
  snippetCount,
  onCreateDatabase,
  onConnectSpreadsheet,
  onRefreshDatabase,
  onRefreshList,
  onExportJson,
  onImportJsonFile,
  onMigrateLegacy,
  onNotify,
}: DatabaseViewProps) {
  const [newTitle, setNewTitle] = useState(DEFAULT_SPREADSHEET_TITLE);
  const [includeStarterRow, setIncludeStarterRow] = useState(true);
  const [manualInput, setManualInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'id' | 'url' | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCopyValue = async (field: 'id' | 'url', value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedField(field);
      onNotify?.(
        'success',
        field === 'id' ? 'ID spreadsheet disalin' : 'URL spreadsheet disalin',
        value
      );
      window.setTimeout(() => setCopiedField(null), 1800);
    } else {
      onNotify?.('error', 'Gagal menyalin otomatis', 'Salin langsung dari kotak teks.');
    }
  };

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim()) {
      setInputError('Nama spreadsheet baru wajib diisi.');
      return;
    }
    setInputError(null);
    onCreateDatabase(newTitle.trim(), includeStarterRow);
  };

  const handleManualConnect = (event: FormEvent) => {
    event.preventDefault();
    const parsedId = parseSpreadsheetId(manualInput);
    if (!parsedId) {
      setInputError('Masukkan ID atau URL Google Sheets yang valid.');
      return;
    }
    setInputError(null);
    onConnectSpreadsheet(parsedId);
    setManualInput('');
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onImportJsonFile(file);
    }
    event.target.value = '';
  };

  return (
    <div className="space-y-6">
      {activeDb ? (
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-sky-400">Spreadsheet Database Aktif</p>
              <h2 className="mt-1 text-xl font-semibold text-slate-100 break-words">
                {activeDb.title}
              </h2>

              <div className="mt-4 grid grid-cols-1 gap-2.5 max-w-2xl">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-[11px] text-slate-500">ID Spreadsheet</span>
                    <span className="block font-mono text-xs text-slate-200 truncate" title={activeDb.spreadsheetId}>
                      {activeDb.spreadsheetId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyValue('id', activeDb.spreadsheetId)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {copiedField === 'id' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedField === 'id' ? 'Disalin' : 'Salin ID'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-[11px] text-slate-500">URL Spreadsheet</span>
                    <a
                      href={activeDb.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block font-mono text-xs text-sky-400 hover:text-sky-300 truncate"
                      title={activeDb.spreadsheetUrl}
                    >
                      {activeDb.spreadsheetUrl}
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyValue('url', activeDb.spreadsheetUrl)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {copiedField === 'url' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedField === 'url' ? 'Disalin' : 'Salin URL'}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRefreshDatabase}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                Periksa Skema
              </button>

              <a
                href={activeDb.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Buka Google Sheets
              </a>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-800 pt-5">
            <div>
              <p className="text-xs text-slate-400">Tab Snippets</p>
              <p className="mt-1 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
                {formatNumberID(activeDb.snippetRowCount)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Baris utama snippet</p>
            </div>

            <div>
              <p className="text-xs text-slate-400">Tab SnippetChunks</p>
              <p className="mt-1 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
                {formatNumberID(activeDb.chunkRowCount)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Pecahan kode &gt; 45.000 karakter</p>
            </div>

            <div>
              <p className="text-xs text-slate-400">Tab AuditLog</p>
              <p className="mt-1 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
                {formatNumberID(activeDb.auditRowCount)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Catatan perubahan data</p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Impor JSON ke Sheet
            </button>

            <button
              type="button"
              onClick={onExportJson}
              disabled={isBusy || snippetCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Ekspor JSON ({formatNumberID(snippetCount)})
            </button>

            {legacyLocalCount > 0 ? (
              <button
                type="button"
                onClick={onMigrateLegacy}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                <HardDriveUpload className="h-3.5 w-3.5" />
                Migrasi Data Lokal ({formatNumberID(legacyLocalCount)})
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center gap-2.5 mb-2">
            <Plus className="h-4 w-4 text-sky-400" />
            <h3 className="text-base font-semibold text-slate-100">Buat Database Baru</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed mb-4">
            Membuat spreadsheet baru di Google Sheets lengkap dengan tab Snippets, SnippetChunks,
            AuditLog, format header rapi, dan opsi data contoh awal.
          </p>

          <form onSubmit={handleCreateSubmit} className="space-y-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Nama spreadsheet database"
              disabled={isBusy}
              className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeStarterRow}
                onChange={(e) => setIncludeStarterRow(e.target.checked)}
                disabled={isBusy}
                className="h-4 w-4 rounded border-slate-600 bg-[#0B1120] accent-sky-500"
              />
              Isi 1 contoh data awal agar database langsung terisi
            </label>
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
              Buat &amp; Isi Spreadsheet Database
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center gap-2.5 mb-2">
            <Link2 className="h-4 w-4 text-sky-400" />
            <h3 className="text-base font-semibold text-slate-100">Hubungkan via ID atau URL</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed mb-4">
            Tempel tautan Google Sheets atau ID spreadsheet. Skema 3 tab akan dilengkapi otomatis.
          </p>

          <form onSubmit={handleManualConnect} className="space-y-3">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              disabled={isBusy}
              className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2.5 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-600 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Link2 className="h-4 w-4" />
              Hubungkan Spreadsheet
            </button>
          </form>
        </section>
      </div>

      {inputError ? (
        <p role="alert" className="text-sm text-rose-400">
          {inputError}
        </p>
      ) : null}

      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Spreadsheet Tersedia di Google Drive
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Hanya menampilkan spreadsheet yang dibuat atau diizinkan untuk aplikasi ini.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshList}
            disabled={isLoadingList}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
            Segarkan Daftar
          </button>
        </div>

        {isLoadingList ? (
          <div className="divide-y divide-slate-800/80">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="px-6 py-4 flex items-center justify-between animate-pulse">
                <div className="space-y-2 w-1/2">
                  <div className="h-4 w-48 rounded bg-slate-800" />
                  <div className="h-3 w-64 rounded bg-slate-800" />
                </div>
                <div className="h-8 w-24 rounded bg-slate-800" />
              </div>
            ))}
          </div>
        ) : availableSheets.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-400">
            Belum ada spreadsheet yang dibuat melalui aplikasi ini. Buat database baru di atas.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {availableSheets.map((file) => {
              const isCurrent = activeDb?.spreadsheetId === file.id;
              return (
                <div
                  key={file.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">
                      {file.name}
                      {isCurrent ? (
                        <span className="ml-2 text-xs font-normal text-sky-400">· Aktif</span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                      Diubah {formatDateTimeWIB(file.modifiedTime)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy || isCurrent}
                    onClick={() => onConnectSpreadsheet(file.id, file.name)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-default whitespace-nowrap ${
                      isCurrent
                        ? 'border border-sky-500/30 text-sky-400'
                        : 'border border-slate-700 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {isCurrent ? 'Terhubung' : 'Gunakan Database'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
