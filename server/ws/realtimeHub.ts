/**
 * STCD Backend v4.0.0 — Real-Time WebSocket Sync Hub
 * Attached to the Express HTTP server at /ws on the same port.
 *
 * Security & Reliability:
 * - First-frame JWT auth (never reads tokens from URL query strings)
 * - 8s authentication handshake deadline (closes with 4001 on failure/timeout)
 * - Rejects locked accounts (closes with 4003)
 * - Room isolation per Google Sheets spreadsheetId
 * - 30s ping/pong heartbeat terminating dead connections
 * - Lightweight per-socket rate limiting to guard against sync loops
 */

import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { findUserById } from '../storage/authStore.ts';
import type { UserRole } from '../types.ts';
import { generateId, verifyAccessToken } from '../utils/crypto.ts';

const WS_PATH = '/ws';
const AUTH_TIMEOUT_MS = 8_000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_PAYLOAD_BYTES = 512 * 1024;
const ROOM_ID_PATTERN = /^[a-zA-Z0-9._-]{1,120}$/;
const MAX_MESSAGES_PER_WINDOW = 30;
const RATE_WINDOW_MS = 10_000;

export type SyncOperation = 'create' | 'update' | 'delete' | 'refresh';

export interface OnlinePresenceUser {
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  roomId: string | null;
}

interface ClientSession {
  ws: WebSocket;
  clientId: string;
  authenticated: boolean;
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  roomId: string | null;
  isAlive: boolean;
  authTimer: NodeJS.Timeout | null;
  msgWindowStart: number;
  msgCount: number;
}

interface IncomingWsMessage {
  type?: unknown;
  token?: unknown;
  roomId?: unknown;
  op?: unknown;
  snippetId?: unknown;
  title?: unknown;
  language?: unknown;
  updatedAt?: unknown;
  originClientId?: unknown;
}

export interface RealtimeHubStats {
  connections: number;
  authenticatedConnections: number;
  rooms: number;
}

export interface RealtimeHubHandle {
  getStats: () => RealtimeHubStats;
  close: () => void;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isValidRoomId(value: unknown): value is string {
  return typeof value === 'string' && ROOM_ID_PATTERN.test(value);
}

function sanitizeShortText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function isValidSyncOp(value: unknown): value is SyncOperation {
  return value === 'create' || value === 'update' || value === 'delete' || value === 'refresh';
}

export function attachRealtimeHub(httpServer: HttpServer): RealtimeHubHandle {
  const wss = new WebSocketServer({
    server: httpServer,
    path: WS_PATH,
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  const clients = new Set<ClientSession>();

  const buildGlobalPresence = (): OnlinePresenceUser[] => {
    const uniqueUsers = new Map<string, OnlinePresenceUser>();
    for (const session of clients) {
      if (!session.authenticated) continue;
      if (!uniqueUsers.has(session.userId)) {
        uniqueUsers.set(session.userId, {
          userId: session.userId,
          username: session.username,
          displayName: session.displayName,
          role: session.role,
          roomId: session.roomId,
        });
      }
    }
    return Array.from(uniqueUsers.values());
  };

  const broadcastPresence = (): void => {
    const onlineUsers = buildGlobalPresence();
    let totalConnections = 0;
    const roomCounts = new Map<string, number>();

    for (const session of clients) {
      if (!session.authenticated) continue;
      totalConnections += 1;
      if (session.roomId) {
        roomCounts.set(session.roomId, (roomCounts.get(session.roomId) ?? 0) + 1);
      }
    }

    for (const session of clients) {
      if (!session.authenticated) continue;
      sendJson(session.ws, {
        type: 'presence:update',
        connectionCount: totalConnections,
        roomConnectionCount: session.roomId ? roomCounts.get(session.roomId) ?? 0 : 0,
        onlineUsers,
        timestamp: new Date().toISOString(),
      });
    }
  };

  const checkRateLimit = (session: ClientSession): boolean => {
    const now = Date.now();
    if (now - session.msgWindowStart >= RATE_WINDOW_MS) {
      session.msgWindowStart = now;
      session.msgCount = 1;
      return true;
    }
    session.msgCount += 1;
    return session.msgCount <= MAX_MESSAGES_PER_WINDOW;
  };

  const handleAuthenticatedMessage = (session: ClientSession, msg: IncomingWsMessage): void => {
    const msgType = typeof msg.type === 'string' ? msg.type : '';

    if (msgType === 'ping') {
      sendJson(session.ws, { type: 'pong', timestamp: new Date().toISOString() });
      return;
    }

    if (msgType === 'room:join') {
      if (!isValidRoomId(msg.roomId)) {
        sendJson(session.ws, {
          type: 'error',
          code: 'INVALID_ROOM',
          message: 'ID spreadsheet untuk ruang sinkronisasi tidak valid.',
        });
        return;
      }
      session.roomId = msg.roomId;
      sendJson(session.ws, {
        type: 'room:joined',
        roomId: session.roomId,
        timestamp: new Date().toISOString(),
      });
      broadcastPresence();
      return;
    }

    if (msgType === 'room:leave') {
      if (session.roomId !== null) {
        session.roomId = null;
        broadcastPresence();
      }
      return;
    }

    if (msgType === 'snippet:sync') {
      if (!isValidRoomId(msg.roomId) || !isValidSyncOp(msg.op)) {
        sendJson(session.ws, {
          type: 'error',
          code: 'INVALID_SYNC_EVENT',
          message: 'Payload sinkronisasi tidak valid.',
        });
        return;
      }

      if (session.roomId !== msg.roomId) {
        sendJson(session.ws, {
          type: 'error',
          code: 'ROOM_MISMATCH',
          message: 'Bergabung ke ruang spreadsheet terlebih dahulu sebelum mengirim sinkronisasi.',
        });
        return;
      }

      const eventPayload = {
        type: 'snippet:synced',
        roomId: msg.roomId,
        op: msg.op,
        snippetId: sanitizeShortText(msg.snippetId, 80),
        title: sanitizeShortText(msg.title, 120),
        language: sanitizeShortText(msg.language, 32),
        updatedAt: sanitizeShortText(msg.updatedAt, 40) ?? new Date().toISOString(),
        actorUsername: session.username,
        actorDisplayName: session.displayName,
        originClientId: sanitizeShortText(msg.originClientId, 80) ?? session.clientId,
        timestamp: new Date().toISOString(),
      };

      // Deliver only to other authenticated peers inside the exact same spreadsheet room
      for (const peer of clients) {
        if (!peer.authenticated) continue;
        if (peer.ws === session.ws) continue;
        if (peer.roomId !== msg.roomId) continue;
        sendJson(peer.ws, eventPayload);
      }
    }
  };

  const cleanupClient = (session: ClientSession): void => {
    if (session.authTimer) {
      clearTimeout(session.authTimer);
      session.authTimer = null;
    }
    const wasAuthenticated = session.authenticated;
    clients.delete(session);
    if (wasAuthenticated) {
      broadcastPresence();
    }
  };

  wss.on('connection', (ws: WebSocket) => {
    const session: ClientSession = {
      ws,
      clientId: generateId('wsc'),
      authenticated: false,
      userId: '',
      username: '',
      displayName: '',
      role: 'user',
      roomId: null,
      isAlive: true,
      authTimer: null,
      msgWindowStart: Date.now(),
      msgCount: 0,
    };

    clients.add(session);

    session.authTimer = setTimeout(() => {
      if (!session.authenticated) {
        sendJson(ws, {
          type: 'auth:error',
          code: 'AUTH_TIMEOUT',
          message: 'Batas waktu autentikasi WebSocket habis.',
        });
        ws.close(4001, 'Authentication timeout');
      }
    }, AUTH_TIMEOUT_MS);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (rawData) => {
      if (!checkRateLimit(session)) {
        sendJson(ws, {
          type: 'error',
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak pesan WebSocket dalam waktu singkat.',
        });
        return;
      }

      let parsed: IncomingWsMessage;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        parsed = JSON.parse(text) as IncomingWsMessage;
      } catch {
        sendJson(ws, {
          type: 'error',
          code: 'INVALID_JSON',
          message: 'Format pesan WebSocket harus JSON valid.',
        });
        return;
      }

      if (!session.authenticated) {
        if (parsed.type !== 'auth' || typeof parsed.token !== 'string' || !parsed.token.trim()) {
          sendJson(ws, {
            type: 'auth:error',
            code: 'AUTH_REQUIRED',
            message: 'Kirim frame autentikasi JWT terlebih dahulu.',
          });
          ws.close(4001, 'Authentication required');
          return;
        }

        const payload = verifyAccessToken(parsed.token.trim());
        if (!payload) {
          sendJson(ws, {
            type: 'auth:error',
            code: 'INVALID_TOKEN',
            message: 'Token sesi tidak valid atau sudah kedaluwarsa.',
          });
          ws.close(4001, 'Invalid token');
          return;
        }

        const user = findUserById(payload.sub);
        if (!user) {
          sendJson(ws, {
            type: 'auth:error',
            code: 'USER_NOT_FOUND',
            message: 'Akun pengguna tidak ditemukan.',
          });
          ws.close(4001, 'User not found');
          return;
        }

        if (user.lockedUntil && user.lockedUntil > Date.now()) {
          sendJson(ws, {
            type: 'auth:error',
            code: 'ACCOUNT_LOCKED',
            message: 'Akun sedang terkunci.',
          });
          ws.close(4003, 'Account locked');
          return;
        }

        if (session.authTimer) {
          clearTimeout(session.authTimer);
          session.authTimer = null;
        }

        session.authenticated = true;
        session.userId = user.id;
        session.username = user.username;
        session.displayName = user.displayName;
        session.role = user.role;

        sendJson(ws, {
          type: 'auth:ok',
          clientId: session.clientId,
          userId: user.id,
          username: user.username,
          displayName: user.displayName,
          timestamp: new Date().toISOString(),
        });

        broadcastPresence();
        return;
      }

      handleAuthenticatedMessage(session, parsed);
    });

    ws.on('close', () => {
      cleanupClient(session);
    });

    ws.on('error', () => {
      cleanupClient(session);
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const session of clients) {
      if (!session.isAlive) {
        cleanupClient(session);
        session.ws.terminate();
        continue;
      }
      session.isAlive = false;
      if (session.ws.readyState === WebSocket.OPEN) {
        session.ws.ping();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
    for (const session of clients) {
      if (session.authTimer) {
        clearTimeout(session.authTimer);
        session.authTimer = null;
      }
    }
    clients.clear();
  });

  return {
    getStats: () => {
      const rooms = new Set<string>();
      let authenticatedConnections = 0;
      for (const session of clients) {
        if (session.authenticated) {
          authenticatedConnections += 1;
          if (session.roomId) rooms.add(session.roomId);
        }
      }
      return {
        connections: clients.size,
        authenticatedConnections,
        rooms: rooms.size,
      };
    },
    close: () => {
      clearInterval(heartbeatInterval);
      wss.close();
    },
  };
}
