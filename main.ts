// Caught Red-Handed: The Guilty Cat
// A dependency-free software rasteriser that paints one 1024x1024 PNG:
// an orange tabby frozen beside a tipped coffee mug, paw still dripping,
// eyes sliding as far from the evidence as anatomy allows.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];
const C = {
  wall: [247, 231, 199] as RGB,
  wallShade: [238, 214, 172] as RGB,
  tile: [226, 196, 152] as RGB,
  floor: [164, 106, 62] as RGB,
  floorDark: [132, 79, 42] as RGB,
  floorLight: [188, 128, 79] as RGB,
  rug: [122, 158, 150] as RGB,
  rugEdge: [90, 128, 120] as RGB,
  fur: [240, 150, 62] as RGB,
  furLight: [252, 190, 108] as RGB,
  furDark: [196, 104, 36] as RGB,
  cream: [255, 241, 214] as RGB,
  pink: [244, 140, 150] as RGB,
  ink: [58, 38, 28] as RGB,
  white: [255, 253, 247] as RGB,
  coffee: [92, 50, 26] as RGB,
  coffeeDark: [64, 33, 17] as RGB,
  coffeeLight: [140, 86, 45] as RGB,
  mug: [62, 118, 158] as RGB,
  mugDark: [40, 82, 116] as RGB,
  mugLight: [110, 166, 198] as RGB,
  red: [196, 62, 52] as RGB,
  sweat: [110, 190, 225] as RGB,
  paper: [255, 248, 226] as RGB,
};

function blend(x: number, y: number, col: RGB, a = 1): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = Math.round(px[i] * (1 - a) + col[0] * a);
  px[i + 1] = Math.round(px[i + 1] * (1 - a) + col[1] * a);
  px[i + 2] = Math.round(px[i + 2] * (1 - a) + col[2] * a);
}

function rect(x0: number, y0: number, x1: number, y1: number, col: RGB, a = 1): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, y1); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, x1); x++) blend(x, y, col, a);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, col: RGB, a = 1, rot = 0): void {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const R = Math.max(rx, ry) + 2;
  for (let y = Math.floor(cy - R); y <= cy + R; y++)
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x - cx, dy = y - cy;
      const u = (dx * cs + dy * sn) / rx;
      const v = (-dx * sn + dy * cs) / ry;
      if (u * u + v * v <= 1) blend(x, y, col, a);
    }
}

function ring(cx: number, cy: number, rx: number, ry: number, wdt: number, col: RGB, a = 1, rot = 0): void {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const R = Math.max(rx, ry) + wdt + 2;
  for (let y = Math.floor(cy - R); y <= cy + R; y++)
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x - cx, dy = y - cy;
      const u = (dx * cs + dy * sn) / rx;
      const v = (-dx * sn + dy * cs) / ry;
      const d = Math.sqrt(u * u + v * v);
      if (Math.abs(d - 1) * Math.min(rx, ry) <= wdt / 2) blend(x, y, col, a);
    }
}

function poly(pts: [number, number][], col: RGB, a = 1): void {
  const ys = pts.map((p) => p[1]);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, yy1] = pts[i];
      const [x2, yy2] = pts[(i + 1) % pts.length];
      if ((yy1 <= y && yy2 > y) || (yy2 <= y && yy1 > y))
        xs.push(x1 + ((y - yy1) / (yy2 - yy1)) * (x2 - x1));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let x = Math.ceil(xs[i]); x <= xs[i + 1]; x++) blend(x, y, col, a);
  }
}

function capsule(x1: number, y1: number, x2: number, y2: number, r: number, col: RGB, a = 1): void {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    ellipse(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, r, r, col, a);
  }
}

function curve(pts: [number, number][], r: number, col: RGB, a = 1): void {
  // Catmull-Rom through the points, stamped as a thick stroke.
  const p = [pts[0], ...pts, pts[pts.length - 1]];
  for (let s = 0; s + 3 < p.length; s++) {
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, t2 = t * t, t3 = t2 * t;
      const f = (k: number) =>
        0.5 * (2 * p[s + 1][k] + (-p[s][k] + p[s + 2][k]) * t +
          (2 * p[s][k] - 5 * p[s + 1][k] + 4 * p[s + 2][k] - p[s + 3][k]) * t2 +
          (-p[s][k] + 3 * p[s + 1][k] - 3 * p[s + 2][k] + p[s + 3][k]) * t3);
      ellipse(f(0), f(1), r, r, col, a);
    }
  }
}

function drop(cx: number, cy: number, s: number, col: RGB): void {
  poly([[cx, cy - s * 1.7], [cx - s * 0.72, cy + s * 0.25], [cx + s * 0.72, cy + s * 0.25]], col);
  ellipse(cx, cy + s * 0.35, s * 0.78, s * 0.72, col);
  ellipse(cx - s * 0.26, cy + s * 0.2, s * 0.2, s * 0.3, C.white, 0.75);
}

// Tiny 5x7 bitmap font, just the glyphs the captions need.
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "01010", "00100", "00100", "00100", "01010", "10001"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

function text(str: string, cx: number, cy: number, scale: number, col: RGB): void {
  const wdt = str.length * 6 * scale - scale;
  let x = cx - wdt / 2;
  for (const ch of str) {
    const g = FONT[ch] ?? FONT[" "];
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 5; c++)
        if (g[r][c] === "1") rect(x + c * scale, cy + r * scale, x + (c + 1) * scale, cy + (r + 1) * scale, col);
    x += 6 * scale;
  }
}

function pawPrint(cx: number, cy: number, s: number, rot: number, col: RGB, a: number): void {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const at = (u: number, v: number, ru: number, rv: number) =>
    ellipse(cx + u * cs - v * sn, cy + u * sn + v * cs, ru, rv, col, a, rot);
  at(0, s * 0.35, s * 0.62, s * 0.5);
  at(-s * 0.72, -s * 0.28, s * 0.26, s * 0.36);
  at(-s * 0.26, -s * 0.52, s * 0.27, s * 0.38);
  at(s * 0.26, -s * 0.52, s * 0.27, s * 0.38);
  at(s * 0.72, -s * 0.28, s * 0.26, s * 0.36);
}

// ---------- room ----------
rect(0, 0, W, 648, C.wall);
for (let x = 0; x <= W; x += 128) rect(x, 0, x + 3, 648, C.tile, 0.55);
for (let y = 0; y <= 648; y += 108) rect(0, y, W, y + 3, C.tile, 0.55);
rect(0, 630, W, 656, C.wallShade);
// window light, top right
rect(742, 56, 968, 330, [255, 244, 205]);
rect(742, 56, 968, 330, C.tile, 0.0);
capsule(742, 56, 968, 56, 7, C.floorDark);
capsule(742, 330, 968, 330, 7, C.floorDark);
capsule(742, 56, 742, 330, 7, C.floorDark);
capsule(968, 56, 968, 330, 7, C.floorDark);
capsule(855, 56, 855, 330, 5, C.floorDark);
capsule(742, 193, 968, 193, 5, C.floorDark);
ellipse(905, 118, 34, 34, [255, 214, 110]);
poly([[742, 330], [968, 330], [1024, 648], [560, 648]], [255, 240, 190], 0.28);
// floor
rect(0, 648, W, H, C.floor);
for (let i = 0; i < 7; i++) {
  const y = 648 + i * 56;
  rect(0, y, W, y + 4, C.floorDark, 0.7);
  rect(0, y + 5, W, y + 12, C.floorLight, 0.35);
}
for (const x of [90, 330, 590, 850]) capsule(x, 648, x - 90, H, 3, C.floorDark, 0.5);
// rug
ellipse(470, 862, 440, 128, C.rugEdge);
ellipse(470, 856, 422, 118, C.rug);
ring(470, 856, 360, 92, 7, C.rugEdge, 0.8);
ring(470, 856, 272, 64, 5, C.rugEdge, 0.6);

// ---------- evidence sign ----------
capsule(138, 150, 138, 300, 6, C.floorDark);
rect(18, 66, 258, 150, C.paper);
capsule(18, 66, 258, 66, 5, C.red);
capsule(18, 150, 258, 150, 5, C.red);
capsule(18, 66, 18, 150, 5, C.red);
capsule(258, 66, 258, 150, 5, C.red);
text("EXHIBIT A", 138, 92, 4, C.red);

// ---------- coffee spill (under cat and mug) ----------
ellipse(748, 858, 238, 74, C.coffeeDark);
ellipse(742, 850, 226, 66, C.coffee);
ellipse(668, 838, 130, 40, C.coffee, 0.95);
ellipse(838, 876, 110, 34, C.coffee, 0.9);
ellipse(700, 832, 92, 20, C.coffeeLight, 0.55);
ellipse(806, 862, 58, 13, C.coffeeLight, 0.45);
for (const [x, y, r] of [[520, 806, 13], [566, 856, 10], [612, 790, 8], [946, 812, 12], [978, 868, 9], [500, 884, 8]] as const)
  ellipse(x, y, r, r * 0.55, C.coffee, 0.9);
// (paw-print trail is stamped later, in front of the rug's near edge)

// ---------- cat shadow and tail ----------
ellipse(392, 884, 268, 52, C.floorDark, 0.4);
curve([[196, 806], [96, 820], [66, 726], [128, 660]], 34, C.furDark);
curve([[196, 806], [96, 820], [66, 726], [128, 660]], 26, C.fur);
for (const [x, y] of [[92, 792], [76, 742], [98, 694]] as const)
  capsule(x - 18, y + 14, x + 20, y - 12, 9, C.furDark, 0.85);

// ---------- body ----------
ellipse(392, 672, 238, 232, C.fur);
ellipse(392, 706, 150, 176, C.cream);
ellipse(196, 796, 104, 88, C.fur, 1, 0.5);
ellipse(588, 796, 104, 88, C.fur, 1, -0.5);
// body stripes
for (const [x, y, r] of [[212, 600, 0.7], [196, 668, 0.9], [572, 600, -0.7], [588, 668, -0.9]] as const)
  capsule(x - 34 * Math.cos(r), y - 34 * Math.sin(r), x + 34 * Math.cos(r), y + 34 * Math.sin(r), 11, C.furDark, 0.8);
// front legs: one planted, one pressed to the chest in protest
capsule(318, 742, 306, 856, 40, C.fur);
ellipse(302, 866, 58, 30, C.furLight);
for (const dx of [-30, 0, 30]) capsule(302 + dx, 848, 302 + dx, 878, 4, C.furDark, 0.8);
capsule(452, 700, 420, 612, 38, C.fur);
ellipse(416, 600, 52, 44, C.furLight, 1, 0.5);
for (const dx of [-24, 2, 28]) capsule(404 + dx, 572, 398 + dx, 600, 4, C.furDark, 0.8);

// ---------- raised guilty paw, still dripping ----------
capsule(548, 628, 664, 540, 42, C.fur);
capsule(560, 612, 656, 536, 16, C.furLight, 0.7);
ellipse(692, 522, 62, 56, C.furLight, 1, -0.5);
for (const [x, y] of [[650, 478], [688, 462], [724, 478], [740, 512]] as const)
  ellipse(x, y, 20, 24, C.furLight);
ellipse(692, 528, 30, 26, C.pink, 0.9);
for (const [x, y] of [[650, 482], [688, 466], [724, 482]] as const)
  ellipse(x, y, 10, 12, C.pink, 0.9);
ellipse(706, 556, 26, 18, C.coffee, 0.95, -0.4);
drop(716, 612, 15, C.coffee);
drop(742, 682, 12, C.coffee);
ellipse(756, 742, 20, 8, C.coffee, 0.9);

// ---------- head ----------
const HX = 392, HY = 384;
// ears flattened sideways in alarm
poly([[HX - 150, HY - 108], [HX - 300, HY - 158], [HX - 268, HY - 34], [HX - 132, HY - 30]], C.furDark);
poly([[HX - 158, HY - 96], [HX - 262, HY - 132], [HX - 238, HY - 48], [HX - 140, HY - 44]], C.pink, 0.85);
poly([[HX + 150, HY - 108], [HX + 300, HY - 158], [HX + 268, HY - 34], [HX + 132, HY - 30]], C.furDark);
poly([[HX + 158, HY - 96], [HX + 262, HY - 132], [HX + 238, HY - 48], [HX + 140, HY - 44]], C.pink, 0.85);
ellipse(HX, HY, 204, 178, C.fur);
ellipse(HX, HY + 84, 128, 92, C.cream);
// forehead stripes
for (const dx of [-64, 0, 64]) capsule(HX + dx, HY - 170, HX + dx * 0.85, HY - 140, 11, C.furDark, 0.85);
for (const s of [-1, 1]) {
  capsule(HX + s * 178, HY - 40, HX + s * 128, HY - 22, 10, C.furDark, 0.8);
  capsule(HX + s * 182, HY + 26, HX + s * 132, HY + 34, 10, C.furDark, 0.8);
}
// cheeks
ellipse(HX - 138, HY + 66, 44, 26, C.pink, 0.5);
ellipse(HX + 138, HY + 66, 44, 26, C.pink, 0.5);

// eyes: huge, pupils slid hard away from the mug (to the left)
for (const s of [-1, 1]) {
  const ex = HX + s * 82, ey = HY - 26;
  ellipse(ex, ey, 58, 66, C.white);
  ring(ex, ey, 58, 66, 7, C.ink);
  ellipse(ex - 30, ey - 14, 24, 32, C.ink);
  ellipse(ex - 38, ey - 28, 9, 12, C.white);
  ellipse(ex - 20, ey + 2, 5, 7, C.white, 0.9);
  // upper lid line, half lowered for maximum shifty
  curve([[ex - 56, ey - 34], [ex, ey - 62], [ex + 56, ey - 34]], 8, C.furDark);
}
// raised worried brows
curve([[HX - 148, HY - 118], [HX - 84, HY - 142], [HX - 24, HY - 124]], 10, C.furDark);
curve([[HX + 24, HY - 124], [HX + 84, HY - 142], [HX + 148, HY - 118]], 10, C.furDark);
// sweat drops of pure innocence
drop(HX - 212, HY - 92, 17, C.sweat);
drop(HX + 224, HY - 64, 14, C.sweat);
drop(HX - 196, HY + 6, 12, C.sweat);

// nose with a tell-tale coffee speck, tiny flat mouth
poly([[HX - 24, HY + 44], [HX + 24, HY + 44], [HX, HY + 72]], C.pink);
ellipse(HX + 15, HY + 52, 8, 6, C.coffee);
capsule(HX, HY + 72, HX, HY + 88, 5, C.ink);
curve([[HX - 40, HY + 100], [HX - 14, HY + 90], [HX, HY + 98], [HX + 16, HY + 108], [HX + 42, HY + 96]], 6, C.ink);
// whiskers, stiff with denial
for (const s of [-1, 1])
  for (const [dy, tilt] of [[30, -16], [54, 2], [78, 20]] as const)
    capsule(HX + s * 92, HY + dy, HX + s * 252, HY + dy + tilt, 4, C.white, 0.95);

// paw-print trail in the spilled coffee, leading straight to the suspect
pawPrint(664, 902, 27, -0.5, C.coffeeDark, 0.95);
pawPrint(584, 918, 25, -0.9, C.coffeeDark, 0.9);
pawPrint(508, 900, 23, -0.4, C.coffeeDark, 0.85);

// ---------- the tipped mug ----------
ellipse(826, 884, 150, 30, C.floorDark, 0.35);
// handle, flung up behind
ring(938, 742, 52, 66, 22, C.mugDark, 1, 0.5);
ring(938, 742, 52, 66, 12, C.mug, 1, 0.5);
// body lying on its side, mouth facing the cat
poly([[724, 716], [918, 668], [946, 822], [748, 868]], C.mug);
poly([[724, 716], [918, 668], [928, 716], [738, 762]], C.mugLight, 0.8);
poly([[748, 824], [940, 778], [946, 822], [748, 868]], C.mugDark, 0.85);
ellipse(736, 792, 34, 78, C.mugDark, 1, 0.12);
ellipse(732, 792, 24, 64, C.coffeeDark, 1, 0.12);
ellipse(726, 766, 10, 26, C.coffeeLight, 0.8, 0.12);
// coffee still pouring out
curve([[722, 800], [690, 830], [676, 856]], 13, C.coffee);
curve([[730, 826], [706, 850], [700, 866]], 9, C.coffeeLight, 0.8);
// lettering on the mug, rotated with it
text("NOT ME", 838, 742, 5, C.white);
// steam curls, innocent as anything
curve([[770, 646], [742, 596], [776, 548], [748, 500]], 7, C.white, 0.75);
curve([[852, 628], [826, 580], [858, 534], [832, 488]], 6, C.white, 0.6);
// splash crown where the last drops landed
for (const [x, y, r] of [[648, 768, 9], [676, 742, 7], [958, 700, 8], [986, 748, 6]] as const)
  drop(x, y, r, C.coffee);

// ---------- caption ----------
const capY = 934;
rect(138, capY, 886, capY + 64, C.paper);
capsule(138, capY, 886, capY, 5, C.ink);
capsule(138, capY + 64, 886, capY + 64, 5, C.ink);
capsule(138, capY, 138, capY + 64, 5, C.ink);
capsule(886, capY, 886, capY + 64, 5, C.ink);
text("I WAS NOWHERE NEAR IT.", 512, capY + 14, 5, C.ink);

// ---------- PNG encode ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  Buffer.from(px.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // truecolour
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = process.argv[2] ?? "/output/entry.png";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
