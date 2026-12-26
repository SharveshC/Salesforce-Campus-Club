/**
 * The KRILLION world renderer: one low-resolution canvas shared by every screen.
 *
 * It is presentation only. Depth always arrives from the server through
 * `setScene`; the engine just moves the camera to wherever it is told and never
 * works out depth, rarity or points for itself.
 */

import type { SubmarineMode } from "../components/PixelSubmarine";
import {
  buildChunk,
  buildRidge,
  BAYER,
  makeCanvas,
  makeRandom,
  type RGB,
  type StrandAnchor,
  type TerrainChunk,
} from "./terrain";
import {
  buildAngler,
  buildBeam,
  buildFish,
  buildJelly,
  buildLeviathan,
  buildSubmarine,
  drawNumber,
  SUB_H,
  SUB_W,
  tint,
} from "./sprites";

/** Art pixels the camera travels per meter of server-reported depth. */
const PX_PER_METER = 0.8;
const CHUNK_VARIANTS = 3;

const WATER: { depth: number; top: RGB; mid: RGB; low: RGB }[] = [
  { depth: 0, top: [17, 84, 120], mid: [8, 42, 78], low: [3, 13, 34] },
  { depth: 200, top: [9, 56, 90], mid: [6, 27, 60], low: [2, 9, 28] },
  { depth: 500, top: [7, 32, 72], mid: [6, 16, 46], low: [2, 5, 20] },
  { depth: 900, top: [16, 19, 60], mid: [11, 11, 38], low: [3, 3, 16] },
  { depth: 1400, top: [24, 11, 50], mid: [11, 6, 30], low: [2, 1, 9] },
];

const BURST: Partial<Record<SubmarineMode, { colors: string[]; count: number; rings: number }>> = {
  common: { colors: ["#5fd6b8", "#c9ffee"], count: 16, rings: 1 },
  uncommon: { colors: ["#58b4ff", "#cfe8ff"], count: 30, rings: 1 },
  rare: { colors: ["#b98bff", "#ecdcff", "#6ff0e0"], count: 60, rings: 2 },
  epic: { colors: ["#ff7ad0", "#ffd3f0", "#b98bff"], count: 95, rings: 3 },
  legendary: { colors: ["#ffd65a", "#fff4c4", "#6ff0e0", "#ff9d5a"], count: 150, rings: 4 },
};

interface Bubble {
  x: number;
  y: number;
  r: number;
  v: number;
  phase: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  span: number;
  color: string;
}

interface Ring {
  r: number;
  max: number;
  speed: number;
  color: string;
}

interface Swimmer {
  x: number;
  y: number;
  v: number;
  kind: number;
  phase: number;
}

export interface OceanScene {
  /** Server-provided depth in meters. Leave out to keep the current view. */
  depth?: number;
  /** Server-provided number of players, shown as distant submarines in the lobby. */
  crew?: number;
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

export class OceanEngine {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private frame = 0;
  private last = 0;
  private time = 0;
  private reduced = false;
  private motionQuery: MediaQueryList | null = null;
  private lastStill = "";

  private scale = 3;
  private w = 1;
  private h = 1;
  private chunkH = 1;
  private sideW = 1;

  private left: TerrainChunk[] = [];
  private right: TerrainChunk[] = [];
  private farRidge: HTMLCanvasElement | null = null;
  private nearRidge: HTMLCanvasElement | null = null;
  private water: HTMLCanvasElement | null = null;
  private waterKey = NaN;
  private rays: HTMLCanvasElement | null = null;

  private fishArt: HTMLCanvasElement[][] = [];
  private jellyArt: HTMLCanvasElement[] = [];
  private anglerArt: HTMLCanvasElement | null = null;
  private leviathanArt: HTMLCanvasElement | null = null;
  private crewArt: HTMLCanvasElement | null = null;
  private subArt: HTMLCanvasElement[] = [];
  private beamArt: HTMLCanvasElement | null = null;

  private bubbles: Bubble[] = [];
  private sparks: Spark[] = [];
  private rings: Ring[] = [];
  private fish: Swimmer[] = [];
  private shoal: { stream: number; t: number; off: number; phase: number }[] = [];

  private targetDepth = 0;
  private camDepth = 0;
  private velocity = 0;
  private placed = false;
  private crew = 0;

  private slot: HTMLElement | null = null;
  private mode: SubmarineMode = "idle";
  private modeAge = 0;
  private subX = 0;
  private subY = 0;
  private ringClock = 0;
  private ventClock = 0;
  private flood = 0;
  private floodColor = "#6ff0e0";
  private leviathanX = Infinity;

  /* ---------- React-facing API ---------- */

  mount(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    if (!this.ctx) return;
    this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reduced = this.motionQuery.matches;
    this.motionQuery.addEventListener("change", this.onMotionChange);
    window.addEventListener("resize", this.resize);

    this.fishArt = buildFish();
    this.jellyArt = buildJelly();
    this.anglerArt = buildAngler();
    this.leviathanArt = buildLeviathan();
    this.subArt = [];
    for (const beacon of [true, false]) {
      for (let f = 0; f < 4; f++) this.subArt.push(buildSubmarine(f, beacon));
    }
    this.crewArt = tint(this.subArt[0], "#0b2c4c");
    this.beamArt = buildBeam(84, 24);

    this.resize();
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  unmount() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.resize);
    this.motionQuery?.removeEventListener("change", this.onMotionChange);
    this.canvas = null;
    this.ctx = null;
  }

  setScene(scene: OceanScene) {
    if (typeof scene.depth === "number" && Number.isFinite(scene.depth)) {
      this.targetDepth = Math.max(0, scene.depth);
    }
    this.crew = scene.crew ?? 0;
    this.lastStill = "";
  }

  /** The submarine eases to the middle of whichever layout slot is active. */
  attachSlot(slot: HTMLElement) {
    this.slot = slot;
    this.lastStill = "";
  }

  detachSlot(slot: HTMLElement) {
    if (this.slot === slot) this.slot = null;
  }

  setMode(mode: SubmarineMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.modeAge = 0;
    this.lastStill = "";
    this.ringClock = 0;
    const burst = BURST[mode];
    if (!burst || this.reduced) return;
    this.flood = Math.min(1, burst.count / 90);
    this.floodColor = burst.colors[0];
    for (let i = 0; i < burst.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 14 + Math.random() * (30 + burst.count * 0.5);
      this.sparks.push({
        x: this.subX,
        y: this.subY,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0,
        span: 0.9 + Math.random() * 1.6,
        color: burst.colors[i % burst.colors.length],
      });
    }
    for (let i = 0; i < burst.rings; i++) {
      this.rings.push({ r: -i * 16, max: 90 + burst.rings * 34, speed: 70, color: burst.colors[0] });
    }
    if (mode === "legendary") this.leviathanX = this.w + 10;
  }

  /* ---------- Setup ---------- */

  private onMotionChange = (event: MediaQueryListEvent) => {
    this.reduced = event.matches;
    this.lastStill = "";
  };

  private resize = () => {
    if (!this.canvas) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.min(5, Math.max(2, Math.round(Math.min(vw, vh * 1.2) / 330)));
    const w = Math.ceil(vw / scale);
    const h = Math.ceil(vh / scale);
    if (w === this.w && h === this.h) return;
    // A phone keyboard only changes the height. Keep the old terrain in that case.
    const rebuild = w !== this.w || h > this.chunkH || this.left.length === 0;
    this.scale = scale;
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = `${w * scale}px`;
    this.canvas.style.height = `${h * scale}px`;
    this.waterKey = NaN;
    this.lastStill = "";
    if (rebuild) this.buildWorld();
  };

  private buildWorld() {
    const { w, h } = this;
    this.chunkH = Math.max(230, h);
    this.sideW = Math.round(Math.min(w * 0.47, this.chunkH * 0.78));
    this.left = [];
    this.right = [];
    for (let i = 0; i < CHUNK_VARIANTS; i++) {
      this.left.push(buildChunk(this.sideW, this.chunkH, i * 2 + 3, false));
      this.right.push(buildChunk(this.sideW, this.chunkH, i * 2 + 4, true));
    }
    this.farRidge = buildRidge(w, this.chunkH, 91, "#061431", "#0b2146");
    this.nearRidge = buildRidge(w, this.chunkH, 37, "#040c20", "#0a1c3a");
    this.buildRays();

    const rand = makeRandom(5);
    const area = (w * h) / 60000;
    this.fish = Array.from({ length: Math.round(6 + area * 3) }, () => ({
      x: rand() * w,
      y: rand() * h,
      v: (5 + rand() * 10) * (rand() > 0.5 ? 1 : -1),
      kind: Math.floor(rand() * 4),
      phase: rand() * 6,
    }));
    this.shoal = Array.from({ length: Math.round(90 + area * 70) }, () => ({
      stream: Math.floor(rand() * 5),
      t: rand(),
      off: (rand() + rand() - 1) * 11,
      phase: rand() * 6.28,
    }));
    this.bubbles = Array.from({ length: Math.round(8 + area * 6) }, () => this.newBubble(rand() * w, rand() * h));
    this.placed = false;
  }

  private newBubble(x: number, y: number): Bubble {
    const r = Math.random();
    return {
      x,
      y,
      r: r > 0.86 ? 4 : r > 0.6 ? 3 : r > 0.3 ? 2 : 1,
      v: 9 + Math.random() * 12,
      phase: Math.random() * 6.28,
    };
  }

  private buildRays() {
    const { w, h } = this;
    const height = Math.round(h * 0.85);
    const canvas = makeCanvas(w, height);
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(w, height);
    const beams = [
      { x: 0.3, half: 0.05 },
      { x: 0.42, half: 0.03 },
      { x: 0.53, half: 0.07 },
      { x: 0.68, half: 0.035 },
    ];
    for (let y = 0; y < height; y++) {
      const t = y / height;
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (const b of beams) {
          const centre = (b.x + (b.x - 0.5) * t * 0.5) * w;
          const half = b.half * w * (1 + t * 1.3);
          v += Math.max(0, 1 - Math.abs(x - centre) / half) * 0.55;
        }
        const glow = Math.max(0, 1 - Math.hypot((x / w - 0.5) * 1.7, t * 1.1));
        v = (v * (1 - t) ** 1.4 + glow * 0.75) * 5;
        const step = Math.floor(v + BAYER[y & 3][x & 3]);
        if (step <= 0) continue;
        const o = (y * w + x) * 4;
        image.data[o] = 74;
        image.data[o + 1] = 190;
        image.data[o + 2] = 214;
        image.data[o + 3] = Math.min(70, step * 13);
      }
    }
    ctx.putImageData(image, 0, 0);
    this.rays = canvas;
  }

  /* ---------- Frame loop ---------- */

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    // The first frame timestamp can fall just before mount, so never step backwards.
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.reduced) {
      this.drawStill();
      return;
    }
    this.time += dt;
    this.update(dt);
    this.draw();
  };

  /** Reduced motion: one settled frame, redrawn only when something really changes. */
  private drawStill() {
    this.camDepth = this.targetDepth;
    this.velocity = 0;
    this.sparks = [];
    this.rings = [];
    this.flood = 0;
    this.leviathanX = Infinity;
    const target = this.slotCentre();
    if (target) {
      this.subX = target.x;
      this.subY = target.y;
    }
    const key = `${this.w}|${this.h}|${this.camDepth}|${Math.round(this.subX)}|${Math.round(this.subY)}|${this.mode}|${this.crew}`;
    if (key === this.lastStill) return;
    this.lastStill = key;
    this.draw();
  }

  private slotCentre(): { x: number; y: number } | null {
    if (!this.slot) return null;
    const r = this.slot.getBoundingClientRect();
    if (r.width === 0) return null;
    return { x: (r.left + r.width / 2) / this.scale, y: (r.top + r.height / 2) / this.scale };
  }

  private update(dt: number) {
    const before = this.camDepth;
    const gap = this.targetDepth - this.camDepth;
    this.camDepth += gap * (1 - Math.exp(-dt * 7));
    if (Math.abs(gap) < 0.05) this.camDepth = this.targetDepth;
    const moved = (this.camDepth - before) * PX_PER_METER;
    const speed = dt > 0 ? moved / dt : 0;
    this.velocity += (speed - this.velocity) * (1 - Math.exp(-dt * 6));
    this.modeAge += dt;

    const target = this.slotCentre();
    if (target) {
      if (!this.placed) {
        this.placed = true;
        this.subX = target.x;
        this.subY = target.y;
      }
      const k = 1 - Math.exp(-dt * 6);
      this.subX += (target.x - this.subX) * k;
      this.subY += (target.y - this.subY) * k;
    }

    const { w, h } = this;
    for (const b of this.bubbles) {
      b.y -= b.v * dt + moved;
      if (b.y < -6 || b.y > h + 60) {
        Object.assign(b, this.newBubble(Math.random() * w, h + 4 + Math.random() * 20));
      }
    }
    for (const f of this.fish) {
      f.x += f.v * dt;
      if (f.x > w + 14) f.x = -14;
      if (f.x < -14) f.x = w + 14;
      f.y = mod(f.y - moved * 0.8 + 10, h + 20) - 10;
    }

    this.ventClock -= dt;
    if (this.ventClock <= 0) {
      this.ventClock = 0.35;
      this.ventBubbles();
      const trail = this.newBubble(this.subX - 30, this.subY + 2 + Math.random() * 4);
      trail.r = Math.min(3, trail.r);
      if (this.bubbles.length < 140) this.bubbles.push(trail);
    }
    if (this.velocity > 25 && this.bubbles.length < 170 && Math.random() < dt * 40) {
      this.bubbles.push(this.newBubble(this.subX + (Math.random() - 0.5) * 40, this.subY - 8));
    }
    if (this.bubbles.length > 80) this.bubbles = this.bubbles.filter((b) => b.y > 0);

    for (const s of this.sparks) {
      s.life += dt;
      s.vx *= 1 - dt * 1.7;
      s.vy = s.vy * (1 - dt * 1.7) - 6 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.sparks = this.sparks.filter((s) => s.life < s.span);
    for (const r of this.rings) r.r += r.speed * dt;
    this.rings = this.rings.filter((r) => r.r < r.max);
    this.flood = Math.max(0, this.flood - dt * 0.45);

    if (this.mode === "scanning") {
      this.ringClock -= dt;
      if (this.ringClock <= 0) {
        this.ringClock = 1.15;
        this.rings.push({ r: 14, max: Math.max(w, h) * 0.62, speed: 64, color: "#6ff0e0" });
      }
    }
    if (Number.isFinite(this.leviathanX)) {
      this.leviathanX -= dt * Math.max(38, w / 9);
      if (this.leviathanX < -190) this.leviathanX = Infinity;
    }
  }

  private ventBubbles() {
    this.eachChunk((chunk, x, y) => {
      for (const v of chunk.vents) {
        const sy = y + v.y;
        if (sy < 0 || sy > this.h || Math.random() > 0.3 || this.bubbles.length > 120) continue;
        this.bubbles.push(this.newBubble(x + v.x, sy));
      }
    });
  }

  private eachChunk(visit: (chunk: TerrainChunk, x: number, y: number) => void) {
    const cam = this.camDepth * PX_PER_METER;
    const origin = this.h - this.chunkH;
    const first = Math.floor((cam - origin) / this.chunkH);
    for (let k = Math.max(0, first); k <= first + 1; k++) {
      const y = Math.round(k * this.chunkH + origin - cam);
      if (y > this.h) continue;
      visit(this.left[k % CHUNK_VARIANTS], 0, y);
      visit(this.right[(k * 2 + 1) % CHUNK_VARIANTS], this.w - Math.ceil(this.sideW), y);
    }
  }

  /* ---------- Drawing ---------- */

  private draw() {
    const ctx = this.ctx;
    if (!ctx || !this.farRidge || !this.nearRidge) return;
    const { w, h } = this;
    const cam = this.camDepth * PX_PER_METER;
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;

    this.drawWater(ctx);
    this.tile(ctx, this.farRidge, cam * 0.3);
    if (Number.isFinite(this.leviathanX) && this.leviathanArt) {
      ctx.drawImage(
        this.leviathanArt,
        Math.round(this.leviathanX),
        Math.round(h * 0.3 + Math.sin(this.time * 0.7) * 5)
      );
    }
    this.drawShoal(ctx, cam);
    this.tile(ctx, this.nearRidge, cam * 0.55 + 40);
    this.drawWildlife(ctx, cam);

    this.eachChunk((chunk, x, y) => {
      ctx.drawImage(chunk.canvas, x, y);
      for (const s of chunk.strands) this.drawStrand(ctx, s, x, y);
    });
    this.drawFlood(ctx);
    this.drawMarkers(ctx, cam);
    this.drawSurface(ctx, cam);
    this.drawBubbles(ctx);
    this.drawRings(ctx);
    this.drawStreaks(ctx);
    this.drawSubmarine(ctx);
    this.drawSparks(ctx);

    // A soft vignette keeps the eye on the open water.
    const edge = ctx.createRadialGradient(w / 2, h * 0.45, h * 0.35, w / 2, h * 0.5, Math.max(w, h) * 0.72);
    edge.addColorStop(0, "rgba(1,3,12,0)");
    edge.addColorStop(1, "rgba(1,3,12,0.55)");
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  }

  private drawWater(ctx: CanvasRenderingContext2D) {
    const key = Math.round(this.camDepth / 6);
    if (key !== this.waterKey || !this.water) {
      this.waterKey = key;
      this.water = this.buildWater(this.camDepth);
    }
    const pattern = ctx.createPattern(this.water, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, this.w, this.h);
    }
    if (this.rays) {
      ctx.globalAlpha = Math.max(0.12, 1 - this.camDepth / 750) * (0.88 + Math.sin(this.time * 0.8) * 0.12);
      ctx.drawImage(this.rays, 0, 0);
      ctx.globalAlpha = 1;
    }
  }

  /** A four-pixel-wide dithered gradient that tiles sideways, so it is cheap to rebuild. */
  private buildWater(depth: number): HTMLCanvasElement {
    let i = 0;
    while (i < WATER.length - 2 && depth > WATER[i + 1].depth) i++;
    const a = WATER[i];
    const b = WATER[i + 1];
    const t = Math.min(1, Math.max(0, (depth - a.depth) / (b.depth - a.depth)));
    const mix = (p: RGB, q: RGB, k: number) => p.map((v, n) => v + (q[n] - v) * k) as unknown as RGB;
    const top = mix(a.top, b.top, t);
    const mid = mix(a.mid, b.mid, t);
    const low = mix(a.low, b.low, t);
    const canvas = makeCanvas(4, this.h);
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(4, this.h);
    const bands = 22;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < 4; x++) {
        const band = Math.min(1, Math.floor((y / this.h) * bands + BAYER[y & 3][x]) / bands);
        const c = band < 0.45 ? mix(top, mid, band / 0.45) : mix(mid, low, (band - 0.45) / 0.55);
        const o = (y * 4 + x) * 4;
        image.data[o] = c[0];
        image.data[o + 1] = c[1];
        image.data[o + 2] = c[2];
        image.data[o + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  private tile(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, scroll: number) {
    const span = Math.round(this.chunkH * 1.35);
    const base = this.h - this.chunkH;
    for (let y = base - Math.round(mod(scroll, span)); y < this.h; y += span) {
      ctx.drawImage(layer, 0, y);
    }
  }

  private drawShoal(ctx: CanvasRenderingContext2D, cam: number) {
    const { w, h, time } = this;
    for (const s of this.shoal) {
      const dir = s.stream % 2 ? 1 : -1;
      const t = mod(s.t + dir * time * (0.008 + s.stream * 0.002), 1);
      const x = t * (w + 40) - 20;
      const base = h * (0.14 + s.stream * 0.15);
      const y = mod(
        base + Math.sin(t * 6.28 * 1.4 + s.stream * 1.7) * h * 0.06 + s.off - cam * 0.45,
        h
      );
      const shine = 0.5 + 0.5 * Math.sin(time * 2.2 + s.phase);
      ctx.globalAlpha = 0.2 + shine * 0.6;
      ctx.fillStyle = shine > 0.8 ? "#b9fff2" : s.stream % 2 ? "#4fb4c8" : "#3c8fc0";
      ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
    }
    ctx.globalAlpha = 1;
  }

  private drawWildlife(ctx: CanvasRenderingContext2D, cam: number) {
    const { w, h, time } = this;
    for (const f of this.fish) {
      const art = this.fishArt[f.kind][Math.floor(time * 5 + f.phase) & 1];
      const y = Math.round(f.y + Math.sin(time * 1.3 + f.phase) * 2);
      this.sprite(ctx, art, Math.round(f.x), y, f.v < 0);
    }
    const jelly = Math.min(1, Math.max(0, (this.camDepth - 250) / 250));
    if (jelly > 0) {
      ctx.globalAlpha = jelly * 0.85;
      for (let i = 0; i < 4; i++) {
        const pulse = time * 1.4 + i * 2;
        const x = w * [0.22, 0.73, 0.35, 0.62][i] + Math.sin(time * 0.3 + i) * 6;
        const y = mod(h * [0.3, 0.55, 0.8, 0.12][i] - time * 2.4 - cam * 0.7, h + 30) - 15;
        ctx.drawImage(this.jellyArt[Math.sin(pulse) > 0 ? 0 : 1], Math.round(x), Math.round(y));
      }
      ctx.globalAlpha = 1;
    }
    if (this.camDepth > 850 && this.anglerArt) {
      ctx.globalAlpha = Math.min(1, (this.camDepth - 850) / 200);
      const x = mod(time * 7, w + 60) - 30;
      const y = h * 0.66 + Math.sin(time * 0.6) * 7;
      ctx.drawImage(this.anglerArt, Math.round(x), Math.round(y));
      ctx.globalAlpha = 1;
    }
  }

  private sprite(ctx: CanvasRenderingContext2D, art: HTMLCanvasElement, x: number, y: number, flip: boolean) {
    if (!flip) {
      ctx.drawImage(art, x, y);
      return;
    }
    ctx.save();
    ctx.translate(x + art.width, y);
    ctx.scale(-1, 1);
    ctx.drawImage(art, 0, 0);
    ctx.restore();
  }

  private drawStrand(ctx: CanvasRenderingContext2D, s: StrandAnchor, ox: number, oy: number) {
    const base = oy + s.y;
    if (base < 0 || base - s.height > this.h) return;
    const tendril = s.kind === "tendril";
    const steps = Math.round(s.height);
    // Descending drags the fronds upward and straight.
    const drag = Math.min(1, Math.abs(this.velocity) / 160);
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const sway =
        (Math.sin(i * 0.11 + s.phase - this.time * 1.1) * (tendril ? 7 : 4) * t +
          Math.sin(i * 0.05 + s.phase) * (tendril ? 6 : 3)) *
        (1 - drag * 0.6);
      const x = Math.round(ox + s.x + sway);
      const y = Math.round(base - i);
      if (tendril) {
        ctx.fillStyle = t > 0.92 ? "#e6fff9" : t > 0.5 ? "#8fc3cf" : "#4d7f94";
        ctx.fillRect(x, y, t < 0.5 ? 2 : 1, 1);
        if (i % 2) {
          ctx.fillStyle = "rgba(90,190,220,0.13)";
          ctx.fillRect(x - 3, y, 7, 2);
        }
      } else {
        ctx.fillStyle = t > 0.85 ? "#8df5cd" : t > 0.4 ? "#36a583" : "#1b6457";
        ctx.fillRect(x, y, 1, 1);
        if (i % 6 === 3) ctx.fillRect(x + 1, y - 1, 2, 1);
        if (i % 6 === 0) ctx.fillRect(x - 2, y - 1, 2, 1);
      }
    }
  }

  private drawFlood(ctx: CanvasRenderingContext2D) {
    if (this.flood <= 0) return;
    const radius = Math.max(this.w, this.h) * 0.7;
    const g = ctx.createRadialGradient(this.subX, this.subY, 4, this.subX, this.subY, radius);
    g.addColorStop(0, this.floodColor);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = this.flood * 0.36;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.restore();
  }

  /** Depth figures painted on the chasm wall, so a descent has something to pass. */
  private drawMarkers(ctx: CanvasRenderingContext2D, cam: number) {
    const anchor = this.h * 0.45;
    const from = Math.max(100, Math.ceil((cam - anchor) / PX_PER_METER / 100) * 100);
    ctx.fillStyle = "rgba(150,226,232,0.5)";
    for (let d = from; ; d += 100) {
      const y = Math.round(anchor + d * PX_PER_METER - cam);
      if (y > this.h) break;
      ctx.fillRect(0, y, 8, 1);
      drawNumber(ctx, d, 11, y - 2);
      ctx.fillRect(0, y + 40, 4, 1);
    }
  }

  private drawSurface(ctx: CanvasRenderingContext2D, cam: number) {
    const line = Math.round(72 / this.scale) - cam;
    if (line < -8) return;
    const { w, time } = this;
    for (let x = 0; x < w; x++) {
      const y = Math.round(
        line + Math.sin(x * 0.09 + time * 1.2) * 1.4 + Math.sin(x * 0.037 - time * 0.8) * 1.8
      );
      ctx.fillStyle = "#040a1c";
      ctx.fillRect(x, 0, 1, y);
      ctx.fillStyle = Math.sin(x * 0.21 - time * 1.6) > 0.3 ? "#c4fff3" : "#4fc3cf";
      ctx.fillRect(x, y, 1, 1);
      ctx.fillStyle = "rgba(90,210,220,0.35)";
      ctx.fillRect(x, y + 1, 1, 1 + ((x + (time * 4)) % 7 < 3 ? 1 : 0));
    }
    for (let i = 0; i < w / 9; i++) {
      const x = (i * 47 + 13) % w;
      const y = ((i * 29) % 17) - cam;
      if (y >= line - 4) continue;
      ctx.fillStyle = Math.sin(time * 1.5 + i * 2.3) > 0 ? "#8fb8d8" : "#3d5a80";
      ctx.fillRect(x, y, 1, 1);
    }
    if (this.crew > 1 && this.crewArt) {
      const count = Math.min(this.crew - 1, Math.round(w / 34));
      for (let i = 0; i < count; i++) {
        const x = ((i + 0.5) / count) * w - 11 + Math.sin(time * 0.4 + i * 2) * 4;
        const y = line + 10 + (i % 3) * 9 + Math.sin(time * 1.1 + i) * 1.5;
        this.sprite(ctx, this.scaledCrew(), Math.round(x), Math.round(y), i % 2 === 0);
      }
    }
  }

  private crewSmall: HTMLCanvasElement | null = null;

  private scaledCrew(): HTMLCanvasElement {
    if (!this.crewSmall && this.crewArt) {
      const small = makeCanvas(24, 15);
      const ctx = small.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.crewArt, 0, 0, 24, 15);
      ctx.fillStyle = "#ffe09a";
      ctx.fillRect(18, 8, 2, 1);
      this.crewSmall = small;
    }
    return this.crewSmall!;
  }

  private drawBubbles(ctx: CanvasRenderingContext2D) {
    for (const b of this.bubbles) {
      const x = Math.round(b.x + Math.sin(this.time * 1.8 + b.phase) * 2);
      const y = Math.round(b.y);
      const r = b.r;
      ctx.fillStyle = "rgba(142,216,232,0.75)";
      if (r <= 2) {
        ctx.fillRect(x, y, r, r);
        continue;
      }
      // A pixel ring: four sides with the corners left open.
      ctx.fillRect(x + 1, y, r - 1, 1);
      ctx.fillRect(x + 1, y + r, r - 1, 1);
      ctx.fillRect(x, y + 1, 1, r - 1);
      ctx.fillRect(x + r, y + 1, 1, r - 1);
      ctx.fillStyle = "#e6fffb";
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  }

  private drawRings(ctx: CanvasRenderingContext2D) {
    for (const ring of this.rings) {
      if (ring.r <= 2) continue;
      const fade = 1 - ring.r / ring.max;
      ctx.fillStyle = ring.color;
      const count = Math.round(ring.r * 5);
      ctx.globalAlpha = fade * 0.75;
      for (let i = 0; i < count; i++) {
        // Broken into dashes so it reads as sonar rather than an outline.
        if (i % 12 > 8) continue;
        const a = (i / count) * Math.PI * 2;
        ctx.fillRect(
          Math.round(this.subX + Math.cos(a) * ring.r),
          Math.round(this.subY + Math.sin(a) * ring.r),
          1,
          1
        );
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawStreaks(ctx: CanvasRenderingContext2D) {
    const rush = Math.min(1, Math.abs(this.velocity) / 200);
    if (rush < 0.1) return;
    ctx.fillStyle = "#9fe6ee";
    ctx.globalAlpha = rush * 0.4;
    const cam = this.camDepth * PX_PER_METER;
    for (let i = 0; i < 26; i++) {
      const x = (i * 61 + 17) % this.w;
      const y = mod(i * 97 - cam * (1.3 + (i % 4) * 0.3), this.h + 40) - 20;
      ctx.fillRect(x, Math.round(y), 1, Math.round(5 + rush * 16));
    }
    ctx.globalAlpha = 1;
  }

  private drawSubmarine(ctx: CanvasRenderingContext2D) {
    if (!this.slot || this.subArt.length === 0) return;
    const { time, mode } = this;
    const rejected = mode === "invalid" || mode === "none";
    const still = this.reduced ? 0 : 1;
    const shake =
      mode === "invalid" && this.modeAge < 0.6 ? Math.round(Math.sin(this.modeAge * 60) * 3) * still : 0;
    const bob = Math.sin(time * 1.7) * (mode === "surface" ? 3 : 2) * still;
    const dive = Math.min(1, Math.max(0, this.velocity) / 180);
    const tilt = dive * 0.5 + Math.sin(time * 1.1) * 0.035 * still;
    const x = Math.round(this.subX + shake);
    const y = Math.round(this.subY + bob + dive * 12);
    const prop = Math.floor(time * (10 + dive * 14)) % 4;
    const beacon = Math.floor(time * (rejected || mode === "diving" ? 5 : 1.4)) % 2;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    if (this.beamArt && mode !== "none") {
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(this.beamArt, 21, 10 - this.beamArt.height / 2);
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.drawImage(this.subArt[beacon * 4 + prop], -SUB_W / 2, -SUB_H / 2 - 2);
    ctx.restore();
  }

  private drawSparks(ctx: CanvasRenderingContext2D) {
    for (const s of this.sparks) {
      const t = s.life / s.span;
      if (t > 0.6 && Math.floor(s.life * 20) % 2) continue;
      ctx.fillStyle = s.color;
      const size = t < 0.3 ? 2 : 1;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), size, size);
    }
  }
}
