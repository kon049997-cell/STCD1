/**
 * STCD Backend v5.0.0 — Google-Only Auth Data & Type Contracts
 */

export type UserRole = 'admin' | 'user';

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  passwordHash: string;
  authProvider?: 'google';
  googleSub?: string;
  picture?: string;
  activeSpreadsheetId?: string | null;
  failedAttempts: number;
  lockedUntil: number | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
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

export interface RefreshTokenRecord {
  jti: string;
  familyId: string;
  userId: string;
  tokenHash: string;
  deviceId: string;
  platform: 'web' | 'apk';
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  replacedByJti: string | null;
}

export interface ResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

export type AuthAuditEventType =
  | 'google_login'
  | 'github_login'
  | 'sheet_linked'
  | 'logout'
  | 'setup_admin'
  | 'register'
  | 'login_success'
  | 'login_failed'
  | 'lockout'
  | 'refresh_rotated'
  | 'reuse_detected'
  | 'logout_all'
  | 'password_changed'
  | 'password_reset_requested'
  | 'password_reset_completed'
  | 'user_unlocked';

export interface AuthAuditLog {
  id: string;
  timestamp: string;
  event: AuthAuditEventType;
  userId: string | null;
  username: string | null;
  ip: string;
  detail: string;
}

export interface AuthStoreData {
  version: number;
  users: UserAccount[];
  refreshTokens: RefreshTokenRecord[];
  resetTokens: ResetTokenRecord[];
  auditLogs: AuthAuditLog[];
}

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: UserRole;
  jti: string;
  iat: number;
  exp: number;
  iss: string;
}
