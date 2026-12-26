"use client";

import type { ConnectionStatus } from "../lib/contracts";
import { ConnectionBanner } from "./components/ConnectionBanner";
import OceanStage from "./components/OceanStage";
import { GameFooter, GameHeader } from "./components/PixelLogo";
import PixelSubmarine from "./components/PixelSubmarine";
import styles from "./LobbyScreen.module.css";

interface LobbyScreenProps {
  playerName: string;
  gameCode: string;
  playerCount?: number | null;
  connectionStatus?: ConnectionStatus;
  depth?: number;
}

export default function LobbyScreen({
  playerName,
  gameCode,
  playerCount = null,
  connectionStatus = "connected",
  depth,
}: LobbyScreenProps) {
  const waiting =
    connectionStatus === "connected" || connectionStatus === "mock"
      ? "Waiting for the host to start"
      : "Waiting for a connection";

  return (
    <OceanStage depth={depth} mood="surface" crew={playerCount ?? undefined}>
      <GameHeader connectionStatus={connectionStatus} />
      {connectionStatus !== "mock" && <ConnectionBanner status={connectionStatus} />}

      <main className={styles.main}>
        <div className={styles.berth}>
          <PixelSubmarine mode="surface" size="lg" />
          <strong className={styles.nameplate}>{playerName}</strong>
        </div>

        <section className={styles.console} aria-live="polite">
          <h1 className={styles.heading}>
            {waiting}
            <span className={styles.dots} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </h1>
          <p className={styles.sub}>
            Keep this tab open. The first question appears here as soon as the dive begins.
          </p>
          <dl className={styles.facts}>
            <div>
              <dt>Game code</dt>
              <dd>{gameCode}</dd>
            </div>
            {typeof playerCount === "number" && (
              <div>
                <dt>{playerCount === 1 ? "Diver here" : "Divers here"}</dt>
                <dd>{playerCount}</dd>
              </div>
            )}
          </dl>
        </section>
      </main>

      <GameFooter />
    </OceanStage>
  );
}
