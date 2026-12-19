/**
 * Custom shapes for the side-bore Unlevel Alpha: the same sizing rules as the CAD template, in millimeters.
 * Mirrors crimp_forge `priv/cad/alpha_shapes.scad` and `CrimpForge.Cad.BlockShape`; change all three together.
 * Art outlines and glyphs come from the generated blockShapeArt.js. Coordinates are +Y up, centered on the cord line.
 */

import { LABEL_FONT } from './blockShapeArt.js';

export const BLOCK_SHAPES = [
  { id: 'classic', label: 'Classic' },
  { id: 'cassette', label: 'Cassette' },
  { id: 'yeti', label: 'Yeti' },
];

export const LABEL_MAX_CHARS = 12;
export const DEFAULT_LABEL = 'SIDE A';
/** Below this capital height the letter strokes get thinner than one printed line */
export const LABEL_MIN_CAP_MM = 4.5;

const LABEL_UNSUPPORTED = /[^A-Z0-9 &!?.'+#/-]/g;
const LABEL_SPACING = 1.05;
const LABEL_MAX_CAP_MM = 7;
const LABEL_PAD_X = 2.5;

const OUTER_WALL = 9;
const SIDE_WALL = 18;
const MIDDLE_GAP = 25;
const RIB = 2.8;
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const DEFAULT_SIDE = {
  offsetsFromMiddleMm: { index: -8, middle: 0, ring: -5, pinky: -20 },
  widthsMm: { index: 19, middle: 20.5, ring: 19, pinky: 16 },
};

const sum = (list) => list.reduce((a, b) => a + b, 0);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Uppercases and drops what we can't print. `dropped` is true when a character was removed. */
export function cleanLabel(raw) {
  const upper = String(raw ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s/g, ' ')
    .replace(/[a-z]/g, (c) => c.toUpperCase());
  const text = upper.replace(LABEL_UNSUPPORTED, '');
  return { text: text.slice(0, LABEL_MAX_CHARS), dropped: text !== upper };
}

/** The label as it prints: single spaces, none at the ends. */
export function finalLabel(text) {
  return cleanLabel(text).text.replace(/ +/g, ' ').trim();
}

export function normalizeBlockConfig(raw) {
  const shape = BLOCK_SHAPES.some((s) => s.id === raw?.shape) ? raw.shape : 'classic';
  const labelText = typeof raw?.labelText === 'string' ? cleanLabel(raw.labelText).text : DEFAULT_LABEL;
  return { shape, labelText };
}

function readSide(side) {
  const ok =
    FINGERS.every((f) => Number.isFinite(side?.widthsMm?.[f])) &&
    ['index', 'ring', 'pinky'].every((f) => Number.isFinite(side?.offsetsFromMiddleMm?.[f]));
  const src = ok ? side : DEFAULT_SIDE;
  const offsets = FINGERS.map((f) => (f === 'middle' ? 0 : clamp(src.offsetsFromMiddleMm[f], -45, 10)));
  const longest = Math.max(...offsets);
  return {
    widths: FINGERS.map((f) => clamp(src.widthsMm[f], 7, 34)),
    drops: offsets.map((o) => longest - o),
  };
}

/** Pad widths after the tight-crimp trim (alpha_common.scad crimp_adjusted_widths) */
function padWidths([index, middle, ring, pinky]) {
  const mid = clamp(middle - 12, 0, middle * 0.15);
  const rng = clamp(ring - 12, 0, ring * 0.1);
  const outer = index + pinky + mid + rng;
  const indexPad = Math.min(Math.max((outer + (ring - rng) - (middle - mid)) / 2, index), outer - pinky);
  return [indexPad, middle - mid, ring - rng, outer - indexPad];
}

/** Ink width of the label in font units, plus each glyph's x, laid out like OpenSCAD's text() */
function layoutLabel(text) {
  const { glyphs, kern } = LABEL_FONT;
  let x = 0;
  const placed = [...text].map((ch, i, all) => {
    const at = x;
    x += (glyphs[ch][0] + (kern[ch + all[i + 1]] ?? 0)) * LABEL_SPACING;
    return { ch, x: at };
  });
  const first = glyphs[text[0]][1];
  const last = placed.at(-1);
  return { placed, inkStart: first, inkWidth: last.x + glyphs[last.ch][2] - first };
}

/**
 * Everything the preview draws, in mm. `handSpec` is the order payload (`byHand` when both hands were scanned,
 * otherwise one hand that we mirror); a missing or broken scan falls back to a typical hand.
 */
export function blockGeometry(handSpec, rawConfig) {
  const { shape, labelText } = normalizeBlockConfig(rawConfig);
  const both = handSpec?.byHand?.left && handSpec?.byHand?.right;
  const left = readSide(both ? handSpec.byHand.left : handSpec);
  const right = readSide(both ? handSpec.byHand.right : handSpec);
  const leftPads = padWidths(left.widths);
  const rightPads = padWidths(right.widths);

  const pocketW = Math.max(sum(left.widths), sum(right.widths));
  const pocketH = 2 * Math.max(...left.drops, ...right.drops) + MIDDLE_GAP;
  const edges = [0, 1, 2, 3, 4].map((i) => sum(leftPads.slice(0, i)) - sum(leftPads) / 2);
  const ledgeBase = pocketH / 2 - Math.max(...left.drops);
  const ledgeY = (a, b) =>
    Math.max(
      ...left.drops
        .filter((_, i) => (i === 0 || edges[i] < b) && (i === 3 || edges[i + 1] > a))
        .map((drop) => ledgeBase + drop),
    );

  const geo = {
    shape,
    pocketW,
    boreX: (pocketW + SIDE_WALL) / 2,
    cornerR: shape === 'cassette' ? 4 : 10,
    pocket: pocketOutline({ pocketW, pocketH, left, leftPads, right, rightPads }),
  };

  let halfNeeded = 0;
  if (shape === 'cassette') {
    const x0 = -(pocketW / 2 + 8);
    const x1 = edges[3] - 3;
    const yMin = Math.max(18.2, ledgeY(x0, x1) + RIB);
    halfNeeded = yMin + 12 + 3;
    geo.label = { x0, x1, yMin };
  } else if (shape === 'yeti') {
    geo.faceDx = Math.min(0, Math.max(-8, 34 - (pocketW / 2 + SIDE_WALL), edges[3] - 17.9));
    halfNeeded = Math.max(
      ledgeY(geo.faceDx - 17.8, geo.faceDx + 17.8) + RIB + 18.3,
      ledgeY(geo.faceDx - 30, geo.faceDx - 17.8) + RIB + 17,
    );
  }
  geo.blockW = pocketW + 2 * (SIDE_WALL + (shape === 'cassette' ? 7 : 0));
  geo.blockH = 2 * Math.max(pocketH / 2 + OUTER_WALL, halfNeeded);

  // The yeti's horns stick out past the block
  geo.overallW = geo.blockW + (shape === 'yeti' ? 4.4 : 0);
  geo.overallH = geo.blockH + (shape === 'yeti' ? 5.73 : 0);

  if (shape === 'cassette') {
    const y1 = geo.blockH / 2 - 3;
    const y0 = Math.max(geo.label.yMin, y1 - 15);
    geo.label = { x0: geo.label.x0, x1: geo.label.x1, y0, y1, ...fitLabel(finalLabel(labelText), geo.label, y1 - y0) };
    geo.tapeHeadScale = Math.min(1, (geo.blockW / 2 - 11) / 30);
  } else if (shape === 'yeti') {
    geo.hornScale = Math.min(1, (geo.blockW / 2 + 2.2 - 8) / 41.1);
    const topFurFits = geo.blockH / 2 >= 42.5 || geo.boreX >= 35.9 - geo.faceDx;
    geo.furYs = [20, -14.5, -24].filter((y) => Math.abs(y) <= geo.blockH / 2 - 12 && (y < 0 || topFurFits));
  }
  return geo;
}

function fitLabel(text, { x0, x1 }, plateH) {
  if (!text) return { text, fits: true, capMm: 0, scale: 0, placed: [], originX: 0 };
  const { placed, inkStart, inkWidth } = layoutLabel(text);
  const widthCap = ((x1 - x0 - 2 * LABEL_PAD_X) / inkWidth) * LABEL_FONT.cap;
  const capMm = Math.min(LABEL_MAX_CAP_MM, plateH - 4.8, widthCap);
  const scale = capMm / LABEL_FONT.cap;
  return {
    text,
    fits: widthCap >= LABEL_MIN_CAP_MM,
    capMm,
    scale,
    placed,
    originX: (x0 + x1) / 2 - (inkStart + inkWidth / 2) * scale,
  };
}

/** Pocket outline as points: Left hand's ledges along the top, Right hand's along the bottom, Index on the left for both */
function pocketOutline({ pocketW, pocketH, left, leftPads, right, rightPads }) {
  const ledges = (pads, drops) => {
    const base = pocketH / 2 - Math.max(...drops);
    let x = -sum(pads) / 2;
    return pads.map((w, i) => {
      // The end ledges run out to the side walls
      const a = i === 0 ? -pocketW / 2 : x;
      x += w;
      return [a, i === 3 ? pocketW / 2 : x, base + drops[i]];
    });
  };
  const corners = (list) =>
    list.flatMap(([a, b, y]) => [
      [a, y],
      [b, y],
    ]);
  const top = corners(ledges(leftPads, left.drops));
  const bottom = corners(ledges(rightPads, right.drops))
    .map(([x, y]) => [x, -y])
    .reverse();
  const points = [...top, ...bottom].filter(
    ([x, y], i, all) => i === 0 || Math.hypot(x - all[i - 1][0], y - all[i - 1][1]) > 0.011,
  );
  return roundCorners(dropCollinear(points), pocketW);
}

function dropCollinear(points) {
  return points.filter((p, i, all) => {
    const a = all.at(i - 1);
    const b = all[(i + 1) % all.length];
    return !((a[0] === p[0] && p[0] === b[0]) || (Math.abs(a[1] - p[1]) < 0.011 && Math.abs(p[1] - b[1]) < 0.011));
  });
}

/** Rounds a clockwise, axis-aligned outline: 3 mm in the four end corners, 2 mm over steps, 0.5 mm inside them */
function roundCorners(points, pocketW) {
  const out = [];
  points.forEach((p, i) => {
    const a = points.at(i - 1);
    const b = points[(i + 1) % points.length];
    const din = [Math.sign(p[0] - a[0]), Math.sign(p[1] - a[1])];
    const dout = [Math.sign(b[0] - p[0]), Math.sign(b[1] - p[1])];
    const overStep = din[0] * dout[1] - din[1] * dout[0] > 0;
    const r = overStep ? 2 : Math.abs(Math.abs(p[0]) - pocketW / 2) < 0.001 ? 3 : 0.5;
    const riserIn = Math.abs(din[1]) > 0;
    const riser = riserIn ? Math.abs(p[1] - a[1]) : Math.abs(b[1] - p[1]);
    // A riser shorter than the radius keeps only the last part of the arc
    const down = Math.min(r, riser);
    const along = Math.sqrt(Math.max(0, r * r - (r - down) ** 2));
    const [lead, trail] = riserIn ? [down, along] : [along, down];
    const center = riserIn ? [p[0] + dout[0] * along, p[1] - din[1] * r] : [p[0] - din[0] * along, p[1] + dout[1] * r];
    const start = [p[0] - din[0] * lead, p[1] - din[1] * lead];
    const end = [p[0] + dout[0] * trail, p[1] + dout[1] * trail];
    const a0 = Math.atan2(start[1] - center[1], start[0] - center[0]);
    let sweep = Math.atan2(end[1] - center[1], end[0] - center[0]) - a0;
    if (sweep > Math.PI) sweep -= 2 * Math.PI;
    if (sweep < -Math.PI) sweep += 2 * Math.PI;
    for (let k = 0; k <= 6; k += 1) {
      const t = a0 + (sweep * k) / 6;
      out.push([center[0] + r * Math.cos(t), center[1] + r * Math.sin(t)]);
    }
  });
  return out;
}
