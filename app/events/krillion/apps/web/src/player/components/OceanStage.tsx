"use client";

import { useEffect, type ReactNode } from "react";
import { pixelFont } from "../font";
import OceanWorld, { useOceanWorld } from "../world/OceanWorld";
import styles from "./OceanStage.module.css";

export type OceanMood = "surface" | "calm" | "active" | "scanning" | "reveal" | "finished";

interface OceanStageProps {
  /** Server-provided depth in meters. Leave out to hold the current view. */
  depth?: number;
  mood?: OceanMood;
  /** Server-provided player count; draws the other submarines waiting in the lobby. */
  crew?: number;
  children: ReactNode;
  className?: string;
}

function StageContent({ depth, mood = "active", crew, children, className }: OceanStageProps) {
  const world = useOceanWorld();

  useEffect(() => {
    world?.setScene({ depth, crew });
  }, [world, depth, crew]);

  return (
    <div className={`${styles.stage} ${pixelFont.className} ${className ?? ""}`} data-mood={mood}>
      <div className={styles.content}>{children}</div>
    </div>
  );
}

/** A screen's layer over the shared ocean. It joins the running world if there is one. */
export default function OceanStage(props: OceanStageProps) {
  const world = useOceanWorld();
  if (world) return <StageContent {...props} />;
  return (
    <OceanWorld>
      <StageContent {...props} />
    </OceanWorld>
  );
}
