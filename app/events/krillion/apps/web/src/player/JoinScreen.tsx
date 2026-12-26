"use client";

import { useState } from "react";
import {
  GAME_LIMITS,
  type ConnectionStatus,
} from "../lib/contracts";
import {
  getServerUrl,
  isMockModeEnabled,
  validateJoinInput,
} from "../lib/api";
import { ConnectionBanner } from "./components/ConnectionBanner";
import OceanStage from "./components/OceanStage";
import { GameFooter, GameHeader, PixelLogo } from "./components/PixelLogo";
import PixelSubmarine from "./components/PixelSubmarine";
import LobbyScreen from "./LobbyScreen";
import styles from "./JoinScreen.module.css";

interface JoinScreenProps {
  onSubmitJoin?: (name: string, code: string) => Promise<string | null> | string | null | void;
  onStartDemo?: (name: string, code: string) => void;
  submitting?: boolean;
  externalError?: string | null;
  connectionStatus?: ConnectionStatus;
}

export default function JoinScreen({
  onSubmitJoin,
  onStartDemo,
  submitting = false,
  externalError = null,
  connectionStatus,
}: JoinScreenProps) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [localJoined, setLocalJoined] = useState(false);

  const serverConfigured = Boolean(getServerUrl());
  const mockEnabled = isMockModeEnabled();

  const resolvedStatus: ConnectionStatus =
    connectionStatus ??
    (mockEnabled ? "mock" : serverConfigured ? "connecting" : "unconfigured");

  async function handleJoin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    const validated = validateJoinInput(name, code);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    if (onSubmitJoin) {
      const result = await onSubmitJoin(validated.name, validated.code);
      if (typeof result === "string" && result) {
        setError(result);
      }
      return;
    }

    // Standalone fallback if JoinScreen is rendered directly without KrillionGame.
    setLocalJoined(true);
  }

  function handleDemoClick() {
    setError("");
    const safeName =
      name.trim().length >= GAME_LIMITS.JOIN_NAME_MIN &&
      name.trim().length <= GAME_LIMITS.JOIN_NAME_MAX
        ? name.trim()
        : "Explorer";
    const safeCode = code.trim() ? code.trim().toUpperCase() : "KRILLION26";
    if (onStartDemo) {
      onStartDemo(safeName, safeCode);
    }
  }

  if (localJoined && !onSubmitJoin) {
    return (
      <LobbyScreen
        playerName={name.trim()}
        gameCode={code.trim().toUpperCase()}
        connectionStatus={resolvedStatus}
      />
    );
  }

  const shownError = externalError || error;

  return (
    <OceanStage depth={0} mood="surface">
      <GameHeader connectionStatus={resolvedStatus} hideLogo />
      {(resolvedStatus === "unconfigured" || resolvedStatus === "mock") && (
        <ConnectionBanner status={resolvedStatus} />
      )}

      <main className={styles.main}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>
            <PixelLogo />
          </h1>
          <p className={styles.tagline}>The rarer your answer, the deeper you dive.</p>
        </div>

        <PixelSubmarine mode="surface" size="lg" className={styles.sub} />

        <form onSubmit={handleJoin} className={styles.console} noValidate>
          <div className={styles.field}>
            <label htmlFor="playerName">
              Your name
              <span className={styles.counter}>
                {name.trim().length}/{GAME_LIMITS.JOIN_NAME_MAX}
              </span>
            </label>
            <input
              id="playerName"
              type="text"
              className={styles.input}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError("");
              }}
              minLength={GAME_LIMITS.JOIN_NAME_MIN}
              maxLength={GAME_LIMITS.JOIN_NAME_MAX}
              autoComplete="nickname"
              aria-describedby="joinMessage"
              disabled={submitting}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="gameCode">Game code</label>
            <input
              id="gameCode"
              type="text"
              className={`${styles.input} ${styles.codeInput}`}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                if (error) setError("");
              }}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="joinMessage"
              disabled={submitting}
              required
            />
          </div>

          <button type="submit" className={styles.diveButton} disabled={submitting}>
            {submitting ? "Joining…" : "Begin your dive"}
          </button>

          <p id="joinMessage" className={styles.message} role={shownError ? "alert" : "status"}>
            {shownError}
          </p>
        </form>

        {onStartDemo && !serverConfigured && (
          <button
            type="button"
            className={styles.demoButton}
            onClick={handleDemoClick}
            disabled={submitting}
          >
            Try a demo dive
          </button>
        )}
      </main>

      <GameFooter />
    </OceanStage>
  );
}
