import type { Ack, AdminCommands, AdminServerEvents } from "./contracts";

export type Connection = "connecting" | "connected" | "disconnected" | "unauthorized";

/** What the host page needs from a connection. The mock implements it now; the live socket will too. */
export interface HostSocket {
  on<E extends keyof AdminServerEvents>(event: E, listener: (payload: AdminServerEvents[E]) => void): void;
  onConnection(listener: (connection: Connection) => void): void;
  /** Never rejects: a timeout or lost connection comes back as `{ ok: false, error }`. */
  send<C extends keyof AdminCommands>(command: C, payload: AdminCommands[C]["payload"]): Promise<Ack<AdminCommands[C]["data"]>>;
  close(): void;
}
