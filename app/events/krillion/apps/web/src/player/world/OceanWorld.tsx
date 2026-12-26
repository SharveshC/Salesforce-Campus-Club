"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { OceanEngine } from "./oceanEngine";
import styles from "./OceanWorld.module.css";

const OceanWorldContext = createContext<OceanEngine | null>(null);

export function useOceanWorld(): OceanEngine | null {
  return useContext(OceanWorldContext);
}

/**
 * Holds the one canvas that draws the ocean and the submarine. KrillionGame
 * mounts it around every screen so nothing resets between phases. OceanStage
 * creates its own when a screen is shown alone, as in the preview routes.
 */
export default function OceanWorld({ children }: { children: ReactNode }) {
  const [engine] = useState(() => new OceanEngine());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    engine.mount(canvas);
    return () => engine.unmount();
  }, [engine]);

  return (
    <OceanWorldContext.Provider value={engine}>
      <div className={styles.water} aria-hidden="true">
        <canvas ref={canvasRef} className={styles.canvas} />
      </div>
      {children}
    </OceanWorldContext.Provider>
  );
}
