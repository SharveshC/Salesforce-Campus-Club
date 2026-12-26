"use client";

import { useState } from "react";
import type { LeaderboardEntry, RarityTier } from "../lib/contracts";
import RevealScreen from "./RevealScreen";

const PREVIEW_TIERS: Record<
  RarityTier,
  {
    valid: boolean;
    matchedCount: number;
    points: number;
    prevDepth: number;
    newDepth: number;
    delta: number;
    answer: string | null;
  }
> = {
  common: {
    valid: true,
    matchedCount: 22,
    points: 260,
    prevDepth: 120,
    newDepth: 230,
    delta: 110,
    answer: "Option Alpha",
  },
  uncommon: {
    valid: true,
    matchedCount: 9,
    points: 520,
    prevDepth: 230,
    newDepth: 440,
    delta: 210,
    answer: "Option Beta",
  },
  rare: {
    valid: true,
    matchedCount: 3,
    points: 790,
    prevDepth: 320,
    newDepth: 680,
    delta: 360,
    answer: "Option Gamma",
  },
  epic: {
    valid: true,
    matchedCount: 2,
    points: 890,
    prevDepth: 540,
    newDepth: 990,
    delta: 450,
    answer: "Option Delta",
  },
  legendary: {
    valid: true,
    matchedCount: 1,
    points: 980,
    prevDepth: 920,
    newDepth: 1480,
    delta: 560,
    answer: "Abyssal Pick",
  },
  invalid: {
    valid: false,
    matchedCount: 0,
    points: 0,
    prevDepth: 420,
    newDepth: 420,
    delta: 0,
    answer: "Unmatched Entry",
  },
  none: {
    valid: false,
    matchedCount: 0,
    points: 0,
    prevDepth: 420,
    newDepth: 420,
    delta: 0,
    answer: null,
  },
};

const PREVIEW_LEADERBOARD: LeaderboardEntry[] = [
  { playerId: "p1", name: "Nautilus", score: 2420, rank: 1, depth: 1180 },
  { playerId: "p2", name: "AbyssalRay", score: 2150, rank: 2, depth: 1020 },
  { playerId: "p3", name: "CoralFox", score: 1980, rank: 3, depth: 940 },
  { playerId: "me", name: "Kaushika", score: 1840, rank: 4, depth: 680 },
  { playerId: "p5", name: "TideRunner", score: 1690, rank: 5, depth: 790 },
  { playerId: "p6", name: "KelpDrift", score: 1540, rank: 6, depth: 720 },
  { playerId: "p7", name: "DeepEcho", score: 1410, rank: 7, depth: 650 },
  { playerId: "p8", name: "ReefScout", score: 1290, rank: 8, depth: 580 },
  { playerId: "p9", name: "PearlDiver", score: 1160, rank: 9, depth: 510 },
  { playerId: "p10", name: "BlueCurrent", score: 1040, rank: 10, depth: 460 },
];

export default function RevealPreview() {
  const [tier, setTier] = useState<RarityTier>("rare");
  const cfg = PREVIEW_TIERS[tier];

  return (
    <div style={{ position: "relative" }}>
      <div
        style={{
          position: "fixed",
          bottom: 10,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 60,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 6,
          padding: "8px 10px",
          background: "rgba(24,10,48,0.95)",
          border: "2px solid #c084fc",
          fontFamily: "ui-monospace, Consolas, monospace",
        }}
      >
        {(Object.keys(PREVIEW_TIERS) as RarityTier[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTier(t)}
            style={{
              padding: "4px 8px",
              fontSize: 10,
              fontWeight: 800,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: tier === t ? "#05121f" : "#e9d5ff",
              background: tier === t ? "#67f7e2" : "#3b0764",
              border: "2px solid #a855f7",
              cursor: "pointer",
            }}
          >
            {t}
          </button>
        ))}
      </div>

      <RevealScreen
        isValid={cfg.valid}
        matchedCount={cfg.matchedCount}
        validTotal={42}
        pointsEarned={cfg.points}
        totalScore={1050 + cfg.points}
        yourAnswer={cfg.answer}
        yourCanonical={cfg.valid ? cfg.answer : null}
        rarityTier={tier}
        previousDepth={cfg.prevDepth}
        depth={cfg.newDepth}
        depthDelta={cfg.delta}
        connectionStatus="mock"
        distribution={[
          { label: "Option Alpha", count: 22 },
          { label: "Option Beta", count: 9 },
          { label: "Option Gamma", count: 6 },
          { label: "Option Delta", count: 4 },
          { label: "Abyssal Pick", count: 1 },
        ]}
        leaderboard={PREVIEW_LEADERBOARD}
        myLeaderboardEntry={{
          playerId: "me",
          name: "Kaushika",
          score: 1050 + cfg.points,
          rank: 4,
          depth: cfg.newDepth,
        }}
        previousRanks={{ me: 6, p5: 4, p6: 5 }}
        currentPlayerId="me"
      />
    </div>
  );
}
