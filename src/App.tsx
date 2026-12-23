/**
 * STCD v5.0.0 — Google-Only Login + Auto Google Sheets Database + Real-Time WebSocket Sync
 *
 * Flow:
 * 1. User clicks "Sign in with Google" (client-side OAuth, in-memory token only).
 * 2. Backend (/api/v1/auth/google) verifies the Google Bearer token via Google userinfo API
 *    and issues a backend session JWT for REST + WebSocket (/ws).
 * 3. Workspace automatically connects to the account's linked Google Sheets database,
 *    reuses the latest STCD spreadsheet in Drive, or creates & populates a brand-new one.
 * 4. The active spreadsheetId is saved to the user's backend profile so the same Google account
 *    reconnects to its database across sessions and devices.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Code2,
  Database,
  ExternalLink,
  FilePlus2,
  History,
  Loader2,
  LogOut,
  Radio,
  Search,
  ShieldCheck,
  Table2,
  WifiOff,
} from 'lucide-react';
import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_SPREADSHEET_TITLE,
  SNIPPETS_PAGE_SIZE,
} from './config/constants';
import { getAccessToken, googleSignIn, logoutGoogle } from './services/authService';
import {
  appendAuditLog,
  bulkImportSnippetsToSheet,
  createDatabaseSpreadsheet,
  createSnippetInSheet,
  deleteSnippetFromSheet,
  ensureDatabaseSchema,
  fetchAllSnippets,
  fetchAuditLogs,
  listAppSpreadsheets,
  refreshDatabaseStats,
  UnauthorizedError,
  updateSnippetInSheet,
} from './services/googleSheetsService';
import {
  realtimeClient,
  type RealtimePresenceState,
  type WsConnectionStatus,
} from './services/realtimeClient';
import {
  buildClientGoogleUser,
  fetchAuthStatus,
  isStaticMode,
  loginWithGoogleAccessToken,
  logoutStcdSession,
  registerSessionClearedListener,
  saveActiveSpreadsheetPreference,
  type StcdAuthStatus,
  type StcdUser,
} from './services/stcdAuthService';
import type {
  ActiveNavView,
  AuditLogRecord,
  ConfirmDialogState,
  ConnectedDatabase,
  DataViewState,
  SnippetInput,
  SnippetRecord,
  SpreadsheetFileInfo,
  ToastMessage,
  ToastType,
} from './types/snippet';
import {
  createUniqueId,
  formatNumberID,
  normalizeLanguage,
  triggerFileDownload,
} from './utils/formatters';
import { detectLegacyLocalSnippets } from './utils/legacyStorage';
import { AccountSecurityView } from './components/AccountSecurityView';
import { AuditLogView } from './components/AuditLogView';
import { ConfirmModal } from './components/ConfirmModal';
import { DatabaseView } from './components/DatabaseView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleConnectCard } from './components/GoogleConnectCard';
import { SnippetCard } from './components/SnippetCard';
import { SnippetDataTable } from './components/SnippetDataTable';
import { SnippetEditor } from './components/SnippetEditor';
import { SnippetListSkeleton } from './components/SnippetListSkeleton';
import { StcdAuthScreen } from './components/StcdAuthScreen';
import { ToastContainer } from './components/ToastContainer';

interface NavTab {
  id: ActiveNavView;
  label: string;
  icon: typeof Table2;
}

const NAV_TABS: NavTab[] = [
  { id: 'table', label: 'Tabel Data', icon: Table2 },
  { id: 'snippets', label: 'Daftar Snippet', icon: Code2 },
  { id: 'editor', label: 'Editor Kode', icon: FilePlus2 },
  { id: 'database', label: 'Database Sheet', icon: Database },
  { id: 'logs', label: 'Riwayat Log', icon: History },
  { id: 'account', label: 'Akun & Keamanan', icon: ShieldCheck },
];

const WS_STATUS_LABEL: Record<WsConnectionStatus, string> = {
  connected: 'Sinkron Aktif',
  connecting: 'Menghubungkan',
  reconnecting: 'Menyambung ulang',
  disconnected: 'Offline',
};

function StcdWorkspace({
  currentUser,
  onUserUpdated,
  onGoogleSessionExpired,
  onLogout,
  onNotify,
  onConfirm,
  onCloseConfirm,
}: {
  currentUser: StcdUser;
  onUserUpdated: (user: StcdUser) => void;
  onGoogleSessionExpired: () => void;
  onLogout: () => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
  onConfirm: (dialog: ConfirmDialogState) => void;
  onCloseConfirm: () => void;
}) {
  const [activeView, setActiveView] = useState<ActiveNavView>('table');

  // WebSocket live sync state
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>(realtimeClient.getStatus());
  const [wsPresence, setWsPresence] = useState<RealtimePresenceState>(realtimeClient.getPresence());

  // Google Sheets Database & Snippet state
  const [hasGoogleToken, setHasGoogleToken] = useState<boolean>(() => Boolean(getAccessToken()));
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);
  const [googleLinkNotice, setGoogleLinkNotice] = useState<string | null>(null);
  const [activeDb, setActiveDb] = useState<ConnectedDatabase | null>(null);
  const [availableSheets, setAvailableSheets] = useState<SpreadsheetFileInfo[]>([]);
  const [isLoadingSheetsList, setIsLoadingSheetsList] = useState(false);
  const [isDbBusy, setIsDbBusy] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(() => Boolean(getAccessToken()));
  const [provisionStage, setProvisionStage] = useState('Menghubungkan ke Google Sheets...');
  const [provisionError, setProvisionError] = useState<string | null>(null);

  const [snippets, setSnippets] = useState<SnippetRecord[]>([]);
  const [snippetsState, setSnippetsState] = useState<DataViewState>('empty');
  const [snippetsError, setSnippetsError] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditState, setAuditState] = useState<DataViewState>('empty');
  const [auditError, setAuditError] = useState<string | null>(null);

  const [editingSnippet, setEditingSnippet] = useState<SnippetRecord | null>(null);
  const [isSavingSnippet, setIsSavingSnippet] = useState(false);
  const [legacyLocalSnippets, setLegacyLocalSnippets] = useState<
    Array<SnippetInput & { id?: string; order?: number }>
  >([]);

  const [cardSearch, setCardSearch] = useState('');
  const [cardPage, setCardPage] = useState(1);

  const activeDbRef = useRef<ConnectedDatabase | null>(null);
  activeDbRef.current = activeDb;
  const autoProvisionedRef = useRef(false);

  const actorEmail = currentUser.email || currentUser.username;

  // Detect optional legacy local DevVault snippets once
  useEffect(() => {
    void detectLegacyLocalSnippets()
      .then((items) => setLegacyLocalSnippets(items))
      .catch(() => setLegacyLocalSnippets([]));
  }, []);

  const handleGoogleUnauthorized = useCallback(
    (err: unknown) => {
      if (err instanceof UnauthorizedError) {
        onNotify('error', 'Sesi Google berakhir', 'Silakan masuk kembali dengan Google.');
        onGoogleSessionExpired();
        return true;
      }
      return false;
    },
    [onGoogleSessionExpired, onNotify]
  );

  const bindSpreadsheetToAccount = useCallback(
    async (spreadsheetId: string) => {
      try {
        const res = await saveActiveSpreadsheetPreference(spreadsheetId, currentUser);
        onUserUpdated(res.user);
      } catch {
        // Non-fatal if saving preference fails; active session remains connected
      }
    },
    [currentUser, onUserUpdated]
  );

  const loadSnippetsAndLogs = useCallback(
    async (spreadsheetId: string, opts?: { silent?: boolean }) => {
      const token = getAccessToken();
      if (!token) {
        onGoogleSessionExpired();
        return;
      }

      if (!opts?.silent) {
        setSnippetsState('loading');
        setAuditState('loading');
      }
      setSnippetsError(null);
      setAuditError(null);

      try {
        const [snippetList, logList] = await Promise.all([
          fetchAllSnippets(token, spreadsheetId),
          fetchAuditLogs(token, spreadsheetId, 100),
        ]);
        setSnippets(snippetList);
        setSnippetsState(snippetList.length > 0 ? 'ready' : 'empty');
        setAuditLogs(logList);
        setAuditState(logList.length > 0 ? 'ready' : 'empty');
      } catch (err) {
        if (handleGoogleUnauthorized(err)) return;
        const message =
          err instanceof Error ? err.message : 'Gagal mengambil data dari Google Sheets.';
        setSnippetsError(message);
        setSnippetsState('error');
        setAuditError(message);
        setAuditState('error');
        onNotify('error', 'Gagal membaca Google Sheets', message);
      }
    },
    [handleGoogleUnauthorized, onGoogleSessionExpired, onNotify]
  );

  const loadSpreadsheetList = useCallback(async () => {
    const token = getAccessToken();
    if (!token) return;

    setIsLoadingSheetsList(true);
    try {
      const files = await listAppSpreadsheets(token);
      setAvailableSheets(files);
    } catch (err) {
      if (handleGoogleUnauthorized(err)) return;
      onNotify(
        'error',
        'Gagal memuat daftar spreadsheet',
        err instanceof Error ? err.message : 'Periksa koneksi Google Drive Anda.'
      );
    } finally {
      setIsLoadingSheetsList(false);
    }
  }, [handleGoogleUnauthorized, onNotify]);

  const connectSpreadsheetInternal = useCallback(
    async (spreadsheetId: string, silentAuto = false) => {
      const token = getAccessToken();
      if (!token) {
        onGoogleSessionExpired();
        return;
      }

      setIsDbBusy(true);
      try {
        const db = await ensureDatabaseSchema(token, spreadsheetId);
        setActiveDb(db);
        await bindSpreadsheetToAccount(db.spreadsheetId);
        await loadSnippetsAndLogs(db.spreadsheetId);

        if (!silentAuto) {
          await appendAuditLog(token, db.spreadsheetId, {
            action: 'CONNECT_DB',
            targetId: db.spreadsheetId,
            detail: `Terhubung ke spreadsheet ${db.title}`,
            actorEmail,
          });
          onNotify('success', 'Database terhubung', db.title);
        }
      } catch (err) {
        if (handleGoogleUnauthorized(err)) return;
        if (!silentAuto) {
          onNotify(
            'error',
            'Gagal menghubungkan spreadsheet',
            err instanceof Error ? err.message : 'Pastikan ID atau izin file valid.'
          );
        }
      } finally {
        setIsDbBusy(false);
      }
    },
    [
      actorEmail,
      bindSpreadsheetToAccount,
      handleGoogleUnauthorized,
      loadSnippetsAndLogs,
      onGoogleSessionExpired,
      onNotify,
    ]
  );

  const runAutoProvision = useCallback(async () => {
    const token = getAccessToken();
    if (!token) return;

    setIsProvisioning(true);
    setProvisionError(null);
    setProvisionStage('Memeriksa database Google Sheets yang terhubung ke akun Anda...');
    setIsDbBusy(true);
    setSnippetsState('loading');
    setAuditState('loading');

    try {
      // 1) Try the spreadsheet already linked to this account on the backend
      const linkedId = currentUser.activeSpreadsheetId;
      if (linkedId) {
        try {
          const db = await ensureDatabaseSchema(token, linkedId);
          setActiveDb(db);
          setProvisionStage('Memuat data dari Google Sheets...');
          await Promise.all([loadSpreadsheetList(), loadSnippetsAndLogs(db.spreadsheetId)]);
          onNotify('success', 'Data Google Sheets dimuat', db.title);
          return;
        } catch (err) {
          if (handleGoogleUnauthorized(err)) return;
          void saveActiveSpreadsheetPreference(null, currentUser).catch(() => {});
        }
      }

      // 2) Reuse the most recent spreadsheet created by STCD in this user's Google Drive
      setProvisionStage('Mencari spreadsheet STCD di Google Drive...');
      const files = await listAppSpreadsheets(token);
      setAvailableSheets(files);
      if (files.length > 0) {
        const latest = files[0];
        const db = await ensureDatabaseSchema(token, latest.id);
        setActiveDb(db);
        setProvisionStage('Memuat data dari Google Sheets...');
        await Promise.all([
          bindSpreadsheetToAccount(db.spreadsheetId),
          loadSnippetsAndLogs(db.spreadsheetId),
        ]);
        onNotify('success', 'Data Google Sheets dimuat otomatis', db.title);
        return;
      }

      // 3) No spreadsheet exists yet — create & populate a fresh STCD Database automatically for this account
      setProvisionStage('Membuat spreadsheet database baru di Google Drive...');
      const accountSuffix = actorEmail ? ` — ${actorEmail}` : '';
      const createdDb = await createDatabaseSpreadsheet(
        token,
        `${DEFAULT_SPREADSHEET_TITLE}${accountSuffix}`,
        actorEmail,
        { includeStarterRow: true }
      );
      setActiveDb(createdDb);
      setProvisionStage('Memuat data awal dari Google Sheets...');
      await Promise.all([
        bindSpreadsheetToAccount(createdDb.spreadsheetId),
        loadSpreadsheetList(),
        loadSnippetsAndLogs(createdDb.spreadsheetId),
      ]);
      onNotify(
        'success',
        'Spreadsheet database dibuat otomatis',
        `${createdDb.title} siap dipakai — data langsung dimuat.`
      );
    } catch (err) {
      if (handleGoogleUnauthorized(err)) return;
      const message =
        err instanceof Error ? err.message : 'Coba muat ulang atau pilih spreadsheet secara manual.';
      setProvisionError(message);
      onNotify('error', 'Gagal memuat Google Sheets otomatis', message);
    } finally {
      setIsProvisioning(false);
      setIsDbBusy(false);
    }
  }, [
    actorEmail,
    bindSpreadsheetToAccount,
    currentUser.activeSpreadsheetId,
    handleGoogleUnauthorized,
    loadSnippetsAndLogs,
    loadSpreadsheetList,
    onNotify,
  ]);

  const handleLinkGoogleInsideWorkspace = async () => {
    if (isLinkingGoogle) return;
    setIsLinkingGoogle(true);
    setGoogleLinkNotice(null);
    try {
      await googleSignIn();
      setHasGoogleToken(true);
      onNotify('success', 'Google Sheets terhubung', 'Menyiapkan spreadsheet database Anda...');
      await runAutoProvision();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google. Coba lagi.';
      setGoogleLinkNotice(msg);
      onNotify('error', 'Koneksi Google gagal', msg);
    } finally {
      setIsLinkingGoogle(false);
    }
  };

  // Automatically connect and load Google Sheets data immediately after Google Sign-In
  useEffect(() => {
    if (autoProvisionedRef.current) return;
    autoProvisionedRef.current = true;
    if (getAccessToken()) {
      void runAutoProvision();
    }
    // Run exactly once on workspace mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Connect WebSocket only when backend server is available (skipped on static GitHub Pages)
  useEffect(() => {
    if (isStaticMode()) {
      return;
    }

    const unsubStatus = realtimeClient.subscribeStatus(setWsStatus);
    const unsubPresence = realtimeClient.subscribePresence(setWsPresence);
    const unsubSync = realtimeClient.subscribeSync((event) => {
      const currentDb = activeDbRef.current;
      if (!currentDb || event.roomId !== currentDb.spreadsheetId) return;

      const opLabel =
        event.op === 'create'
          ? 'menambahkan'
          : event.op === 'update'
            ? 'memperbarui'
            : event.op === 'delete'
              ? 'menghapus'
              : 'menyegarkan';
      onNotify(
        'info',
        'Sinkronisasi WebSocket',
        `${event.actorDisplayName || event.actorUsername} ${opLabel} data${event.title ? `: ${event.title}` : ''}. Memuat ulang...`
      );
      void loadSnippetsAndLogs(currentDb.spreadsheetId, { silent: true });
    });

    realtimeClient.connect();

    return () => {
      unsubStatus();
      unsubPresence();
      unsubSync();
      realtimeClient.disconnect();
    };
  }, [loadSnippetsAndLogs, onNotify]);

  // Isolate WebSocket room to active Google Sheets spreadsheetId
  useEffect(() => {
    if (isStaticMode()) return;
    realtimeClient.setRoom(activeDb?.spreadsheetId ?? null);
  }, [activeDb?.spreadsheetId]);

  const handleCreateDatabase = (title: string, includeStarterRow = true) => {
    const token = getAccessToken();
    if (!token) {
      onGoogleSessionExpired();
      return;
    }

    onConfirm({
      open: true,
      title: 'Buat & Isi Database Google Sheets?',
      message: includeStarterRow
        ? `Spreadsheet "${title}" akan dibuat di Google Drive Anda lengkap dengan tab Snippets, SnippetChunks, AuditLog, format header rapi, dan 1 contoh data awal.`
        : `Spreadsheet "${title}" akan dibuat di Google Drive Anda lengkap dengan tab Snippets, SnippetChunks, AuditLog, dan header database.`,
      confirmLabel: 'Buat & Isi Database',
      variant: 'primary',
      onConfirm: async () => {
        onCloseConfirm();
        setIsDbBusy(true);
        try {
          const db = await createDatabaseSpreadsheet(token, title, actorEmail, {
            includeStarterRow,
          });
          setActiveDb(db);
          await bindSpreadsheetToAccount(db.spreadsheetId);
          await Promise.all([loadSpreadsheetList(), loadSnippetsAndLogs(db.spreadsheetId)]);
          onNotify(
            'success',
            'Database Google Sheets siap',
            `${db.title} terhubung ke akun Anda.`
          );
          setActiveView('database');
        } catch (err) {
          if (handleGoogleUnauthorized(err)) return;
          onNotify(
            'error',
            'Gagal membuat database',
            err instanceof Error ? err.message : 'Periksa izin Google Drive.'
          );
        } finally {
          setIsDbBusy(false);
        }
      },
    });
  };

  const handleConnectSpreadsheet = (spreadsheetId: string, label?: string) => {
    onConfirm({
      open: true,
      title: 'Hubungkan ke Spreadsheet?',
      message: `Akun Google Anda akan dikaitkan ke ${label ? `"${label}"` : `ID ${spreadsheetId}`} dan struktur 3 tab akan dilengkapi bila belum ada.`,
      confirmLabel: 'Hubungkan',
      variant: 'primary',
      onConfirm: async () => {
        onCloseConfirm();
        await connectSpreadsheetInternal(spreadsheetId, false);
        setActiveView('database');
      },
    });
  };

  const handleRefreshDatabaseStats = async () => {
    const token = getAccessToken();
    if (!token || !activeDb) return;
    setIsDbBusy(true);
    try {
      const updated = await refreshDatabaseStats(token, activeDb.spreadsheetId);
      setActiveDb(updated);
      await loadSnippetsAndLogs(updated.spreadsheetId);
      onNotify('success', 'Skema & data diperbarui', updated.title);
    } catch (err) {
      if (handleGoogleUnauthorized(err)) return;
      onNotify(
        'error',
        'Gagal menyegarkan database',
        err instanceof Error ? err.message : 'Terjadi kesalahan API.'
      );
    } finally {
      setIsDbBusy(false);
    }
  };

  const handleSaveSnippet = async (input: SnippetInput, existing: SnippetRecord | null) => {
    const token = getAccessToken();
    if (!token || !activeDb) {
      onNotify('error', 'Database belum siap', 'Tunggu koneksi Google Sheets selesai.');
      return;
    }

    const doSave = async () => {
      setIsSavingSnippet(true);
      try {
        if (existing) {
          const updated = await updateSnippetInSheet(
            token,
            activeDb.spreadsheetId,
            existing,
            input,
            actorEmail
          );
          setSnippets((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          setEditingSnippet(null);
          realtimeClient.emitSnippetSync({
            roomId: activeDb.spreadsheetId,
            op: 'update',
            snippetId: updated.id,
            title: updated.title,
            language: updated.language,
            updatedAt: updated.updatedAt,
          });
          onNotify('success', 'Snippet diperbarui', updated.title);
        } else {
          const created = await createSnippetInSheet(
            token,
            activeDb.spreadsheetId,
            input,
            actorEmail
          );
          setSnippets((prev) => [created, ...prev]);
          setSnippetsState('ready');
          realtimeClient.emitSnippetSync({
            roomId: activeDb.spreadsheetId,
            op: 'create',
            snippetId: created.id,
            title: created.title,
            language: created.language,
            updatedAt: created.updatedAt,
          });
          onNotify('success', 'Snippet disimpan ke Google Sheets', created.title);
        }

        const logs = await fetchAuditLogs(token, activeDb.spreadsheetId, 100);
        setAuditLogs(logs);
        setAuditState(logs.length > 0 ? 'ready' : 'empty');
        setActiveView('table');
      } catch (err) {
        if (handleGoogleUnauthorized(err)) return;
        onNotify(
          'error',
          'Gagal menyimpan snippet',
          err instanceof Error ? err.message : 'Periksa koneksi Google Sheets.'
        );
      } finally {
        setIsSavingSnippet(false);
      }
    };

    if (existing) {
      onConfirm({
        open: true,
        title: 'Simpan Perubahan Snippet?',
        message: `Perubahan pada "${input.title}" akan memperbarui baris di Google Sheets dan disinkronkan via WebSocket.`,
        confirmLabel: 'Simpan Perubahan',
        variant: 'primary',
        onConfirm: async () => {
          onCloseConfirm();
          await doSave();
        },
      });
    } else {
      await doSave();
    }
  };

  const handleDeleteSnippet = (snippet: SnippetRecord) => {
    const token = getAccessToken();
    if (!token || !activeDb) return;

    onConfirm({
      open: true,
      title: 'Hapus Snippet Permanen?',
      message: `"${snippet.title}" akan dihapus dari tab Snippets dan SnippetChunks di Google Sheets.`,
      confirmLabel: 'Hapus Permanen',
      variant: 'danger',
      onConfirm: async () => {
        onCloseConfirm();
        setIsDbBusy(true);
        try {
          await deleteSnippetFromSheet(token, activeDb.spreadsheetId, snippet, actorEmail);
          setSnippets((prev) => {
            const next = prev.filter((item) => item.id !== snippet.id);
            setSnippetsState(next.length > 0 ? 'ready' : 'empty');
            return next;
          });
          realtimeClient.emitSnippetSync({
            roomId: activeDb.spreadsheetId,
            op: 'delete',
            snippetId: snippet.id,
            title: snippet.title,
            language: snippet.language,
          });
          onNotify('success', 'Snippet dihapus', snippet.title);
          const logs = await fetchAuditLogs(token, activeDb.spreadsheetId, 100);
          setAuditLogs(logs);
          setAuditState(logs.length > 0 ? 'ready' : 'empty');
        } catch (err) {
          if (handleGoogleUnauthorized(err)) return;
          onNotify(
            'error',
            'Gagal menghapus snippet',
            err instanceof Error ? err.message : 'Terjadi kesalahan saat menghapus.'
          );
        } finally {
          setIsDbBusy(false);
        }
      },
    });
  };

  const handleExportJson = async () => {
    if (snippets.length === 0) return;
    const payload = JSON.stringify(
      {
        app: APP_NAME,
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        snippets: snippets.map((s) => ({
          id: s.id,
          order: s.order,
          title: s.title,
          language: s.language,
          code: s.code,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        })),
      },
      null,
      2
    );
    triggerFileDownload(
      payload,
      `stcd-snippets-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json;charset=utf-8'
    );
    onNotify('success', 'Ekspor JSON selesai', `${formatNumberID(snippets.length)} snippet diunduh.`);

    const token = getAccessToken();
    if (token && activeDb) {
      await appendAuditLog(token, activeDb.spreadsheetId, {
        action: 'EXPORT_JSON',
        targetId: activeDb.spreadsheetId,
        detail: `Ekspor ${snippets.length} snippet ke JSON`,
        actorEmail,
      }).catch(() => {});
    }
  };

  const handleImportJsonFile = async (file: File) => {
    const token = getAccessToken();
    if (!token || !activeDb) {
      onNotify('error', 'Database belum siap', 'Tunggu koneksi Google Sheets selesai.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { snippets?: unknown[] })?.snippets)
          ? (parsed as { snippets: unknown[] }).snippets
          : null;

      if (!rawList || rawList.length === 0) {
        onNotify('error', 'Format JSON tidak sesuai', 'File tidak berisi daftar snippet.');
        return;
      }

      const normalized: Array<SnippetInput & { id?: string; order?: number }> = rawList
        .map((item) => {
          const obj = item as Record<string, unknown>;
          const title = String(obj.title ?? '').trim();
          const code = String(obj.code ?? '');
          if (!title) return null;
          return {
            id: typeof obj.id === 'string' ? obj.id : undefined,
            order: typeof obj.order === 'number' ? obj.order : undefined,
            title,
            language: normalizeLanguage(String(obj.language ?? 'javascript')),
            code,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (normalized.length === 0) {
        onNotify('error', 'Data kosong', 'Tidak ada baris snippet valid di file JSON.');
        return;
      }

      onConfirm({
        open: true,
        title: `Impor ${formatNumberID(normalized.length)} Snippet ke Google Sheets?`,
        message: 'Data dengan ID yang sudah ada akan dilewati otomatis untuk mencegah duplikasi.',
        confirmLabel: 'Mulai Impor',
        variant: 'primary',
        onConfirm: async () => {
          onCloseConfirm();
          setIsDbBusy(true);
          try {
            const res = await bulkImportSnippetsToSheet(
              token,
              activeDb.spreadsheetId,
              snippets,
              normalized,
              actorEmail,
              'IMPORT_JSON'
            );
            await loadSnippetsAndLogs(activeDb.spreadsheetId);
            realtimeClient.emitSnippetSync({
              roomId: activeDb.spreadsheetId,
              op: 'refresh',
              title: `Impor ${res.importedCount} snippet`,
            });
            onNotify(
              'success',
              'Impor selesai',
              `${formatNumberID(res.importedCount)} masuk, ${formatNumberID(res.skippedDuplicates)} duplikat dilewati.`
            );
          } catch (err) {
            if (handleGoogleUnauthorized(err)) return;
            onNotify(
              'error',
              'Impor gagal',
              err instanceof Error ? err.message : 'Terjadi kesalahan saat menulis ke Sheet.'
            );
          } finally {
            setIsDbBusy(false);
          }
        },
      });
    } catch {
      onNotify('error', 'File JSON tidak valid', 'Pastikan isi file berformat JSON yang benar.');
    }
  };

  const handleMigrateLegacy = () => {
    const token = getAccessToken();
    if (!token || !activeDb || legacyLocalSnippets.length === 0) return;

    onConfirm({
      open: true,
      title: `Migrasi ${formatNumberID(legacyLocalSnippets.length)} Data Lokal?`,
      message: 'Data lama di browser akan disalin ke Google Sheets (tanpa menghapus data lokal).',
      confirmLabel: 'Migrasi Sekarang',
      variant: 'primary',
      onConfirm: async () => {
        onCloseConfirm();
        setIsDbBusy(true);
        try {
          const res = await bulkImportSnippetsToSheet(
            token,
            activeDb.spreadsheetId,
            snippets,
            legacyLocalSnippets,
            actorEmail,
            'MIGRATE_LOCAL'
          );
          await loadSnippetsAndLogs(activeDb.spreadsheetId);
          realtimeClient.emitSnippetSync({
            roomId: activeDb.spreadsheetId,
            op: 'refresh',
            title: `Migrasi ${res.importedCount} snippet`,
          });
          onNotify(
            'success',
            'Migrasi selesai',
            `${formatNumberID(res.importedCount)} snippet berhasil dipindahkan.`
          );
        } catch (err) {
          if (handleGoogleUnauthorized(err)) return;
          onNotify(
            'error',
            'Migrasi gagal',
            err instanceof Error ? err.message : 'Terjadi kesalahan migrasi.'
          );
        } finally {
          setIsDbBusy(false);
        }
      },
    });
  };

  const handleOpenEdit = (snippet: SnippetRecord) => {
    setEditingSnippet(snippet);
    setActiveView('editor');
  };

  const filteredCards = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.language.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q)
    );
  }, [cardSearch, snippets]);

  const totalCardPages = Math.max(1, Math.ceil(filteredCards.length / SNIPPETS_PAGE_SIZE));
  const safeCardPage = Math.min(cardPage, totalCardPages);
  const visibleCards = useMemo(
    () =>
      filteredCards.slice(
        (safeCardPage - 1) * SNIPPETS_PAGE_SIZE,
        safeCardPage * SNIPPETS_PAGE_SIZE
      ),
    [filteredCards, safeCardPage]
  );

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Clean single-row header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#0B1120]/95 backdrop-blur px-4 sm:px-6 py-3.5">
        <div className="mx-auto max-w-7xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
              {APP_NAME}
            </span>
            {activeDb ? (
              <a
                href={activeDb.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono text-sky-400 hover:text-sky-300 transition-colors truncate max-w-[260px]"
                title={`Buka ${activeDb.title} di Google Sheets`}
              >
                <span className="text-slate-600">·</span>
                <span className="truncate">{activeDb.title}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ) : null}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!isStaticMode() ? (
              <div
                className="hidden sm:inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
                title="Status koneksi WebSocket real-time (/ws)"
              >
                {wsStatus === 'connected' ? (
                  <Radio className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-slate-500" />
                )}
                <span className={wsStatus === 'connected' ? 'text-emerald-400' : 'text-slate-400'}>
                  {WS_STATUS_LABEL[wsStatus]}
                </span>
                {wsStatus === 'connected' && wsPresence.connectionCount > 0 ? (
                  <span className="font-mono text-slate-400 tabular-nums">
                    ({formatNumberID(wsPresence.connectionCount)})
                  </span>
                ) : null}
              </div>
            ) : null}

            <span className="hidden lg:inline text-xs font-mono text-slate-400 whitespace-nowrap truncate max-w-[180px]">
              {currentUser.email}
            </span>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>

        <nav
          aria-label="Navigasi utama"
          className="mx-auto max-w-7xl mt-3 flex items-center gap-1 overflow-x-auto dev-scroll pb-0.5"
        >
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id !== 'editor') setEditingSnippet(null);
                  setActiveView(tab.id);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {!hasGoogleToken && activeView !== 'account' ? (
          <div className="max-w-xl mx-auto py-8">
            <GoogleConnectCard
              onConnectGoogle={() => void handleLinkGoogleInsideWorkspace()}
              isConnecting={isLinkingGoogle}
              notice={googleLinkNotice}
            />
          </div>
        ) : isProvisioning && !activeDb ? (
          <div className="max-w-lg mx-auto rounded-xl border border-slate-800 bg-[#111827] p-10 text-center my-8">
            <Loader2 className="h-7 w-7 animate-spin text-sky-400 mx-auto mb-4" />
            <h2 className="text-lg font-semibold text-slate-100">
              Memuat Data dari Google Sheets...
            </h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              {provisionStage}{' '}
              <span className="text-slate-200">{currentUser.email}</span>
            </p>
          </div>
        ) : provisionError && !activeDb && activeView !== 'database' && activeView !== 'account' ? (
          <div className="max-w-lg mx-auto rounded-xl border border-rose-500/30 bg-[#111827] p-8 text-center my-8">
            <AlertCircle className="h-7 w-7 text-rose-400 mx-auto mb-3" />
            <h2 className="text-lg font-semibold text-slate-100">
              Gagal Memuat Data Google Sheets
            </h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">{provisionError}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void runAutoProvision()}
                className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
              >
                Coba Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => setActiveView('database')}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                Kelola Database Sheet
              </button>
            </div>
          </div>
        ) : activeView === 'table' ? (
          <SnippetDataTable
            snippets={snippets}
            state={snippetsState}
            errorMessage={snippetsError}
            hasDatabase={Boolean(activeDb)}
            onRefresh={() => {
              if (activeDb) void loadSnippetsAndLogs(activeDb.spreadsheetId);
            }}
            onEdit={handleOpenEdit}
            onDelete={handleDeleteSnippet}
            onOpenDatabase={() => setActiveView('database')}
            onNotify={onNotify}
          />
        ) : activeView === 'snippets' ? (
          <div className="space-y-5">
            {!activeDb ? (
              <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
                <Database className="h-7 w-7 text-sky-400 mx-auto mb-3" />
                <h2 className="text-lg font-semibold text-slate-100">Database Belum Terhubung</h2>
                <button
                  type="button"
                  onClick={() => setActiveView('database')}
                  className="mt-5 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                >
                  Buka Database Sheet
                </button>
              </section>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative w-full sm:max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      value={cardSearch}
                      onChange={(e) => {
                        setCardSearch(e.target.value);
                        setCardPage(1);
                      }}
                      placeholder="Cari judul, bahasa, atau isi kode..."
                      className="w-full rounded-lg border border-slate-700 bg-[#111827] pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSnippet(null);
                      setActiveView('editor');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer whitespace-nowrap"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Tambah Snippet
                  </button>
                </div>

                {snippetsState === 'loading' ? (
                  <SnippetListSkeleton />
                ) : snippetsState === 'error' ? (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-300">
                    {snippetsError}
                  </div>
                ) : visibleCards.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-sm text-slate-400">
                    Belum ada snippet yang cocok. Tambahkan snippet baru melalui Editor Kode.
                  </div>
                ) : (
                  <div className="space-y-5">
                    {visibleCards.map((snippet) => (
                      <SnippetCard
                        key={snippet.id}
                        snippet={snippet}
                        onEdit={handleOpenEdit}
                        onDelete={handleDeleteSnippet}
                        onNotify={onNotify}
                      />
                    ))}

                    {totalCardPages > 1 ? (
                      <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
                        <span className="font-mono tabular-nums">
                          Halaman {safeCardPage} dari {totalCardPages}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={safeCardPage <= 1}
                            onClick={() => setCardPage((p) => Math.max(1, p - 1))}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                          >
                            Sebelumnya
                          </button>
                          <button
                            type="button"
                            disabled={safeCardPage >= totalCardPages}
                            onClick={() => setCardPage((p) => Math.min(totalCardPages, p + 1))}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                          >
                            Berikutnya
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </>
            )}
          </div>
        ) : activeView === 'editor' ? (
          <SnippetEditor
            editingSnippet={editingSnippet}
            isSubmitting={isSavingSnippet}
            hasDatabase={Boolean(activeDb)}
            onSave={handleSaveSnippet}
            onCancelEdit={() => {
              setEditingSnippet(null);
              setActiveView('table');
            }}
            onOpenDatabase={() => setActiveView('database')}
          />
        ) : activeView === 'database' ? (
          <DatabaseView
            activeDb={activeDb}
            availableSheets={availableSheets}
            isLoadingList={isLoadingSheetsList}
            isBusy={isDbBusy}
            legacyLocalCount={legacyLocalSnippets.length}
            snippetCount={snippets.length}
            onCreateDatabase={handleCreateDatabase}
            onConnectSpreadsheet={handleConnectSpreadsheet}
            onRefreshDatabase={() => void handleRefreshDatabaseStats()}
            onRefreshList={() => void loadSpreadsheetList()}
            onExportJson={() => void handleExportJson()}
            onImportJsonFile={(file) => void handleImportJsonFile(file)}
            onMigrateLegacy={handleMigrateLegacy}
            onNotify={onNotify}
          />
        ) : activeView === 'logs' ? (
          <AuditLogView
            logs={auditLogs}
            state={auditState}
            errorMessage={auditError}
            hasDatabase={Boolean(activeDb)}
            onRefresh={() => {
              if (activeDb) void loadSnippetsAndLogs(activeDb.spreadsheetId);
            }}
            onOpenDatabase={() => setActiveView('database')}
          />
        ) : (
          <AccountSecurityView
            currentUser={currentUser}
            activeDb={activeDb}
            isStaticMode={isStaticMode()}
            onUserUpdated={onUserUpdated}
            onLogout={onLogout}
            onNotify={onNotify}
          />
        )}
      </main>
    </div>
  );
}

function AppShell() {
  const [authStatus, setAuthStatus] = useState<StcdAuthStatus | null>(null);
  const [authStatusError, setAuthStatusError] = useState<string | null>(null);
  const [stcdUser, setStcdUser] = useState<StcdUser | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const notify = useCallback((type: ToastType, title: string, description?: string) => {
    const id = createUniqueId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const loadAuthStatus = useCallback(async () => {
    setAuthStatusError(null);
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch (err) {
      setAuthStatusError(
        err instanceof Error ? err.message : 'Gagal menghubungi server STCD.'
      );
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
    registerSessionClearedListener(() => {
      realtimeClient.disconnect();
      setStcdUser(null);
      setAuthNotice('Sesi Google Anda berakhir. Silakan masuk kembali.');
    });
    return () => registerSessionClearedListener(null);
  }, [loadAuthStatus]);

  const handleGoogleLogin = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setAuthNotice(null);

    try {
      // 1) Client-side Google Sign-In (requests spreadsheets & drive.file scopes)
      const { user, accessToken } = await googleSignIn();

      if (isStaticMode()) {
        const staticUser = buildClientGoogleUser(user);
        setStcdUser(staticUser);
        setAuthNotice(null);
        notify('success', 'Berhasil masuk dengan Google', staticUser.email);
        return;
      }

      // 2) Verify Google access token on backend & obtain STCD session JWT (fallback cleanly if unavailable)
      try {
        const session = await loginWithGoogleAccessToken(accessToken);
        setStcdUser(session.user);
        setAuthNotice(null);
        notify('success', 'Berhasil masuk dengan Google', session.user.email);
      } catch {
        const fallbackUser = buildClientGoogleUser(user);
        setStcdUser(fallbackUser);
        setAuthNotice(null);
        notify('success', 'Berhasil masuk dengan Google', fallbackUser.email);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal masuk menggunakan akun Google. Coba lagi.';
      setAuthNotice(message);
      notify('error', 'Login Google gagal', message);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSessionExpired = useCallback(() => {
    realtimeClient.disconnect();
    void logoutGoogle().catch(() => {});
    void logoutStcdSession();
    setStcdUser(null);
    setAuthNotice('Sesi akses Google berakhir. Silakan masuk kembali.');
  }, []);

  const handleLogout = () => {
    setConfirmDialog({
      open: true,
      title: `Keluar dari ${APP_NAME}?`,
      message:
        'Sesi akun dan koneksi WebSocket akan ditutup. Spreadsheet Anda tetap tersimpan di Google Drive.',
      confirmLabel: 'Keluar',
      variant: 'warning',
      onConfirm: async () => {
        setConfirmDialog(null);
        realtimeClient.disconnect();
        await Promise.allSettled([logoutGoogle(), logoutStcdSession()]);
        setStcdUser(null);
        setAuthNotice(null);
      },
    });
  };

  if (!authStatus && !authStatusError) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-300 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
          Memuat {APP_NAME}...
        </div>
      </div>
    );
  }

  if (authStatusError || !authStatus) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 text-center">
          <AlertCircle className="h-7 w-7 text-rose-400 mx-auto mb-3" />
          <h1 className="text-lg font-semibold text-slate-100">
            Server {APP_NAME} Tidak Terjangkau
          </h1>
          <p className="mt-2 text-sm text-slate-400">{authStatusError}</p>
          <button
            type="button"
            onClick={() => void loadAuthStatus()}
            className="mt-5 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {!stcdUser ? (
        <StcdAuthScreen
          isConnectingGoogle={isSigningIn}
          notice={authNotice}
          onSignInWithGoogle={() => void handleGoogleLogin()}
        />
      ) : (
        <StcdWorkspace
          key={stcdUser.id}
          currentUser={stcdUser}
          onUserUpdated={setStcdUser}
          onGoogleSessionExpired={handleGoogleSessionExpired}
          onLogout={handleLogout}
          onNotify={notify}
          onConfirm={setConfirmDialog}
          onCloseConfirm={() => setConfirmDialog(null)}
        />
      )}

      <ConfirmModal
        dialog={confirmDialog}
        onCancel={() => {
          if (!confirmDialog?.isProcessing) setConfirmDialog(null);
        }}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
