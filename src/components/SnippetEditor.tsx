import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Loader2, Save, X } from 'lucide-react';
import { MAX_SHEET_CELL_CHARS } from '../config/constants';
import {
  LANGUAGE_OPTIONS,
  type SnippetInput,
  type SnippetLanguage,
  type SnippetRecord,
} from '../types/snippet';
import { formatBytes, formatNumberID, getByteSize } from '../utils/formatters';

interface SnippetEditorProps {
  editingSnippet: SnippetRecord | null;
  isSubmitting: boolean;
  hasDatabase: boolean;
  onSave: (input: SnippetInput, existing: SnippetRecord | null) => Promise<void>;
  onCancelEdit: () => void;
  onOpenDatabase: () => void;
}

export function SnippetEditor({
  editingSnippet,
  isSubmitting,
  hasDatabase,
  onSave,
  onCancelEdit,
  onOpenDatabase,
}: SnippetEditorProps) {
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<SnippetLanguage>('javascript');
  const [code, setCode] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (editingSnippet) {
      setTitle(editingSnippet.title);
      setLanguage(editingSnippet.language);
      setCode(editingSnippet.code);
      setValidationError(null);
    } else {
      setTitle('');
      setLanguage('javascript');
      setCode('');
      setValidationError(null);
    }
  }, [editingSnippet]);

  const charCount = code.length;
  const byteSize = getByteSize(code);
  const chunkCount =
    charCount > MAX_SHEET_CELL_CHARS ? Math.ceil(charCount / MAX_SHEET_CELL_CHARS) : 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setValidationError('Judul snippet wajib diisi.');
      return;
    }
    if (!code.trim()) {
      setValidationError('Isi kode tidak boleh kosong.');
      return;
    }

    setValidationError(null);
    await onSave(
      {
        title: trimmedTitle,
        language,
        code,
      },
      editingSnippet
    );
  };

  const handleCodeKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const target = event.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const next = `${code.slice(0, start)}  ${code.slice(end)}`;
    setCode(next);
    window.requestAnimationFrame(() => {
      target.selectionStart = start + 2;
      target.selectionEnd = start + 2;
    });
  };

  if (!hasDatabase) {
    return (
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-100">Database Belum Terhubung</h2>
        <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">
          Buat spreadsheet database baru atau hubungkan spreadsheet yang sudah ada sebelum
          menyimpan snippet kode.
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
    <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            {editingSnippet ? 'Perbarui Snippet' : 'Tambah Snippet Baru'}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Data disimpan ke Google Sheets menggunakan mode RAW agar rumus tetap aman sebagai teks.
          </p>
        </div>

        {editingSnippet ? (
          <button
            type="button"
            onClick={onCancelEdit}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Batal Ubah
          </button>
        ) : null}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="snippet-title"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Judul Snippet
            </label>
            <input
              id="snippet-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Validasi Input Formulir"
              maxLength={200}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="snippet-language"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Bahasa Pemrograman
            </label>
            <select
              id="snippet-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as SnippetLanguage)}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label htmlFor="snippet-code" className="text-xs font-medium text-slate-300">
              Kode Sumber
            </label>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {formatNumberID(charCount)} karakter · {formatBytes(byteSize)}
              {chunkCount > 0 ? ` · ${chunkCount} chunk` : ''}
            </span>
          </div>
          <textarea
            id="snippet-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={handleCodeKeyDown}
            placeholder="Tempel kode Anda di sini. Tekan Tab untuk indentasi 2 spasi."
            disabled={isSubmitting}
            spellCheck={false}
            className="dev-scroll font-mono w-full min-h-[380px] resize-y rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-3.5 text-[13px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
          />
          {chunkCount > 0 ? (
            <p className="mt-1.5 text-xs text-sky-400">
              Kode melebihi batas sel Google Sheets (45.000 karakter) dan akan dibagi otomatis ke{' '}
              {chunkCount} baris pada tab SnippetChunks.
            </p>
          ) : null}
        </div>

        {validationError ? (
          <p role="alert" className="text-sm text-rose-400">
            {validationError}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {editingSnippet ? (
            <button
              type="button"
              onClick={onCancelEdit}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
          ) : null}
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {editingSnippet ? 'Simpan Perubahan' : 'Simpan ke Google Sheets'}
          </button>
        </div>
      </form>
    </section>
  );
}
