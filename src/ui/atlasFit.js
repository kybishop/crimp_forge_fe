// Which Atlas layouts we can build for a given hand. Mirrors `estimated_atlas_bbox_mm/3` in the backend's
// lib/crimp_forge/cad/geometry.ex, which re-checks every order; tests/fixtures/atlas_fit.json holds its answers.

const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const MAX_PAIR_W = 330;
const MAX_PAIR_H = 310;
const GAP = 6;
const SLACK = 0.5;
const BOLT_R = 7.8;

export const ATLAS_SLOPER_ANGLES = [20, 24, 30];

const round2 = (n) => Math.round(n * 100) / 100;

// Both measured hands when we have them (the board is sized for the larger), else the single hand.
// Null without a usable scan: nothing is limited until we know the hand.
function handsFrom(metrics) {
  const perHand = metrics?.multiShot?.perHand || metrics?.byHand;
  const sources = perHand?.left && perHand?.right ? [perHand.left, perHand.right] : [metrics];
  const hands = sources.map((src) => ({
    offsets: FINGERS.map((f) => (f === 'middle' ? 0 : round2(Number(src?.offsetsFromMiddleMm?.[f] ?? NaN)))),
    widths: FINGERS.map((f) => round2(Number(src?.widthsMm?.[f] ?? NaN))),
  }));
  return hands.every((h) => [...h.offsets, ...h.widths].every(Number.isFinite)) ? hands : null;
}

function indexPadWidth([index, middle, ring, pinky]) {
  const midTrim = Math.max(0, Math.min(middle * 0.15, middle - 12));
  const ringTrim = Math.max(0, Math.min(ring * 0.1, ring - 12));
  const outer = index + pinky + midTrim + ringTrim;
  const centred = (outer + (ring - ringTrim) - (middle - midTrim)) / 2;
  return Math.min(Math.max(centred, index), outer - pinky);
}

function topSlotHeight({ type, angle }) {
  if (type === 'jug') return 24;
  if (type === 'flat') return 8.5;
  const rad = (angle * Math.PI) / 180;
  return (45 - 5.5 - 0.4) * Math.tan(rad) + 5.5 / Math.cos(rad) + 2.5;
}

function halfSize(hands, cfg) {
  const drops = hands.map((h) => h.offsets.map((o) => Math.max(...h.offsets) - o));
  const maxDrops = drops.map((d) => Math.max(...d));
  const maxDrop = Math.max(...maxDrops);
  const span = Math.max(...hands.map((h) => h.widths.reduce((a, w) => a + w, 0)));
  const pocketH = maxDrop + Math.max(14.5, 0.69 * Math.max(...hands.map((h) => h.widths[1])));

  // How far the lower shelf rises above the bottom bolts decides how tall the bottom rail must be
  const lip = Math.max(...[cfg.t2_left, cfg.t2_right].map((s) => Math.min(2, s.depth * 0.2)));
  const indexRise = Math.min(...drops.map((d, i) => maxDrops[i] - d[0]));
  const middleRise = Math.min(...drops.map((d, i) => maxDrops[i] - d[1]));
  const wideIndex = Math.min(...hands.map((h) => indexPadWidth(h.widths))) >= 2 * (BOLT_R + lip + 1.5);
  const arch = maxDrop * 0.78;
  const archRatio = Math.min(span / 2, BOLT_R + lip) / (span / 2);
  const rise = {
    stepped: wideIndex ? indexRise : Math.min(indexRise, middleRise),
    rounded: Math.max(0, arch - Math.max(0, Math.min(6.5, arch - 2)) * archRatio * archRatio),
    flat: maxDrop * 0.6,
    pockets: maxDrop * 0.6,
  };
  const shelfRise = Math.min(rise[cfg.t2_left.profile], rise[cfg.t2_right.profile]);
  const bottomRail = Math.max(12, 2 * BOLT_R + lip + 8 - shelfRise);

  const top = Math.max(topSlotHeight(cfg.top_left), topSlotHeight(cfg.top_right));
  return { w: 33 + 2 * span, h: bottomRail + 2 * pocketH + 37 + top };
}

/** Whether we can build this layout for the scanned hand. Always true without a scan. */
export function atlasFits(metrics, cfg) {
  const hands = handsFrom(metrics);
  if (!hands) return true;
  const half = halfSize(hands, cfg);
  const w = half.w + SLACK / 2;
  const h = half.h + SLACK / 2;
  const eps = 1e-6;
  return (
    (2 * h + GAP <= MAX_PAIR_W + eps && w <= MAX_PAIR_H + eps) ||
    (2 * w + GAP <= MAX_PAIR_W + eps && h <= MAX_PAIR_H + eps)
  );
}

// Every version of a hold from the one picked down to the smallest
function easedVersions(key, slot) {
  if (key.startsWith('t2_')) return slot.profile === 'flat' ? [slot] : [slot, { ...slot, profile: 'flat' }];
  if (slot.type === 'flat') return [slot];
  const gentler = slot.type === 'sloper' ? ATLAS_SLOPER_ANGLES.filter((a) => a < slot.angle).reverse() : [];
  return [slot, ...gentler.map((angle) => ({ ...slot, angle })), { ...slot, type: 'flat' }];
}

// Eases a left/right pair, each hold judged on its own: only the bigger of the two sets the board height
function easePair(metrics, cfg, keys) {
  const next = { ...cfg };
  for (const key of keys) {
    const other = keys.find((k) => k !== key);
    const versions = easedVersions(key, cfg[key]);
    const smallestOther = easedVersions(other, cfg[other]).at(-1);
    next[key] =
      versions.find((slot) => atlasFits(metrics, { ...cfg, [other]: smallestOther, [key]: slot })) || versions.at(-1);
  }
  return next;
}

const TOPS = ['top_left', 'top_right'];
const LOWERS = ['t2_left', 't2_right'];

/**
 * The closest layout to `cfg` we can build for this hand. Eases the top holds first, and the lower
 * ones only if that isn't enough. `buildable` is false when even the smallest layout is too big.
 */
export function fitAtlasConfig(metrics, cfg) {
  if (atlasFits(metrics, cfg)) return { config: cfg, buildable: true };

  const easedTops = easePair(metrics, cfg, TOPS);
  if (atlasFits(metrics, easedTops)) return { config: easedTops, buildable: true };

  const { t2_left, t2_right } = easePair(metrics, easedTops, LOWERS);
  const config = easePair(metrics, { ...cfg, t2_left, t2_right }, TOPS);
  return atlasFits(metrics, config) ? { config, buildable: true } : { config: cfg, buildable: false };
}
