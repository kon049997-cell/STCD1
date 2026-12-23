/**
 * STCD Backend v5.0.0 — Google-Only Authentication API Router (/api/v1/auth)
 *
 * Endpoints:
 * - GET  /status              Public app status (authProvider: 'google')
 * - POST /google              Verify Google OAuth Bearer access token via Google userinfo API,
 *                             upsert user account, issue backend session JWT for REST + /ws
 * - POST /logout              Record sign-out event
 * - GET  /me                  Return current authenticated Google user & linked spreadsheetId
 * - PUT  /active-spreadsheet  Bind a Google Sheets spreadsheetId to the signed-in Google account
 * - GET  /audit-logs          Read sanitized auth & sheet-link logs (admin: all, user: own)
 * - GET  /users               Admin-only user directory
 */

import { Router, type Request, type Response } from 'express';
import { SERVER_CONFIG } from '../config.ts';
import {
  createRateLimiter,
  getClientIp,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import {
  getStore,
  persistStore,
  recordAuditEvent,
  toPublicUser,
} from '../storage/authStore.ts';
import type { UserAccount } from '../types.ts';
import { generateId, signAccessToken, verifyAccessToken } from '../utils/crypto.ts';

export const authRouter = Router();

const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const SPREADSHEET_ID_PATTERN = /^[a-zA-Z0-9._-]{10,120}$/;

const googleLoginRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyBuilder: (req) => `${getClientIp(req)}:google-auth`,
});

interface GoogleUserInfoPayload {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

function deriveUsernameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'user';
  const cleaned = local
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 3 ? cleaned : `user_${cleaned || 'google'}`;
}

async function verifyGoogleAccessToken(accessToken: string): Promise<{
  sub: string;
  email: string;
  name: string;
  picture?: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const response = await fetch(GOOGLE_USERINFO_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error('INVALID_GOOGLE_TOKEN');
    }

    const profile = (await response.json()) as GoogleUserInfoPayload;
    if (!profile.sub || !profile.email) {
      throw new Error('INCOMPLETE_GOOGLE_PROFILE');
    }
    if (profile.email_verified === false) {
      throw new Error('EMAIL_NOT_VERIFIED');
    }

    return {
      sub: profile.sub,
      email: profile.email.trim().toLowerCase(),
      name: (profile.name || profile.email.split('@')[0] || 'Pengguna Google').trim().slice(0, 80),
      picture: typeof profile.picture === 'string' && profile.picture.startsWith('https://')
        ? profile.picture
        : undefined,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// 1. Public status
authRouter.get('/status', (_req: Request, res: Response) => {
  const store = getStore();
  res.json({
    appName: SERVER_CONFIG.appName,
    version: SERVER_CONFIG.version,
    authProvider: 'google',
    totalUsers: store.users.length,
  });
});

// 2. Google-Only Sign-In (verifies Bearer Google OAuth access token directly with Google)
authRouter.post('/google', googleLoginRateLimiter, async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      code: 'GOOGLE_TOKEN_REQUIRED',
      message: 'Token akses Google wajib disertakan pada header Authorization.',
    });
    return;
  }

  const googleToken = authHeader.slice('Bearer '.length).trim();
  if (!googleToken || googleToken.length > 4096) {
    res.status(401).json({
      code: 'INVALID_GOOGLE_TOKEN',
      message: 'Format token Google tidak valid.',
    });
    return;
  }

  let googleProfile: { sub: string; email: string; name: string; picture?: string };
  try {
    googleProfile = await verifyGoogleAccessToken(googleToken);
  } catch (err) {
    const code = err instanceof Error ? err.message : 'GOOGLE_VERIFY_FAILED';
    res.status(401).json({
      code: 'INVALID_GOOGLE_TOKEN',
      message:
        code === 'EMAIL_NOT_VERIFIED'
          ? 'Email akun Google Anda belum terverifikasi.'
          : 'Gagal memverifikasi akun Google. Silakan masuk ulang.',
    });
    return;
  }

  const store = getStore();
  const nowIso = new Date().toISOString();
  const ip = getClientIp(req);

  let user = store.users.find(
    (u) => u.googleSub === googleProfile.sub || (u.email && u.email === googleProfile.email)
  );

  if (user) {
    if (user.lockedUntil && user.lockedUntil > Date.now()) {
      res.status(403).json({
        code: 'ACCOUNT_LOCKED',
        message: 'Akun sedang dibatasi sementara oleh administrator.',
      });
      return;
    }
    user.googleSub = googleProfile.sub;
    user.email = googleProfile.email;
    user.displayName = googleProfile.name || user.displayName;
    if (googleProfile.picture) {
      user.picture = googleProfile.picture;
    }
    user.lastLoginAt = nowIso;
    user.updatedAt = nowIso;
    user.failedAttempts = 0;
  } else {
    const hasAdmin = store.users.some((u) => u.role === 'admin');
    const baseUsername = deriveUsernameFromEmail(googleProfile.email);
    let uniqueUsername = baseUsername;
    let suffix = 1;
    while (store.users.some((u) => u.username === uniqueUsername)) {
      uniqueUsername = `${baseUsername.slice(0, 28)}_${suffix}`;
      suffix += 1;
    }

    const newUser: UserAccount = {
      id: generateId('usr'),
      username: uniqueUsername,
      displayName: googleProfile.name,
      email: googleProfile.email,
      role: hasAdmin ? 'user' : 'admin',
      passwordHash: '',
      authProvider: 'google',
      googleSub: googleProfile.sub,
      picture: googleProfile.picture,
      activeSpreadsheetId: null,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
    };
    store.users.push(newUser);
    user = newUser;
  }

  const { token: accessToken, expiresIn } = signAccessToken({
    id: user.id,
    username: user.username,
    role: user.role,
  });

  recordAuditEvent({
    event: 'google_login',
    userId: user.id,
    username: user.email,
    ip,
    detail: `Masuk menggunakan akun Google (${user.email}).`,
  });

  res.json({
    accessToken,
    expiresIn,
    user: toPublicUser(user),
  });
});

// 3. Logout (best-effort audit entry)
authRouter.post('/logout', (req: Request, res: Response) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const payload = verifyAccessToken(header.slice('Bearer '.length).trim());
    if (payload) {
      const user = getStore().users.find((u) => u.id === payload.sub);
      if (user) {
        recordAuditEvent({
          event: 'logout',
          userId: user.id,
          username: user.email || user.username,
          ip: getClientIp(req),
          detail: 'Sesi Google ditutup oleh pengguna.',
        });
      }
    }
  }
  res.json({ success: true, message: 'Berhasil keluar dari sesi Google.' });
});

// 4. Current user profile
authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  res.json({ user: toPublicUser(user) });
});

// 5. Bind active Google Sheets spreadsheetId to the signed-in Google account
authRouter.put(
  '/active-spreadsheet',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const rawId = req.body?.spreadsheetId;

    if (rawId === null || rawId === '') {
      user.activeSpreadsheetId = null;
      user.updatedAt = new Date().toISOString();
      persistStore();
      res.json({ user: toPublicUser(user) });
      return;
    }

    if (typeof rawId !== 'string' || !SPREADSHEET_ID_PATTERN.test(rawId.trim())) {
      res.status(400).json({
        code: 'INVALID_SPREADSHEET_ID',
        message: 'ID Google Sheets tidak valid.',
      });
      return;
    }

    const spreadsheetId = rawId.trim();
    const changed = user.activeSpreadsheetId !== spreadsheetId;
    user.activeSpreadsheetId = spreadsheetId;
    user.updatedAt = new Date().toISOString();

    if (changed) {
      recordAuditEvent({
        event: 'sheet_linked',
        userId: user.id,
        username: user.email || user.username,
        ip: getClientIp(req),
        detail: `Database Google Sheets terhubung (${spreadsheetId}).`,
      });
    } else {
      persistStore();
    }

    res.json({ user: toPublicUser(user) });
  }
);

// 6. Auth & link audit logs (admin: all, user: own)
authRouter.get('/audit-logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const logs = getStore().auditLogs;
  const scoped =
    user.role === 'admin' ? logs : logs.filter((entry) => entry.userId === user.id);
  res.json({ logs: scoped.slice(0, 100) });
});

// 7. Admin-only user directory
authRouter.get('/users', requireAuth, requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  const users = getStore().users.map((u) => toPublicUser(u));
  res.json({ users });
});
