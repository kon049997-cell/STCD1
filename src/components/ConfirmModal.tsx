import { useEffect } from 'react';
import { Loader2, X } from 'lucide-react';
import type { ConfirmDialogState } from '../types/snippet';

interface ConfirmModalProps {
  dialog: ConfirmDialogState | null;
  onCancel: () => void;
}

export function ConfirmModal({ dialog, onCancel }: ConfirmModalProps) {
  useEffect(() => {
    if (!dialog?.open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dialog.isProcessing) {
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dialog, onCancel]);

  if (!dialog?.open) return null;

  const variant = dialog.variant ?? 'primary';
  const confirmButtonClass =
    variant === 'danger'
      ? 'bg-rose-500 text-white hover:bg-rose-400'
      : variant === 'warning'
        ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
        : 'bg-sky-500 text-slate-950 hover:bg-sky-400';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !dialog.isProcessing) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-700/80 bg-[#111827] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2 id="confirm-modal-title" className="text-lg font-semibold text-slate-100">
            {dialog.title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={dialog.isProcessing}
            className="text-slate-400 hover:text-slate-200 disabled:opacity-50 cursor-pointer"
            aria-label="Tutup dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">{dialog.message}</p>

        {dialog.details && dialog.details.length > 0 ? (
          <ul className="mt-4 space-y-1.5 rounded-lg border border-slate-800 bg-[#0B1120] p-3 text-xs text-slate-300 font-mono">
            {dialog.details.map((line, index) => (
              <li key={index} className="truncate">
                {line}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={dialog.isProcessing}
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {dialog.cancelLabel ?? 'Batal'}
          </button>
          <button
            type="button"
            onClick={() => {
              void dialog.onConfirm();
            }}
            disabled={dialog.isProcessing}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap ${confirmButtonClass}`}
          >
            {dialog.isProcessing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {dialog.isProcessing ? 'Memproses...' : dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
