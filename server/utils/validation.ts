/**
 * STCD Backend v3.0.0 — Input Normalization & Validation Guards
 */

import { SERVER_CONFIG } from '../config.ts';

export function normalizeIdentifier(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function normalizeDisplayName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/\s+/g, ' ').slice(0, 80);
  return cleaned || fallback;
}

export function validateUsername(username: string): string | null {
  if (!username) return 'Username wajib diisi.';
  if (username.length < 3 || username.length > 32) {
    return 'Username harus terdiri dari 3 hingga 32 karakter.';
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return 'Username hanya boleh berisi huruf kecil, angka, titik, garis bawah, atau tanda hubung.';
  }
  return null;
}

export function validateEmail(email: string, required = false): string | null {
  if (!email) {
    return required ? 'Email wajib diisi.' : null;
  }
  if (email.length > 160) return 'Email terlalu panjang.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Format email tidak valid.';
  }
  return null;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'Password wajib diisi.';
  }
  if (password.length > SERVER_CONFIG.maxPasswordLength) {
    return `Password maksimal ${SERVER_CONFIG.maxPasswordLength} karakter.`;
  }
  if (password.length < SERVER_CONFIG.minPasswordLength) {
    return `Password minimal ${SERVER_CONFIG.minPasswordLength} karakter.`;
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password harus mengandung minimal satu huruf dan satu angka.';
  }
  return null;
}

export function validatePasswordPresent(password: unknown): string | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'Password wajib diisi.';
  }
  if (password.length > SERVER_CONFIG.maxPasswordLength) {
    return `Password maksimal ${SERVER_CONFIG.maxPasswordLength} karakter.`;
  }
  return null;
}

export function sanitizeDeviceId(value: unknown): string {
  if (typeof value !== 'string') return 'web-browser';
  const cleaned = value.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 64);
  return cleaned || 'web-browser';
}

export function sanitizePlatform(value: unknown): 'web' | 'apk' {
  return value === 'apk' ? 'apk' : 'web';
}
