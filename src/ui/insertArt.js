/**
 * The art on the two inserts of a custom shape, in millimeters (+Y up), for the live preview.
 * Mirrors crimp_forge `priv/cad/alpha_insert_art.scad`; change both together (the fixtures in
 * tests/fixtures/block_shapes.json fail the tests when they drift apart).
 *
 * Art is a paint list: each step covers what came before it. `cut` steps are grooves, the others are back at
 * full height. A step is a stroke when it has a `width`, otherwise a filled outline.
 */

/** Full-height border the art keeps from the pocket wall */
export const INSERT_ART_BORDER = 1.6;

/** What each insert is, by shape and depth */
export const INSERT_NAMES = {
  send_fm: { 10: 'The tape', 5: 'The eaten tape' },
  yeti: { 10: 'The throat', 5: 'The mountains' },
};

const LINE = 1.1;

const circle = (x, y, r, from = 0, to = 360) => {
  const steps = Math.max(8, Math.ceil(Math.abs(to - from) / 7.5));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [x + r * Math.cos(t), y + r * Math.sin(t)];
  });
};
const groove = (points, width = LINE) => ({ cut: true, points, width });
const cutOut = (points) => ({ cut: true, points });
const raise = (points, width) => ({ cut: false, points, ...(width ? { width } : {}) });

/** Scale of the reels, and where they sit. The block's floor spindles use the same numbers. */
export function reelLayout({ pocketW, leftLedges, rightLedges }) {
  const k = Math.min(1, pocketW / 44.2);
  const r = 6 * k;
  return { k, r, x: pocketW / 2 - 11.6 * k, leftOpen: r <= Math.min(leftLedges[0], rightLedges[0]) - 13 };
}

function hubs({ k, r, x, leftOpen }) {
  // Six square notches cut outward from each reel
  const notches = [-1, 1].flatMap((s) =>
    [0, 1, 2, 3, 4, 5].map((i) => {
      const t = ((60 * i + 30) * Math.PI) / 180;
      const at = (d, w) => [s * x + d * Math.cos(t) - w * Math.sin(t), d * Math.sin(t) + w * Math.cos(t)];
      const [near, far, half] = [5.5 * k, 8.3 * k, 1.1 * k];
      return cutOut([at(near, -half), at(far, -half), at(far, half), at(near, half)]);
    }),
  );
  return leftOpen ? notches : [...notches, groove(circle(-x, 0, r))];
}

function tape(geo) {
  const reel = reelLayout(geo);
  const { k, x: hx } = reel;
  const endX = hx - 1.2 * k;
  const endR = 10.4 * k;
  const inWindow = ([x, y]) =>
    Math.abs(y) <= endR && (Math.abs(x) <= endX || Math.hypot(Math.abs(x) - endX, y) <= endR);
  const outline = [...circle(endX, 0, endR, -90, 90), ...circle(-endX, 0, endR, 90, 270)];
  // The part of a winding that shows in the window, on the side facing the middle
  const winding = (s, r) => {
    const reach = (Math.asin(endR / r) * 180) / Math.PI;
    return groove(circle(s * hx, 0, r, s < 0 ? -reach : 180 - reach, s < 0 ? reach : 180 + reach).filter(inWindow));
  };

  const room = 2 * hx - 26.1 * k;
  const arcs = room >= 28 ? 4 : room >= 22 ? 3 : room >= 16 ? 2 : 1;
  const ticks = Math.max(0, Math.min(7, Math.floor((room - 3 * (arcs - 1) - 6) / 2.8) + 1));
  const x0 = (13.5 * k + 3 * (arcs - 1) - 12.6 * k) / 2 - (2.8 * (ticks - 1)) / 2;
  return [
    groove([...outline, outline[0]]),
    ...Array.from({ length: arcs }, (_, i) => winding(-1, 13.5 * k + 3 * i)),
    winding(1, 12.6 * k),
    ...Array.from({ length: ticks }, (_, i) => {
      const x = x0 + 2.8 * i;
      return groove(
        [
          [x, -3.4],
          [x, i % 2 === 0 ? 3.4 : 0.4],
        ],
        1.2,
      );
    }),
    ...hubs(reel),
  ];
}

// prettier-ignore
const EATEN = {
  start: [[-20, 3], [-12, 8], [-6, 2], [-11, -6], [-16, -1], [-8, 7], [3, 9], [10, 2], [4, -8], [-2, -2], [6, 6]],
  topLoop: [[15, 11], [24, 19], [33, 27], [35, 18], [26, 15], [21, 24], [27, 29], [31, 21], [34, 11]],
  topFlat: [[15, 9], [24, 10], [33, 9]],
  turn: [[36, 2], [33, -10]],
  bottomLoop: [[24, -14], [22, -23], [29, -29], [35, -23], [29, -16], [22, -18]],
  bottomFlat: [[24, -10]],
  end: [[16, -12], [9, -13], [2, -9], [-6, -9.5], [-14, -9], [-20, -5]],
};

/** Catmull-Rom curve through the points */
function smooth(points, n = 10) {
  const q = [points[0], ...points, points.at(-1)];
  const out = [];
  for (let i = 0; i + 3 < q.length; i += 1) {
    const [a, b, c, d] = q.slice(i, i + 4);
    for (let s = 0; s < n; s += 1) {
      const t = s / n;
      out.push(
        [0, 1].map(
          (j) =>
            (2 * b[j] +
              (c[j] - a[j]) * t +
              (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
              (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) /
            2,
        ),
      );
    }
  }
  return [...out, points.at(-1)];
}

function eatenTape(geo) {
  const reel = reelLayout(geo);
  const { k, r, x: hx } = reel;
  const { pocketW, leftEdges, rightEdges, leftLedges, rightLedges } = geo;
  const place = ([px, py]) => {
    const up = py >= 0;
    const step = (up ? leftEdges : rightEdges)[3];
    const ledge = (up ? leftLedges : rightLedges)[3];
    const x =
      px <= 18.2 ? -hx + ((px + 27.4) * (step + hx)) / 45.6 : step + ((px - 18.2) * (pocketW / 2 - step)) / 20.8;
    const y = Math.abs(py) <= 12.5 ? Math.abs(py) : 12.5 + ((Math.abs(py) - 12.5) * (ledge - 12.5)) / 19.5;
    return [x, up ? y : -y];
  };
  const points = [
    ...EATEN.start,
    ...(leftLedges[3] >= 22 ? EATEN.topLoop : EATEN.topFlat),
    ...EATEN.turn,
    ...(rightLedges[3] >= 22 ? EATEN.bottomLoop : EATEN.bottomFlat),
    ...EATEN.end,
  ];
  return [
    groove(smooth(points.map(place)), 1.3),
    groove(circle(-hx, 0, 10.4 * k)),
    ...[-1, 1].map((s) => raise(circle(s * hx, 0, r + 3.2 * k))),
    ...hubs(reel),
  ];
}

function throat({ pocketW }) {
  const ring = (a, b) => {
    const at = (v) => Math.sign(v) * Math.abs(v) ** (2 / 2.4);
    return groove(circle(0, 0, 1, 0, 360).map(([x, y]) => [a * at(x), b * at(y)]));
  };
  return [
    ring(9.4, 11.3),
    ...[
      [16.5, 13],
      [24.5, 18.5],
      [33, 25],
    ]
      .map(([a, b]) => [(a * pocketW) / 78, b])
      .filter(([a]) => a >= 13)
      .map(([a, b]) => ring(a, b)),
  ];
}

function cave({ pocketW, rightLedges }) {
  const k = Math.min(1, pocketW / 44.2);
  const x = pocketW / 2 - 10.4 * k;
  const w = 13.5 * k;
  const y0 = Math.max(-9.4, 5.5 - rightLedges[3]);
  return { x, outline: [[x - w / 2, y0], [x + w / 2, y0], ...circle(x, 6.6 - w / 2, w / 2, 0, 180)] };
}

function mountains(geo) {
  const { pocketW, pocketH, leftEdges: e, leftLedges } = geo;
  const w = pocketW / 2;
  const [, lm, lr, lp] = leftLedges;
  const m = (e[1] + e[2]) / 2;
  const r = (e[2] + e[3]) / 2;
  const p = (e[3] + w) / 2;
  const { x: c, outline: caveOutline } = cave(geo);
  const s = (c - 15.4 + w) / 52.2;
  const at = (v) => -w + (v + 39) * s;

  const far = [
    [-w - 2, 0],
    [-w + 6, 5.5],
    [Math.min(-w + 15, m - 9), 1.5],
    [m - 4.3, lm - 1.2],
    [m - 0.1, lm - 4.1],
    [m + 4.3, lm - 1.2],
    [e[2] - 0.4, Math.min(lm, lr) - 6.5],
    [r, lr - 1.2],
    [e[3] - 1.6, Math.min(lr, lp) - 8.5],
    [p - 7.2, lp - 8],
    [p - 5.2, lp - 7.6],
    [p, lp - 1.4],
    [p + 5.8, lp - 7.8],
    [w + 2, Math.min(14, lp - 1.4)],
  ];
  const mid = [
    [-w - 2, -6],
    [at(-30), 0],
    [at(-22), -4.6],
    [at(-15.5), -1.6],
    [at(-9.8), -5.4],
    [at(0.5), 1],
    [at(7), -4.6],
    [at(10), -2.6],
    [c - 15.4, -5],
    [c, 14.6],
    [c + 12.4, -1.2],
  ];
  const near = [
    [-w - 2, -13],
    [at(-28), -7.5],
    [at(-19), -9.2],
    [at(-9.5), -8.6],
    [at(0), -6.6],
    [at(8), -10.6],
    [c - 14.6, -13.4],
    [c - 8.1, -11.8],
    [c + 7.4, -11.8],
    [c + 12.4, -13],
  ];
  const land = (ridge) => [[ridge[0][0], -pocketH], ...ridge, [ridge.at(-1)[0], -pocketH]];
  const snow = [
    [p - 4, lp - 6.8],
    [p - 2.2, lp - 5.4],
    [p - 0.5, lp - 7.6],
    [p + 1.4, lp - 5.2],
    [p + 4.4, lp - 6.8],
  ];
  return [
    cutOut([
      [-w, -pocketH / 2],
      [w, -pocketH / 2],
      [w, pocketH / 2],
      [-w, pocketH / 2],
    ]),
    ...[far, mid, near].map((ridge) => raise(land(ridge))),
    raise(circle((e[0] + e[1]) / 2, leftLedges[0] - 8, 6.3)),
    groove(mid),
    raise(land(near)),
    groove(near),
    raise(caveOutline),
    raise([...caveOutline, caveOutline[0]], 3),
    ...(lp >= 24 ? [groove(snow)] : []),
  ];
}

/** `{ art, holes }` for one insert of a custom-shaped block, or null for a classic block */
export function insertDesign(geo, depth) {
  if (geo.shape === 'send_fm') {
    const { r, x, leftOpen } = reelLayout(geo);
    const holes = (leftOpen ? [-1, 1] : [1]).map((s) => circle(s * x, 0, r));
    return { art: depth === 10 ? tape(geo) : eatenTape(geo), holes };
  }
  if (geo.shape === 'yeti') {
    return depth === 10
      ? { art: throat(geo), holes: [[...circle(0, 4.1, 5, 0, 180), ...circle(0, -4.1, 5, 180, 360)]] }
      : { art: mountains(geo), holes: [cave(geo).outline] };
  }
  return null;
}
