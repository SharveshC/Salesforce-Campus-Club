"use client";

import type { ConnectionStatus } from "../../lib/contracts";
import styles from "./PixelLogo.module.css";

/** Original 5x7 lettering, one string per row. */
const LETTERS: Record<string, string[]> = {
  K: ["11011", "11011", "11110", "11100", "11110", "11011", "11011"],
  R: ["11110", "11011", "11011", "11110", "11100", "11110", "11011"],
  I: ["111", "111", "111", "111", "111", "111", "111"],
  L: ["11000", "11000", "11000", "11000", "11000", "11111", "11111"],
  O: ["01110", "11111", "11011", "11011", "11011", "11111", "01110"],
  N: ["11011", "11111", "11111", "11111", "11011", "11011", "11011"],
};

const ROW_COLORS = ["#e9fffb", "#b9fff2", "#6ff0e0", "#46cdd0", "#3f9fd0", "#5f78d8", "#8d62d8"];

const PIXELS = (() => {
  const out: { x: number; y: number }[] = [];
  let cursor = 0;
  for (const letter of "KRILLION") {
    const rows = LETTERS[letter];
    rows.forEach((row, y) => {
      [...row].forEach((bit, x) => {
        if (bit === "1") out.push({ x: cursor + x, y });
      });
    });
    cursor += rows[0].length + 1;
  }
  return { cells: out, width: cursor - 1 };
})();

export function PixelLogo({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      className={compact ? styles.logoCompact : styles.logo}
      viewBox={`-1 -1 ${PIXELS.width + 2} 10`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="KRILLION"
    >
      {PIXELS.cells.map(({ x, y }) => (
        <rect key={`s${x}-${y}`} x={x} y={y + 1} width="1" height="1" fill="#04102a" />
      ))}
      {PIXELS.cells.map(({ x, y }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={ROW_COLORS[y]} />
      ))}
    </svg>
  );
}

interface GameHeaderProps {
  connectionStatus?: ConnectionStatus;
  /** Optional note about the current phase. The connection status always stays visible. */
  badgeText?: string;
  depth?: number;
  showDepth?: boolean;
  /** The title screen has its own large logo. */
  hideLogo?: boolean;
}

const STATUS_META: Record<ConnectionStatus, { label: string; tone: string }> = {
  connected: { label: "Connected", tone: "ok" },
  mock: { label: "Demo, no server", tone: "mock" },
  connecting: { label: "Connecting", tone: "warn" },
  reconnecting: { label: "Reconnecting", tone: "warn" },
  disconnected: { label: "Offline", tone: "err" },
  unconfigured: { label: "No server set", tone: "mock" },
  kicked: { label: "Disconnected", tone: "err" },
  unauthorized: { label: "Not signed in", tone: "err" },
};

export function GameHeader({
  connectionStatus = "connected",
  badgeText,
  depth,
  showDepth = false,
  hideLogo = false,
}: GameHeaderProps) {
  const status = STATUS_META[connectionStatus];

  return (
    <header className={styles.header}>
      {hideLogo ? <span /> : <PixelLogo compact />}
      <div className={styles.rightCluster}>
        {badgeText && <span className={styles.badge}>{badgeText}</span>}
        {showDepth && typeof depth === "number" && <span className={styles.badge}>{depth} m</span>}
        <span className={`${styles.status} ${styles[`tone_${status.tone}`]}`} role="status">
          <i aria-hidden="true" />
          {status.label}
        </span>
      </div>
    </header>
  );
}

export function GameFooter({ rightText = "Salesforce Campus Club" }: { rightText?: string }) {
  return <footer className={styles.footer}>{rightText}</footer>;
}
