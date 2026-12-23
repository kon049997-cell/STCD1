import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Pencil,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { RunnerExecutionState, SnippetRecord } from '../types/snippet';
import {
  copyTextToClipboard,
  formatBytes,
  formatDateTimeWIB,
  getLanguageExtension,
  getLanguageLabel,
  isLanguageRunnable,
  sanitizeFileName,
  triggerFileDownload,
} from '../utils/formatters';
import { runSnippetInSandbox } from '../utils/codeRunner';
import { CodeBlock } from './CodeBlock';

interface SnippetCardProps {
  snippet: SnippetRecord;
  onEdit: (snippet: SnippetRecord) => void;
  onDelete: (snippet: SnippetRecord) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function SnippetCard({ snippet, onEdit, onDelete, onNotify }: SnippetCardProps) {
  const [copied, setCopied] = useState(false);
  const [runner, setRunner] = useState<RunnerExecutionState>({ status: 'idle', entries: [] });

  const runnable = isLanguageRunnable(snippet.language);

  const handleRun = async () => {
    setRunner({ status: 'running', entries: [] });
    const result = await runSnippetInSandbox(snippet.code, snippet.language);
    setRunner({
      status: 'done',
      entries: result.entries,
      previewHtml: result.previewHtml,
      executedAt: new Date().toISOString(),
    });
  };

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(snippet.code);
    if (ok) {
      setCopied(true);
      onNotify('success', 'Kode berhasil disalin', snippet.title);
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      onNotify(
        'error',
        'Gagal menyalin otomatis',
        'Buka mode Edit atau unduh file untuk menyalin kode secara manual.'
      );
    }
  };

  const handleDownload = () => {
    const ext = getLanguageExtension(snippet.language);
    const filename = `${sanitizeFileName(snippet.title)}.${ext}.txt`;
    triggerFileDownload(snippet.code, filename, 'text/plain;charset=utf-8');
    onNotify('info', 'File diunduh', filename);
  };

  return (
    <article className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
      <div className="px-5 py-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-slate-100 leading-snug break-words">
            {snippet.title}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 tabular-nums">
            <span className="text-slate-300 font-medium">
              {getLanguageLabel(snippet.language)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(snippet.sizeBytes)}</span>
            {snippet.chunkCount > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-400">{snippet.chunkCount} chunk</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>Diperbarui {formatDateTimeWIB(snippet.updatedAt)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={runner.status === 'running'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              runnable
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'border border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {runner.status === 'running' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Jalankan
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Tersalin' : 'Salin'}
          </button>

          <button
            type="button"
            onClick={() => onEdit(snippet)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5" />
            Ubah
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh .txt
          </button>

          <button
            type="button"
            onClick={() => onDelete(snippet)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus
          </button>
        </div>
      </div>

      <CodeBlock code={snippet.code} language={snippet.language} />

      {runner.status !== 'idle' ? (
        <div className="border-t border-slate-800 bg-[#090F1C] px-4 py-3">
          <div className="flex items-center justify-between gap-4 mb-2">
            <span className="text-xs font-medium text-slate-400 tabular-nums">
              Output Sandbox
              {runner.executedAt ? ` · ${formatDateTimeWIB(runner.executedAt)}` : ''}
            </span>
            <button
              type="button"
              onClick={() => setRunner({ status: 'idle', entries: [] })}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Tutup
            </button>
          </div>

          {runner.status === 'running' ? (
            <div className="flex items-center gap-2 text-xs text-sky-400 py-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Menjalankan kode di sandbox terisolasi...
            </div>
          ) : (
            <div className="space-y-2">
              <div className="dev-scroll max-h-60 overflow-auto space-y-1 font-mono text-xs whitespace-pre-wrap break-words">
                {runner.entries.map((entry) => {
                  const colorClass =
                    entry.type === 'error'
                      ? 'text-rose-400'
                      : entry.type === 'warning'
                        ? 'text-amber-400'
                        : entry.type === 'success'
                          ? 'text-emerald-400'
                          : 'text-slate-300';
                  return (
                    <div key={entry.id} className={colorClass}>
                      {entry.text}
                    </div>
                  );
                })}
              </div>

              {runner.previewHtml ? (
                <iframe
                  title={`Pratinjau ${snippet.title}`}
                  sandbox="allow-scripts"
                  srcDoc={runner.previewHtml}
                  className="mt-2 h-64 w-full rounded-lg border border-slate-700 bg-white"
                />
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </article>
  );
}
