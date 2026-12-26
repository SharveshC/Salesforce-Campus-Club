"use client";

import type { ConnectionStatus } from "../lib/contracts";
import { ConnectionBanner } from "./components/ConnectionBanner";
import DepthGauge from "./components/DepthGauge";
import OceanStage from "./components/OceanStage";
import { GameHeader } from "./components/PixelLogo";
import PixelSubmarine from "./components/PixelSubmarine";
import styles from "./VerifyingScreen.module.css";

interface VerifyingScreenProps {
  playerName: string;
  submittedAnswer: string | null;
  statusLabel?: string;
  depth?: number;
  connectionStatus?: ConnectionStatus;
}

export default function VerifyingScreen({
  playerName,
  submittedAnswer,
  statusLabel = "Checking every answer",
  depth,
  connectionStatus = "connected",
}: VerifyingScreenProps) {
  const answer = submittedAnswer?.trim();

  return (
    <OceanStage depth={depth} mood="scanning">
      <GameHeader connectionStatus={connectionStatus} />
      {connectionStatus !== "mock" && <ConnectionBanner status={connectionStatus} />}

      <main className={styles.main}>
        {typeof depth === "number" && (
          <div className={styles.gauge}>
            <DepthGauge depth={depth} compact />
          </div>
        )}

        <div className={styles.sonarStage}>
          <PixelSubmarine mode="scanning" size="lg" />
        </div>

        <section className={styles.console} aria-live="polite">
          <h1 className={styles.title}>{statusLabel}</h1>
          {answer ? (
            <>
              <p className={styles.answerLabel}>Your answer is locked, {playerName}</p>
              <p className={styles.answerValue}>{answer}</p>
            </>
          ) : (
            <p className={styles.answerLabel}>
              No answer from you this time, {playerName}. Your submarine holds its depth.
            </p>
          )}
          <div className={styles.scanBar} aria-hidden="true">
            {Array.from({ length: 16 }, (_, i) => (
              <i key={i} style={{ animationDelay: `${i * 0.09}s` }} />
            ))}
          </div>
        </section>
      </main>
    </OceanStage>
  );
}
