import { getAccessToken } from '../utils/tokenStorage';
import type { QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { playAlertSound } from '../utils/sounds';

// The backend origin for WebSockets. Prefer the explicit WS var, then derive
// it from the API base URL, then fall back to the current origin (dev proxy).
function resolveWsBaseUrl(): string | null {
  const explicit = import.meta.env.VITE_WS_BACKEND_URL as string | undefined;
  if (explicit) return explicit.replace(/\/+$/, '');

  const rawApiUrl =
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (import.meta.env.VITE_API_URL as string | undefined);
  const apiUrl =
    rawApiUrl && rawApiUrl !== '/' && rawApiUrl !== 'same-origin' ? rawApiUrl : undefined;

  if (apiUrl) {
    return apiUrl
      .replace(/\/+$/, '')
      .replace(/^https:/, 'wss:')
      .replace(/^http:/, 'ws:');
  }

  return null;
}

const WS_PATH = '/ws/incidents/';

export interface WSMessage {
  action?: string;
  payload?: any; // The backend sends the incident data inside 'payload'
  priority?: string;
  title?: string;
  message?: string;
  dispatch?: any;
}

export interface WebSocketServiceOptions {
  queryClient: QueryClient;
  onMessage?: (data: WSMessage) => void;
}

/**
 * Subscriber API — lets any component react to WebSocket events without
 * opening its own connection. The single socket in WebSocketService fans
 * every received message out to these listeners.
 */
export type WSListener = (data: WSMessage) => void;

const listeners: Set<WSListener> = new Set();

export function onWebSocketMessage(listener: WSListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(data: WSMessage): void {
  for (const listener of listeners) {
    try {
      listener(data);
    } catch (e) {
      console.error('[WS] Listener error', e);
    }
  }
}

export class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(private readonly options: WebSocketServiceOptions) { }

  connect(): void {
    const token = getAccessToken();
    if (!token || this.ws) return;

    const wsBaseUrl = resolveWsBaseUrl();
    if (!wsBaseUrl) {
      console.error('[WS] VITE_WS_BACKEND_URL / VITE_BACKEND_URL is not configured');
      return;
    }

    try {
      /*
       * The token goes in the subprotocol, not the URL: a copied request URL
       * (browser history, proxy logs, a screenshot) must never expose a
       * usable access token. Servers echo this value during the handshake.
       */
      const socket = new WebSocket(
        `${wsBaseUrl}${WS_PATH}`,
        [`jwt.${token}`]
      );
      this.ws = socket;

      socket.onopen = () => {
        console.log('[WS] Connected');
        this.startPing();
      };

      socket.onmessage = (event) => {
        try {
          const data: WSMessage = JSON.parse(event.data);
          this.handleMessage(data);
          this.options.onMessage?.(data);
          notifyListeners(data);
        } catch (e) {
          console.error('[WS] Parse error', e);
        }
      };

      socket.onclose = (event) => {
        this.stopPing();
        /*
         * The closed socket is unusable, but `connect()` bails out while
         * `this.ws` is set. Clear it before scheduling so the retry below
         * actually opens a new connection instead of silently no-op'ing.
         */
        this.ws = null;
        if (!this.running) return;

        /*
         * 4001 is the consumer rejecting the handshake because the access
         * token was missing/expired. The API layer refreshes tokens on its
         * own, so retry at a slower pace instead of giving up permanently.
         */
        if (event.code === 4001) {
          console.log('[WS] Unauthorized, retrying in 15s with a fresh token...');
          this.scheduleReconnect(15000);
          return;
        }

        console.log('[WS] Disconnected, retrying in 5s...');
        this.scheduleReconnect(5000);
      };

      socket.onerror = () => {
        socket.close();
      };
    } catch (err) {
      console.error('[WS] Connection failed', err);
    }
  }

  disconnect(): void {
    this.running = false;
    this.stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);

    if (this.ws) {
      // FIX: Prevent "closed before established" error
      // Only close if it's actually open. If it's still connecting, remove handlers.
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.close();
      } else {
        this.ws.onmessage = null;
        this.ws.onopen = null;
        this.ws.onerror = null;
        this.ws.close(); // Browser will handle closing the connecting socket silently
      }
      this.ws = null;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  getSocket(): WebSocket | null {
    return this.ws;
  }

  private startPing(): void {
    this.stopPing();
    this.pingInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ action: 'ping' }));
      }
    }, 30_000);
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  private stopPing(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private handleMessage(data: WSMessage): void {
    const { queryClient } = this.options;
    const action = data.action;

    if (action === 'pong') return;

    // Triggered by your Simulate button (incident_created) or status change (incident_update)
    if (action === 'incident_created' || action === 'incident_update') {
      // Invalidating triggers an immediate re-fetch in IncidentsPage.tsx
      queryClient.invalidateQueries({ queryKey: ['incidents'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      // Keep both History pages in sync when incidents get resolved/dismissed.
      // The tanod list reads status from each message's nested incident, which
      // only this invalidation refreshes between polls.
      queryClient.invalidateQueries({ queryKey: ['incident-history'] });
      queryClient.invalidateQueries({ queryKey: ['dispatch-messages'] });
    }

    if (action === 'stats_changed') {
      // Backend hint for writes with no incident payload to send: camera and
      // user changes, incident deletions. Refetch rather than patching a
      // number locally, so the tiles stay consistent with the tables.
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    }

    if (action === 'camera_changed') {
      // Incident cards are labelled with their camera's name and location, and
      // deleting a camera now takes its incidents with it, so both the camera
      // list and the incident rows need to re-read rather than keep showing
      // names of cameras that no longer exist.
      queryClient.invalidateQueries({ queryKey: ['cameras'] });
      queryClient.invalidateQueries({ queryKey: ['incidents'] });
      queryClient.invalidateQueries({ queryKey: ['incident-history'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    }

    if (action === 'notification_new') {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      // Payload carries the NotificationSerializer data (nested under 'payload').
      const n = data.payload;
      if (n?.priority) playAlertSound(n.priority);
      if (n?.title) {
        notifications.show({
          title: n.title,
          message: n.message || '',
          color: n.priority === 'Critical' ? 'red' : 'orange',
        });
      }
    }

    if (action === 'dispatch_update') {
      queryClient.invalidateQueries({ queryKey: ['dispatches'] });
    }

    if (action === 'audit_changed') {
      // A new AuditLog entry was written. Refetch so an open Audit Trail page
      // shows it immediately without a manual refresh.
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      queryClient.invalidateQueries({ queryKey: ['audit-actions'] });
    }

    if (action === 'message_new') {
      queryClient.invalidateQueries({ queryKey: ['dispatch-messages'] });
      if (data.payload?.title) {
        notifications.show({
          title: data.payload.title,
          message: data.payload.body || '',
          color: 'orange',
        });
      }
    }
  }
}