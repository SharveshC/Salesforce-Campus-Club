/**
 * Generic typed socket client helper for KRILLION.
 *
 * Shared by both Player (M4, namespace `/`) and Host/Admin (M5, namespace `/admin`).
 *
 * Integration note:
 * `socket.io-client` is not yet installed in the root Next.js `package.json`.
 * To avoid adding unrequested dependencies before M1/M2/M6 finalize the backend,
 * `createSocket` accepts an optional `transportFactory` (pass `io` from
 * `socket.io-client` once installed) and otherwise returns a clearly disconnected
 * stub transport so the UI never pretends a live backend is connected.
 */

import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "./contracts";

export type EventMap = { [event: string]: (...args: never[]) => void };

export interface KrillionSocket<
  TServerEvents extends object = ServerToClientEvents,
  TClientEvents extends object = ClientToServerEvents,
> {
  readonly connected: boolean;
  readonly isMock: boolean;
  readonly namespace: string;
  connect(): void;
  disconnect(): void;
  on<K extends keyof TServerEvents & string>(
    event: K,
    listener: TServerEvents[K]
  ): void;
  off<K extends keyof TServerEvents & string>(
    event: K,
    listener: TServerEvents[K]
  ): void;
  onConnect(listener: () => void): void;
  onDisconnect(listener: (reason: string) => void): void;
  onReconnectAttempt(listener: () => void): void;
  emit<K extends keyof TClientEvents & string>(
    event: K,
    ...args: TClientEvents[K] extends (...params: infer P) => unknown ? P : never
  ): void;
}

export type SocketTransportFactory<
  TServerEvents extends object,
  TClientEvents extends object,
> = (
  url: string,
  options: { auth: { token: string }; reconnection: boolean }
) => KrillionSocket<TServerEvents, TClientEvents>;

/**
 * Creates a typed socket for a given namespace (`/` for players, `/admin` for hosts).
 */
export function createSocket<
  TServerEvents extends object = ServerToClientEvents,
  TClientEvents extends object = ClientToServerEvents,
>(
  token: string,
  namespace: string = "/",
  options?: {
    serverUrl?: string | null;
    transportFactory?: SocketTransportFactory<TServerEvents, TClientEvents>;
  }
): KrillionSocket<TServerEvents, TClientEvents> {
  const normalizedNs = namespace.startsWith("/") ? namespace : `/${namespace}`;
  const baseUrl = (
    options?.serverUrl ??
    process.env.NEXT_PUBLIC_SERVER_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  if (baseUrl && options?.transportFactory) {
    return options.transportFactory(`${baseUrl}${normalizedNs}`, {
      auth: { token },
      reconnection: true,
    });
  }

  return createOfflineSocketStub<TServerEvents, TClientEvents>(normalizedNs);
}

function createOfflineSocketStub<
  TServerEvents extends object,
  TClientEvents extends object,
>(namespace: string): KrillionSocket<TServerEvents, TClientEvents> {
  const disconnectListeners = new Set<(reason: string) => void>();

  return {
    connected: false,
    isMock: false,
    namespace,
    connect() {
      disconnectListeners.forEach((cb) => cb("backend-not-configured"));
    },
    disconnect() {
      disconnectListeners.forEach((cb) => cb("client-disconnect"));
    },
    on() {
      // No live transport wired yet.
    },
    off() {
      // No live transport wired yet.
    },
    onConnect() {
      // No live transport wired yet.
    },
    onDisconnect(listener) {
      disconnectListeners.add(listener);
    },
    onReconnectAttempt() {
      // No live transport wired yet.
    },
    emit() {
      // No live transport wired yet.
    },
  };
}
