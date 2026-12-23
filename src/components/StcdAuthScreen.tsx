/**
 * STCD — Google-Only Sign-In Screen
 * Authenticated backend screen restricted exclusively to Google Sign-In.
 * Automatically connects and loads data from Google Sheets after login.
 */

import { Loader2 } from 'lucide-react';
import { APP_NAME, APP_VERSION } from '../config/constants';

interface StcdAuthScreenProps {
  isConnectingGoogle: boolean;
  notice?: string | null;
  onSignInWithGoogle: () => void;
}

export function StcdAuthScreen({
  isConnectingGoogle,
  notice,
  onSignInWithGoogle,
}: StcdAuthScreenProps) {
  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-800/80 px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-6">
          <span className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            {APP_NAME}
          </span>
          <span className="text-xs font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {APP_VERSION}
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-8 sm:p-10 text-center">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Masuk ke {APP_NAME}
          </h1>
          <p className="mt-2.5 text-sm text-slate-400 leading-relaxed">
            Gunakan akun Google Anda untuk masuk. Setelah berhasil login, data dari Google Sheets
            akan dimuat secara otomatis.
          </p>

          <div className="mt-8 flex flex-col items-center gap-4">
            <button
              type="button"
              onClick={onSignInWithGoogle}
              disabled={isConnectingGoogle}
              className="gsi-material-button w-full max-w-[280px] justify-center"
            >
              <div className="gsi-material-button-content-wrapper">
                {isConnectingGoogle ? (
                  <Loader2 className="h-5 w-5 animate-spin text-slate-700" />
                ) : (
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="block h-5 w-5"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  </div>
                )}
                <span className="gsi-material-button-contents">
                  {isConnectingGoogle ? 'Menghubungkan...' : 'Sign in with Google'}
                </span>
              </div>
            </button>

            {notice ? (
              <p
                role="alert"
                className="w-full rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 leading-relaxed text-left"
              >
                {notice}
              </p>
            ) : null}
          </div>

          <p className="mt-8 text-[11px] text-slate-500 leading-relaxed">
            Memerlukan izin akses Google Sheets dan Google Drive (khusus file aplikasi) untuk
            membaca dan menyimpan data Anda.
          </p>
        </div>
      </main>
    </div>
  );
}
