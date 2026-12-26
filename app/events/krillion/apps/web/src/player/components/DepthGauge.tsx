"use client";

import { getOceanDepthZone } from "../../lib/gameStore";
import styles from "./DepthGauge.module.css";

interface DepthGaugeProps {
  /** Server-provided depth in meters. Leave out when the server has not sent one. */
  depth?: number;
  delta?: number;
  compact?: boolean;
}

const MAX_DISPLAY_DEPTH = 1600;
const CELLS = 24;

/** The submarine's depth meter: a row of lamps that light as it goes deeper. */
export default function DepthGauge({ depth, delta, compact = false }: DepthGaugeProps) {
  const known = typeof depth === "number";
  const zone = getOceanDepthZone(depth ?? 0);
  const lit = known ? Math.min(CELLS, Math.ceil((depth / MAX_DISPLAY_DEPTH) * CELLS)) : 0;

  return (
    <div className={`${styles.gauge} ${compact ? styles.compact : ""}`}>
      <div className={styles.readout}>
        <span className={styles.label}>Depth</span>
        <strong className={styles.value}>{known ? `${depth} m` : "–"}</strong>
        {typeof delta === "number" && delta > 0 && (
          <span className={styles.delta}>+{delta} m</span>
        )}
        <span className={styles.zone} style={{ color: zone.accent }}>
          {known ? zone.label.toLowerCase() : "no reading yet"}
        </span>
      </div>
      <div
        className={styles.lamps}
        role="meter"
        aria-label="Depth"
        aria-valuemin={0}
        aria-valuemax={Math.max(MAX_DISPLAY_DEPTH, depth ?? 0)}
        aria-valuenow={depth ?? 0}
        aria-valuetext={known ? `${depth} meters` : "No reading yet"}
      >
        {Array.from({ length: CELLS }, (_, i) => (
          <i
            key={i}
            style={
              i < lit
                ? { background: getOceanDepthZone((i / CELLS) * MAX_DISPLAY_DEPTH).accent }
                : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}
