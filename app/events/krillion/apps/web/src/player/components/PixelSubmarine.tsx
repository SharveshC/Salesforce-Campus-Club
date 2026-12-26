"use client";

import { useEffect, useRef } from "react";
import { useOceanWorld } from "../world/OceanWorld";
import styles from "./PixelSubmarine.module.css";

export type SubmarineMode =
  | "idle"
  | "surface"
  | "diving"
  | "scanning"
  | "common"
  | "uncommon"
  | "rare"
  | "epic"
  | "legendary"
  | "invalid"
  | "none"
  | "finished";

interface PixelSubmarineProps {
  mode?: SubmarineMode;
  size?: "sm" | "md" | "lg";
  showBeam?: boolean;
  showTrail?: boolean;
  className?: string;
}

/**
 * Marks where the submarine should be on a screen. Inside the ocean world the
 * vessel is drawn on the shared canvas and glides from one screen's slot to the
 * next. Outside it, this falls back to the standalone SVG submarine.
 */
export default function PixelSubmarine(props: PixelSubmarineProps) {
  const world = useOceanWorld();
  const slotRef = useRef<HTMLDivElement | null>(null);
  const { mode = "idle", size = "md", className } = props;

  useEffect(() => {
    const slot = slotRef.current;
    if (!world || !slot) return;
    world.attachSlot(slot);
    return () => world.detachSlot(slot);
  }, [world]);

  useEffect(() => {
    world?.setMode(mode);
  }, [world, mode]);

  if (!world) return <SvgSubmarine {...props} />;
  return (
    <div
      ref={slotRef}
      className={`${styles.wrapper} ${styles[`size_${size}`]} ${className ?? ""}`}
      role="img"
      aria-label="Your submarine"
    />
  );
}

function SvgSubmarine({
  mode = "idle",
  size = "md",
  showBeam = true,
  showTrail = true,
  className,
}: PixelSubmarineProps) {
  return (
    <div
      className={`${styles.wrapper} ${styles[`size_${size}`]} ${styles[`mode_${mode}`]} ${className ?? ""}`}
      role="img"
      aria-label="KRILLION exploration submarine"
    >
      {/* Expanding Sonar Pulse Rings (shown prominently in scanning/reveal modes) */}
      {(mode === "scanning" || mode === "rare" || mode === "epic" || mode === "legendary") && (
        <div className={styles.sonarRings} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}

      {/* Bioluminescent Burst Sparkles for high-rarity reveals */}
      {(mode === "rare" || mode === "epic" || mode === "legendary") && (
        <div className={styles.sparkles} aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      )}

      {/* Trailing Propeller Bubbles */}
      {showTrail && (
        <div className={styles.propTrail} aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      )}

      {/* Submarine Craft Container */}
      <div className={styles.craft}>
        {/* Volumetric Headlight Cone */}
        {showBeam && <div className={styles.beam} aria-hidden="true" />}

        <svg
          className={styles.svg}
          viewBox="0 0 80 44"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {/* Periscope */}
          <rect x="34" y="2" width="4" height="8" fill="#1e3a5f" />
          <rect x="38" y="2" width="4" height="3" fill="#36dcff" />
          <rect x="42" y="2" width="2" height="3" fill="#a5f3fc" />

          {/* Beacon Antenna */}
          <rect x="27" y="4" width="2" height="6" fill="#475569" />
          <rect
            x="26"
            y="2"
            width="4"
            height="3"
            className={styles.beaconLight}
            fill="#67f7e2"
          />

          {/* Conning Tower */}
          <rect x="24" y="10" width="20" height="4" fill="#3b4d82" />
          <rect x="22" y="12" width="24" height="6" fill="#253564" />
          <rect x="26" y="12" width="16" height="2" fill="#6366f1" />
          {/* Tower Hatch Window */}
          <rect x="30" y="14" width="4" height="2" fill="#36dcff" />
          <rect x="36" y="14" width="4" height="2" fill="#22d3ee" />

          {/* Rear Propeller Hub & Animated Blades */}
          <rect x="4" y="24" width="6" height="4" fill="#f59e0b" />
          <g className={styles.propeller}>
            <rect x="2" y="18" width="2" height="6" fill="#fcd34d" />
            <rect x="2" y="28" width="2" height="6" fill="#d97706" />
          </g>

          {/* Rear Stabilizer Fins */}
          <rect x="10" y="16" width="8" height="4" fill="#4f46e5" />
          <rect x="12" y="14" width="6" height="2" fill="#818cf8" />
          <rect x="10" y="32" width="8" height="4" fill="#312e81" />
          <rect x="12" y="36" width="6" height="2" fill="#4338ca" />

          {/* Main Armored Hull */}
          <rect x="14" y="18" width="42" height="16" fill="#1e2f5c" />
          <rect x="18" y="16" width="36" height="20" fill="#293d75" />
          <rect x="52" y="20" width="10" height="12" fill="#293d75" />
          <rect x="60" y="22" width="6" height="8" fill="#1e2f5c" />

          {/* Upper Hull Highlight (teal sheen) */}
          <rect x="20" y="16" width="30" height="2" fill="#38bdf8" />
          <rect x="50" y="18" width="8" height="2" fill="#22d3ee" />

          {/* Hull Armor Trim Band (brass/gold pixel stripe) */}
          <rect x="14" y="25" width="44" height="2" fill="#0f172a" />
          <rect x="18" y="27" width="36" height="2" fill="#334155" />
          <rect x="20" y="34" width="32" height="2" fill="#0f1b38" />

          {/* Rivet Pixels */}
          <rect x="20" y="20" width="1" height="1" fill="#94a3b8" />
          <rect x="20" y="31" width="1" height="1" fill="#64748b" />
          <rect x="38" y="20" width="1" height="1" fill="#94a3b8" />
          <rect x="38" y="31" width="1" height="1" fill="#64748b" />

          {/* Small Side Porthole */}
          <rect x="24" y="21" width="6" height="6" fill="#f59e0b" />
          <rect x="25" y="22" width="4" height="4" fill="#22d3ee" />
          <rect x="25" y="22" width="2" height="2" fill="#cffafe" />

          {/* Mid Porthole */}
          <rect x="34" y="21" width="6" height="6" fill="#f59e0b" />
          <rect x="35" y="22" width="4" height="4" fill="#38bdf8" />
          <rect x="35" y="22" width="2" height="2" fill="#e0f2fe" />

          {/* Glowing Front Cockpit Dome */}
          <rect x="46" y="19" width="12" height="14" fill="#0e7490" />
          <rect x="48" y="21" width="10" height="10" fill="#22d3ee" />
          <rect x="52" y="21" width="6" height="10" fill="#67f7e2" />
          <rect x="50" y="22" width="4" height="3" fill="#ecfeff" />
          <rect x="48" y="27" width="3" height="3" fill="#0891b2" />
          {/* Dome Brass Rim */}
          <rect x="44" y="19" width="2" height="14" fill="#f59e0b" />

          {/* Front Headlight Emitter */}
          <rect x="64" y="24" width="4" height="4" fill="#f59e0b" />
          <rect x="66" y="25" width="2" height="2" fill="#fef08a" />

          {/* Lower Thruster Pod */}
          <rect x="26" y="36" width="18" height="3" fill="#0f172a" />
          <rect x="28" y="37" width="4" height="2" fill="#36dcff" />
          <rect x="38" y="37" width="4" height="2" fill="#a855f7" />
        </svg>
      </div>
    </div>
  );
}
