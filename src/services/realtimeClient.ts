/**
 * STCD Frontend v4.0.0 — Resilient WebSocket Sync Client
 * Connects to wss/ws://{host}/ws using first-frame JWT authentication.
 * Features exponential backoff + jitter reconnect, room isolation per spreadsheetId,
 * live presence updates, and loop-safe remote event deduplication.
 */

import { getStcdAccessToken } from './stcdAuthService';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export type SyncOperation = 'create' | 'update' | 'delete' | 'refresh';

export interface RealtimePresenceUser {
  userId: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  roomId: string | null;
}

export interface RealtimePresenceState {
  connectionCount: number;
  roomConnectionCount: number;
  onlineUsers: RealtimePresenceUser[];
}

export interface RemoteSnippetSyncEvent {
  roomId: string;
  op: SyncOperation;
  snippetId?: string;
  title?: string;
  language?: string;
  updatedAt: string;
  actorUsername: string;
  actorDisplayName: string;
  originClientId: string;
  timestamp: string;
}

type StatusListener = (status: WsConnectionStatus) => void;
type PresenceListener = (presence: RealtimePresenceState) => void;
type SyncListener = (event: RemoteSnippetSyncEvent) => void;

const MAX_RECONNECT_ATTEMPTS = 10;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

function buildWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

class StcdRealtimeClient {
  private ws: WebSocket | null = null;
  private status: WsConnectionStatus = 'disconnected';
  private clientId: string | null = null;
  private desiredRoomId: string | null = null;
  private joinedRoomId: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private shouldStayConnected = false;

  private readonly statusListeners = new Set<StatusListener>();
  private readonly presenceListeners = new Set<PresenceListener>();
  private readonly syncListeners = new Set<SyncListener>();

  private presence: RealtimePresenceState = {
    connectionCount: 0,
    roomConnectionCount: 0,
    onlineUsers: [],
  };

  private setStatus(next: WsConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendRaw(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  private sendJoinDesiredRoom(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.desiredRoomId) {
      this.sendRaw({ type: 'room:join', roomId: this.desiredRoomId });
      this.joinedRoomId = this.desiredRoomId;
    } else if (this.joinedRoomId) {
      this.sendRaw({ type: 'room:leave' });
      this.joinedRoomId = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldStayConnected) return;
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.setStatus('disconnected');
      return;
    }

    const token = getStcdAccessToken();
    if (!token) {
      this.setStatus('disconnected');
      return;
    }

    const exponential = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, this.reconnectAttempts));
    const jitter = Math.floor(Math.random() * 600);
    const delay = exponential + jitter;
    this.reconnectAttempts += 1;
    this.setStatus('reconnecting');

    this.clearReconnectTimer();
    this.reconnectTimer = window.setTimeout(() => {
      this.openSocket();
    }, delay);
  }

  private openSocket(): void {
    const token = getStcdAccessToken();
    if (!token) {
      this.setStatus('disconnected');
      return;
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    const socket = new WebSocket(buildWebSocketUrl());
    this.ws = socket;

    socket.addEventListener('open', () => {
      const currentToken = getStcdAccessToken();
      if (!currentToken) {
        socket.close(4001, 'Missing token');
        return;
      }
      socket.send(JSON.stringify({ type: 'auth', token: currentToken }));
    });

    socket.addEventListener('message', (event) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof data.type === 'string' ? data.type : '';

      if (msgType === 'auth:ok') {
        this.clientId = typeof data.clientId === 'string' ? data.clientId : null;
        this.reconnectAttempts = 0;
        this.joinedRoomId = null;
        this.setStatus('connected');
        this.sendJoinDesiredRoom();
        return;
      }

      if (msgType === 'presence:update') {
        const users = Array.isArray(data.onlineUsers)
          ? (data.onlineUsers as RealtimePresenceUser[])
          : [];
        this.presence = {
          connectionCount:
            typeof data.connectionCount === 'number' ? data.connectionCount : users.length,
          roomConnectionCount:
            typeof data.roomConnectionCount === 'number' ? data.roomConnectionCount : 0,
          onlineUsers: users,
        };
        for (const listener of this.presenceListeners) {
          listener(this.presence);
        }
        return;
      }

      if (msgType === 'snippet:synced') {
        const originId = typeof data.originClientId === 'string' ? data.originClientId : '';
        if (this.clientId && originId === this.clientId) {
          return;
        }
        const syncEvent: RemoteSnippetSyncEvent = {
          roomId: String(data.roomId ?? ''),
          op: (data.op as SyncOperation) ?? 'refresh',
          snippetId: typeof data.snippetId === 'string' ? data.snippetId : undefined,
          title: typeof data.title === 'string' ? data.title : undefined,
          language: typeof data.language === 'string' ? data.language : undefined,
          updatedAt: String(data.updatedAt ?? new Date().toISOString()),
          actorUsername: String(data.actorUsername ?? ''),
          actorDisplayName: String(data.actorDisplayName ?? data.actorUsername ?? ''),
          originClientId: originId,
          timestamp: String(data.timestamp ?? new Date().toISOString()),
        };
        for (const listener of this.syncListeners) {
          listener(syncEvent);
        }
      }
    });

    socket.addEventListener('close', (event) => {
      if (this.ws === socket) {
        this.ws = null;
      }
      this.joinedRoomId = null;

      // Stop retrying on explicit logout or auth rejection close codes
      if (!this.shouldStayConnected || event.code === 4001 || event.code === 4003) {
        this.setStatus('disconnected');
        return;
      }

      this.scheduleReconnect();
    });

    socket.addEventListener('error', () => {
      // Close event handles reconnect cleanly
    });
  }

  connect(): void {
    this.shouldStayConnected = true;
    this.clearReconnectTimer();
    this.openSocket();
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.clientId = null;
    this.joinedRoomId = null;
    this.presence = { connectionCount: 0, roomConnectionCount: 0, onlineUsers: [] };
    for (const listener of this.presenceListeners) {
      listener(this.presence);
    }

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.close(1000, 'Client disconnect');
    }
    this.setStatus('disconnected');
  }

  setRoom(roomId: string | null): void {
    const normalized = roomId && roomId.trim() ? roomId.trim() : null;
    if (this.desiredRoomId === normalized) return;
    this.desiredRoomId = normalized;
    if (this.status === 'connected') {
      this.sendJoinDesiredRoom();
    }
  }

  emitSnippetSync(event: {
    roomId: string;
    op: SyncOperation;
    snippetId?: string;
    title?: string;
    language?: string;
    updatedAt?: string;
  }): void {
    if (this.status !== 'connected') return;
    this.sendRaw({
      type: 'snippet:sync',
      ...event,
      originClientId: this.clientId ?? undefined,
    });
  }

  getStatus(): WsConnectionStatus {
    return this.status;
  }

  getPresence(): RealtimePresenceState {
    return this.presence;
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribePresence(listener: PresenceListener): () => void {
    this.presenceListeners.add(listener);
    listener(this.presence);
    return () => {
      this.presenceListeners.delete(listener);
    };
  }

  subscribeSync(listener: SyncListener): () => void {
    this.syncListeners.add(listener);
    return () => {
      this.syncListeners.delete(listener);
    };
  }
}

export const realtimeClient = new StcdRealtimeClient();
