/**
 * Minimal, zero-dependency ISO/IEC 18004 QR Code (Byte mode, ECC Level L, Versions 1–6)
 * SVG renderer for CrimpForge's desktop-to-phone handoff.
 *
 * Supports UTF-8 URLs up to 134 bytes (Version 6-L), which easily covers CrimpForge URLs.
 */

// Galois Field GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

/**
 * Version specs for ECC Level L (Versions 1–6).
 * Format: { version, size, totalDataCodewords, ecPerBlock, blocks, alignCenters }
 */
const VERSION_SPECS_L = [
  { version: 1, size: 21, totalDataCodewords: 19, ecPerBlock: 7, blocks: 1, alignCenters: [] },
  { version: 2, size: 25, totalDataCodewords: 34, ecPerBlock: 10, blocks: 1, alignCenters: [6, 18] },
  { version: 3, size: 29, totalDataCodewords: 55, ecPerBlock: 15, blocks: 1, alignCenters: [6, 22] },
  { version: 4, size: 33, totalDataCodewords: 80, ecPerBlock: 20, blocks: 1, alignCenters: [6, 26] },
  { version: 5, size: 37, totalDataCodewords: 108, ecPerBlock: 26, blocks: 1, alignCenters: [6, 30] },
  { version: 6, size: 41, totalDataCodewords: 136, ecPerBlock: 18, blocks: 2, alignCenters: [6, 34] },
];

function selectVersion(byteLen) {
  // Byte mode overhead: 4-bit mode indicator + 8-bit length = 12 bits -> need (byteLen + 2) codewords
  const needed = Math.ceil((4 + 8 + byteLen * 8) / 8);
  for (const spec of VERSION_SPECS_L) {
    if (needed <= spec.totalDataCodewords) return spec;
  }
  return null;
}

function encodeDataCodewords(bytes, totalDataCodewords) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1-9)
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const maxBits = totalDataCodewords * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(totalDataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out[byteIdx++] = b;
  }

  // Pad codewords alternating 0xEC, 0x11
  const padBytes = [0xec, 0x11];
  let p = 0;
  while (byteIdx < totalDataCodewords) {
    out[byteIdx++] = padBytes[p++ & 1];
  }
  return out;
}

function buildFinalBitStream(dataCodewords, spec) {
  const blockLen = spec.totalDataCodewords / spec.blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataCodewords.subarray(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }

  const interleaved = [];
  for (let i = 0; i < blockLen; i++) {
    for (let b = 0; b < spec.blocks; b++) interleaved.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) interleaved.push(ecBlocks[b][i]);
  }

  const bits = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i--) bits.push((byte >>> i) & 1);
  }
  // Remainder bits (Versions 2-6 need 7 trailing 0 bits)
  if (spec.version >= 2) {
    for (let i = 0; i < 7; i++) bits.push(0);
  }
  return bits;
}

function computeFormatBits(eccLevelBits, maskPattern) {
  const data = (eccLevelBits << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function buildQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const spec = selectVersion(bytes.length);
  if (!spec) return null;

  const { size, alignCenters } = spec;
  const dataCodewords = encodeDataCodewords(bytes, spec.totalDataCodewords);
  const bitStream = buildFinalBitStream(dataCodewords, spec);

  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));
  const baseModules = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    isFunction[r][c] = 1;
    baseModules[r][c] = dark ? 1 : 0;
  };

  // Finder patterns + separators
  const drawFinder = (topR, topC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = topC + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (isBorder || isInner));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns (Versions 2-6)
  if (alignCenters.length > 0) {
    for (const rCenter of alignCenters) {
      for (const cCenter of alignCenters) {
        // Skip overlaps with the 3 finder patterns
        if (
          (rCenter <= 8 && cCenter <= 8) ||
          (rCenter <= 8 && cCenter >= size - 9) ||
          (rCenter >= size - 9 && cCenter <= 8)
        ) {
          continue;
        }
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(rCenter + dr, cCenter + dc, dist !== 1);
          }
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module

  // Place data bits in 2-column upward/downward zigzag
  let bitIdx = 0;
  let goingUp = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = goingUp ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (isFunction[r][c]) continue;
        baseModules[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
      }
    }
    goingUp = !goingUp;
  }

  const maskFns = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  const writeFormat = (grid, maskIdx) => {
    // ECC Level L = 01
    const fmt = computeFormatBits(0b01, maskIdx);
    const bit = (i) => (fmt >>> i) & 1;

    // Around top-left finder
    for (let i = 0; i <= 5; i++) grid[8][i] = bit(14 - i);
    grid[8][7] = bit(8);
    grid[8][8] = bit(7);
    grid[7][8] = bit(6);
    for (let i = 0; i <= 5; i++) grid[5 - i][8] = bit(5 - i);

    // Bottom-left & top-right
    for (let i = 0; i <= 6; i++) grid[size - 1 - i][8] = bit(14 - i);
    for (let i = 0; i <= 7; i++) grid[8][size - 8 + i] = bit(7 - i);
  };

  const evaluatePenalty = (grid) => {
    let penalty = 0;
    // Rule 1: 5+ consecutive same-color modules in rows/cols
    for (let r = 0; r < size; r++) {
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (grid[r][c] === grid[r][c - 1]) {
          runLen++;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (grid[r][c] === grid[r - 1][c]) {
          runLen++;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runLen = 1;
        }
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = grid[r][c];
        if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }
    // Rule 4: dark ratio balance
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) darkCount += grid[r][c];
    }
    const pct = (darkCount * 100) / (size * size);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return penalty;
  };

  let bestGrid = null;
  let bestPenalty = Infinity;

  for (let m = 0; m < 8; m++) {
    const grid = baseModules.map((row, r) => {
      const next = new Uint8Array(row);
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskFns[m](r, c)) {
          next[c] ^= 1;
        }
      }
      return next;
    });
    writeFormat(grid, m);
    const p = evaluatePenalty(grid);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestGrid = grid;
    }
  }

  return bestGrid;
}

/**
 * Renders a crisp scannable QR code SVG string with a standard 4-module quiet zone.
 */
export function renderQrCodeSvg(text, { label = 'QR code to open this page on your phone' } = {}) {
  const matrix = buildQrMatrix(text);
  if (!matrix) return '';

  const size = matrix.length;
  const quiet = 4;
  const total = size + quiet * 2;
  const parts = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  const safeLabel = String(label)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  return `<svg viewBox="0 0 ${total} ${total}" class="phone-handoff__qr-svg" role="img" aria-label="${safeLabel}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff" rx="1.5"/><path d="${parts.join('')}" fill="#0f1318"/></svg>`;
}
