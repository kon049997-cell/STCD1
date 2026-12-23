import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import type { ToastMessage } from '../types/snippet';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const STYLE_MAP = {
  success: {
    border: 'border-emerald-500/30',
    iconClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  error: {
    border: 'border-rose-500/30',
    iconClass: 'text-rose-400',
    Icon: AlertCircle,
  },
  warning: {
    border: 'border-amber-500/30',
    iconClass: 'text-amber-400',
    Icon: TriangleAlert,
  },
  info: {
    border: 'border-sky-500/30',
    iconClass: 'text-sky-400',
    Icon: Info,
  },
} as const;

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
      role="region"
      aria-label="Notifikasi"
    >
      {toasts.map((toast) => {
        const config = STYLE_MAP[toast.type];
        const Icon = config.Icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border ${config.border} bg-[#111827] px-4 py-3 text-sm text-slate-100 shadow-lg`}
          >
            <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${config.iconClass}`} />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-100 leading-snug">{toast.title}</p>
              {toast.description ? (
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">{toast.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-slate-500 hover:text-slate-200 transition-colors cursor-pointer shrink-0"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
