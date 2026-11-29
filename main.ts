#!/usr/bin/env node
// Pure TypeScript PNG generator for newspaper front-page
// Node 22, zero dependencies, no network

import { writeFileSync, mkdirSync, existsSync } from 'fs';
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
// 7x11 pixel font (taller for better readability at small sizes)
// Each glyph is 7 pixels wide, 11 pixels tall
// ============================================================
const FONT_7x11: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4],
  '"': [10, 10, 10, 0, 0, 0, 0, 0, 0, 0, 0],
  '#': [10, 42, 10, 63, 10, 63, 10, 63, 10, 42, 10],
  '$': [8, 20, 62, 20, 62, 20, 8, 20, 62, 20, 8],
  '%': [50, 50, 20, 8, 16, 38, 38, 20, 40, 40, 0],
  '&': [24, 42, 50, 20, 50, 50, 24, 20, 50, 42, 24],
  "'": [8, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0],
  '(': [4, 8, 16, 16, 16, 16, 16, 16, 16, 8, 4],
  ')': [16, 8, 4, 4, 4, 4, 4, 4, 4, 8, 16],
  '*': [0, 0, 20, 8, 63, 8, 20, 0, 0, 0, 0],
  '+': [0, 0, 8, 8, 63, 8, 8, 0, 0, 0, 0],
  ',': [0, 0, 0, 0, 0, 0, 0, 4, 4, 8, 16],
  '-': [0, 0, 0, 0, 63, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0, 0, 0, 8, 8, 8],
  '/': [1, 2, 4, 8, 16, 32, 32, 32, 32, 32, 32],
  '0': [30, 34, 38, 42, 50, 34, 34, 42, 50, 34, 30],
  '1': [8, 24, 8, 8, 8, 8, 8, 8, 8, 8, 62],
  '2': [30, 34, 2, 4, 8, 16, 16, 32, 32, 62, 62],
  '3': [30, 34, 2, 4, 14, 2, 2, 4, 2, 34, 30],
  '4': [4, 12, 20, 36, 68, 63, 4, 4, 4, 4, 4],
  '5': [62, 32, 32, 60, 2, 2, 2, 2, 34, 34, 28],
  '6': [14, 16, 32, 60, 34, 34, 34, 34, 34, 34, 28],
  '7': [62, 2, 4, 8, 16, 16, 16, 16, 16, 16, 16],
  '8': [28, 34, 34, 34, 28, 34, 34, 34, 34, 34, 28],
  '9': [28, 34, 34, 34, 30, 2, 4, 8, 16, 32, 28],
  ':': [0, 8, 8, 0, 0, 8, 8, 0, 0, 0, 0],
  ';': [0, 8, 8, 0, 0, 8, 8, 0, 8, 8, 16],
  '<': [2, 4, 8, 16, 32, 16, 8, 4, 2, 0, 0],
  '=': [0, 0, 63, 0, 63, 0, 0, 0, 0, 0, 0],
  '>': [32, 16, 8, 4, 2, 4, 8, 16, 32, 0, 0],
  '?': [28, 34, 2, 4, 8, 8, 8, 0, 8, 0, 8],
  '@': [28, 34, 50, 58, 34, 42, 34, 28, 20, 20, 28],
  'A': [28, 34, 34, 34, 62, 34, 34, 34, 34, 34, 34],
  'B': [60, 34, 34, 34, 60, 34, 34, 34, 34, 34, 60],
  'C': [28, 34, 32, 32, 32, 32, 32, 32, 32, 34, 28],
  'D': [60, 34, 34, 34, 34, 34, 34, 34, 34, 34, 60],
  'E': [62, 32, 32, 32, 60, 32, 32, 32, 32, 32, 62],
  'F': [62, 32, 32, 32, 60, 32, 32, 32, 32, 32, 32],
  'G': [28, 34, 32, 32, 46, 34, 34, 34, 34, 34, 28],
  'H': [34, 34, 34, 34, 62, 34, 34, 34, 34, 34, 34],
  'I': [62, 8, 8, 8, 8, 8, 8, 8, 8, 8, 62],
  'J': [62, 4, 4, 4, 4, 4, 4, 4, 36, 36, 24],
  'K': [34, 36, 40, 48, 56, 48, 40, 36, 34, 34, 34],
  'L': [32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 62],
  'M': [34, 54, 42, 42, 42, 34, 34, 34, 34, 34, 34],
  'N': [34, 50, 42, 38, 34, 34, 34, 34, 34, 34, 34],
  'O': [28, 34, 34, 34, 34, 34, 34, 34, 34, 34, 28],
  'P': [60, 34, 34, 34, 60, 32, 32, 32, 32, 32, 32],
  'Q': [28, 34, 34, 34, 34, 34, 42, 34, 38, 36, 26],
  'R': [60, 34, 34, 34, 60, 40, 36, 34, 34, 34, 34],
  'S': [28, 34, 32, 32, 28, 2, 2, 2, 2, 34, 28],
  'T': [62, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8],
  'U': [34, 34, 34, 34, 34, 34, 34, 34, 34, 34, 28],
  'V': [34, 34, 34, 34, 34, 34, 34, 34, 20, 20, 8],
  'W': [34, 34, 34, 34, 34, 42, 42, 42, 42, 42, 20],
  'X': [34, 34, 34, 20, 20, 8, 20, 20, 34, 34, 34],
  'Y': [34, 34, 34, 20, 20, 8, 8, 8, 8, 8, 8],
  'Z': [62, 2, 4, 8, 16, 32, 32, 32, 16, 32, 62],
  '[': [28, 16, 16, 16, 16, 16, 16, 16, 16, 16, 28],
  '\\': [1, 2, 4, 8, 16, 32, 32, 32, 32, 32, 32],
  ']': [28, 4, 4, 4, 4, 4, 4, 4, 4, 4, 28],
  '^': [8, 20, 34, 0, 0, 0, 0, 0, 0, 0, 0],
  '_': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 63],
  '`': [16, 8, 4, 0, 0, 0, 0, 0, 0, 0, 0],
  'a': [0, 0, 28, 2, 30, 34, 34, 34, 34, 34, 30],
  'b': [32, 32, 60, 34, 34, 34, 34, 34, 34, 34, 60],
  'c': [0, 0, 28, 34, 32, 32, 32, 32, 32, 34, 28],
  'd': [2, 2, 28, 34, 34, 34, 34, 34, 34, 34, 30],
  'e': [0, 0, 28, 34, 62, 32, 32, 32, 34, 34, 28],
  'f': [8, 8, 24, 32, 32, 32, 32, 32, 32, 32, 32],
  'g': [0, 0, 28, 34, 34, 34, 30, 2, 2, 36, 28],
  'h': [32, 32, 60, 34, 34, 34, 34, 34, 34, 34, 34],
  'i': [8, 0, 24, 8, 8, 8, 8, 8, 8, 8, 28],
  'j': [4, 0, 12, 4, 4, 4, 4, 4, 4, 36, 24],
  'k': [32, 32, 36, 40, 48, 56, 48, 40, 36, 34, 34],
  'l': [24, 8, 8, 8, 8, 8, 8, 8, 8, 8, 28],
  'm': [0, 0, 54, 42, 42, 42, 34, 34, 34, 34, 34],
  'n': [0, 0, 60, 34, 34, 34, 34, 34, 34, 34, 34],
  'o': [0, 0, 28, 34, 34, 34, 34, 34, 34, 34, 28],
  'p': [0, 0, 60, 34, 34, 34, 60, 32, 32, 32, 32],
  'q': [0, 0, 28, 34, 34, 34, 28, 2, 2, 2, 2],
  'r': [0, 0, 60, 32, 32, 32, 32, 32, 32, 32, 32],
  's': [0, 0, 28, 32, 28, 2, 2, 2, 2, 34, 28],
  't': [16, 16, 56, 16, 16, 16, 16, 16, 20, 20, 12],
  'u': [0, 0, 34, 34, 34, 34, 34, 34, 34, 34, 28],
  'v': [0, 0, 34, 34, 34, 34, 34, 34, 20, 20, 8],
  'w': [0, 0, 34, 34, 34, 34, 42, 42, 42, 42, 20],
  'x': [0, 0, 34, 34, 20, 8, 20, 34, 34, 34, 34],
  'y': [0, 0, 34, 34, 34, 34, 30, 2, 2, 36, 28],
  'z': [0, 0, 62, 2, 4, 8, 16, 32, 32, 32, 62],
  '{': [8, 16, 16, 8, 16, 16, 8, 0, 0, 0, 0],
  '|': [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8],
  '}': [16, 8, 8, 16, 8, 8, 16, 0, 0, 0, 0],
  '~': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  '—': [0, 0, 0, 63, 0, 0, 0, 0, 0, 0, 0],
  '–': [0, 0, 0, 31, 0, 0, 0, 0, 0, 0, 0],
  '…': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  '€': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  '£': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  '$': [8, 20, 62, 20, 62, 20, 8, 20, 62, 20, 8],
};

const FONT_WIDTH = 7;
const FONT_HEIGHT = 11;
const CHAR_SPACING = 1;
const LINE_SPACING = 2;

// ============================================================
// Canvas & Drawing
// ============================================================
const WIDTH = 1024;
const HEIGHT = 1024;
const MARGIN = 48;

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
  const glyph = FONT_7x11[ch] || FONT_7x11[' '];
  const [r, g, b] = color;
  for (let gy = 0; gy < FONT_HEIGHT; gy++) {
    const row = glyph[gy];
    for (let gx = 0; gx < FONT_WIDTH; gx++) {
      // Check bit from MSB (bit 6) to LSB (bit 0) for 7-bit wide glyph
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
  for (const ch of text) {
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

// Word-wrap text within a column, returns the final y position
function drawWrappedText(
  text: string,
  x: number,
  y: number,
  scale: number,
  color: [number, number, number],
  colWidth: number,
  lineHeight: number
): number {
  const words = text.split(' ');
  let line = '';
  let currentY = y;

  for (const word of words) {
    const testLine = line + (line ? ' ' : '') + word;
    if (getTextWidth(testLine, scale) > colWidth) {
      if (line) {
        drawText(line, x, currentY, scale, color, colWidth);
        currentY += lineHeight;
      }
      line = word;
    } else {
      line = testLine;
    }
  }
  if (line) {
    drawText(line, x, currentY, scale, color, colWidth);
    currentY += lineHeight;
  }
  return currentY;
}

// Draw centered text that auto-scales down to fit within content width
function drawCenteredAutoScale(
  text: string,
  y: number,
  maxScale: number,
  color: [number, number, number],
  contentWidth: number
): { scale: number; height: number } {
  for (let scale = maxScale; scale >= 1; scale--) {
    const w = getTextWidth(text, scale);
    if (w <= contentWidth) {
      const x = MARGIN + (contentWidth - w) / 2;
      drawText(text, x, y, scale, color);
      return { scale, height: FONT_HEIGHT * scale };
    }
  }
  // Fallback: draw at scale 1 even if it overflows (shouldn't happen with reasonable text)
  const x = MARGIN + (contentWidth - getTextWidth(text, 1)) / 2;
  drawText(text, x, y, 1, color);
  return { scale: 1, height: FONT_HEIGHT };
}

// Draw multi-line centered text (e.g., markets strip split into two lines)
function drawCenteredMultiLine(
  lines: string[],
  y: number,
  maxScale: number,
  color: [number, number, number],
  contentWidth: number,
  lineGap: number = 4
): number {
  // Find max scale that fits all lines
  let bestScale = maxScale;
  for (let scale = maxScale; scale >= 1; scale--) {
    let allFit = true;
    for (const line of lines) {
      if (getTextWidth(line, scale) > contentWidth) {
        allFit = false;
        break;
      }
    }
    if (allFit) {
      bestScale = scale;
      break;
    }
  }
  let currentY = y;
  for (const line of lines) {
    const w = getTextWidth(line, bestScale);
    const x = MARGIN + (contentWidth - w) / 2;
    drawText(line, x, currentY, bestScale, color);
    currentY += FONT_HEIGHT * bestScale + lineGap;
  }
  return currentY;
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

  const contentWidth = WIDTH - 2 * MARGIN;

  // --- Masthead ---
  const mastheadText = "29 NOVEMBER 2026 — WORLD IN BRIEF";
  const mastheadScale = 3;
  const mastheadWidth = getTextWidth(mastheadText, mastheadScale);
  const mastheadX = MARGIN + (contentWidth - mastheadWidth) / 2;
  drawText(mastheadText, mastheadX, y, mastheadScale, black);
  y += FONT_HEIGHT * mastheadScale + 8;

  // Masthead underline
  drawLine(MARGIN, y, WIDTH - MARGIN, y, accentRed, 3);
  y += 14;

  // --- Big Story Headline (scale 2 fits within margins) ---
  const headlineText = "IRAN 'USED STARLINK' IN ATTACKS ON US FORCES";
  const headlineScale = 2;
  const headlineWidth = getTextWidth(headlineText, headlineScale);
  const headlineX = MARGIN + (contentWidth - headlineWidth) / 2;
  drawText(headlineText, headlineX, y, headlineScale, black);
  y += FONT_HEIGHT * headlineScale + 8;

  // Deck line — auto-scale down to fit content width
  const deckText = "Pentagon confirms satellite terminals traced to Revolutionary Guard units";
  const deckResult = drawCenteredAutoScale(deckText, y, 2, darkGray, contentWidth);
  y += deckResult.height + 20;

  // Divider line
  drawLine(MARGIN, y, WIDTH - MARGIN, y, mediumGray, 2);
  y += 18;

  // --- Three Columns ---
  const colGap = 24;
  const colWidth = Math.floor((WIDTH - 2 * MARGIN - 2 * colGap) / 3);
  const colX = [MARGIN, MARGIN + colWidth + colGap, MARGIN + 2 * (colWidth + colGap)];

  const columnStories = [
    {
      headline: "SPAIN VOTES AS EUROPE HOLDS ITS BREATH",
      body: "Madrid — Spaniards went to the polls Sunday in a snap general election that has left the continent on edge. With no party expected to secure an outright majority, weeks of coalition wrangling lie ahead. Prime Minister Sanchez's Socialists and the opposition People's Party are locked in a statistical dead heat, while far-right Vox and the leftist Sumar bloc could hold the keys to power. Brussels is watching closely: migration policy, fiscal rules, and support for Ukraine all hang in the balance. Turnout topped 70 percent by early evening, the highest in a decade. 'This is not just about Spain,' said one EU diplomat. 'It's a test of whether the centre can still hold.' Analysts say a hung parliament would force unprecedented cross-ideological talks. The Socialists may need support from Catalan and Basque parties, reviving tensions over regional autonomy. Business groups warn of policy paralysis; markets dipped on Friday. Polling stations close at 8 p.m. local time; exit polls follow immediately."
    },
    {
      headline: "BLAST KILLS 10 CHILDREN (Kabul school)",
      body: "Kabul — A suicide bomber struck a girls' primary school in the capital's Dasht-e-Barchi district Monday morning, killing at least ten children and wounding twenty more. The Islamic State's Khorasan branch claimed responsibility within hours. The Taliban government vowed a sweeping crackdown on IS-K cells, deploying additional checkpoints across the city. The United Nations condemned the 'heinous attack on education and the most vulnerable.' The neighborhood, home to the Hazara minority, has been targeted repeatedly in recent years. Parents gathered at the site in anguish, clutching backpacks and shoes recovered from the rubble. 'They came to learn,' said one father. 'Not to die.' The attack came days after the Taliban announced a new security operation. Aid groups warn that schools are becoming frontlines. The UN mission in Afghanistan called for an independent investigation. Survivors were rushed to Emergency Hospital; doctors report critical head and shrapnel injuries."
    },
    {
      headline: "VISA CURBS HIT HIRING (US)",
      body: "Washington — New H-1B restrictions took effect Friday, slashing approval rates for specialty-occupation visas by an estimated forty percent in the first quarter. Tech startups, already reeling from a funding drought, warn of a looming talent exodus. 'We're losing PhD candidates to Canada and the EU,' said the founder of an AI firm in Austin. Universities say research partnerships with foreign labs are at risk as visiting scholars face months-long delays. The administration argues the rules protect domestic wages; critics counter they undermine the innovation pipeline that built Silicon Valley. A bipartisan group of senators has introduced legislation to raise the annual cap, but passage before the recess looks unlikely. The Labor Department also tightened prevailing-wage rules, raising costs for employers. Indian IT firms, the largest users of H-1B, saw shares drop. Immigration lawyers report a surge in O-1 and L-1 visa inquiries as alternatives. The cap for fiscal year 2027 remains at 85,000."
    }
  ];

  const headlineScaleCol = 2;
  const bodyScale = 1;
  const lineHeight = Math.ceil(FONT_HEIGHT * bodyScale) + LINE_SPACING;
  const colYStart = y;

  let maxColBottom = 0;

  for (let i = 0; i < 3; i++) {
    let colY = colYStart;
    const story = columnStories[i];
    const cx = colX[i];

    // Column headline
    drawText(story.headline, cx, colY, headlineScaleCol, black, colWidth);
    colY += FONT_HEIGHT * headlineScaleCol + 10;

    // Column body (word wrap)
    colY = drawWrappedText(story.body, cx, colY, bodyScale, darkGray, colWidth, lineHeight);

    if (colY > maxColBottom) maxColBottom = colY;
  }

  // --- ALSO TODAY section (two columns of briefs) ---
  let alsoY = maxColBottom + 20;
  drawLine(MARGIN, alsoY, WIDTH - MARGIN, alsoY, accentBlue, 2);
  alsoY += 14;

  const alsoLabel = "ALSO TODAY";
  const alsoLabelWidth = getTextWidth(alsoLabel, 2);
  const alsoLabelX = MARGIN + (contentWidth - alsoLabelWidth) / 2;
  drawText(alsoLabel, alsoLabelX, alsoY, 2, black);
  alsoY += FONT_HEIGHT * 2 + 10;

  const briefs = [
    "Musk 'enraged' by Starlink reports",
    "Brussels watches Spanish coalition talks",
    "Taliban orders school investigation",
    "Universities warn of talent exodus",
    "Business groups urge visa rethink",
    "Exit polls due 8 p.m. local time",
    "Gold hits six-month high on safe-haven bid",
    "Oil steadies after OPEC+ delay hints",
  ];

  // Two-column layout for briefs
  const briefColWidth = Math.floor((contentWidth - 20) / 2);
  const briefColX = [MARGIN, MARGIN + briefColWidth + 20];
  const briefScale = 1;
  const briefLineHeight = Math.ceil(FONT_HEIGHT * briefScale) + LINE_SPACING;

  for (let col = 0; col < 2; col++) {
    let briefY = alsoY;
    const cx = briefColX[col];
    const startIdx = col * 4;
    for (let i = 0; i < 4; i++) {
      const idx = startIdx + i;
      if (idx < briefs.length) {
        drawText(briefs[idx], cx, briefY, briefScale, darkGray, briefColWidth);
        briefY += briefLineHeight;
      }
    }
    if (briefY > alsoY) alsoY = briefY;
  }

  alsoY += 10;
  drawLine(MARGIN, alsoY, WIDTH - MARGIN, alsoY, accentBlue, 2);
  alsoY += 16;

  // --- MARKETS strip (two lines, auto-scaled) ---
  const marketsLines = [
    "S&P 500 6,842.11   |   NASDAQ 23,118.42",
    "GOLD $4,128.60   |   BRENT $71.30"
  ];
  alsoY = drawCenteredMultiLine(marketsLines, alsoY, 2, black, contentWidth, 6);

  alsoY += 8;
  drawLine(MARGIN, alsoY, WIDTH - MARGIN, alsoY, accentBlue, 2);

  // --- Footer line ---
  drawLine(MARGIN, HEIGHT - MARGIN, WIDTH - MARGIN, HEIGHT - MARGIN, mediumGray, 1);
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