"use client";

import { memo } from "react";
import type {
  ConnectionStatus,
  LeaderboardEntry,
  RarityTier,
} from "../lib/contracts";
import { ConnectionBanner } from "./components/ConnectionBanner";
import LeaderboardPanel from "./components/LeaderboardPanel";
import OceanStage from "./components/OceanStage";
import { GameHeader } from "./components/PixelLogo";
import PixelSubmarine, { type SubmarineMode } from "./components/PixelSubmarine";
import { useDescent } from "./useDescent";
import styles from "./RevealScreen.module.css";

interface DistributionItem {
  label: string;
  count: number;
}

interface RevealScreenProps {
  /** Server-provided validity flag. */
  isValid: boolean;
  /** Server-provided matched count for the same canonical answer. */
  matchedCount: number;
  /** Server-provided total valid answers. */
  validTotal: number;
  /** Server-provided points earned this round. */
  pointsEarned: number;
  /** Server-provided updated total score. */
  totalScore: number;
  /** Server-provided distribution (top 10 canonical answers). */
  distribution: DistributionItem[];
  /** Optional server-provided player answer & canonical match. */
  yourAnswer?: string | null;
  yourCanonical?: string | null;
  /** Optional server-provided rarity tier (never calculated client-side!). */
  rarityTier?: RarityTier;
  /** Optional server-provided previous depth & new depth in meters. */
  previousDepth?: number;
  depth?: number;
  depthDelta?: number;
  /** Optional server-provided leaderboard data. */
  leaderboard?: LeaderboardEntry[];
  myLeaderboardEntry?: LeaderboardEntry | null;
  previousRanks?: Record<string, number>;
  currentPlayerId?: string;
  connectionStatus?: ConnectionStatus;
}

interface Presentation {
  badge: string;
  headline: string;
  caption: string;
  subMode: SubmarineMode;
}

const RARITY_PRESENTATION: Record<RarityTier, Presentation> = {
  legendary: {
    badge: "Legendary",
    headline: "Into the abyss!",
    caption: "Hardly anyone thought of that.",
    subMode: "legendary",
  },
  epic: {
    badge: "Epic",
    headline: "What a plunge!",
    caption: "Very few divers went there.",
    subMode: "epic",
  },
  rare: {
    badge: "Rare",
    headline: "Deep dive!",
    caption: "Only a handful of divers matched you.",
    subMode: "rare",
  },
  uncommon: {
    badge: "Uncommon",
    headline: "Good depth",
    caption: "A little off the usual route.",
    subMode: "uncommon",
  },
  common: {
    badge: "Common",
    headline: "Small descent",
    caption: "A lot of divers said the same.",
    subMode: "common",
  },
  invalid: {
    badge: "Not accepted",
    headline: "No descent",
    caption: "That answer didn’t count this time.",
    subMode: "invalid",
  },
  none: {
    badge: "No answer",
    headline: "Holding depth",
    caption: "Nothing was sent, so you stay where you are.",
    subMode: "none",
  },
};

/** Used when the server accepts an answer but sends no rarity tier. */
const UNRATED: Presentation = {
  badge: "Accepted",
  headline: "Answer counted",
  caption: "The server accepted your answer.",
  subMode: "common",
};

const Distribution = memo(function Distribution({
  distribution,
  yourCanonical,
  validTotal,
}: {
  distribution: DistributionItem[];
  yourCanonical?: string | null;
  validTotal: number;
}) {
  const highest = Math.max(...distribution.map((item) => item.count), 1);
  return (
    <section className={styles.distPanel} aria-label="What everyone said">
      <h2>What everyone said</h2>
      {distribution.length === 0 ? (
        <p className={styles.emptyDist}>No accepted answers this round.</p>
      ) : (
        <ul>
          {distribution.map((item, index) => {
            const isMine = Boolean(yourCanonical) && item.label === yourCanonical;
            return (
              <li key={item.label} className={isMine ? styles.mine : ""}>
                <span className={styles.distLabel}>
                  {item.label}
                  {isMine && <em> you</em>}
                </span>
                <strong>{item.count}</strong>
                <span className={styles.barTrack} aria-hidden="true">
                  <i
                    style={{
                      width: `${(item.count / highest) * 100}%`,
                      animationDelay: `${0.25 + index * 0.07}s`,
                    }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className={styles.distTotal}>
        {validTotal} accepted {validTotal === 1 ? "answer" : "answers"} in total
      </p>
    </section>
  );
});

/** Restarts the dive for each new result, but not for a repeat of the same one. */
export default function RevealScreen(props: RevealScreenProps) {
  const { previousDepth, depth, pointsEarned, rarityTier, isValid, yourAnswer } = props;
  return (
    <RevealDive
      key={[previousDepth, depth, pointsEarned, rarityTier, isValid, yourAnswer].join("|")}
      {...props}
    />
  );
}

function RevealDive({
  isValid,
  matchedCount,
  validTotal,
  pointsEarned,
  totalScore,
  distribution,
  yourAnswer,
  yourCanonical,
  rarityTier,
  previousDepth = 0,
  depth,
  depthDelta,
  leaderboard,
  myLeaderboardEntry = null,
  previousRanks,
  currentPlayerId,
  connectionStatus = "connected",
}: RevealScreenProps) {
  // Without a tier, only "rejected" and "no answer" are told apart here. A valid answer's rarity comes from the server or stays unnamed.
  const tier: RarityTier | null = rarityTier ?? (isValid ? null : yourAnswer ? "invalid" : "none");
  const meta = tier ? RARITY_PRESENTATION[tier] : UNRATED;
  const depthKnown = typeof depth === "number";
  const dive = useDescent(previousDepth, depth ?? previousDepth, pointsEarned);
  const gained =
    typeof depthDelta === "number" ? depthDelta : depthKnown ? depth - previousDepth : null;
  const answer = yourCanonical ?? yourAnswer;

  return (
    <OceanStage depth={depthKnown ? dive.depth : undefined} mood="reveal">
      <GameHeader connectionStatus={connectionStatus} />
      {connectionStatus !== "mock" && <ConnectionBanner status={connectionStatus} />}

      <main
        className={`${styles.main} ${styles[`tier_${tier ?? "valid"}`]} ${dive.landed ? styles.landed : ""}`}
      >
        <section className={styles.dive}>
          <p className={styles.answer}>{answer ? `“${answer}”` : "No answer"}</p>

          <div className={styles.shaft}>
            <PixelSubmarine mode={dive.landed ? meta.subMode : "diving"} size="lg" />
          </div>

          <p className={styles.depth} aria-hidden={!dive.landed}>
            {depthKnown ? dive.depth : "–"}
            <span>m</span>
          </p>

          <div className={styles.verdict} role="status">
            {dive.landed && (
              <>
                <span className={styles.badge}>{meta.badge}</span>
                <h1 className={styles.headline}>{meta.headline}</h1>
                <p className={styles.caption}>{meta.caption}</p>
              </>
            )}
          </div>

          <div className={styles.results}>
            <dl className={styles.stats}>
              <div>
                <dt>Points</dt>
                <dd>+{dive.points}</dd>
              </div>
              <div>
                <dt>Descent</dt>
                <dd>{!dive.landed ? "…" : gained === null ? "–" : `${gained} m`}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>{totalScore - pointsEarned + dive.points}</dd>
              </div>
            </dl>
            {/* Kept back until the dive lands, so it doesn't give the result away. */}
            <p className={styles.matched}>
              {!dive.landed
                ? "Diving…"
                : isValid
                  ? `${matchedCount} of ${validTotal} said this`
                  : "Your total stays the same"}
            </p>
          </div>
        </section>

        {dive.landed && (
          <>
            <div className={styles.distSlot}>
              <Distribution
                distribution={distribution}
                yourCanonical={yourCanonical}
                validTotal={validTotal}
              />
            </div>
            {leaderboard && (
              <div className={styles.boardSlot}>
                <LeaderboardPanel
                  top={leaderboard}
                  me={myLeaderboardEntry}
                  currentPlayerId={currentPlayerId}
                  previousRanks={previousRanks}
                />
              </div>
            )}
          </>
        )}
      </main>
    </OceanStage>
  );
}
