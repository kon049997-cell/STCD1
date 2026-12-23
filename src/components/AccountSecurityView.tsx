/**
 * STCD v5.0.0 — Google Account, Linked Database & Security Logs View
 */

import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, LogOut, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import {
  fetchStcdAuditLogs,
  fetchStcdProfile,
  fetchStcdUsers,
  StcdApiError,
  type StcdAuditLog,
  type StcdUser,
} from '../services/stcdAuthService';
import type { ConnectedDatabase } from '../types/snippet';
import { formatDateTimeWIB, formatNumberID } from '../utils/formatters';

interface AccountSecurityViewProps {
  currentUser: StcdUser;
  activeDb: ConnectedDatabase | null;
  isStaticMode?: boolean;
  onUserUpdated: (user: StcdUser) => void;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const EVENT_LABEL_MAP: Record<string, string> = {
  google_login: 'Login Google',
  github_login: 'Login GitHub',
  sheet_linked: 'Database Terhubung',
  logout: 'Keluar',
  setup_admin: 'Setup Admin',
  register: 'Daftar Akun',
  login_success: 'Login Berhasil',
  login_failed: 'Login Gagal',
  password_changed: 'Ganti Password',
  password_reset_completed: 'Reset Selesai',
};

export function AccountSecurityView({
  currentUser,
  activeDb,
  isStaticMode = false,
  onUserUpdated,
  onLogout,
  onNotify,
}: AccountSecurityViewProps) {
  const [auditLogs, setAuditLogs] = useState<StcdAuditLog[]>([]);
  const [users, setUsers] = useState<StcdUser[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(!isStaticMode);

  const loadAccountData = useCallback(async () => {
    if (isStaticMode) {
      setIsLoadingMeta(false);
      return;
    }
    setIsLoadingMeta(true);
    try {
      const [profileRes, logsRes] = await Promise.all([
        fetchStcdProfile(),
        fetchStcdAuditLogs(),
      ]);
      onUserUpdated(profileRes.user);
      setAuditLogs(logsRes);

      if (profileRes.user.role === 'admin') {
        const usersRes = await fetchStcdUsers();
        setUsers(usersRes);
      }
    } catch (err) {
      const message =
        err instanceof StcdApiError ? err.message : 'Gagal memuat informasi akun dari server.';
      onNotify('error', 'Gagal memuat profil', message);
    } finally {
      setIsLoadingMeta(false);
    }
  }, [isStaticMode, onNotify, onUserUpdated]);

  useEffect(() => {
    void loadAccountData();
    // Load once when mounting account view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      {/* Account Summary */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {currentUser.picture ? (
              <img
                src={currentUser.picture}
                alt={currentUser.displayName}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full border border-slate-700 object-cover shrink-0"
              />
            ) : (
              <div className="h-12 w-12 rounded-full border border-slate-700 bg-slate-800 flex items-center justify-center shrink-0">
                <ShieldCheck className="h-5 w-5 text-sky-400" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-slate-100 truncate">
                {currentUser.displayName}
              </h2>
              <p className="mt-0.5 text-xs font-mono text-slate-400 truncate">
                {currentUser.email || currentUser.username}
                {' · '}
                <span className="text-sky-400">
                  {currentUser.role === 'admin' ? 'Administrator' : 'Pengguna'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isStaticMode ? (
              <button
                type="button"
                onClick={() => void loadAccountData()}
                disabled={isLoadingMeta}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingMeta ? 'animate-spin' : ''}`} />
                Segarkan
              </button>
            ) : null}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-800 pt-5">
          <div>
            <p className="text-xs text-slate-400">Metode Login</p>
            <p className="mt-1 text-sm font-medium text-emerald-400">
              Google Account
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Login Terakhir</p>
            <p className="mt-1 text-sm font-mono text-slate-200 tabular-nums">
              {formatDateTimeWIB(currentUser.lastLoginAt ?? undefined)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Database Terkait</p>
            {activeDb ? (
              <a
                href={activeDb.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1.5 text-sm font-mono text-sky-400 hover:text-sky-300 truncate max-w-full"
              >
                <span className="truncate">{activeDb.title}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            ) : (
              <p className="mt-1 text-sm text-slate-400">Belum terhubung</p>
            )}
          </div>
        </div>
      </section>

      {/* Admin-only Google User Directory */}
      {currentUser.role === 'admin' ? (
        <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-6 py-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sky-400" />
              <h3 className="text-base font-semibold text-slate-100">Daftar Akun Terdaftar</h3>
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {formatNumberID(users.length)} akun
            </span>
          </div>

          <div className="dev-scroll overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="bg-[#161F30] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-6 py-3 font-semibold text-left">Pengguna</th>
                  <th className="px-4 py-3 font-semibold text-left">Peran</th>
                  <th className="px-4 py-3 font-semibold text-left">Spreadsheet ID</th>
                  <th className="px-6 py-3 font-semibold text-right">Login Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/30">
                    <td className="px-6 py-3">
                      <p className="font-medium text-slate-100">{u.displayName}</p>
                      <p className="font-mono text-[11px] text-slate-500">{u.email || u.username}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {u.role === 'admin' ? 'Administrator' : 'Pengguna'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400 truncate max-w-[200px]">
                      {u.activeSpreadsheetId || '—'}
                    </td>
                    <td className="px-6 py-3 font-mono text-slate-400 tabular-nums text-right whitespace-nowrap">
                      {formatDateTimeWIB(u.lastLoginAt ?? undefined)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Security Audit Log Table */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="border-b border-slate-800 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-100">Riwayat Login &amp; Koneksi</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Catatan autentikasi akun Google dan pengaitan database Google Sheets.
          </p>
        </div>

        <div className="dev-scroll overflow-x-auto max-h-[380px]">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[#161F30] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold text-left">Aktivitas</th>
                <th className="px-4 py-3 font-semibold text-left">Akun</th>
                <th className="px-4 py-3 font-semibold text-left">Keterangan</th>
                <th className="px-6 py-3 font-semibold text-right">Waktu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-8 text-center text-slate-500">
                    {isStaticMode
                      ? 'Mode web statis aktif — riwayat perubahan data tersimpan langsung di tab AuditLog Google Sheets.'
                      : isLoadingMeta
                        ? 'Memuat riwayat...'
                        : 'Belum ada riwayat aktivitas.'}
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30">
                    <td className="px-6 py-2.5 font-medium text-slate-200 whitespace-nowrap">
                      {EVENT_LABEL_MAP[log.event] ?? log.event}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-400 whitespace-nowrap">
                      {log.username || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-300 truncate max-w-sm" title={log.detail}>
                      {log.detail}
                    </td>
                    <td className="px-6 py-2.5 font-mono text-slate-400 tabular-nums text-right whitespace-nowrap">
                      {formatDateTimeWIB(log.timestamp)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
