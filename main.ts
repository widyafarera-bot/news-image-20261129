/**
 * 29 NOVEMBER 2026 — WORLD IN BRIEF
 *
 * A broadsheet front page drawn entirely in TypeScript with no dependencies.
 * Pixels are written into an RGB buffer, scanlines are deflated with node:zlib,
 * and PNG chunks (including CRC32) are assembled by hand.
 *
 * Run: node --experimental-strip-types main.ts
 * Output: $MAKEFUN_OUTPUT_DIR/entry.png (or ./out/entry.png)
 */

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// PNG encoder
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rgb: Uint8Array, width: number, height: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour, no alpha
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = 0; // filter: None
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), o + 1);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Drawing surface
// ---------------------------------------------------------------------------

type Color = readonly [number, number, number];

const BG: Color = [245, 241, 231];
const PAPER_EDGE: Color = [234, 228, 214];
const INK: Color = [17, 17, 16];
const SOFT_INK: Color = [77, 74, 67];
const MID: Color = [137, 132, 121];
const RULE: Color = [190, 183, 169];
const PALE_RULE: Color = [215, 208, 194];
const RED: Color = [157, 31, 33];
const DEEP_RED: Color = [112, 22, 25];
const GREEN: Color = [46, 108, 62];
const BLACK: Color = [8, 11, 14];

const canvas = new Uint8Array(W * H * 3);
let clipX = 0;
let clipY = 0;
let clipW = W;
let clipH = H;

function setClip(x: number, y: number, w: number, h: number): void {
  clipX = Math.max(0, Math.floor(x));
  clipY = Math.max(0, Math.floor(y));
  clipW = Math.max(0, Math.min(W, Math.floor(x + w)) - clipX);
  clipH = Math.max(0, Math.min(H, Math.floor(y + h)) - clipY);
}

function resetClip(): void {
  clipX = 0;
  clipY = 0;
  clipW = W;
  clipH = H;
}

function put(x: number, y: number, c: Color): void {
  if (x < clipX || y < clipY || x >= clipX + clipW || y >= clipY + clipH) return;
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  canvas[i] = c[0];
  canvas[i + 1] = c[1];
  canvas[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: Color): void {
  const x0 = Math.max(clipX, Math.floor(x));
  const y0 = Math.max(clipY, Math.floor(y));
  const x1 = Math.min(clipX + clipW, Math.ceil(x + w));
  const y1 = Math.min(clipY + clipH, Math.ceil(y + h));
  if (x1 <= x0 || y1 <= y0) return;
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      canvas[i] = c[0];
      canvas[i + 1] = c[1];
      canvas[i + 2] = c[2];
      i += 3;
    }
  }
}

function hline(x: number, y: number, w: number, c: Color, t = 1): void {
  fillRect(x, y, w, t, c);
}

function vline(x: number, y: number, h: number, c: Color, t = 1): void {
  fillRect(x, y, t, h, c);
}

function line(x0: number, y0: number, x1: number, y1: number, c: Color, t = 1): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    fillRect(x, y, t, t, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: Color): void {
  const y0 = Math.max(clipY, Math.floor(cy - r));
  const y1 = Math.min(clipY + clipH, Math.ceil(cy + r));
  for (let y = y0; y < y1; y++) {
    const dy = y - cy;
    const span = Math.sqrt(Math.max(0, r * r - dy * dy));
    fillRect(cx - span, y, span * 2, 1, c);
  }
}

function strokeCircle(cx: number, cy: number, r: number, c: Color, t = 1): void {
  const steps = Math.max(120, Math.ceil(r * 8));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, t, t, c);
  }
}

function strokeEllipseTop(cx: number, cy: number, rx: number, ry: number, c: Color): void {
  const steps = Math.max(100, Math.ceil(rx * 4));
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI + (i / steps) * Math.PI;
    put(Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), c);
  }
}

function fillTriangle(x: number, y: number, size: number, up: boolean, c: Color): void {
  const s = Math.max(3, Math.floor(size));
  for (let row = 0; row < s; row++) {
    const yy = up ? y + row : y + s - 1 - row;
    const half = Math.floor(row / 2);
    const start = x + Math.floor((s - 1) / 2) - half;
    fillRect(start, yy, 1 + half * 2, 1, c);
  }
}

// A deterministic PRNG keeps the artwork identical on every build.
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Hand-built 5x7 bitmap font
// ---------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  a: [".....", ".....", ".###.", "....#", ".####", "#...#", ".####"],
  b: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "####."],
  c: [".....", ".....", ".###.", "#....", "#....", "#...#", ".###."],
  d: ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"],
  e: [".....", ".....", ".###.", "#...#", "#####", "#....", ".###."],
  f: ["..##.", ".#...", ".#...", "####.", ".#...", ".#...", ".#..."],
  g: [".....", ".####", "#...#", "#...#", ".####", "....#", ".###."],
  h: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#"],
  i: ["..#..", ".....", ".##..", "..#..", "..#..", "..#..", ".###."],
  j: ["...#.", ".....", "..##.", "...#.", "...#.", "#..#.", ".##.."],
  k: ["#....", "#....", "#..#.", "#.#..", "##...", "#.#..", "#..#."],
  l: [".##..", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  m: [".....", ".....", "##.#.", "#.#.#", "#.#.#", "#.#.#", "#...#"],
  n: [".....", ".....", "####.", "#...#", "#...#", "#...#", "#...#"],
  o: [".....", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  p: [".....", ".....", "####.", "#...#", "#...#", "####.", "#...."],
  q: [".....", ".....", ".####", "#...#", "#...#", ".####", "....#"],
  r: [".....", ".....", "#.##.", "##..#", "#....", "#....", "#...."],
  s: [".....", ".....", ".####", "#....", ".###.", "....#", "####."],
  t: [".#...", ".#...", "####.", ".#...", ".#...", ".#..#", "..##."],
  u: [".....", ".....", "#...#", "#...#", "#...#", "#..##", ".##.#"],
  v: [".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."],
  x: [".....", ".....", "#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  y: [".....", ".....", "#...#", "#...#", "#...#", ".####", ".###."],
  z: [".....", ".....", "#####", "...#.", "..#..", ".#...", "#####"],
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  '"': [".#.#.", ".#.#.", ".....", ".....", ".....", ".....", "....."],
  "'": ["..#..", "..#..", ".....", ".....", ".....", ".....", "....."],
  "(": ["...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."],
  ")": [".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."],
  "*": [".....", "#.#.#", ".###.", "#####", ".###.", "#.#.#", "....."],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  ",": [".....", ".....", ".....", ".....", ".....", "..#..", ".#..."],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  ".": [".....", ".....", ".....", ".....", ".....", ".....", "..#.."],
  "/": ["....#", "...#.", "...#.", "..#..", ".#...", ".#...", "#...."],
  ":": [".....", "..#..", ".....", ".....", ".....", "..#..", "....."],
  ";": [".....", "..#..", ".....", ".....", ".....", "..#..", ".#..."],
  "<": ["...#.", "..#..", ".#...", "#....", ".#...", "..#..", "...#."],
  "=": [".....", ".....", "#####", ".....", "#####", ".....", "....."],
  ">": [".#...", "..#..", "...#.", "....#", "...#.", "..#..", ".#..."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  "@": [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".###."],
  "[": ["..###", "..#..", "..#..", "..#..", "..#..", "..#..", "..###"],
  "]": ["###..", "..#..", "..#..", "..#..", "..#..", "..#..", "###.."],
  "_": [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  "—": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  "–": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  "·": [".....", ".....", ".....", "..##.", "..##.", ".....", "....."],
  "£": ["..##.", ".#..#", ".#...", "####.", ".#...", ".#...", "#####"],
  "&": [".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"],
  "%": ["##..#", "##.#.", "...#.", "..#..", ".#...", ".#.##", "#..##"],
  "$": ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."],
  "↑": ["..#..", ".###.", "#.#.#", "..#..", "..#..", "..#..", "..#.."],
  "↓": ["..#..", "..#..", "..#..", "..#..", "#.#.#", ".###.", "..#.."],
};

// Validate the tiny typeface once, so a typo can never become silent tofu.
for (const [ch, rows] of Object.entries(FONT)) {
  if (rows.length !== 7 || rows.some((r) => r.length !== 5)) {
    throw new Error(`Bad glyph ${JSON.stringify(ch)}`);
  }
}

function normalize(text: string): string {
  return text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...");
}

type TextOpts = {
  align?: "left" | "center" | "right";
  tracking?: number;
  uppercase?: boolean;
};

function textWidth(input: string, scale: number, tracking = 0): number {
  const text = normalize(input);
  const n = Array.from(text).length;
  if (n === 0) return 0;
  return n * 6 * scale - scale + Math.max(0, n - 1) * tracking;
}

function drawText(
  input: string,
  x: number,
  y: number,
  scale: number,
  color: Color,
  opts: TextOpts = {},
): number {
  const text = normalize(opts.uppercase ? input.toUpperCase() : input);
  const tracking = opts.tracking ?? 0;
  const width = textWidth(text, scale, tracking);
  let cursor = Math.round(x);
  if (opts.align === "center") cursor = Math.round(x - width / 2);
  else if (opts.align === "right") cursor = Math.round(x - width);

  for (const ch of Array.from(text)) {
    const glyph = FONT[ch] ?? FONT["?"];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      let run = -1;
      for (let col = 0; col <= 5; col++) {
        const on = col < 5 && bits[col] === "#";
        if (on && run < 0) run = col;
        if (!on && run >= 0) {
          fillRect(cursor + run * scale, y + row * scale, (col - run) * scale, scale, color);
          run = -1;
        }
      }
    }
    cursor += 6 * scale + tracking;
  }
  return width;
}

function wrapParagraph(text: string, maxWidth: number, scale: number, tracking: number): string[] {
  const words = normalize(text).replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (textWidth(candidate, scale, tracking) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = "";
    }
    if (textWidth(word, scale, tracking) <= maxWidth) {
      current = word;
      continue;
    }
    // Break a too-long word into character chunks.
    let chunk = "";
    for (const ch of Array.from(word)) {
      if (chunk && textWidth(chunk + ch, scale, tracking) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  }
  if (current) lines.push(current);
  return lines;
}

type BodyLine = { text: string; last: boolean; newPara: boolean };

function bodyLines(text: string, maxWidth: number, scale: number, tracking: number): BodyLine[] {
  const paras = normalize(text).split(/\n\s*\n/);
  const out: BodyLine[] = [];
  paras.forEach((para, pi) => {
    const lines = wrapParagraph(para, maxWidth, scale, tracking);
    lines.forEach((t, i) => {
      out.push({ text: t, last: i === lines.length - 1, newPara: i === 0 && pi > 0 });
    });
  });
  return out;
}

function drawJustified(
  text: string,
  x: number,
  y: number,
  width: number,
  scale: number,
  tracking: number,
  color: Color,
  justify: boolean,
): void {
  const words = text.split(" ");
  const natural = textWidth(text, scale, tracking);
  const spaces = words.length - 1;
  const extra = justify && spaces > 0 ? Math.max(0, width - natural) : 0;
  const gapExtra = spaces > 0 ? Math.floor(extra / spaces) : 0;
  let remainder = spaces > 0 ? extra - gapExtra * spaces : 0;
  let cursor = x;
  for (let i = 0; i < words.length; i++) {
    drawText(words[i], cursor, y, scale, color, { tracking });
    const w = textWidth(words[i], scale, tracking);
    cursor += w + 6 * scale + tracking + gapExtra;
    if (remainder > 0) {
      cursor += 1;
      remainder--;
    }
  }
}

function drawBodyFlow(
  text: string,
  columns: Array<{ x: number; width: number }>,
  top: number,
  bottom: number,
  scale: number,
  tracking: number,
  lineHeight: number,
  color: Color,
): { col: number; y: number } {
  const lines = bodyLines(text, columns[0].width, scale, tracking);
  let col = 0;
  let y = top;
  let placed = 0;
  for (const ln of lines) {
    if (y + 7 * scale > bottom) {
      col++;
      y = top;
      if (col >= columns.length) break;
    }
    if (ln.newPara) y += 4;
    if (y + 7 * scale > bottom) {
      col++;
      y = top;
      if (col >= columns.length) break;
    }
    drawJustified(ln.text, columns[col].x, y, columns[col].width, scale, tracking, color, !ln.last);
    y += lineHeight;
    placed++;
  }
  if (process.env.DEBUG_LAYOUT) {
    console.log(
      `flow x=${columns[0].x} lines=${lines.length} placed=${placed} endCol=${col} endY=${y.toFixed(0)} cols=${columns.length}`,
    );
  }
  return { col, y };
}

function drawWrapped(
  text: string,
  x: number,
  y: number,
  width: number,
  scale: number,
  tracking: number,
  lineHeight: number,
  color: Color,
  uppercase = false,
): number {
  const src = uppercase ? text.toUpperCase() : text;
  const lines = wrapParagraph(src, width, scale, tracking);
  lines.forEach((ln, i) => {
    drawText(ln, x, y + i * lineHeight, scale, color, { tracking });
  });
  return y + lines.length * lineHeight;
}

// ---------------------------------------------------------------------------
// Front page furniture
// ---------------------------------------------------------------------------

function pageBackground(): void {
  fillRect(0, 0, W, H, BG);
  // A restrained edge gives the sheet a little physical presence.
  fillRect(0, 0, 10, H, PAPER_EDGE);
  fillRect(W - 10, 0, 10, H, PAPER_EDGE);
  fillRect(0, 0, W, 8, PAPER_EDGE);
  fillRect(0, H - 8, W, 8, PAPER_EDGE);
}

function masthead(): void {
  // Very top rail.
  hline(36, 18, 952, INK, 2);
  drawText("VOL. XXIX · NO. 333", 36, 26, 1, SOFT_INK, { tracking: 1 });
  drawText("THE GLOBAL BROADSHEET", 512, 26, 1, SOFT_INK, {
    align: "center",
    tracking: 2,
  });
  drawText("LATE EDITION · £3.50", 988, 26, 1, SOFT_INK, {
    align: "right",
    tracking: 1,
  });

  const MASTHEAD = "29 NOVEMBER 2026 — WORLD IN BRIEF";
  const splitAt = MASTHEAD.indexOf(" — ");
  const date = MASTHEAD.slice(0, splitAt);
  const suffix = MASTHEAD.slice(splitAt);
  const dateScale = 6;
  const suffixScale = 3;
  const dateW = textWidth(date, dateScale, 1);
  const suffixW = textWidth(suffix, suffixScale, 0);
  const gap = 3; // the suffix begins with a literal space
  const start = Math.round((W - (dateW + gap + suffixW)) / 2);
  drawText(date, start, 40, dateScale, INK, { tracking: 1 });
  drawText(suffix, start + dateW + gap, 56, suffixScale, RED, { tracking: 0 });

  hline(36, 88, 952, INK, 5);
  hline(36, 93, 952, RED, 3);

  drawText("SUNDAY, 29 NOVEMBER 2026", 36, 101, 1, INK, { tracking: 1 });
  drawText("ONE WORLD. ONE PAGE.", 512, 101, 1, RED, {
    align: "center",
    tracking: 2,
  });
  drawText("PRICE £3.50 · NEW YORK", 988, 101, 1, INK, {
    align: "right",
    tracking: 1,
  });
  hline(36, 112, 952, RULE, 1);
}

function sectionKicker(): void {
  fillRect(36, 121, 6, 6, RED);
  drawText("THE BIG STORY", 47, 120, 1, RED, { tracking: 2 });
  drawText("IRAN / STARLINK / WASHINGTON", 512, 120, 1, INK, {
    align: "center",
    tracking: 1,
  });
  drawText("PAGES 2-3", 988, 120, 1, SOFT_INK, { align: "right", tracking: 1 });
  hline(36, 132, 952, RULE, 1);
  hline(36, 132, 76, RED, 2);
}

function mainHeadline(): void {
  drawText("IRAN 'USED STARLINK'", 512, 135, 7, INK, {
    align: "center",
    tracking: 1,
  });
  drawText("IN ATTACKS ON US FORCES", 512, 186, 7, INK, {
    align: "center",
    tracking: 1,
  });

  // Headline block ends at y=186 + 7*7 = 235. Deck starts at 245 (10px gap).
  drawText("Report: Tehran guided attacks with commercial satellite bandwidth", 512, 245, 2, SOFT_INK, {
    align: "center",
    tracking: -1,
  });
  drawText("An enraged Musk warns: 'This crosses a line.'", 512, 261, 2, SOFT_INK, {
    align: "center",
    tracking: -1,
  });

  drawText("WASHINGTON · TEHRAN · SAN FRANCISCO   |   COMPILED BY THE WORLD DESK", 512, 280, 1, MID, {
    align: "center",
    tracking: 1,
  });
  hline(36, 292, 952, INK, 2);
}

// ---------------------------------------------------------------------------
// Lead artwork: a stark, two-colour satellite scene
// ---------------------------------------------------------------------------

function dottedCurve(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  color: Color,
  dotEvery = 5,
): void {
  for (let i = 0; i <= 100; i++) {
    if (i % dotEvery !== 0) continue;
    const t = i / 100;
    const mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    fillRect(Math.round(x), Math.round(y), 2, 2, color);
  }
}

function drawLeadArt(): void {
  setClip(36, 288, 370, 174);
  fillRect(36, 288, 370, 174, BLACK);

  const rand = rng(29112026);
  for (let i = 0; i < 105; i++) {
    const x = 38 + Math.floor(rand() * 366);
    const y = 290 + Math.floor(rand() * 168);
    const bright = rand();
    const c: Color = bright > 0.82 ? [220, 220, 205] : bright > 0.45 ? [126, 139, 146] : [62, 73, 81];
    fillRect(x, y, bright > 0.94 ? 2 : 1, bright > 0.94 ? 2 : 1, c);
  }

  // Earth, rising from the foot of the frame.
  const cx = 137;
  const cy = 566;
  const r = 194;
  fillCircle(cx, cy, r, [25, 39, 48]);
  fillCircle(cx, cy, r - 3, [22, 35, 43]);
  strokeCircle(cx, cy, r, [227, 225, 211], 2);

  // Latitude lines visible above the horizon.
  for (const yy of [368, 390, 412, 434, 456]) {
    const dy = yy - cy;
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    hline(cx - half, yy, half * 2, [82, 111, 121], 1);
  }
  // Longitude arcs.
  for (const rx of [42, 86, 132, 175]) {
    strokeEllipseTop(cx, cy, rx, r, [62, 91, 103]);
  }
  // Warm city lights / a warning zone.
  const cityRand = rng(2911);
  for (let i = 0; i < 58; i++) {
    const a = Math.PI + cityRand() * Math.PI;
    const rr = r * (0.25 + cityRand() * 0.72);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (y < 464) fillRect(x, y, cityRand() > 0.8 ? 2 : 1, 1, [204, 166, 89]);
  }

  // Satellite: solar arrays, bus, dish.
  fillRect(187, 326, 67, 27, [215, 222, 219]);
  fillRect(306, 326, 74, 27, [215, 222, 219]);
  for (const px of [187, 306]) {
    const pw = px === 187 ? 67 : 74;
    fillRect(px, 326, pw, 27, [211, 219, 218]);
    for (let gx = px + 8; gx < px + pw; gx += 9) vline(gx, 327, 25, [77, 96, 104], 1);
    for (let gy = 334; gy < 353; gy += 8) hline(px + 1, gy, pw - 2, [77, 96, 104], 1);
    fillRect(px, 326, pw, 2, [245, 242, 232]);
  }
  fillRect(254, 315, 52, 42, [233, 228, 214]);
  fillRect(254, 315, 52, 3, [255, 252, 241]);
  fillRect(261, 323, 15, 11, [38, 51, 60]);
  fillRect(281, 323, 17, 4, [157, 31, 33]);
  fillRect(281, 331, 17, 3, [66, 77, 82]);
  fillRect(267, 343, 26, 4, [44, 55, 62]);
  fillRect(254, 354, 52, 3, [116, 125, 126]);
  fillRect(276, 303, 3, 13, [230, 226, 213]);
  fillRect(268, 299, 19, 3, [230, 226, 213]);
  fillRect(284, 345, 4, 4, [208, 58, 52]);

  // Signal paths into the theatre below.
  dottedCurve(277, 360, 250, 408, 162, 445, [188, 70, 65], 5);
  dottedCurve(299, 364, 310, 420, 280, 462, [125, 155, 164], 6);
  dottedCurve(250, 370, 175, 402, 90, 434, [125, 155, 164], 7);

  // A constellation chain.
  for (let i = 0; i < 5; i++) {
    const x = 326 + i * 18;
    const y = 294 + Math.sin(i * 1.7) * 8;
    fillRect(x, y, 2, 2, [235, 233, 220]);
    if (i < 4) line(x + 2, y + 1, x + 18, 294 + Math.sin((i + 1) * 1.7) * 8, [67, 83, 92], 1);
  }

  fillRect(45, 299, 72, 11, RED);
  drawText("STARLINK", 50, 301, 1, [255, 250, 239], { tracking: 1 });
  drawText("THE NEW FRONTIER", 399, 448, 1, [206, 202, 190], {
    align: "right",
    tracking: 1,
  });

  resetClip();
  // Caption strip: below illustration (ends at 462), 18px tall, then 10px gap before columns at 496
  fillRect(36, 462, 370, 18, [235, 231, 219]);
  drawWrapped(
    "EYES IN THE SKY: A commercial satellite constellation above the Gulf, where US forces reportedly came under guided attack.   ILLUSTRATION / WORLD IN BRIEF",
    38,
    465,
    366,
    1,
    0,
    9,
    INK,
  );
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

const LEAD_BODY = `WASHINGTON — Iran reportedly used SpaceX's Starlink network to help guide attacks on US forces in the Gulf, officials briefed on the intelligence say.

The alleged use of civilian bandwidth to steer drone strikes has infuriated Elon Musk. 'Starlink is for people, not targeting,' he said. 'This crosses a line.'

The Pentagon would not confirm details but said Washington will defend its personnel 'by every lawful means'. It raises hard questions about who controls the sky.

Analysts expect the row to speed oversight of commercial constellations. SpaceX has not commented; Tehran denied directing the attacks.`;

const SPAIN_BODY = `MADRID — Spain voted in an election that has become a referendum on Europe's direction.

A strong showing for the nationalist right could complicate EU business and embolden allies from Berlin to Rome.

With no bloc near a majority, talks may take days. Spanish bonds held steady. 'Madrid's choice will echo everywhere,' a diplomat said.`;

const AFGHAN_BODY = `KABUL — At least ten children were killed when a bomb tore through a school in the Afghan capital.

The blast struck as pupils gathered for class. Witnesses described chaos and bloodied textbooks. No group claimed responsibility.

The Taliban government condemned the attack and ordered an investigation. The United Nations called the killing of children 'an unconscionable crime'.`;

const VISA_BODY = `NEW YORK — Employers warn that sweeping visa restrictions are deepening shortages in technology, healthcare and farming.

The rules require extra interviews and social-media screening. Universities say students are reconsidering offers; hospitals report unfilled places.

Economists say the curbs could shave 0.1 point off growth. Business groups have sued. A court hearing is expected within weeks.`;

function drawKicker(x: number, text: string): void {
  fillRect(x, 290, 6, 6, RED);
  drawText(text, x + 10, 288, 1, RED, { tracking: 1 });
}

function drawSideArticle(
  x: number,
  kicker: string,
  headline: string,
  deck: string,
  body: string,
): void {
  drawKicker(x, kicker);
  hline(x, 299, 178, RULE, 1);
  let y = drawHeadlineBlock(headline, x, 306, 178, 3, -2, 24);
  y += 4;
  y = drawWrapped(deck, x, y, 178, 1, 1, 10, SOFT_INK, false);
  y += 8;
  hline(x, y - 3, 36, RED, 2);
  if (process.env.DEBUG_LAYOUT) {
    console.log(`side x=${x} headline=${headline} bodyTop=${y + 2}`);
  }
  drawBodyFlow(body, [{ x, width: 176 }], y + 2, 846, 2, -1, 15, INK);
}

function drawHeadlineBlock(
  text: string,
  x: number,
  y: number,
  width: number,
  scale: number,
  tracking: number,
  lineHeight: number,
): number {
  const lines = wrapParagraph(text.toUpperCase(), width, scale, tracking);
  if (process.env.DEBUG_LAYOUT) {
    console.log(`headline lines=${lines.length} widths=${lines.map((l) => textWidth(l, scale, tracking)).join(",")} :: ${lines.join(" | ")}`);
  }
  lines.forEach((ln, i) => {
    drawText(ln, x, y + i * lineHeight, scale, INK, { tracking });
  });
  return y + lines.length * lineHeight;
}

function articleColumns(): void {
  drawLeadArt();
  drawBodyFlow(
    LEAD_BODY,
    [
      { x: 36, width: 180 },
      { x: 231, width: 180 },
    ],
    496,
    846,
    2,
    -1,
    15,
    INK,
  );

  // Column rules.
  vline(414, 288, 558, PALE_RULE, 2);
  vline(607, 288, 558, PALE_RULE, 2);
  vline(800, 288, 558, PALE_RULE, 2);

  drawSideArticle(
    423,
    "SPAIN / EUROPE",
    "SPAIN VOTES AS EUROPE HOLDS ITS BREATH",
    "A fragmented result could redraw Europe's balance.",
    SPAIN_BODY,
  );
  drawSideArticle(
    617,
    "AFGHANISTAN / GRIEF",
    "BLAST KILLS 10 CHILDREN",
    "A bomb tore through a school in Kabul, leaving a nation in mourning.",
    AFGHAN_BODY,
  );
  drawSideArticle(
    811,
    "UNITED STATES / VISAS",
    "VISA CURBS HIT HIRING",
    "Visa rules strain a tight US labour market.",
    VISA_BODY,
  );
}

// ---------------------------------------------------------------------------
// Markets strip
// ---------------------------------------------------------------------------

type Market = {
  label: string;
  value: string;
  change: string;
  up: boolean;
  data: number[];
};

const MARKETS: Market[] = [
  { label: "S&P 500", value: "6,842.11", change: "+0.82%", up: true, data: [20, 22, 21, 25, 27, 26, 29, 31] },
  { label: "NASDAQ", value: "23,118.42", change: "+1.24%", up: true, data: [18, 19, 22, 24, 23, 26, 28, 33] },
  { label: "FTSE 100", value: "9,872.30", change: "-0.31%", up: false, data: [28, 27, 29, 26, 25, 27, 24, 23] },
  { label: "GOLD", value: "$4,128.60", change: "+1.10%", up: true, data: [21, 23, 22, 26, 28, 27, 30, 32] },
  { label: "BRENT", value: "$71.20", change: "-0.64%", up: false, data: [30, 29, 31, 27, 26, 24, 25, 22] },
  { label: "TESLA", value: "$402.55", change: "-3.41%", up: false, data: [34, 33, 30, 31, 26, 23, 21, 18] },
];

function sparkline(x: number, y: number, w: number, h: number, data: number[], color: Color): void {
  let min = data[0];
  let max = data[0];
  for (const v of data) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = Math.max(1, max - min);
  const pts = data.map((v, i) => ({
    x: x + Math.round((i / (data.length - 1)) * w),
    y: y + h - Math.round(((v - min) / span) * h),
  }));
  for (let i = 1; i < pts.length; i++) {
    line(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, color, 1);
    fillRect(pts[i].x - 1, pts[i].y - 1, 2, 2, color);
  }
}

function marketsStrip(): void {
  hline(36, 856, 952, INK, 4);
  fillRect(36, 862, 952, 118, INK);
  fillRect(36, 862, 952, 2, RED);

  drawText("MARKETS", 54, 873, 3, [252, 248, 236], { tracking: 1 });
  drawText("AT THE CLOSE", 54, 901, 1, [196, 190, 177], { tracking: 1 });
  drawText("27 NOV 2026", 54, 910, 1, [196, 190, 177], { tracking: 1 });
  vline(196, 872, 76, [67, 66, 61], 1);

  for (let i = 0; i < MARKETS.length; i++) {
    const m = MARKETS[i];
    const x = 208 + i * 128;
    if (i > 0) vline(x - 8, 873, 75, [47, 47, 44], 1);
    drawText(m.label, x, 873, 1, [202, 196, 182], { tracking: 1 });
    drawText(m.value, x, 886, 2, [250, 246, 234], { tracking: -1 });
    fillTriangle(x, 907, 5, m.up, m.up ? GREEN : RED);
    drawText(m.change, x + 8, 905, 1, m.up ? [154, 203, 162] : [239, 157, 150], {
      tracking: 0,
    });
    sparkline(x, 922, 108, 28, m.data, m.up ? [106, 154, 113] : [160, 91, 88]);
  }

  drawText("CLOSING LEVELS FOR 27 NOVEMBER 2026 · SOURCE: WORLD IN BRIEF DATA DESK", 54, 960, 1, [121, 118, 109], {
    tracking: 1,
  });
}

function footer(): void {
  hline(36, 986, 952, RULE, 1);
  drawText("WORLD IN BRIEF · SUNDAY 29 NOVEMBER 2026", 36, 993, 1, SOFT_INK, {
    tracking: 1,
  });
  drawText("REPORTING FROM WASHINGTON, MADRID, KABUL, NEW YORK AND THE GULF", 512, 993, 1, MID, {
    align: "center",
    tracking: 0,
  });
  drawText("PAGE 1 OF 24", 988, 993, 1, SOFT_INK, {
    align: "right",
    tracking: 1,
  });
}

// ---------------------------------------------------------------------------
// Compose
// ---------------------------------------------------------------------------

pageBackground();
masthead();
sectionKicker();
mainHeadline();
articleColumns();
marketsStrip();
footer();

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "./out";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
const png = encodePng(canvas, W, H);
writeFileSync(outPath, png);

console.log(`Wrote ${outPath}`);
console.log(`PNG ${W}x${H}, ${png.length} bytes (${(png.length / 1024).toFixed(1)} KiB)`);
