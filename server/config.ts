/**
 * STCD Backend v4.0.0 — Runtime Configuration
 */

import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

/**
 * Use configured JWT_SECRET from environment; fall back to an ephemeral
 * cryptographically random key in memory (never hardcoded, never written to disk).
 */
const RUNTIME_JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const SERVER_CONFIG = {
  appName: 'STCD',
  version: 'v5.1.0',
  port: Number.parseInt(process.env.PORT || '3000', 10) || 3000,
  isProduction: IS_PRODUCTION,
  jwtSecret: RUNTIME_JWT_SECRET,
  accessTokenTtlSeconds: 15 * 60, // 15 minutes
  refreshTokenTtlMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  resetTokenTtlMs: 15 * 60 * 1000, // 15 minutes
  maxFailedAttempts: 5,
  lockoutDurationMs: 15 * 60 * 1000, // 15 minutes
  maxPasswordLength: 128,
  minPasswordLength: 8,
  maxAuditLogs: 500,
  dataDir: path.resolve(process.cwd(), 'data'),
  storeFileName: 'stcd-auth-store.json',
  /**
   * In non-production previews where SMTP is not configured, expose a clearly labeled
   * dev preview token for testing the reset-password flow end-to-end.
   * Disabled automatically when NODE_ENV === 'production'.
   */
  allowDevResetPreview: !IS_PRODUCTION && process.env.ALLOW_DEV_RESET_PREVIEW !== 'false',
} as const;
