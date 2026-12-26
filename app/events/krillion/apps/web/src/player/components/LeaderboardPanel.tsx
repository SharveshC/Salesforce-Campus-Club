"use client";

import { memo, useLayoutEffect, useRef } from "react";
import type { LeaderboardEntry } from "../../lib/contracts";
import styles from "./LeaderboardPanel.module.css";

interface LeaderboardPanelProps {
  top: LeaderboardEntry[];
  me: LeaderboardEntry | null;
  currentPlayerId?: string;
  previousRanks?: Record<string, number>;
  title?: string;
}

function RankDelta({
  playerId,
  rank,
  previousRanks,
}: {
  playerId: string;
  rank: number;
  previousRanks?: Record<string, number>;
}) {
  const prev = previousRanks?.[playerId];
  if (typeof prev !== "number" || prev === rank) return null;
  const moved = Math.abs(prev - rank);
  const up = prev > rank;
  return (
    <span
      className={up ? styles.up : styles.down}
      aria-label={`${up ? "Up" : "Down"} ${moved} ${moved === 1 ? "place" : "places"}`}
    >
      {up ? "▲" : "▼"}
      {moved}
    </span>
  );
}

function Row({
  entry,
  isMe,
  previousRanks,
}: {
  entry: LeaderboardEntry;
  isMe: boolean;
  previousRanks?: Record<string, number>;
}) {
  return (
    <>
      <span className={styles.rank}>{entry.rank}</span>
      <span className={styles.name}>
        <strong>{entry.name}</strong>
        {isMe && <em>you</em>}
        <RankDelta playerId={entry.playerId} rank={entry.rank} previousRanks={previousRanks} />
      </span>
      <span className={styles.depth}>
        {typeof entry.depth === "number" ? `${entry.depth} m` : ""}
      </span>
      <span className={styles.score}>{entry.score}</span>
    </>
  );
}

function LeaderboardPanel({
  top,
  me,
  currentPlayerId,
  previousRanks,
  title = "Leaderboard",
}: LeaderboardPanelProps) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const visibleTop = top.slice(0, 10);
  const meId = currentPlayerId ?? me?.playerId;
  const meInTop = Boolean(me && visibleTop.some((entry) => entry.playerId === me.playerId));

  // Slide each row from its previous place to its new one.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !previousRanks) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rows = [...list.children] as HTMLElement[];
    const stride = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : 0;
    const running = rows.map((row, index) => {
      const entry = top[index];
      if (!entry) return null;
      // Players who were not listed before rise in from below the tenth row.
      const from = previousRanks[entry.playerId] ?? 11;
      const shift = (Math.min(from, 11) - entry.rank) * stride;
      if (!shift || Object.keys(previousRanks).length === 0) return null;
      return row.animate(
        [{ transform: `translateY(${shift}px)` }, { transform: "translateY(0)" }],
        { duration: 900, delay: 350, easing: "cubic-bezier(0.3, 0, 0.1, 1)", fill: "backwards" }
      );
    });
    return () => running.forEach((animation) => animation?.cancel());
  }, [top, previousRanks]);

  return (
    <section className={styles.panel} aria-label={title}>
      <h2 className={styles.title}>{title}</h2>

      {visibleTop.length === 0 ? (
        <p className={styles.empty}>No standings yet. They appear after the first reveal.</p>
      ) : (
        <ol className={styles.list} ref={listRef}>
          {visibleTop.map((entry) => {
            const isMe = Boolean(meId && entry.playerId === meId);
            return (
              <li
                key={entry.playerId}
                className={`${styles.row} ${isMe ? styles.rowMe : ""} ${entry.rank <= 3 ? styles[`place_${entry.rank}`] : ""}`}
              >
                <Row entry={entry} isMe={isMe} previousRanks={previousRanks} />
              </li>
            );
          })}
        </ol>
      )}

      {/* The player's own rank stays visible outside the top 10. */}
      {me && !meInTop && (
        <div className={styles.outside}>
          <div className={`${styles.row} ${styles.rowMe}`}>
            <Row entry={me} isMe previousRanks={previousRanks} />
          </div>
        </div>
      )}
    </section>
  );
}

export default memo(LeaderboardPanel);
