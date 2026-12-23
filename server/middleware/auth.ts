/**
 * STCD Backend v3.0.0 — Auth, RBAC & Rate Limit Middleware
 */

import type { NextFunction, Request, Response } from 'express';
import { findUserById } from '../storage/authStore.ts';
import type { AccessTokenPayload, UserAccount } from '../types.ts';
import { verifyAccessToken } from '../utils/crypto.ts';

export interface AuthenticatedRequest extends Request {
  auth?: AccessTokenPayload;
  currentUser?: UserAccount;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      message: 'Autentikasi diperlukan. Silakan masuk terlebih dahulu.',
    });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifyAccessToken(token);
  if (!payload) {
    res.status(401).json({
      code: 'INVALID_TOKEN',
      message: 'Token akses tidak valid atau sudah kedaluwarsa.',
    });
    return;
  }

  const user = findUserById(payload.sub);
  if (!user) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      message: 'Akun tidak ditemukan.',
    });
    return;
  }

  if (user.lockedUntil && user.lockedUntil > Date.now()) {
    res.status(403).json({
      code: 'ACCOUNT_LOCKED',
      message: 'Akun sedang terkunci sementara. Hubungi administrator atau coba lagi nanti.',
    });
    return;
  }

  req.auth = payload;
  req.currentUser = user;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    res.status(403).json({
      code: 'FORBIDDEN',
      message: 'Akses khusus administrator.',
    });
    return;
  }
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyBuilder: (req: Request) => string;
}) {
  const buckets = new Map<string, RateBucket>();

  // Periodic cleanup to prevent unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, options.windowMs);
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = options.keyBuilder(req);
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        code: 'RATE_LIMITED',
        message: `Terlalu banyak percobaan. Coba lagi dalam ${retryAfterSec} detik.`,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    current.count += 1;
    next();
  };
}
