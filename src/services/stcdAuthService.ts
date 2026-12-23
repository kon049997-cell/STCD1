/**
 * STCD — Google-Only Backend Auth Client
 * - Google Sign-In passes OAuth Bearer token to /api/v1/auth/google.
 * - Backend session JWT is kept strictly in JS memory (never localStorage/sessionStorage).
 */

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
  const response = await fetch(`${AUTH_BASE}/status`);
  return parseResponseJson<StcdAuthStatus>(response);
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
  spreadsheetId: string | null
): Promise<{ user: StcdUser }> {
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
