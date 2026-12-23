/**
 * STCD — Google-Only Auth Client (Full-Stack + Static GitHub Pages Mode)
 * - In full-stack mode, passes Google OAuth Bearer token to /api/v1/auth/google.
 * - In static mode (e.g. GitHub Pages), operates directly with Firebase Google Auth + Google Sheets.
 * - Access tokens are kept strictly in JS memory (never localStorage/sessionStorage).
 */

import { APP_NAME, APP_VERSION, PREF_SPREADSHEET_ID_KEY } from '../config/constants';

export type StcdUserRole = 'admin' | 'user';

export interface StcdUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: StcdUserRole;
  authProvider?: 'google';
  googleSub?: string;
  picture?: string;
  activeSpreadsheetId?: string | null;
  failedAttempts: number;
  isLocked: boolean;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface StcdAuthStatus {
  appName: string;
  version: string;
  authProvider: 'google';
  mode?: 'backend' | 'static';
  totalUsers: number;
}

export interface StcdSessionResponse {
  accessToken: string;
  expiresIn: number;
  user: StcdUser;
}

export interface StcdAuditLog {
  id: string;
  timestamp: string;
  event: string;
  userId: string | null;
  username: string | null;
  ip: string;
  detail: string;
}

export class StcdApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'StcdApiError';
    this.status = status;
    this.code = code;
  }
}

const AUTH_BASE = '/api/v1/auth';

// Strictly in-memory backend session JWT (never written to browser storage)
let inMemoryAccessToken: string | null = null;
let onSessionClearedCallback: (() => void) | null = null;
let staticModeActive = import.meta.env.VITE_STATIC_MODE === 'true';

export function isStaticMode(): boolean {
  return staticModeActive;
}

function getScopedSpreadsheetKey(accountKey?: string | null): string {
  const normalized = (accountKey || '').trim().toLowerCase();
  return normalized
    ? `${PREF_SPREADSHEET_ID_KEY}::${encodeURIComponent(normalized)}`
    : PREF_SPREADSHEET_ID_KEY;
}

export function getStoredSpreadsheetIdPreference(accountKey?: string | null): string | null {
  try {
    if (!accountKey) return null;
    const val = window.localStorage.getItem(getScopedSpreadsheetKey(accountKey));
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function setStoredSpreadsheetIdPreference(
  spreadsheetId: string | null,
  accountKey?: string | null
): void {
  try {
    if (!accountKey) return;
    const key = getScopedSpreadsheetKey(accountKey);
    if (spreadsheetId && spreadsheetId.trim()) {
      window.localStorage.setItem(key, spreadsheetId.trim());
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function buildClientGoogleUser(fbUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}): StcdUser {
  const email = (fbUser.email || '').trim().toLowerCase();
  const accountKey = email || fbUser.uid;
  const displayName = (fbUser.displayName || email.split('@')[0] || 'Pengguna Google').trim();
  const nowIso = new Date().toISOString();
  return {
    id: fbUser.uid,
    username: email ? email.split('@')[0] : fbUser.uid,
    displayName,
    email,
    role: 'user',
    authProvider: 'google',
    googleSub: fbUser.uid,
    picture: fbUser.photoURL || undefined,
    activeSpreadsheetId: getStoredSpreadsheetIdPreference(accountKey),
    failedAttempts: 0,
    isLocked: false,
    lockedUntil: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };
}

export function registerSessionClearedListener(callback: (() => void) | null): void {
  onSessionClearedCallback = callback;
}

export function getStcdAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearStcdAuthState(): void {
  inMemoryAccessToken = null;
  if (onSessionClearedCallback) {
    onSessionClearedCallback();
  }
}

async function parseResponseJson<T>(response: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errObj = payload as { message?: string; error?: string; code?: string } | null;
    throw new StcdApiError(
      errObj?.message || errObj?.error || `Permintaan gagal (HTTP ${response.status}).`,
      response.status,
      errObj?.code || 'HTTP_ERROR'
    );
  }

  return payload as T;
}

async function authedFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const response = await fetch(`${AUTH_BASE}${path}`, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    clearStcdAuthState();
    throw new StcdApiError('Sesi Anda berakhir. Silakan masuk kembali.', 401, 'SESSION_EXPIRED');
  }

  return parseResponseJson<T>(response);
}

export async function fetchAuthStatus(): Promise<StcdAuthStatus> {
  if (staticModeActive) {
    return {
      appName: APP_NAME,
      version: APP_VERSION,
      authProvider: 'google',
      mode: 'static',
      totalUsers: 1,
    };
  }

  try {
    const response = await fetch(`${AUTH_BASE}/status`);
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.includes('application/json')) {
      staticModeActive = true;
      return {
        appName: APP_NAME,
        version: APP_VERSION,
        authProvider: 'google',
        mode: 'static',
        totalUsers: 1,
      };
    }
    const status = (await response.json()) as StcdAuthStatus;
    return { ...status, mode: 'backend' };
  } catch {
    staticModeActive = true;
    return {
      appName: APP_NAME,
      version: APP_VERSION,
      authProvider: 'google',
      mode: 'static',
      totalUsers: 1,
    };
  }
}

export async function loginWithGoogleAccessToken(
  googleAccessToken: string
): Promise<StcdSessionResponse> {
  const response = await fetch(`${AUTH_BASE}/google`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${googleAccessToken}`,
      Accept: 'application/json',
    },
  });
  const data = await parseResponseJson<StcdSessionResponse>(response);
  inMemoryAccessToken = data.accessToken;
  return data;
}

export async function logoutStcdSession(): Promise<void> {
  if (staticModeActive) {
    clearStcdAuthState();
    return;
  }
  const token = inMemoryAccessToken;
  try {
    await fetch(`${AUTH_BASE}/logout`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    // Clear client state even if network request fails
  } finally {
    clearStcdAuthState();
  }
}

export async function fetchStcdProfile(): Promise<{ user: StcdUser }> {
  return authedFetch<{ user: StcdUser }>('/me');
}

export async function saveActiveSpreadsheetPreference(
  spreadsheetId: string | null,
  currentUserFallback?: StcdUser
): Promise<{ user: StcdUser }> {
  const accountKey = currentUserFallback?.email || currentUserFallback?.googleSub || currentUserFallback?.id;
  setStoredSpreadsheetIdPreference(spreadsheetId, accountKey);
  if (staticModeActive || !inMemoryAccessToken) {
    if (currentUserFallback) {
      return {
        user: {
          ...currentUserFallback,
          activeSpreadsheetId: spreadsheetId,
          updatedAt: new Date().toISOString(),
        },
      };
    }
    throw new StcdApiError('Mode statis aktif.', 0, 'STATIC_MODE');
  }
  return authedFetch<{ user: StcdUser }>('/active-spreadsheet', {
    method: 'PUT',
    body: JSON.stringify({ spreadsheetId }),
  });
}

export async function fetchStcdAuditLogs(): Promise<StcdAuditLog[]> {
  const data = await authedFetch<{ logs: StcdAuditLog[] }>('/audit-logs');
  return Array.isArray(data.logs) ? data.logs : [];
}

export async function fetchStcdUsers(): Promise<StcdUser[]> {
  const data = await authedFetch<{ users: StcdUser[] }>('/users');
  return Array.isArray(data.users) ? data.users : [];
}
