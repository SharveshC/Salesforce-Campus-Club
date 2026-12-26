/**
 * Procedural pixel-art terrain for the KRILLION ocean.
 *
 * Everything here is original art generated at runtime, so there are no image
 * assets to license or download. Each "chunk" is one screen-height slice of a
 * chasm wall; chunks tile vertically so the submarine can keep descending.
 * All units are art pixels (one art pixel = several CSS pixels).
 */

export type RGB = readonly [number, number, number];

export interface StrandAnchor {
  x: number;
  y: number;
  kind: "tendril" | "kelp";
  height: number;
  phase: number;
}

export interface VentAnchor {
  x: number;
  y: number;
}

export interface TerrainChunk {
  canvas: HTMLCanvasElement;
  strands: StrandAnchor[];
  vents: VentAnchor[];
}

export const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => (v + 0.5) / 16));

const ROCK: RGB[] = [
  [3, 6, 15],
  [6, 12, 25],
  [11, 21, 37],
  [18, 34, 50],
  [28, 50, 66],
  [43, 71, 84],
  [68, 101, 110],
];

export function makeRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(v: number, seed: number): number {
  const i = Math.floor(v);
  const f = v - i;
  const u = f * f * (3 - 2 * f);
  return hash2(i, 7, seed) * (1 - u) + hash2(i + 1, 7, seed) * u;
}

/** Leaning crystalline facets: a Voronoi pattern stretched along a steep diagonal. */
function facet(x: number, y: number, seed: number): { tone: number; edge: number } {
  const u = (x + y * 0.42) / 7;
  const v = (y - x * 0.25) / 19;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  let d1 = 9;
  let d2 = 9;
  let tone = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = iu + i + hash2(iu + i, iv + j, seed);
      const cy = iv + j + hash2(iu + i, iv + j, seed + 11);
      const d = (cx - u) ** 2 + (cy - v) ** 2;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        // Slope inside the facet gives each slab a lit and a shaded side.
        tone = hash2(iu + i, iv + j, seed + 23) * 0.6 + (u - cx) * 0.3 + 0.2;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return { tone, edge: Math.sqrt(d2) - Math.sqrt(d1) };
}

interface Spire {
  x: number;
  tip: number;
  base: number;
  half: number;
  lean: number;
}

/** Builds one left-hand wall slice. The right-hand side is the same slice mirrored. */
export function buildChunk(
  width: number,
  height: number,
  seed: number,
  mirrored: boolean
): TerrainChunk {
  const rand = makeRandom(seed * 7919 + 17);
  const w = Math.ceil(width);
  const h = Math.ceil(height);
  const floorY = h * 0.8;

  const spires: Spire[] = [
    {
      x: w * (0.6 + rand() * 0.12),
      tip: h * (0.44 + rand() * 0.1),
      base: floorY + 22,
      half: w * 0.17,
      lean: w * (0.1 + rand() * 0.06),
    },
    {
      x: w * (0.2 + rand() * 0.08),
      tip: h * (0.3 + rand() * 0.1),
      base: floorY + 10,
      half: w * 0.15,
      lean: w * 0.05,
    },
    {
      x: w * (0.86 + rand() * 0.05),
      tip: h * 0.7,
      base: floorY + 30,
      half: w * 0.08,
      lean: w * 0.03,
    },
  ];

  // The wall profile only uses whole periods, so slices join without a seam.
  const wallWidth = (y: number) => {
    const a = (y / h) * Math.PI * 2;
    return (
      w * (0.17 + 0.05 * Math.sin(a + 1.1) + 0.035 * Math.sin(a * 3 + 0.4)) +
      Math.sin(a * 9) * 1.6 +
      Math.sin(a * 17 + 2) * 1.2
    );
  };
  const ledgeTop = (x: number) =>
    floorY + (x / w) * h * 0.13 - Math.max(0, 1 - x / (w * 0.4)) * h * 0.1 +
    (smoothNoise(x / 6, seed) - 0.5) * 9;
  const ledgeBottom = (x: number) =>
    ledgeTop(x) + (1 - x / w) ** 0.7 * h * 0.3 * (0.75 + smoothNoise(x / 9, seed + 3) * 0.5);

  const solid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const wall = wallWidth(y);
    for (let x = 0; x < w; x++) {
      let filled = x < wall;
      // Ledges may overhang the bottom edge, so test the slice above as well.
      for (let k = 0; k <= 1 && !filled; k++) {
        const yy = y + k * h;
        filled = yy > ledgeTop(x) && yy < ledgeBottom(x);
      }
      for (const s of spires) {
        if (filled) break;
        if (y < s.tip || y > s.base) continue;
        const t = (y - s.tip) / (s.base - s.tip);
        const centre = s.x + s.lean * (1 - t);
        const rough = (smoothNoise(y / 5, seed + Math.round(s.x)) - 0.5) * 5 * Math.min(1, t * 3);
        filled = Math.abs(x - centre) < 1.2 + s.half * t ** 0.85 + rough;
      }
      if (filled) solid[y * w + x] = 1;
    }
  }

  const at = (x: number, y: number) =>
    x < 0 ? 1 : x >= w ? 0 : solid[((y + h) % h) * w + x];

  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(w, h);
  const surface: { x: number; y: number }[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      const f = facet(x, y, seed);
      // Rock nearest the open water catches light; it sinks to black behind.
      const reach = Math.min(1, x / (w * 0.62));
      let light = f.tone * 0.62 * (0.22 + reach * 0.9);
      if (f.edge < 0.1) light -= 0.22;
      else if (f.edge < 0.2) light += 0.05;
      if (!at(x, y - 1)) light += 0.34 * (0.35 + reach);
      else if (!at(x, y - 2)) light += 0.18 * (0.35 + reach);
      if (!at(x + 1, y)) light += 0.2;
      else if (!at(x + 2, y)) light += 0.1;
      if (!at(x, y + 1) || !at(x, y + 3)) light -= 0.25;
      const level = light * (ROCK.length - 0.6) + (BAYER[y & 3][x & 3] - 0.5) * 0.8;
      const c = ROCK[Math.max(0, Math.min(ROCK.length - 1, Math.floor(level)))];
      const o = (y * w + x) * 4;
      image.data[o] = c[0];
      image.data[o + 1] = c[1];
      image.data[o + 2] = c[2];
      image.data[o + 3] = 255;
      if (!at(x, y - 1) && !at(x, y - 4) && !at(x, y - 9) && x > 3) surface.push({ x, y });
    }
  }

  if (mirrored) {
    // Mirror by hand so lettering-free art stays on the same pixel grid.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w >> 1; x++) {
        const a = (y * w + x) * 4;
        const b = (y * w + (w - 1 - x)) * 4;
        for (let n = 0; n < 4; n++) {
          const tmp = image.data[a + n];
          image.data[a + n] = image.data[b + n];
          image.data[b + n] = tmp;
        }
      }
    }
    for (const p of surface) p.x = w - 1 - p.x;
  }
  ctx.putImageData(image, 0, 0);

  const strands: StrandAnchor[] = [];
  const vents: VentAnchor[] = [];
  const ledge = surface.filter((p) => p.y > h * 0.45 && p.y < h - 4);
  const pick = () => ledge[Math.floor(rand() * ledge.length)];

  if (ledge.length > 0) {
    const plants = [fan, anemone, polyps, lanterns, anemone, fan, brain, polyps, lanterns, anemone, tufts, tufts, fan, polyps];
    const used: { x: number; y: number }[] = [];
    for (const plant of plants) {
      for (let tries = 0; tries < 12; tries++) {
        const p = pick();
        if (used.some((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) < 13)) continue;
        used.push(p);
        plant(ctx, p.x, p.y, rand);
        break;
      }
    }
    for (let i = 0; i < 5; i++) {
      const p = pick();
      strands.push({
        x: p.x,
        y: p.y + 2,
        kind: i < 2 ? "tendril" : "kelp",
        height: i < 2 ? h * (0.24 + rand() * 0.12) : h * (0.1 + rand() * 0.12),
        phase: rand() * 6.28,
      });
    }
    for (const s of spires.slice(0, 2)) {
      const x = Math.round(s.x + s.lean);
      vents.push({ x: mirrored ? w - 1 - x : x, y: Math.round(s.tip) - 2 });
    }
  }

  return { canvas, strands, vents };
}

/* ---------- Bioluminescent plants, drawn once into each chunk ---------- */

type Ctx = CanvasRenderingContext2D;

function dot(ctx: Ctx, x: number, y: number, color: string, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function halo(ctx: Ctx, x: number, y: number, r: number, rgb: string, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

function fan(ctx: Ctx, x: number, y: number, rand: () => number) {
  halo(ctx, x, y - 7, 15, "130,80,220", 0.28);
  const tones = ["#4b2d7f", "#7347b5", "#a274e6"];
  const branch = (bx: number, by: number, angle: number, length: number, level: number) => {
    let px = bx;
    let py = by;
    for (let i = 0; i < length; i++) {
      px += Math.cos(angle);
      py += Math.sin(angle);
      dot(ctx, px, py, tones[Math.min(2, level)], level === 0 ? 2 : 1);
    }
    if (level >= 2) {
      dot(ctx, px, py - 1, "#d3b0ff");
      return;
    }
    branch(px, py, angle - 0.35 - rand() * 0.4, length * 0.72, level + 1);
    branch(px, py, angle + 0.35 + rand() * 0.4, length * 0.72, level + 1);
    if (rand() > 0.4) branch(px, py, angle, length * 0.6, level + 1);
  };
  for (let i = -1; i <= 1; i++) branch(x + i, y + 1, -Math.PI / 2 + i * 0.6, 5 + rand() * 2, 0);
}

function anemone(ctx: Ctx, x: number, y: number, rand: () => number) {
  const blue = rand() > 0.5;
  halo(ctx, x, y - 4, 13, blue ? "60,130,255" : "70,230,235", 0.4);
  const dark = blue ? "#2a55a8" : "#1b7f91";
  const mid = blue ? "#4f8df0" : "#3cc9d4";
  const tip = blue ? "#b4d4ff" : "#d3fff6";
  for (let i = 0; i < 11; i++) {
    const a = -Math.PI * (0.04 + (i / 10) * 0.92);
    const r = 5 + rand() * 4;
    for (let d = 1; d < r; d++) {
      dot(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, d < r * 0.45 ? dark : mid);
    }
    dot(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r, tip);
  }
  dot(ctx, x - 2, y - 1, dark, 5, 3);
}

function polyps(ctx: Ctx, x: number, y: number, rand: () => number) {
  halo(ctx, x, y - 2, 14, "60,220,160", 0.3);
  for (let i = 0; i < 6; i++) {
    const px = x + (rand() - 0.5) * 16;
    const py = y - rand() * 7 + 4;
    const big = rand() > 0.5;
    if (big) {
      dot(ctx, px - 1, py - 2, "#2f9f86", 4, 5);
      dot(ctx, px - 2, py - 1, "#2f9f86", 6, 3);
      dot(ctx, px - 1, py - 1, "#6fe8bd", 3, 2);
      dot(ctx, px, py, "#15594f", 1, 1);
      dot(ctx, px - 1, py - 1, "#d2ffe9");
    } else {
      dot(ctx, px, py, "#2f9f86", 3, 3);
      dot(ctx, px, py, "#8df5cd", 2, 1);
    }
  }
}

function lanterns(ctx: Ctx, x: number, y: number, rand: () => number) {
  halo(ctx, x, y - 8, 15, "60,240,220", 0.42);
  for (let i = -2; i <= 2; i++) {
    const height = 5 + rand() * 8;
    const px = x + i * 3;
    for (let d = 0; d < height; d++) {
      dot(ctx, px + Math.sin(d * 0.5 + i) * 0.7, y - d, "#1f7d80");
    }
    dot(ctx, px - 1, y - height - 1, "#48e0cf", 3, 2);
    dot(ctx, px, y - height - 2, "#cffff2", 1, 1);
  }
}

function brain(ctx: Ctx, x: number, y: number) {
  halo(ctx, x, y - 3, 13, "190,90,220", 0.28);
  for (let j = 0; j < 7; j++) {
    const half = Math.round(Math.sqrt(1 - ((6 - j) / 7) ** 2) * 9);
    for (let i = -half; i <= half; i++) {
      const ridge = (i + (j % 3)) % 3 === 0;
      const lit = i < 2 && j < 3;
      dot(ctx, x + i, y - 5 + j, ridge ? "#472863" : lit ? "#b27ad8" : "#7c4da3");
    }
  }
}

function tufts(ctx: Ctx, x: number, y: number, rand: () => number) {
  for (let i = -3; i <= 3; i++) {
    const height = 3 + rand() * 6;
    for (let d = 0; d < height; d++) {
      dot(ctx, x + i * 2 + (i * d) / 9, y - d, d > height - 2 ? "#5fd1a0" : "#1f6a58");
    }
  }
}

/** Flat, distant silhouettes that scroll slower than the chasm walls. */
export function buildRidge(
  width: number,
  height: number,
  seed: number,
  body: string,
  rim: string
): HTMLCanvasElement {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  const rand = makeRandom(seed);
  const peaks = Array.from({ length: 7 }, (_, i) => {
    const slot = (i + 0.5) / 7 + (rand() - 0.5) * 0.08;
    const toEdge = Math.abs(slot - 0.5) * 2;
    return {
      x: slot * width,
      top: height * (0.5 - toEdge * (0.22 + rand() * 0.2)),
      half: width * (0.035 + rand() * 0.05),
    };
  });
  for (let x = 0; x < canvas.width; x++) {
    const toEdge = Math.abs(x / width - 0.5) * 2;
    let top = height * (0.66 - toEdge ** 2 * 0.2) + (smoothNoise(x / 5, seed) - 0.5) * 8;
    for (const p of peaks) {
      const d = Math.abs(x - p.x) / p.half;
      if (d < 1) {
        top = Math.min(
          top,
          p.top + d ** 1.3 * (height - p.top) * 0.6 + (smoothNoise(x / 3, seed + 5) - 0.5) * 6
        );
      }
    }
    const y = Math.round(top);
    ctx.fillStyle = body;
    // Dither the foot of the slice away so stacked layers never show a hard edge.
    const fadeFrom = height * 0.62;
    ctx.fillRect(x, y, 1, Math.max(0, fadeFrom - y));
    for (let yy = Math.max(y, Math.ceil(fadeFrom)); yy < height; yy++) {
      const left = 1 - (yy - fadeFrom) / (height - fadeFrom);
      if (left > BAYER[yy & 3][x & 3]) ctx.fillRect(x, yy, 1, 1);
    }
    ctx.fillStyle = rim;
    ctx.fillRect(x, y, 1, 1);
  }
  return canvas;
}
