"use client";

import { AlertTriangle, Radio, WifiOff } from "lucide-react";
import type { ConnectionStatus } from "../../lib/contracts";
import OceanStage from "./OceanStage";
import { GameHeader } from "./PixelLogo";
import PixelSubmarine from "./PixelSubmarine";
import styles from "./ConnectionBanner.module.css";

interface ConnectionBannerProps {
  status: ConnectionStatus;
}

export function ConnectionBanner({ status }: ConnectionBannerProps) {
  if (status === "connected") return null;

  if (status === "reconnecting") {
    return (
      <div className={`${styles.banner} ${styles.warn}`} role="status" aria-live="polite">
        <Radio size={15} />
        <span>Signal lost. Reconnecting…</span>
      </div>
    );
  }

  if (status === "disconnected") {
    return (
      <div className={`${styles.banner} ${styles.err}`} role="alert">
        <WifiOff size={15} />
        <span>Disconnected from the game server. Your place is saved in this tab, so refresh to try again.</span>
      </div>
    );
  }

  if (status === "connecting") {
    return (
      <div className={`${styles.banner} ${styles.info}`} role="status">
        <Radio size={15} />
        <span>Connecting to the game server…</span>
      </div>
    );
  }

  if (status === "mock") {
    return (
      <div className={`${styles.banner} ${styles.mock}`} role="status">
        <AlertTriangle size={14} />
        <span>Demo dive with made-up results. No server is connected.</span>
      </div>
    );
  }

  if (status === "unconfigured") {
    return (
      <div className={`${styles.banner} ${styles.mock}`} role="status">
        <AlertTriangle size={14} />
        <span>The live game server isn’t set up yet. You can still try the demo dive.</span>
      </div>
    );
  }

  return null;
}

interface KickedScreenProps {
  reason: "kicked" | "unauthorized";
  onReturnToSurface?: () => void;
}

export function KickedScreen({ reason, onReturnToSurface }: KickedScreenProps) {
  const isKicked = reason === "kicked";

  return (
    <OceanStage mood="calm">
      <GameHeader connectionStatus={reason} />
      <main className={styles.kickedMain}>
        <PixelSubmarine mode="none" size="lg" />
        <section className={styles.kickedPanel} role="alert">
          <h1>{isKicked ? "You joined from another device" : "Your session has ended"}</h1>
          <p>
            {isKicked
              ? "Each diver can only use one device or tab at a time. Carry on there, or return to the surface to join again here."
              : "Return to the surface and join again with the game code."}
          </p>
          {onReturnToSurface && (
            <button type="button" className={styles.surfaceButton} onClick={onReturnToSurface}>
              Return to surface
            </button>
          )}
        </section>
      </main>
    </OceanStage>
  );
}
