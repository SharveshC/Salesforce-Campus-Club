/** Original pixel sprites for the KRILLION world, stored as character maps. */

import { BAYER, makeCanvas } from "./terrain";

function fromMap(rows: string[], palette: Record<string, string>): HTMLCanvasElement {
  const canvas = makeCanvas(Math.max(...rows.map((r) => r.length)), rows.length);
  const ctx = canvas.getContext("2d")!;
  rows.forEach((row, y) => {
    [...row].forEach((key, x) => {
      const color = palette[key];
      if (!color) return;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    });
  });
  return canvas;
}

const FISH_FRAMES = [
  ["....bb...", "c..bbbbb.", "cbbblblbw", ".bbbbbbbb", "c..bbbb..", "....c...."],
  ["....bb...", "...bbbbb.", "cbbblblbw", "cbbbbbbbb", "...bbbb..", "....c...."],
];

const FISH_PALETTES: Record<string, string>[] = [
  { b: "#2a7f95", c: "#46c7d4", l: "#8ff3e4", w: "#e9fffb" },
  { b: "#55409a", c: "#a276e8", l: "#d9b8ff", w: "#f4ecff" },
  { b: "#1f7f68", c: "#48d3a0", l: "#b2ffd9", w: "#effff8" },
  { b: "#a8553f", c: "#f0956a", l: "#ffd2a6", w: "#fff6ea" },
];

export function buildFish(): HTMLCanvasElement[][] {
  return FISH_PALETTES.map((p) => FISH_FRAMES.map((f) => fromMap(f, p)));
}

export function buildJelly(): HTMLCanvasElement[] {
  const palette = { a: "#5a3b9c", b: "#8d62d8", c: "#c9a5ff", d: "#f1e2ff", t: "#7d59c4" };
  return [
    fromMap(
      ["....bbbb....", "..bbccccbb..", ".bbcddccbbb.", ".bccdccccbb.", "bbccccccccbb", "babbabbabbab", ".t..t..t..t.", ".t..t.t...t.", "..t.t.t..t..", "..t..t...t..", ".t...t....t.", ".....t......", "....t......."],
      palette
    ),
    fromMap(
      ["............", "...bbbbbb...", "..bbccccbb..", ".bbcddcccbb.", ".bccdccccbb.", ".abbabbabba.", "..t.t..t.t..", "..t..t.t.t..", ".t...t..t.t.", ".t..t...t.t.", "..t.t....t..", "....t....t..", ".....t......"],
      palette
    ),
  ];
}

export function buildAngler(): HTMLCanvasElement {
  return fromMap(
    ["..........ggg...", ".........g...L..", "....bbbbbg...LL.", "b..bbbbbbbb.....", "bbbbbbbbbbwbb...", "bbbbbbbbbbbbbt..", "bbbbbbbbbbbt....", "b..bbbbbbbbbtb..", "....bbbbbbbbb...", "......bb.bb....."],
    { b: "#141a35", g: "#2c3763", L: "#9dfff0", w: "#ffd65a", t: "#c9d6ff" }
  );
}

/** A huge, dim visitor that only drifts past after the rarest reveals. */
export function buildLeviathan(): HTMLCanvasElement {
  const w = 170;
  const h = 46;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  for (let x = 0; x < w; x++) {
    const t = x / w;
    const half = Math.max(1, Math.sin(Math.min(1, t * 1.02) ** 1.5 * Math.PI) ** 0.7 * 14);
    const centre = 23 + Math.sin(t * 3.4 + 0.4) * 4;
    ctx.fillStyle = "#101d47";
    ctx.fillRect(x, Math.round(centre - half), 1, Math.round(half * 2));
    ctx.fillStyle = "#1d2f66";
    ctx.fillRect(x, Math.round(centre - half), 1, 1);
    if (x % 7 === 3 && t > 0.1 && t < 0.92) {
      ctx.fillStyle = "#6ff0e0";
      ctx.fillRect(x, Math.round(centre + half * 0.25), 1, 1);
    }
    if (x % 5 === 1 && t > 0.3 && t < 0.88) {
      ctx.fillStyle = "#4a6ad0";
      ctx.fillRect(x, Math.round(centre + half * 0.6), 1, 1);
    }
  }
  ctx.fillStyle = "#101d47";
  for (let i = 0; i < 18; i++) {
    ctx.fillRect(i * 0.6, 23 - 17 + i, 4, 2);
    ctx.fillRect(i * 0.6, 27 + 14 - i, 4, 2);
    ctx.fillRect(96 - i * 0.7, 34 + i * 0.6, 9, 1);
  }
  ctx.fillStyle = "#ffd65a";
  ctx.fillRect(150, 19, 2, 2);
  return canvas;
}

export const SUB_W = 64;
export const SUB_H = 40;

/** The expedition submarine: an amber hull so it is always the brightest thing on screen. */
export function buildSubmarine(propFrame: number, beaconOn: boolean): HTMLCanvasElement {
  const canvas = makeCanvas(SUB_W, SUB_H);
  const ctx = canvas.getContext("2d")!;
  const px = (x: number, y: number, c: string, w = 1, h = 1) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };

  const outline = "#1a1020";
  const hull = ["#4a2420", "#7d3b25", "#b45f2b", "#e08c3a", "#f7b955", "#ffe09a"];
  const steel = ["#17263a", "#2a4259", "#48677c", "#7fa3b0"];

  // Tail boom, fins and propeller.
  px(6, 20, outline, 10, 7);
  px(7, 21, steel[1], 9, 5);
  px(7, 21, steel[2], 9, 1);
  for (let i = 0; i < 9; i++) {
    px(7 + i, 12 + i, outline, 6, 1);
    px(8 + i, 12 + i, i < 2 ? hull[4] : hull[2], 4, 1);
    px(7 + i, 34 - i, outline, 6, 1);
    px(8 + i, 34 - i, hull[1], 4, 1);
  }
  px(4, 21, "#f7b955", 2, 5);
  const blade = [9, 6, 2, 6][propFrame % 4];
  px(2, 23 - blade, outline, 3, blade * 2 + 1);
  px(3, 24 - blade, "#cfe3e6", 1, blade * 2 - 1);

  // Conning tower.
  px(25, 5, outline, 18, 8);
  px(26, 6, hull[2], 16, 7);
  px(26, 6, hull[4], 16, 1);
  px(26, 7, hull[3], 12, 2);
  px(29, 9, outline, 4, 3);
  px(30, 9, "#6ff0e0", 2, 2);
  px(35, 9, outline, 4, 3);
  px(36, 9, "#6ff0e0", 2, 2);
  // Periscope and beacon.
  px(37, 0, outline, 5, 5);
  px(38, 1, steel[2], 1, 5);
  px(38, 1, steel[3], 3, 1);
  px(41, 1, "#6ff0e0", 1, 1);
  px(29, 2, steel[1], 1, 4);
  px(28, 0, beaconOn ? "#ff8f7a" : "#6b2f35", 3, 2);

  // Hull: an ellipse shaded in stepped tones, dithered between steps.
  const cx = 33;
  const cy = 23;
  const rx = 22;
  const ry = 11.5;
  for (let y = 0; y < SUB_H; y++) {
    for (let x = 0; x < SUB_W; x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const rim = ((x + 0.5 - cx) / (rx - 1.1)) ** 2 + ((y + 0.5 - cy) / (ry - 1.1)) ** 2 > 1;
      if (rim) {
        px(x, y, outline);
        continue;
      }
      const nz = Math.sqrt(1 - d);
      const light = nz * 0.42 - ny * 0.6 + nx * 0.1 + 0.18;
      const level = light * 5.6 + (BAYER[y & 3][x & 3] - 0.5) * 0.7;
      px(x, y, hull[Math.max(0, Math.min(5, Math.floor(level)))]);
    }
  }

  // Riveted belt.
  px(13, 27, outline, 36, 1);
  px(13, 28, steel[1], 35, 2);
  px(13, 28, steel[2], 35, 1);
  for (let x = 16; x < 46; x += 5) px(x, 29, steel[3]);

  // Portholes.
  for (const x of [20, 30]) {
    px(x + 1, 18, outline, 5, 7);
    px(x, 19, outline, 7, 5);
    px(x + 1, 19, "#1b7f91", 5, 5);
    px(x + 1, 19, "#6ff0e0", 3, 2);
    px(x + 1, 19, "#e6fffa", 1, 1);
  }

  // Glass nose.
  for (let y = -8; y <= 8; y++) {
    const half = Math.round(Math.sqrt(1 - (y / 8.6) ** 2) * 10);
    const row = cy + y;
    px(44, row, outline, half + 1, 1);
    if (Math.abs(y) < 8) {
      px(45, row, y < -2 ? "#8ff5e8" : y < 3 ? "#46cdd0" : "#1f8799", Math.max(1, half - 1), 1);
    }
  }
  px(43, 14, outline, 3, 19);
  px(44, 15, hull[4], 1, 17);
  px(47, 18, "#f2fffd", 3, 1);
  px(47, 19, "#f2fffd", 1, 2);
  // Pilot silhouette.
  px(48, 23, "#133a4a", 3, 3);
  px(47, 26, "#133a4a", 5, 3);

  // Keel light and skid.
  px(24, 35, outline, 17, 3);
  px(25, 35, steel[1], 15, 2);
  px(25, 35, steel[2], 15, 1);
  px(51, 30, outline, 5, 4);
  px(52, 31, "#fff3b8", 3, 2);
  return canvas;
}

export function tint(source: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const canvas = makeCanvas(source.width, source.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Dithered headlight cone, drawn pointing right from its left edge. */
export function buildBeam(length: number, spread: number): HTMLCanvasElement {
  const canvas = makeCanvas(length, spread * 2);
  const ctx = canvas.getContext("2d")!;
  for (let x = 0; x < length; x++) {
    const t = x / length;
    const half = 2 + (spread - 2) * t;
    for (let y = 0; y < spread * 2; y++) {
      const off = Math.abs(y + 0.5 - spread) / half;
      if (off > 1) continue;
      const strength = (1 - t) ** 1.3 * (1 - off * 0.55);
      const step = Math.floor(strength * 4 + BAYER[y & 3][x & 3]);
      if (step <= 0) continue;
      ctx.fillStyle = `rgba(255,240,186,${Math.min(0.36, step * 0.075)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

const GLYPHS: Record<string, number[]> = {
  "0": [7, 5, 5, 5, 7],
  "1": [2, 6, 2, 2, 7],
  "2": [7, 1, 7, 4, 7],
  "3": [7, 1, 7, 1, 7],
  "4": [5, 5, 7, 1, 1],
  "5": [7, 4, 7, 1, 7],
  "6": [7, 4, 7, 5, 7],
  "7": [7, 1, 1, 2, 2],
  "8": [7, 5, 7, 5, 7],
  "9": [7, 5, 7, 1, 7],
};

export function drawNumber(ctx: CanvasRenderingContext2D, value: number, x: number, y: number) {
  let cursor = x;
  for (const ch of String(value)) {
    const glyph = GLYPHS[ch];
    if (!glyph) continue;
    glyph.forEach((bits, row) => {
      for (let i = 0; i < 3; i++) {
        if (bits & (4 >> i)) ctx.fillRect(cursor + i, y + row, 1, 1);
      }
    });
    cursor += 4;
  }
}
