"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import ControlPanel from "./ControlPanel";
import LoginScreen from "./LoginScreen";
import { createHostClient, type HostClient } from "./hostClient";
import { createMockHostSocket, type MockHostSocket } from "./mockHostSocket";
import { getToken, logOut, subscribeToSession } from "./session";
import styles from "./host.module.css";

export default function HostApp() {
  // undefined while the server-rendered page has not read the browser's session yet.
  const token = useSyncExternalStore<string | null | undefined>(subscribeToSession, getToken, () => undefined);
  const [expired, setExpired] = useState(false);

  if (token === undefined) return <main className={styles.page} />;
  if (token === null) return <LoginScreen expired={expired} onLogin={() => setExpired(false)} />;
  return (
    <HostSession
      key={token}
      onEnd={(reason) => {
        setExpired(reason === "expired");
        logOut();
      }}
    />
  );
}

function HostSession({ onEnd }: { onEnd: (reason: "expired" | "logout") => void }) {
  const [session, setSession] = useState<{ client: HostClient; socket: MockHostSocket } | null>(null);

  useEffect(() => {
    // The live socket replaces this mock once M4's transport can connect. See hostSocket.ts for what it must do.
    const socket = createMockHostSocket();
    const client = createHostClient(socket);
    const start = setTimeout(() => setSession({ client, socket }), 0);
    return () => {
      clearTimeout(start);
      client.close();
    };
  }, []);

  if (!session) return <main className={styles.page} />;
  return <ControlPanel client={session.client} practice={session.socket} onEnd={onEnd} />;
}
