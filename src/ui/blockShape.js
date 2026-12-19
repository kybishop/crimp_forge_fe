/**
 * Custom shapes for the side-bore Unlevel Alpha: the same sizing rules as the CAD template, in millimeters.
 * Mirrors crimp_forge `priv/cad/alpha_shapes.scad` and `CrimpForge.Cad.BlockShape`; change all three together.
 * Art outlines come from the generated blockShapeArt.js. Coordinates are +Y up, centered on the cord line.
 */

import { normalizeBlockConfig } from './blockConfig.js';

const OUTER_WALL = 9;
const SIDE_WALL = 18;
const MIDDLE_GAP = 25;
const RIB = 2.8;
const DECK_SIDE_EXTRA = 3.5;
const DECK_BORE_SHIFT = 1.7;
const DECK_KEYS = ['keyRecord', 'keyPlay', 'keyRewind', 'keyForward', 'keyStop', 'keyPause'];
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const DEFAULT_SIDE = {
  offsetsFromMiddleMm: { index: -8, middle: 0, ring: -5, pinky: -20 },
  widthsMm: { index: 19, middle: 20.5, ring: 19, pinky: 16 },
};

const sum = (list) => list.reduce((a, b) => a + b, 0);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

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

/**
 * Everything the preview draws, in mm. `handSpec` is the order payload (`byHand` when both hands were scanned,
 * otherwise one hand that we mirror); a missing or broken scan falls back to a typical hand.
 */
export function blockGeometry(handSpec, rawConfig) {
  const { shape } = normalizeBlockConfig(rawConfig);
  const both = handSpec?.byHand?.left && handSpec?.byHand?.right;
  const left = readSide(both ? handSpec.byHand.left : handSpec);
  const right = readSide(both ? handSpec.byHand.right : handSpec);
  const leftPads = padWidths(left.widths);
  const rightPads = padWidths(right.widths);

  const pocketW = Math.max(sum(left.widths), sum(right.widths));
  const pocketH = 2 * Math.max(...left.drops, ...right.drops) + MIDDLE_GAP;
  const edgesOf = (pads) => [0, 1, 2, 3, 4].map((i) => sum(pads.slice(0, i)) - sum(pads) / 2);
  const ledgesOf = ({ drops }) => drops.map((drop) => pocketH / 2 - Math.max(...drops) + drop);

  const geo = {
    shape,
    pocketW,
    pocketH,
    // Per hand, Index first: where its pads start and end, and how far each ledge is from the cord line
    leftEdges: edgesOf(leftPads),
    rightEdges: edgesOf(rightPads),
    leftLedges: ledgesOf(left),
    rightLedges: ledgesOf(right),
    boreX: (pocketW + SIDE_WALL) / 2,
    cornerR: 10,
    pocket: pocketOutline({ pocketW, pocketH, left, leftPads, right, rightPads }),
  };
  // Pocket edge furthest from the cord line over x in [a, b]: rim art stays outside it
  const ledgeY = (edges, ledges, a, b) =>
    Math.max(...ledges.filter((_, i) => (i === 0 || edges[i] < b) && (i === 3 || edges[i + 1] > a)));
  const leftY = (a, b) => ledgeY(geo.leftEdges, geo.leftLedges, a, b);
  const rightY = (a, b) => ledgeY(geo.rightEdges, geo.rightLedges, a, b);

  let halfNeeded = 0;
  let sideExtra = 0;
  if (shape === 'send_fm') {
    sideExtra = DECK_SIDE_EXTRA;
    geo.boreX += DECK_BORE_SHIFT;
    geo.cornerR = 6;
    const keys = { x0: -(pocketW / 2 + SIDE_WALL + sideExtra) + 4.5, x1: geo.leftEdges[3] - RIB };
    keys.yMin = Math.max(19.8, leftY(keys.x0, keys.x1) + RIB);
    const ventsX = geo.rightEdges[3] - 20.2;
    const lampX = -pocketW / 2 + 4;
    const hasLamp = ventsX - lampX >= 4.5;
    halfNeeded = Math.max(
      keys.yMin + 14,
      rightY(ventsX - 0.8, ventsX + 17.4) + 14.3 + RIB,
      hasLamp ? rightY(lampX - 2.1, ventsX) + 12.1 + RIB : 0,
    );
    geo.deck = { keys, ventsX, lampX: hasLamp ? lampX : null };
  } else if (shape === 'yeti') {
    geo.faceDx = Math.min(0, Math.max(-8, 34 - (pocketW / 2 + SIDE_WALL), geo.leftEdges[3] - 17.9));
    halfNeeded = Math.max(
      leftY(geo.faceDx - 17.8, geo.faceDx + 17.8) + RIB + 18.3,
      leftY(geo.faceDx - 33, geo.faceDx - 17.8) + RIB + 17,
    );
  }
  geo.blockW = pocketW + 2 * (SIDE_WALL + sideExtra);
  geo.blockH = 2 * Math.max(pocketH / 2 + OUTER_WALL, halfNeeded);

  // The yeti's horns stick out past the block
  geo.overallW = geo.blockW + (shape === 'yeti' ? 4.4 : 0);
  geo.overallH = geo.blockH + (shape === 'yeti' ? 5.73 : 0);

  if (shape === 'send_fm') {
    const { keys } = geo.deck;
    keys.y1 = geo.blockH / 2 - 3;
    keys.y0 = Math.max(keys.yMin, keys.y1 - 13.8);
    keys.names = keys.x1 - keys.x0 >= 55.5 ? DECK_KEYS : DECK_KEYS.filter((k) => !/Rewind|Forward/.test(k));
  } else if (shape === 'yeti') {
    geo.hornScale = Math.min(1, (geo.blockW / 2 + 2.2 - 8) / 41.1);
    const topFurFits = geo.blockH / 2 >= 42.5 || geo.boreX >= 35.9 - geo.faceDx;
    geo.furYs = [20, -14.5, -24].filter((y) => Math.abs(y) <= geo.blockH / 2 - 12 && (y < 0 || topFurFits));
  }
  return geo;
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
