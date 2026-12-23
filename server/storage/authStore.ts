/**
 * STCD Backend v3.0.0 — Atomic File-Backed Auth Store
 * Stores hashed passwords, rotating refresh token families, hashed reset tokens,
 * and sanitized security audit logs inside data/stcd-auth-store.json (mode 0600).
 */

import fs from 'node:fs';
import path from 'node:path';
import { SERVER_CONFIG } from '../config.ts';
import type {
  AuthAuditEventType,
  AuthAuditLog,
  AuthStoreData,
  PublicUser,
  UserAccount,
} from '../types.ts';
import { generateId } from '../utils/crypto.ts';

const BASE_DIR = path.resolve(SERVER_CONFIG.dataDir);
const STORE_PATH = path.resolve(BASE_DIR, SERVER_CONFIG.storeFileName);

if (!STORE_PATH.startsWith(BASE_DIR + path.sep)) {
  throw new Error('Invalid store path configuration.');
}

function createEmptyStore(): AuthStoreData {
  return {
    version: 1,
    users: [],
    refreshTokens: [],
    resetTokens: [],
    auditLogs: [],
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(BASE_DIR)) {
    fs.mkdirSync(BASE_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadStoreFromDisk(): AuthStoreData {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    return createEmptyStore();
  }

  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AuthStoreData>;
    return {
      version: Number(parsed.version ?? 1),
      users: Array.isArray(parsed.users) ? parsed.users : [],
      refreshTokens: Array.isArray(parsed.refreshTokens) ? parsed.refreshTokens : [],
      resetTokens: Array.isArray(parsed.resetTokens) ? parsed.resetTokens : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch (err) {
    console.error('[STCD AuthStore] Failed to load store file, initializing empty store:', err);
    return createEmptyStore();
  }
}

let store: AuthStoreData = loadStoreFromDisk();

export function getStore(): AuthStoreData {
  return store;
}

function pruneExpiredTokens(): void {
  const now = Date.now();
  // Keep revoked tokens for 24h past revocation to still catch immediate reuse attempts
  const graceMs = 24 * 60 * 60 * 1000;
  store.refreshTokens = store.refreshTokens.filter((token) => {
    if (token.expiresAt + graceMs < now) return false;
    return true;
  });
  store.resetTokens = store.resetTokens.filter((token) => {
    if (token.expiresAt + graceMs < now) return false;
    return true;
  });
  if (store.auditLogs.length > SERVER_CONFIG.maxAuditLogs) {
    store.auditLogs = store.auditLogs.slice(0, SERVER_CONFIG.maxAuditLogs);
  }
}

export function persistStore(): void {
  ensureDataDir();
  pruneExpiredTokens();

  const tempPath = path.resolve(BASE_DIR, `.${SERVER_CONFIG.storeFileName}.${process.pid}.${Date.now()}.tmp`);
  if (!tempPath.startsWith(BASE_DIR + path.sep)) {
    throw new Error('Invalid temporary store path.');
  }

  const serialized = JSON.stringify(store, null, 2);
  fs.writeFileSync(tempPath, serialized, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, STORE_PATH);
}

export function toPublicUser(user: UserAccount): PublicUser {
  const now = Date.now();
  const isLocked = Boolean(user.lockedUntil && user.lockedUntil > now);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    role: user.role,
    authProvider: user.authProvider,
    googleSub: user.googleSub,
    picture: user.picture,
    activeSpreadsheetId: user.activeSpreadsheetId ?? null,
    failedAttempts: user.failedAttempts,
    isLocked,
    lockedUntil: isLocked && user.lockedUntil ? new Date(user.lockedUntil).toISOString() : null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export function findUserByIdentifier(identifier: string): UserAccount | undefined {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return undefined;
  return store.users.find(
    (user) =>
      user.username === normalized || (Boolean(user.email) && user.email === normalized)
  );
}

export function findUserById(userId: string): UserAccount | undefined {
  return store.users.find((user) => user.id === userId);
}

export function countActiveSessions(userId: string): number {
  const now = Date.now();
  const activeFamilies = new Set<string>();
  for (const token of store.refreshTokens) {
    if (token.userId === userId && token.revokedAt === null && token.expiresAt > now) {
      activeFamilies.add(token.familyId);
    }
  }
  return activeFamilies.size;
}

export function revokeFamilyTokens(familyId: string): void {
  const now = Date.now();
  for (const token of store.refreshTokens) {
    if (token.familyId === familyId && token.revokedAt === null) {
      token.revokedAt = now;
    }
  }
}

export function revokeAllUserSessions(userId: string, exceptFamilyId?: string): void {
  const now = Date.now();
  for (const token of store.refreshTokens) {
    if (
      token.userId === userId &&
      token.revokedAt === null &&
      (!exceptFamilyId || token.familyId !== exceptFamilyId)
    ) {
      token.revokedAt = now;
    }
  }
}

export function recordAuditEvent(params: {
  event: AuthAuditEventType;
  userId: string | null;
  username: string | null;
  ip: string;
  detail: string;
}): AuthAuditLog {
  const entry: AuthAuditLog = {
    id: generateId('aud'),
    timestamp: new Date().toISOString(),
    event: params.event,
    userId: params.userId,
    username: params.username,
    ip: params.ip,
    detail: params.detail.slice(0, 240),
  };
  store.auditLogs.unshift(entry);
  persistStore();
  return entry;
}
