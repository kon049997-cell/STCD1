import { AlertCircle, RefreshCw } from 'lucide-react';
import type { AuditLogRecord, DataViewState } from '../types/snippet';
import { formatDateTimeWIB } from '../utils/formatters';

interface AuditLogViewProps {
  logs: AuditLogRecord[];
  state: DataViewState;
  errorMessage: string | null;
  hasDatabase: boolean;
  onRefresh: () => void;
  onOpenDatabase: () => void;
}

const ACTION_LABEL_MAP: Record<string, string> = {
  CREATE_DB: 'Buat Database',
  CONNECT_DB: 'Hubungkan Database',
  CREATE_SNIPPET: 'Tambah Snippet',
  UPDATE_SNIPPET: 'Ubah Snippet',
  DELETE_SNIPPET: 'Hapus Snippet',
  IMPORT_JSON: 'Impor JSON',
  MIGRATE_LOCAL: 'Migrasi Lokal',
  EXPORT_JSON: 'Ekspor JSON',
};

export function AuditLogView({
  logs,
  state,
  errorMessage,
  hasDatabase,
  onRefresh,
  onOpenDatabase,
}: AuditLogViewProps) {
  if (!hasDatabase) {
    return (
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-100">Riwayat Log Belum Tersedia</h2>
        <p className="mt-2 text-sm text-slate-400">
          Hubungkan database Google Sheets terlebih dahulu untuk melihat catatan aktivitas.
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
    <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Riwayat Aktivitas Database</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Menampilkan 100 aktivitas terbaru dari tab AuditLog di Google Sheets.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={state === 'loading'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${state === 'loading' ? 'animate-spin' : ''}`} />
          Muat Ulang Log
        </button>
      </div>

      {state === 'loading' ? (
        <div className="divide-y divide-slate-800/80">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-4 px-6 py-3.5 animate-pulse">
              <div className="col-span-2 h-4 rounded bg-slate-800" />
              <div className="col-span-5 h-4 rounded bg-slate-800" />
              <div className="col-span-3 h-4 rounded bg-slate-800" />
              <div className="col-span-2 h-4 rounded bg-slate-800 ml-auto w-24" />
            </div>
          ))}
        </div>
      ) : null}

      {state === 'error' ? (
        <div className="px-6 py-10 text-center">
          <AlertCircle className="h-6 w-6 text-rose-400 mx-auto mb-2" />
          <p className="text-sm text-rose-300">{errorMessage || 'Gagal memuat riwayat aktivitas.'}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      ) : null}

      {state === 'empty' ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm text-slate-400">Belum ada catatan aktivitas di tab AuditLog.</p>
        </div>
      ) : null}

      {state === 'ready' ? (
        <div className="dev-scroll overflow-x-auto max-h-[560px]">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-[#161F30] text-xs font-semibold text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-6 py-3 text-left">Aksi</th>
                <th className="px-4 py-3 text-left">Rincian</th>
                <th className="px-4 py-3 text-left">Pengguna</th>
                <th className="px-6 py-3 text-right">Waktu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {logs.map((entry) => (
                <tr key={entry.logId} className="hover:bg-slate-800/35 transition-colors">
                  <td className="px-6 py-3 text-xs font-medium text-slate-200 whitespace-nowrap">
                    {ACTION_LABEL_MAP[entry.action] ?? entry.action}
                  </td>
                  <td
                    className="px-4 py-3 text-xs text-slate-300 max-w-md truncate"
                    title={entry.detail}
                  >
                    {entry.detail}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400 font-mono truncate max-w-[200px]">
                    {entry.actorEmail || '—'}
                  </td>
                  <td className="px-6 py-3 text-xs text-slate-400 font-mono tabular-nums text-right whitespace-nowrap">
                    {formatDateTimeWIB(entry.timestamp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
