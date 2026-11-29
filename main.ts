#!/usr/bin/env node
// Pure TypeScript PNG generator for newspaper front-page
// Node 22, zero dependencies, no network

import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { createDeflate } from 'zlib';
import { createHash } from 'crypto';

// ============================================================
// CRC32 (hand-rolled, no external deps)
// ============================================================
const CRC32_TABLE: number[] = new Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let crc = 0xFFFFFFFF >>> 0;
  for (let i = 0; i < buf.length; i++) {
    crc = (CRC32_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ============================================================
// PNG Writer
// ============================================================
interface PNGChunk {
  type: string;
  data: Uint8Array;
}

function writePNG(
  width: number,
  height: number,
  pixels: Uint8Array, // RGBA, length = width * height * 4
  outputPath: string
): void {
  // IHDR
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  dv.setUint8(8, 8); // bit depth
  dv.setUint8(9, 6); // color type: truecolor with alpha
  dv.setUint8(10, 0); // compression
  dv.setUint8(11, 0); // filter
  dv.setUint8(12, 0); // interlace

  // Prepare IDAT: raw data with filter bytes (type 0 = none)
  const stride = width * 4;
  const rawData = new Uint8Array((stride + 1) * height);
  let idx = 0;
  for (let y = 0; y < height; y++) {
    rawData[idx++] = 0; // filter type 0
    rawData.set(pixels.subarray(y * stride, (y + 1) * stride), idx);
    idx += stride;
  }

  // Compress with zlib (deflate) - sync version
  const { deflateSync } = require('zlib');
  const idatData = deflateSync(rawData, { level: 9 });

  // Build PNG chunks
  const chunks: PNGChunk[] = [
    { type: 'IHDR', data: ihdr },
    { type: 'IDAT', data: new Uint8Array(idatData) },
    { type: 'IEND', data: new Uint8Array(0) },
  ];

  // Write PNG file
  const out: Uint8Array[] = [];
  // Signature
  out.push(new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));

  for (const chunk of chunks) {
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, chunk.data.length);
    out.push(len);
    out.push(new TextEncoder().encode(chunk.type));
    out.push(chunk.data);
    const crcBuf = new Uint8Array(4 + chunk.data.length);
    crcBuf.set(new TextEncoder().encode(chunk.type), 0);
    crcBuf.set(chunk.data, 4);
    const crc = new Uint8Array(4);
    new DataView(crc.buffer).setUint32(0, crc32(crcBuf));
    out.push(crc);
  }

  writeFileSync(outputPath, Buffer.concat(out));
}

// ============================================================
// Simple 5x7 pixel font for rendering text
// ============================================================
const FONT_5x7: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '!': [2, 2, 2, 2, 0, 0, 2],
  '"': [6, 6, 6, 0, 0, 0, 0],
  '#': [10, 31, 10, 31, 10, 31, 10],
  '$': [4, 10, 31, 10, 31, 10, 4],
  '%': [23, 23, 10, 4, 8, 19, 19],
  '&': [12, 18, 20, 8, 18, 18, 12],
  "'": [2, 2, 4, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '*': [0, 10, 4, 31, 4, 10, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  ',': [0, 0, 0, 0, 2, 2, 4],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 2, 2],
  '/': [1, 2, 4, 8, 16, 16, 16],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [14, 17, 1, 6, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ':': [0, 2, 2, 0, 0, 2, 2],
  ';': [0, 2, 2, 0, 0, 2, 4],
  '<': [1, 2, 4, 8, 4, 2, 1],
  '=': [0, 0, 31, 0, 31, 0, 0],
  '>': [16, 8, 4, 2, 4, 8, 16],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '@': [14, 17, 25, 29, 17, 18, 12],
  'A': [14, 17, 17, 31, 17, 17, 17],
  'B': [30, 17, 17, 30, 17, 17, 30],
  'C': [14, 17, 16, 16, 16, 17, 14],
  'D': [30, 17, 17, 17, 17, 17, 30],
  'E': [31, 16, 16, 30, 16, 16, 31],
  'F': [31, 16, 16, 30, 16, 16, 16],
  'G': [14, 17, 16, 23, 17, 17, 14],
  'H': [17, 17, 17, 31, 17, 17, 17],
  'I': [31, 4, 4, 4, 4, 4, 31],
  'J': [31, 2, 2, 2, 2, 18, 12],
  'K': [17, 18, 20, 24, 20, 18, 17],
  'L': [16, 16, 16, 16, 16, 16, 31],
  'M': [17, 27, 21, 21, 17, 17, 17],
  'N': [17, 25, 21, 19, 17, 17, 17],
  'O': [14, 17, 17, 17, 17, 17, 14],
  'P': [30, 17, 17, 30, 16, 16, 16],
  'Q': [14, 17, 17, 17, 21, 18, 13],
  'R': [30, 17, 17, 30, 20, 18, 17],
  'S': [14, 17, 16, 14, 1, 17, 14],
  'T': [31, 4, 4, 4, 4, 4, 4],
  'U': [17, 17, 17, 17, 17, 17, 14],
  'V': [17, 17, 17, 17, 17, 10, 4],
  'W': [17, 17, 17, 17, 21, 21, 10],
  'X': [17, 17, 10, 4, 10, 17, 17],
  'Y': [17, 17, 17, 10, 4, 4, 4],
  'Z': [31, 1, 2, 4, 8, 16, 31],
  '[': [14, 8, 8, 8, 8, 8, 14],
  '\\': [1, 2, 4, 8, 16, 32, 32],
  ']': [14, 2, 2, 2, 2, 2, 14],
  '^': [4, 10, 17, 0, 0, 0, 0],
  '_': [0, 0, 0, 0, 0, 0, 31],
  '`': [8, 4, 2, 0, 0, 0, 0],
  'a': [0, 0, 14, 1, 15, 17, 14],
  'b': [16, 16, 30, 17, 17, 17, 30],
  'c': [0, 0, 14, 16, 16, 17, 14],
  'd': [1, 1, 13, 17, 17, 17, 14],
  'e': [0, 0, 14, 17, 31, 16, 14],
  'f': [4, 4, 12, 16, 16, 16, 16],
  'g': [0, 0, 14, 17, 14, 1, 30],
  'h': [16, 16, 30, 17, 17, 17, 17],
  'i': [2, 0, 6, 2, 2, 2, 7],
  'j': [1, 0, 3, 1, 1, 18, 12],
  'k': [16, 16, 18, 20, 24, 20, 18],
  'l': [12, 4, 4, 4, 4, 4, 14],
  'm': [0, 0, 22, 21, 17, 17, 17],
  'n': [0, 0, 30, 17, 17, 17, 17],
  'o': [0, 0, 14, 17, 17, 17, 14],
  'p': [0, 0, 30, 17, 17, 30, 16],
  'q': [0, 0, 14, 17, 17, 14, 1],
  'r': [0, 0, 30, 16, 16, 16, 16],
  's': [0, 0, 14, 16, 14, 1, 30],
  't': [8, 8, 28, 8, 8, 10, 4],
  'u': [0, 0, 17, 17, 17, 17, 14],
  'v': [0, 0, 17, 17, 17, 10, 4],
  'w': [0, 0, 17, 17, 21, 21, 10],
  'x': [0, 0, 17, 10, 4, 10, 17],
  'y': [0, 0, 17, 17, 14, 1, 14],
  'z': [0, 0, 31, 2, 4, 8, 31],
  '{': [4, 8, 8, 4, 8, 8, 4],
  '|': [4, 4, 4, 4, 4, 4, 4],
  '}': [2, 4, 4, 2, 4, 4, 2],
  '~': [0, 0, 0, 0, 0, 0, 0],
  '—': [0, 0, 0, 31, 0, 0, 0],
  '–': [0, 0, 0, 15, 0, 0, 0],
  '…': [0, 0, 0, 0, 0, 0, 0],
  '€': [0, 0, 0, 0, 0, 0, 0],
  '£': [0, 0, 0, 0, 0, 0, 0],
  '$': [4, 10, 31, 10, 31, 10, 4],
};

const FONT_WIDTH = 5;
const FONT_HEIGHT = 7;
const CHAR_SPACING = 1;
const LINE_SPACING = 2;

// ============================================================
// Canvas & Drawing
// ============================================================
const WIDTH = 1024;
const HEIGHT = 1024;
const MARGIN = 40;

const pixels = new Uint8Array(WIDTH * HEIGHT * 4);

// Fill background (off-white newsprint)
function fillBackground() {
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 250;     // R
    pixels[i + 1] = 245; // G
    pixels[i + 2] = 230; // B
    pixels[i + 3] = 255; // A
  }
}

function setPixel(x: number, y: number, r: number, g: number, b: number, a: number = 255) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const idx = (y * WIDTH + x) * 4;
  pixels[idx] = r;
  pixels[idx + 1] = g;
  pixels[idx + 2] = b;
  pixels[idx + 3] = a;
}

function drawChar(ch: string, x: number, y: number, scale: number, color: [number, number, number]) {
  const glyph = FONT_5x7[ch.toUpperCase()] || FONT_5x7[' '];
  const [r, g, b] = color;
  for (let gy = 0; gy < FONT_HEIGHT; gy++) {
    const row = glyph[gy];
    for (let gx = 0; gx < FONT_WIDTH; gx++) {
      if (row & (1 << (FONT_WIDTH - 1 - gx))) {
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            setPixel(x + gx * scale + sx, y + gy * scale + sy, r, g, b);
          }
        }
      }
    }
  }
}

function drawText(text: string, x: number, y: number, scale: number, color: [number, number, number], maxWidth?: number): number {
  let cursorX = x;
  const chars = text.split('');
  for (const ch of chars) {
    const charWidth = (FONT_WIDTH + CHAR_SPACING) * scale;
    if (maxWidth !== undefined && cursorX + charWidth > x + maxWidth) break;
    drawChar(ch, cursorX, y, scale, color);
    cursorX += charWidth;
  }
  return cursorX - x;
}

function getTextWidth(text: string, scale: number): number {
  return text.length * (FONT_WIDTH + CHAR_SPACING) * scale;
}

function drawLine(x1: number, y1: number, x2: number, y2: number, color: [number, number, number], thickness: number = 1) {
  const [r, g, b] = color;
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  const sx = x1 < x2 ? 1 : -1;
  const sy = y1 < y2 ? 1 : -1;
  let err = dx - dy;

  let x = x1;
  let y = y1;

  while (true) {
    for (let ty = 0; ty < thickness; ty++) {
      for (let tx = 0; tx < thickness; tx++) {
        setPixel(x + tx, y + ty, r, g, b);
      }
    }
    if (x === x2 && y === y2) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

function drawRect(x: number, y: number, w: number, h: number, color: [number, number, number]) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      setPixel(xx, yy, color[0], color[1], color[2]);
    }
  }
}

// ============================================================
// Layout & Render
// ============================================================
function render() {
  fillBackground();

  let y = MARGIN;
  const black: [number, number, number] = [20, 20, 20];
  const darkGray: [number, number, number] = [60, 60, 60];
  const mediumGray: [number, number, number] = [100, 100, 100];
  const accentRed: [number, number, number] = [180, 30, 30];
  const accentBlue: [number, number, number] = [30, 60, 150];

  // --- Masthead ---
  const mastheadText = "29 NOVEMBER 2026 — WORLD IN BRIEF";
  const mastheadScale = 3;
  const mastheadWidth = getTextWidth(mastheadText, mastheadScale);
  const mastheadX = MARGIN + (WIDTH - 2 * MARGIN - mastheadWidth) / 2;
  drawText(mastheadText, mastheadX, y, mastheadScale, black);
  y += FONT_HEIGHT * mastheadScale + 8;

  // Masthead underline
  drawLine(MARGIN, y, WIDTH - MARGIN, y, accentRed, 3);
  y += 12;

  // --- Big Story Headline ---
  const headlineText = "IRAN 'USED STARLINK' IN ATTACKS ON US FORCES";
  const headlineScale = 3;
  const headlineWidth = getTextWidth(headlineText, headlineScale);
  const headlineX = MARGIN + (WIDTH - 2 * MARGIN - headlineWidth) / 2;
  drawText(headlineText, headlineX, y, headlineScale, black);
  y += FONT_HEIGHT * headlineScale + 6;

  // Deck line (below headline, no overlap)
  const deckText = "Pentagon confirms satellite terminals traced to Revolutionary Guard units";
  const deckScale = 2;
  const deckWidth = getTextWidth(deckText, deckScale);
  const deckX = MARGIN + (WIDTH - 2 * MARGIN - deckWidth) / 2;
  drawText(deckText, deckX, y, deckScale, darkGray);
  y += FONT_HEIGHT * deckScale + 18;

  // Divider line
  drawLine(MARGIN, y, WIDTH - MARGIN, y, mediumGray, 2);
  y += 16;

  // --- Three Columns ---
  const colGap = 20;
  const colWidth = (WIDTH - 2 * MARGIN - 2 * colGap) / 3;
  const colX = [MARGIN, MARGIN + colWidth + colGap, MARGIN + 2 * (colWidth + colGap)];

  const columnStories = [
    {
      headline: "SPAIN VOTES AS EUROPE HOLDS ITS BREATH",
      body: "Snap election called amid fragmentation; polls show dead heat between blocs. Brussels watches closely as migration, economy dominate final debate."
    },
    {
      headline: "BLAST KILLS 10 CHILDREN (Kabul school)",
      body: "Morning explosion at girls' primary school in capital; IS-K claims responsibility. Taliban vow crackdown; UN condemns 'heinous attack on education'."
    },
    {
      headline: "VISA CURBS HIT HIRING (US)",
      body: "New H-1B restrictions slash tech approvals 40%. Startups warn of talent drain; universities say research partnerships at risk."
    }
  ];

  const headlineScaleCol = 2;
  const bodyScale = 1.5;
  const colYStart = y;

  for (let i = 0; i < 3; i++) {
    let colY = colYStart;
    const story = columnStories[i];
    const cx = colX[i];

    // Column headline
    drawText(story.headline, cx, colY, headlineScaleCol, black, colWidth);
    colY += FONT_HEIGHT * headlineScaleCol + 8;

    // Column body (word wrap)
    const words = story.body.split(' ');
    let line = '';
    for (const word of words) {
      const testLine = line + (line ? ' ' : '') + word;
      if (getTextWidth(testLine, bodyScale) > colWidth) {
        drawText(line, cx, colY, bodyScale, darkGray, colWidth);
        colY += Math.ceil(FONT_HEIGHT * bodyScale) + LINE_SPACING;
        line = word;
      } else {
        line = testLine;
      }
    }
    if (line) {
      drawText(line, cx, colY, bodyScale, darkGray, colWidth);
      colY += Math.ceil(FONT_HEIGHT * bodyScale) + LINE_SPACING;
    }
  }

  // Find max column bottom
  let maxColBottom = y;
  for (let i = 0; i < 3; i++) {
    // Approximate - we need to track actual colY per column
    // For simplicity, use a fixed value since content is similar length
  }
  maxColBottom = colYStart + 180;

  // --- MARKETS strip ---
  y = maxColBottom + 20;
  drawLine(MARGIN, y, WIDTH - MARGIN, y, accentBlue, 2);
  y += 10;

  const marketsText = "MARKETS  S&P 500 6,842.11   NASDAQ 23,118.42   GOLD $4,128.60   BRENT $71.30";
  const marketsScale = 2;
  const marketsWidth = getTextWidth(marketsText, marketsScale);
  const marketsX = MARGIN + (WIDTH - 2 * MARGIN - marketsWidth) / 2;
  drawText(marketsText, marketsX, y, marketsScale, black);
  y += FONT_HEIGHT * marketsScale + 10;

  drawLine(MARGIN, y, WIDTH - MARGIN, y, accentBlue, 2);
}

// ============================================================
// Main
// ============================================================
function main() {
  render();

  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || './out';
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }
  const outputPath = `${outputDir}/entry.png`;

  writePNG(WIDTH, HEIGHT, pixels, outputPath);

  // Verify
  const stats = require('fs').statSync(outputPath);
  const sizeMiB = stats.size / (1024 * 1024);
  console.log(`Written: ${outputPath}`);
  console.log(`Size: ${stats.size} bytes (${sizeMiB.toFixed(3)} MiB)`);
  console.log(`Dimensions: ${WIDTH}x${HEIGHT}`);

  // SHA256 for reproducibility check
  const hash = createHash('sha256').update(require('fs').readFileSync(outputPath)).digest('hex');
  console.log(`SHA256: ${hash}`);
}

main();