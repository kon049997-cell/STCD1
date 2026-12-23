export function SnippetListSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Memuat daftar snippet">
      {Array.from({ length: 3 }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden animate-pulse"
        >
          <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 flex-1 min-w-[200px]">
              <div className="h-5 w-56 rounded bg-slate-800" />
              <div className="h-3.5 w-44 rounded bg-slate-800/80" />
            </div>
            <div className="flex gap-1.5">
              <div className="h-7 w-20 rounded-lg bg-slate-800" />
              <div className="h-7 w-16 rounded-lg bg-slate-800" />
              <div className="h-7 w-16 rounded-lg bg-slate-800" />
            </div>
          </div>
          <div className="border-t border-slate-800 bg-[#0B1120] px-4 py-5 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-slate-800/70" />
            <div className="h-3.5 w-1/2 rounded bg-slate-800/70" />
            <div className="h-3.5 w-2/3 rounded bg-slate-800/70" />
          </div>
        </div>
      ))}
    </div>
  );
}
