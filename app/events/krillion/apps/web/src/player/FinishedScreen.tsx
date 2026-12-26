"use client";

import type { ConnectionStatus, LeaderboardEntry } from "../lib/contracts";
import { getOceanDepthZone } from "../lib/gameStore";
import { ConnectionBanner } from "./components/ConnectionBanner";
import LeaderboardPanel from "./components/LeaderboardPanel";
import OceanStage from "./components/OceanStage";
import { GameFooter, GameHeader } from "./components/PixelLogo";
import PixelSubmarine from "./components/PixelSubmarine";
import styles from "./FinishedScreen.module.css";

interface FinishedScreenProps {
  playerName: string;
  finalScore: number;
  /** Leave out when the server never sent a depth. */
  finalDepth?: number;
  leaderboard: LeaderboardEntry[];
  me: LeaderboardEntry | null;
  currentPlayerId?: string;
  connectionStatus?: ConnectionStatus;
  onReturnToSurface?: () => void;
}

export default function FinishedScreen({
  playerName,
  finalScore,
  finalDepth,
  leaderboard,
  me,
  currentPlayerId,
  connectionStatus = "connected",
  onReturnToSurface,
}: FinishedScreenProps) {
  const known = typeof finalDepth === "number";

  return (
    <OceanStage depth={finalDepth} mood="finished">
      <GameHeader connectionStatus={connectionStatus} />
      {connectionStatus !== "mock" && <ConnectionBanner status={connectionStatus} />}

      <main className={styles.main}>
        <section className={styles.log}>
          <h1 className={styles.title}>Expedition complete</h1>
          <p className={styles.subtitle}>
            {known
              ? `${playerName}, you reached the ${getOceanDepthZone(finalDepth).label.toLowerCase()}.`
              : `Well dived, ${playerName}.`}
          </p>

          <PixelSubmarine mode="finished" size="lg" />

          <p className={styles.depth}>
            {known ? finalDepth : "–"}
            <span>m deep</span>
          </p>

          <dl className={styles.summary}>
            <div>
              <dt>Final rank</dt>
              <dd className={styles.rank}>{me ? `#${me.rank}` : "–"}</dd>
            </div>
            <div>
              <dt>Final score</dt>
              <dd>{finalScore}</dd>
            </div>
          </dl>
        </section>

        <div className={styles.board}>
          <LeaderboardPanel
            top={leaderboard}
            me={me}
            currentPlayerId={currentPlayerId}
            title="Final top 10"
          />
          {onReturnToSurface && (
            <button type="button" className={styles.returnBtn} onClick={onReturnToSurface}>
              Return to surface
            </button>
          )}
        </div>
      </main>

      <GameFooter rightText="Thanks for diving with KRILLION" />
    </OceanStage>
  );
}
