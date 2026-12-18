/**
 * Atlas Hangboard — 6-Slot Modular Customizer & 3/4 Oblique 3D SVG Renderer.
 * Front faces down-right from the mounting wall (left side profile + top rail + pocket depths visible).
 * Pure client-side ES module, zero dependencies, 4-point counterbored mount.
 */

import { ATLAS_SLOPER_ANGLES, atlasFits, fitAtlasConfig } from './atlasFit.js';

const ATLAS_STORAGE_KEY = 'crimpforge_atlas_config_v1';
const ATLAS_CUSTOM_STORAGE_KEY = 'crimpforge_atlas_custom_v1';

export function loadSavedAtlasConfig() {
  try {
    const raw = globalThis.localStorage?.getItem(ATLAS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return normalizeAtlasConfig(parsed);
  } catch {
    return null;
  }
}

export function saveAtlasConfig(cfg) {
  try {
    globalThis.localStorage?.setItem(ATLAS_STORAGE_KEY, JSON.stringify(normalizeAtlasConfig(cfg)));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function loadSavedCustomAtlasConfig() {
  try {
    const raw = globalThis.localStorage?.getItem(ATLAS_CUSTOM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return normalizeAtlasConfig(parsed);
  } catch {
    return null;
  }
}

export function saveCustomAtlasConfig(cfg) {
  try {
    globalThis.localStorage?.setItem(ATLAS_CUSTOM_STORAGE_KEY, JSON.stringify(normalizeAtlasConfig(cfg)));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export const ATLAS_SLOT_KEYS = ['top_left', 'top_right', 't1_left', 't1_right', 't2_left', 't2_right'];

export const ATLAS_TOP_TYPES = [
  { id: 'jug', label: 'Incut Jug' },
  { id: 'sloper', label: 'Sloper' },
  { id: 'flat', label: 'Flat Edge' },
];

export { ATLAS_SLOPER_ANGLES };

export const ATLAS_TIER1_DEPTHS = [30, 25, 20, 15, 12, 10];
export const ATLAS_TIER2_DEPTHS = [15, 12, 10, 9, 8, 7, 6];

export const ATLAS_INNER_PROFILES = [
  { id: 'stepped', label: 'Stepped', hint: 'Molded to your 4 finger lengths' },
  { id: 'flat', label: 'Flat', hint: 'Classic level crimp edge' },
  { id: 'rounded', label: 'Rounded', hint: 'Gentle convex arch' },
  { id: 'pockets', label: 'Pockets', hint: '2-finger + mono combo' },
];

export const ATLAS_PRESETS = [
  {
    id: 'all_arounder',
    label: 'All-Arounder',
    config: {
      top_left: { type: 'jug', angle: 24 },
      top_right: { type: 'sloper', angle: 24 },
      t1_left: { depth: 30, profile: 'stepped' },
      t1_right: { depth: 20, profile: 'pockets' },
      t2_left: { depth: 15, profile: 'stepped' },
      t2_right: { depth: 10, profile: 'rounded' },
      mount_hole_count: 4,
    },
  },
  {
    id: 'max_strength',
    label: 'Max Strength',
    config: {
      top_left: { type: 'jug', angle: 24 },
      top_right: { type: 'sloper', angle: 30 },
      t1_left: { depth: 20, profile: 'stepped' },
      t1_right: { depth: 15, profile: 'stepped' },
      t2_left: { depth: 10, profile: 'stepped' },
      t2_right: { depth: 8, profile: 'stepped' },
      mount_hole_count: 4,
    },
  },
  {
    id: 'stepped_and_flat',
    label: 'Stepped + Classic',
    config: {
      top_left: { type: 'jug', angle: 24 },
      top_right: { type: 'sloper', angle: 24 },
      t1_left: { depth: 25, profile: 'stepped' },
      t1_right: { depth: 20, profile: 'flat' },
      t2_left: { depth: 12, profile: 'stepped' },
      t2_right: { depth: 10, profile: 'flat' },
      mount_hole_count: 4,
    },
  },
];

const SLOT_META = {
  top_left: { label: 'Top Left', zone: 'top' },
  top_right: { label: 'Top Right', zone: 'top' },
  t1_left: { label: 'Upper Left', zone: 'tier1' },
  t1_right: { label: 'Upper Right', zone: 'tier1' },
  t2_left: { label: 'Lower Left', zone: 'tier2' },
  t2_right: { label: 'Lower Right', zone: 'tier2' },
};

const DEFAULT_OFFSETS = { index: -8.0, middle: 0.0, ring: -5.0, pinky: -20.0 };
const DEFAULT_WIDTHS = { index: 19.0, middle: 20.5, ring: 19.0, pinky: 16.0 };

// Oblique 3/4 projection: +z protrudes DOWN-RIGHT from the mounting wall (front points toward the right)
const KX = 0.56;
const KY = 0.36;

export function cloneAtlasConfig(cfg) {
  return {
    top_left: { ...cfg.top_left },
    top_right: { ...cfg.top_right },
    t1_left: { ...cfg.t1_left },
    t1_right: { ...cfg.t1_right },
    t2_left: { ...cfg.t2_left },
    t2_right: { ...cfg.t2_right },
    mount_hole_count: 4,
  };
}

export function createDefaultAtlasConfig() {
  return cloneAtlasConfig(ATLAS_PRESETS[0].config);
}

export function normalizeAtlasConfig(raw) {
  const base = createDefaultAtlasConfig();
  if (!raw || typeof raw !== 'object') return base;

  const validTopTypes = new Set(ATLAS_TOP_TYPES.map((t) => t.id));
  const validProfiles = new Set(ATLAS_INNER_PROFILES.map((p) => p.id));

  for (const key of ['top_left', 'top_right']) {
    const slot = raw[key];
    if (slot && typeof slot === 'object') {
      if (validTopTypes.has(slot.type)) base[key].type = slot.type;
      const ang = Number(slot.angle);
      if (ATLAS_SLOPER_ANGLES.includes(ang)) base[key].angle = ang;
    }
  }

  for (const key of ['t1_left', 't1_right']) {
    const slot = raw[key];
    if (slot && typeof slot === 'object') {
      const d = Number(slot.depth);
      if (ATLAS_TIER1_DEPTHS.includes(d)) base[key].depth = d;
      if (validProfiles.has(slot.profile)) base[key].profile = slot.profile;
    }
  }

  for (const key of ['t2_left', 't2_right']) {
    const slot = raw[key];
    if (slot && typeof slot === 'object') {
      const d = Number(slot.depth);
      if (ATLAS_TIER2_DEPTHS.includes(d)) base[key].depth = d;
      if (validProfiles.has(slot.profile)) base[key].profile = slot.profile;
    }
  }

  base.mount_hole_count = 4;
  return base;
}

export function matchAtlasPresetId(cfg) {
  for (const preset of ATLAS_PRESETS) {
    const p = preset.config;
    const match =
      p.top_left.type === cfg.top_left.type &&
      (p.top_left.type !== 'sloper' || p.top_left.angle === cfg.top_left.angle) &&
      p.top_right.type === cfg.top_right.type &&
      (p.top_right.type !== 'sloper' || p.top_right.angle === cfg.top_right.angle) &&
      p.t1_left.depth === cfg.t1_left.depth &&
      p.t1_left.profile === cfg.t1_left.profile &&
      p.t1_right.depth === cfg.t1_right.depth &&
      p.t1_right.profile === cfg.t1_right.profile &&
      p.t2_left.depth === cfg.t2_left.depth &&
      p.t2_left.profile === cfg.t2_left.profile &&
      p.t2_right.depth === cfg.t2_right.depth &&
      p.t2_right.profile === cfg.t2_right.profile;
    if (match) return preset.id;
  }
  return null;
}

export function getTopSlotDepthMm(slotKey, rawCfg, typeOverride = null) {
  const cfg = normalizeAtlasConfig(rawCfg);
  const t1Key = slotKey === 'top_left' ? 't1_left' : 't1_right';
  const colT1Z = Math.max(30, 8 + cfg[t1Key].depth);
  const type = typeOverride || cfg[slotKey]?.type || 'jug';
  return type === 'flat' ? colT1Z : Math.max(colT1Z, 45);
}

export function formatSlotBadge(slotKey, rawCfg) {
  const cfg = normalizeAtlasConfig(rawCfg);
  const s = cfg[slotKey];
  if (!s) return '';
  if (slotKey === 'top_left' || slotKey === 'top_right') {
    if (s.type === 'sloper') return `${s.angle}° Sloper (${getTopSlotDepthMm(slotKey, cfg, 'sloper')}mm)`;
    if (s.type === 'flat') return `Flat Edge (${getTopSlotDepthMm(slotKey, cfg, 'flat')}mm)`;
    return 'Incut Jug';
  }
  const profLabel = ATLAS_INNER_PROFILES.find((p) => p.id === s.profile)?.label || s.profile;
  return `${s.depth} mm · ${profLabel}`;
}

export function formatAtlasSummary(rawCfg) {
  const cfg = normalizeAtlasConfig(rawCfg);
  const top = `${formatSlotBadge('top_left', cfg)} + ${formatSlotBadge('top_right', cfg)}`;
  const t1 = `${cfg.t1_left.depth}/${cfg.t1_right.depth} mm`;
  const t2 = `${cfg.t2_left.depth}/${cfg.t2_right.depth} mm`;
  return `Top: ${top} · Upper: ${t1} · Lower: ${t2}`;
}

function finiteOr(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function getHandGeometry(metrics) {
  const src = metrics?.byHand?.right || metrics?.byHand?.left || metrics;
  const offsets = src?.offsetsFromMiddleMm || DEFAULT_OFFSETS;
  const widths = src?.widthsMm || DEFAULT_WIDTHS;
  const ordered = [
    { id: 'index', off: finiteOr(offsets.index, -8), w: clamp(finiteOr(widths.index, 19), 8, 35) },
    { id: 'middle', off: finiteOr(offsets.middle, 0), w: clamp(finiteOr(widths.middle, 20.5), 8, 35) },
    { id: 'ring', off: finiteOr(offsets.ring, -5), w: clamp(finiteOr(widths.ring, 19), 8, 35) },
    { id: 'pinky', off: finiteOr(offsets.pinky, -20), w: clamp(finiteOr(widths.pinky, 16), 8, 35) },
  ];
  const maxOff = Math.max(...ordered.map((f) => f.off));
  const drops = ordered.map((f) => clamp(maxOff - f.off, 0, 34));
  const maxDrop = Math.max(12, Math.max(...drops));
  const totalW = ordered.reduce((acc, f) => acc + f.w, 0) || 74.5;
  return { ordered, drops, maxDrop, totalW };
}

function computeSteppedSegments(x, y, w, h, handGeo) {
  const stepMax = h * 0.46;
  const scale = stepMax / handGeo.maxDrop;
  let cx = x;
  return handGeo.ordered.map((f, idx) => {
    const fw = (f.w / handGeo.totalW) * w;
    const prot = (handGeo.maxDrop - handGeo.drops[idx]) * scale;
    const shelfY = y + h - prot;
    const seg = { x0: cx, x1: cx + fw, y: shelfY };
    cx += fw;
    return seg;
  });
}

function buildRecessedCavityPath(x, y, w, h, profile, handGeo) {
  const r = 4.5;
  if (profile === 'stepped') {
    const segs = computeSteppedSegments(x, y, w, h, handGeo);
    let d = `M ${(x + r).toFixed(1)} ${y.toFixed(1)} `;
    d += `L ${(x + w - r).toFixed(1)} ${y.toFixed(1)} `;
    d += `Q ${(x + w).toFixed(1)} ${y.toFixed(1)} ${(x + w).toFixed(1)} ${(y + r).toFixed(1)} `;
    const last = segs[segs.length - 1];
    d += `L ${(x + w).toFixed(1)} ${(last.y - 2).toFixed(1)} `;
    d += `Q ${(x + w).toFixed(1)} ${last.y.toFixed(1)} ${(x + w - 2).toFixed(1)} ${last.y.toFixed(1)} `;

    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const s = segs[i];
      if (i < segs.length - 1) {
        const prev = segs[i + 1];
        d += `L ${s.x1.toFixed(1)} ${prev.y.toFixed(1)} `;
        d += `L ${s.x1.toFixed(1)} ${s.y.toFixed(1)} `;
      }
      if (i === 0) {
        d += `L ${(x + 2).toFixed(1)} ${s.y.toFixed(1)} `;
        d += `Q ${x.toFixed(1)} ${s.y.toFixed(1)} ${x.toFixed(1)} ${(s.y - 2).toFixed(1)} `;
      }
    }
    d += `L ${x.toFixed(1)} ${(y + r).toFixed(1)} `;
    d += `Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)} Z`;
    return d;
  }

  if (profile === 'rounded') {
    const shelfSideY = y + h - h * 0.24;
    const shelfPeakY = y + h - h * 0.44;
    const xm = x + w / 2;
    return [
      `M ${(x + r).toFixed(1)} ${y.toFixed(1)}`,
      `L ${(x + w - r).toFixed(1)} ${y.toFixed(1)}`,
      `Q ${(x + w).toFixed(1)} ${y.toFixed(1)} ${(x + w).toFixed(1)} ${(y + r).toFixed(1)}`,
      `L ${(x + w).toFixed(1)} ${(shelfSideY - 2).toFixed(1)}`,
      `Q ${(x + w).toFixed(1)} ${shelfSideY.toFixed(1)} ${(x + w - 3).toFixed(1)} ${shelfSideY.toFixed(1)}`,
      `Q ${xm.toFixed(1)} ${shelfPeakY.toFixed(1)} ${(x + 3).toFixed(1)} ${shelfSideY.toFixed(1)}`,
      `Q ${x.toFixed(1)} ${shelfSideY.toFixed(1)} ${x.toFixed(1)} ${(shelfSideY - 2).toFixed(1)}`,
      `L ${x.toFixed(1)} ${(y + r).toFixed(1)}`,
      `Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)} Z`,
    ].join(' ');
  }

  const shelfY = y + h - h * 0.28;
  return [
    `M ${(x + r).toFixed(1)} ${y.toFixed(1)}`,
    `L ${(x + w - r).toFixed(1)} ${y.toFixed(1)}`,
    `Q ${(x + w).toFixed(1)} ${y.toFixed(1)} ${(x + w).toFixed(1)} ${(y + r).toFixed(1)}`,
    `L ${(x + w).toFixed(1)} ${(shelfY - r).toFixed(1)}`,
    `Q ${(x + w).toFixed(1)} ${shelfY.toFixed(1)} ${(x + w - r).toFixed(1)} ${shelfY.toFixed(1)}`,
    `L ${(x + r).toFixed(1)} ${shelfY.toFixed(1)}`,
    `Q ${x.toFixed(1)} ${shelfY.toFixed(1)} ${x.toFixed(1)} ${(shelfY - r).toFixed(1)}`,
    `L ${x.toFixed(1)} ${(y + r).toFixed(1)}`,
    `Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)} Z`,
  ].join(' ');
}

function buildInnerPocket3DSvg(slotKey, x, y, w, h, slotCfg, handGeo, isSelected, clipDefs, idPrefix) {
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });
  const rimStroke = isSelected ? '#e06338' : '#57524b';
  const rimWidth = isSelected ? 2.1 : 1.1;

  // Receding vector back toward the mounting wall: UP-LEFT (-dx, -dy)
  const dx = -slotCfg.depth * KX;
  const dy = -slotCfg.depth * KY;

  let recessMarkup = '';

  if (slotCfg.profile === 'pockets') {
    const gap = 10;
    const twoW = Math.round((w - gap) * 0.63);
    const monoW = w - gap - twoW;
    const ph = h * 0.72;
    const rxTwo = 8;
    const rxMono = Math.min(monoW / 2 - 2, 10.5);
    const clipTwoId = `${idPrefix}-clip-${slotKey}-two`;
    const clipMonoId = `${idPrefix}-clip-${slotKey}-mono`;

    clipDefs.push(
      `<clipPath id="${clipTwoId}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${twoW}" height="${ph.toFixed(1)}" rx="${rxTwo}" /></clipPath>`,
      `<clipPath id="${clipMonoId}"><rect x="${(x + twoW + gap).toFixed(1)}" y="${y.toFixed(1)}" width="${monoW}" height="${ph.toFixed(1)}" rx="${rxMono.toFixed(1)}" /></clipPath>`,
    );

    const drawMiniPocket = (px, pw, prx, clipId) => {
      // 45-deg tangent point on the bottom-right rounded corner where the lit floor meets the dark right wall
      const crX = px + pw - prx * 0.293;
      const crY = y + ph - prx * 0.293;
      return `
      <g clip-path="url(#${clipId})">
        <!-- Shaded inner right vertical wall -->
        <rect x="${px.toFixed(1)}" y="${y.toFixed(1)}" width="${pw}" height="${ph.toFixed(1)}" fill="#1b1917" />
        <!-- Lit bottom finger-resting floor receding UP-LEFT along the true 3D corner crease -->
        <polygon points="${px.toFixed(1)},${(y + ph).toFixed(1)} ${(px + pw).toFixed(1)},${(y + ph).toFixed(1)} ${crX.toFixed(1)},${crY.toFixed(1)} ${(crX + dx).toFixed(1)},${(crY + dy).toFixed(1)} ${(px + dx).toFixed(1)},${(y + ph + dy).toFixed(1)}"
                 fill="url(#${idPrefix}-shelf-lit)" />
        <!-- Subtle 3D crease where bottom shelf curves up into right inner wall -->
        <line x1="${crX.toFixed(1)}" y1="${crY.toFixed(1)}" x2="${(crX + dx).toFixed(1)}" y2="${(crY + dy).toFixed(1)}"
              stroke="#3b3630" stroke-width="0.65" />
        <!-- Recessed back wall shifted UP-LEFT by real depth -->
        <rect x="${(px + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" width="${pw}" height="${ph.toFixed(1)}" rx="${prx}"
              fill="#0c0b0a" stroke="#2c2824" stroke-width="0.9" />
      </g>
      <rect x="${px.toFixed(1)}" y="${y.toFixed(1)}" width="${pw}" height="${ph.toFixed(1)}" rx="${prx}"
            fill="none" stroke="${rimStroke}" stroke-width="${rimWidth}" />
    `;
    };

    recessMarkup =
      drawMiniPocket(x, twoW, rxTwo, clipTwoId) + drawMiniPocket(x + twoW + gap, monoW, rxMono, clipMonoId);
  } else {
    const clipId = `${idPrefix}-clip-${slotKey}`;
    const cavityPath = buildRecessedCavityPath(x, y, w, h, slotCfg.profile, handGeo);
    clipDefs.push(`<clipPath id="${clipId}"><path d="${cavityPath}" /></clipPath>`);

    let shelfFaces = '';
    if (slotCfg.profile === 'stepped') {
      const segs = computeSteppedSegments(x, y, w, h, handGeo);
      // Painter's order for UP-LEFT oblique depth (-dx, -dy):
      // Draw lowest steps (largest SVG y) first, tallest steps (smallest SVG y) last so taller
      // steps naturally occlude shorter neighbors' back-left corners at 25mm/30mm depths.
      const ordered = segs.map((s, idx) => ({ s, idx })).sort((a, b) => b.s.y - a.s.y || a.idx - b.idx);
      const quads = ordered.map(({ s, idx }) => {
        const quad = `<polygon points="${s.x0.toFixed(1)},${s.y.toFixed(1)} ${s.x1.toFixed(1)},${s.y.toFixed(1)} ${(s.x1 + dx).toFixed(1)},${(s.y + dy).toFixed(1)} ${(s.x0 + dx).toFixed(1)},${(s.y + dy).toFixed(1)}" fill="url(#${idPrefix}-shelf-lit)" stroke="#4c4740" stroke-width="0.6" />`;
        // Left-facing vertical riser wall is visible when the left neighbor is lower
        let riser = '';
        if (idx > 0 && segs[idx - 1].y > s.y) {
          const yLow = segs[idx - 1].y;
          riser = `<polygon points="${s.x0.toFixed(1)},${s.y.toFixed(1)} ${s.x0.toFixed(1)},${yLow.toFixed(1)} ${(s.x0 + dx).toFixed(1)},${(yLow + dy).toFixed(1)} ${(s.x0 + dx).toFixed(1)},${(s.y + dy).toFixed(1)}" fill="#1d1b18" stroke="#36322d" stroke-width="0.5" />`;
        }
        return riser + quad;
      });
      shelfFaces = quads.join('');
    } else if (slotCfg.profile === 'rounded') {
      const shelfSideY = y + h - h * 0.24;
      const shelfPeakY = y + h - h * 0.44;
      const xm = x + w / 2;
      shelfFaces = `<path d="M ${x.toFixed(1)} ${shelfSideY.toFixed(1)} Q ${xm.toFixed(1)} ${shelfPeakY.toFixed(1)} ${(x + w).toFixed(1)} ${shelfSideY.toFixed(1)} L ${(x + w + dx).toFixed(1)} ${(shelfSideY + dy).toFixed(1)} Q ${(xm + dx).toFixed(1)} ${(shelfPeakY + dy).toFixed(1)} ${(x + dx).toFixed(1)} ${(shelfSideY + dy).toFixed(1)} Z" fill="url(#${idPrefix}-shelf-lit)" stroke="#4c4740" stroke-width="0.6" />`;
    } else {
      const shelfY = y + h - h * 0.28;
      shelfFaces = `<polygon points="${x.toFixed(1)},${shelfY.toFixed(1)} ${(x + w).toFixed(1)},${shelfY.toFixed(1)} ${(x + w + dx).toFixed(1)},${(shelfY + dy).toFixed(1)} ${(x + dx).toFixed(1)},${(shelfY + dy).toFixed(1)}" fill="url(#${idPrefix}-shelf-lit)" stroke="#4c4740" stroke-width="0.6" />`;
    }

    recessMarkup = `
      <g clip-path="url(#${clipId})">
        <!-- Inner right vertical wall -->
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="${h}" fill="#1b1917" />
        <!-- Recessed back floor shifted UP-LEFT by exact 3D depth -->
        <path d="${cavityPath}" transform="translate(${dx.toFixed(1)}, ${dy.toFixed(1)})"
              fill="#0c0b0a" stroke="#2c2824" stroke-width="0.9" />
        <!-- Lit 3D finger contact shelves receding into the pocket -->
        ${shelfFaces}
      </g>
      <path d="${cavityPath}" fill="none" stroke="${rimStroke}" stroke-width="${rimWidth}" stroke-linejoin="round" />
    `;
  }

  const labelY = y + h + 12;

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      <rect x="${(x - 3).toFixed(1)}" y="${(y - 3).toFixed(1)}" width="${w + 6}" height="${h + 18}" rx="6" fill="transparent" />
      ${recessMarkup}
      <text x="${(x + w / 2).toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle"
            fill="${isSelected ? '#e87a52' : '#7f776c'}"
            font-size="8.8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700"
            letter-spacing="0.04em">
        ${slotCfg.depth}mm
      </text>
    </g>
  `;
}

// Exact minimal-filament top-slot wall & front Y coordinates (mirroring unlevel_atlas.scad!)
// wyBase is the common base line right above the upper mounting beam.
// - Flat Edge: low horizontal shelf (minimal filament, back == front height)
// - Incut Jug: rounded front crown standing above the wall edge, dipping back toward the wall
// - Sloper: front nose stays low above the bolts while ONLY the back wall rises for the angle!
function topSlotProfileY(slotCfg, wyBase, t1dy) {
  if (slotCfg.type === 'sloper') {
    const wallRise = 9 + ((slotCfg.angle - 15) / 25) * 14;
    return {
      backY: wyBase - wallRise,
      frontY: wyBase + t1dy - 7,
    };
  }
  if (slotCfg.type === 'jug') {
    return {
      backY: wyBase - 7,
      frontY: wyBase + t1dy - 14,
    };
  }
  // "flat": lowest minimal-filament shelf
  return {
    backY: wyBase - 7,
    frontY: wyBase + t1dy - 7,
  };
}

function buildTopZone3DSvg(slotKey, wx0, wyBase, w, cfg, topDx, topDy, t1dx, t1dy, isSelected, idPrefix) {
  const slotCfg = cfg[slotKey];
  const labelText = formatSlotBadge(slotKey, cfg);
  const topStroke = isSelected ? '#e06338' : '#4a453e';
  const topStrokeW = isSelected ? 2.1 : 0.9;

  const fx0 = wx0 + topDx;
  const fx1 = wx0 + w + topDx;
  const { backY, frontY } = topSlotProfileY(slotCfg, wyBase, topDy);
  const frontBotY = wyBase + topDy;

  const crownLift = slotCfg.type === 'jug' ? -6 : 0;
  const hoodRim =
    topDx > t1dx + 0.5
      ? `<line x1="${fx0.toFixed(1)}" y1="${frontBotY.toFixed(1)}" x2="${fx1.toFixed(1)}" y2="${frontBotY.toFixed(1)}" stroke="#161412" stroke-width="1.2" />`
      : '';
  const outerEdgeX = slotKey === 'top_left' ? fx0 : fx1;
  const frontOuterEdge = `<line x1="${outerEdgeX.toFixed(1)}" y1="${frontY.toFixed(1)}" x2="${outerEdgeX.toFixed(1)}" y2="${frontBotY.toFixed(1)}" stroke="#4a453e" stroke-width="0.9" />`;
  let shapeMarkup = '';
  if (slotCfg.type === 'jug') {
    shapeMarkup = `
      <path d="M ${fx0.toFixed(1)} ${frontY.toFixed(1)} Q ${(fx0 + w / 2).toFixed(1)} ${(frontY + crownLift).toFixed(1)} ${fx1.toFixed(1)} ${frontY.toFixed(1)} L ${fx1.toFixed(1)} ${frontBotY.toFixed(1)} L ${fx0.toFixed(1)} ${frontBotY.toFixed(1)} Z"
            fill="url(#${idPrefix}-jug-front)" stroke="none" />
      ${frontOuterEdge}
      ${hoodRim}
      <path d="M ${wx0.toFixed(1)} ${backY.toFixed(1)} Q ${(wx0 + w / 2).toFixed(1)} ${(backY + crownLift).toFixed(1)} ${(wx0 + w).toFixed(1)} ${backY.toFixed(1)} L ${fx1.toFixed(1)} ${frontY.toFixed(1)} Q ${(fx0 + w / 2).toFixed(1)} ${(frontY + crownLift).toFixed(1)} ${fx0.toFixed(1)} ${frontY.toFixed(1)} Z"
            fill="url(#${idPrefix}-jug-top)" stroke="${topStroke}" stroke-width="${topStrokeW}" stroke-linejoin="bevel" />
    `;
  } else if (slotCfg.type === 'sloper') {
    shapeMarkup = `
      <polygon points="${fx0.toFixed(1)},${frontY.toFixed(1)} ${fx1.toFixed(1)},${frontY.toFixed(1)} ${fx1.toFixed(1)},${frontBotY.toFixed(1)} ${fx0.toFixed(1)},${frontBotY.toFixed(1)}"
               fill="url(#${idPrefix}-t1-face)" stroke="none" />
      ${frontOuterEdge}
      ${hoodRim}
      <polygon points="${wx0.toFixed(1)},${backY.toFixed(1)} ${(wx0 + w).toFixed(1)},${backY.toFixed(1)} ${fx1.toFixed(1)},${frontY.toFixed(1)} ${fx0.toFixed(1)},${frontY.toFixed(1)}"
               fill="url(#${idPrefix}-sloper-top)" stroke="${topStroke}" stroke-width="${topStrokeW}" stroke-linejoin="bevel" />
    `;
  } else {
    shapeMarkup = `
      <polygon points="${fx0.toFixed(1)},${frontY.toFixed(1)} ${fx1.toFixed(1)},${frontY.toFixed(1)} ${fx1.toFixed(1)},${frontBotY.toFixed(1)} ${fx0.toFixed(1)},${frontBotY.toFixed(1)}"
               fill="url(#${idPrefix}-t1-face)" stroke="none" />
      ${frontOuterEdge}
      <polygon points="${wx0.toFixed(1)},${backY.toFixed(1)} ${(wx0 + w).toFixed(1)},${backY.toFixed(1)} ${fx1.toFixed(1)},${frontY.toFixed(1)} ${fx0.toFixed(1)},${frontY.toFixed(1)}"
               fill="url(#${idPrefix}-flat-top)" stroke="${topStroke}" stroke-width="${topStrokeW}" stroke-linejoin="bevel" />
    `;
  }

  const labelY = (backY + frontY) / 2 + crownLift * 0.5 + 2.4;
  const hitTop = Math.min(backY, frontY) + crownLift * 0.5 - 3;
  const hitHeight = frontBotY - hitTop + 2;

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      <rect x="${(wx0 - 2).toFixed(1)}" y="${hitTop.toFixed(1)}" width="${(w + topDx + 4).toFixed(1)}" height="${hitHeight.toFixed(1)}" rx="5" fill="transparent" />
      ${shapeMarkup}
      <text x="${(wx0 + w / 2 + topDx * 0.5).toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle"
            fill="${isSelected ? '#fcfaf6' : '#d2cbc0'}"
            font-size="7.9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700"
            letter-spacing="0.04em">
        ${labelText.toUpperCase()}
      </text>
    </g>
  `;
}

export function renderAtlasBlueprintSvg(rawCfg, metrics = null, selectedSlot = 't1_left', idPrefix = 'atlas') {
  const cfg = normalizeAtlasConfig(rawCfg);
  const handGeo = getHandGeometry(metrics);
  const clipDefs = [];

  // Real CAD per-column Z-thicknesses (mm): Tier 1 floored at 30 mm; Sloper & Jug use 45 mm hood
  const t1LThick = Math.max(30, 8 + cfg.t1_left.depth); // 30..38 mm
  const t1RThick = Math.max(30, 8 + cfg.t1_right.depth); // 30..38 mm
  // Lower holds grow per column so the hold above never sticks out more than 7 mm past them
  const t2LThick = Math.max(8 + cfg.t2_left.depth, t1LThick - 7); // 23..31 mm
  const t2RThick = Math.max(8 + cfg.t2_right.depth, t1RThick - 7); // 23..31 mm
  const topLThick = getTopSlotDepthMm('top_left', cfg); // 30..45 mm
  const topRThick = getTopSlotDepthMm('top_right', cfg); // 30..45 mm

  const t1Ldx = t1LThick * KX;
  const t1Ldy = t1LThick * KY;
  const t1Rdx = t1RThick * KX;
  const t1Rdy = t1RThick * KY;
  const t2Ldx = t2LThick * KX;
  const t2Ldy = t2LThick * KY;
  const t2Rdx = t2RThick * KX;
  const t2Rdy = t2RThick * KY;
  const topLdx = topLThick * KX;
  const topLdy = topLThick * KY;
  const topRdx = topRThick * KX;
  const topRdy = topRThick * KY;

  // Mounting wall (z = 0) origin & board dimensions
  const wx = 18;
  const wyBase = 40; // Common base line right above the upper mounting beam
  const bw = 304;
  const bh = 224;

  // Vertical layout along wall coordinates (y relative to wyBase)
  const topH = 0;
  const boltUpperYRel = 17;
  const t1YRel = boltUpperYRel + 15;
  const tierH = 56;
  const rampStartRel = t1YRel + tierH + 20;
  const rampH = 10;
  const t2YRel = rampStartRel + rampH + 8;

  // Per-column Tier 1 front face coordinates (matches unlevel_atlas.scad t1_z_l / t1_z_r)
  const f1Lx = wx + t1Ldx;
  const f1Ly = wyBase + t1Ldy;
  const f1Rx = wx + t1Rdx;
  const f1Ry = wyBase + t1Rdy;
  const padX = 16;
  const dividerW = 20;
  const slotW = (bw - padX * 2 - dividerW) / 2; // 126

  const t1LeftX = f1Lx + padX;
  const t1RightX = f1Rx + padX + slotW + dividerW;
  const t1LY = f1Ly + t1YRel;
  const t1RY = f1Ry + t1YRel;
  const f1LRampY = f1Ly + rampStartRel;
  const f1RRampY = f1Ry + rampStartRel;

  // Per-column Tier 2 front face coordinates
  const f2Lx = wx + t2Ldx;
  const f2Ly = wyBase + t2Ldy;
  const f2Rx = wx + t2Rdx;
  const f2Ry = wyBase + t2Rdy;
  const t2LeftX = f2Lx + padX;
  const t2RightX = f2Rx + padX + slotW + dividerW;
  const f2LTopY = f2Ly + rampStartRel + rampH;
  const f2RTopY = f2Ry + rampStartRel + rampH;
  const t2LY = f2Ly + t2YRel;
  const t2RY = f2Ry + t2YRel;
  const f2LBotY = f2Ly + bh;
  const f2RBotY = f2Ry + bh;

  const leftTopProf = topSlotProfileY(cfg.top_left, wyBase, topLdy);
  const rightTopProf = topSlotProfileY(cfg.top_right, wyBase, topRdy);
  const fTopLx = wx + topLdx;
  const fTopLBotY = wyBase + topLdy;
  const hasLeftHood = topLThick > t1LThick + 0.5;

  // Single continuous watertight LEFT outer side wall (clean 3D hood step when Jug/Sloper)
  const hoodSideStep = hasLeftHood
    ? `L ${fTopLx.toFixed(1)} ${leftTopProf.frontY.toFixed(1)} L ${fTopLx.toFixed(1)} ${fTopLBotY.toFixed(1)} L ${f1Lx.toFixed(1)} ${fTopLBotY.toFixed(1)}`
    : `L ${f1Lx.toFixed(1)} ${leftTopProf.frontY.toFixed(1)}`;
  const leftSideWall = `
    <path d="M ${wx.toFixed(1)} ${leftTopProf.backY.toFixed(1)} ${hoodSideStep} L ${f1Lx.toFixed(1)} ${f1LRampY.toFixed(1)} L ${f2Lx.toFixed(1)} ${f2LTopY.toFixed(1)} L ${f2Lx.toFixed(1)} ${(f2LBotY - 12).toFixed(1)} Q ${f2Lx.toFixed(1)} ${(f2LBotY - 2).toFixed(1)} ${(f2Lx + 8).toFixed(1)} ${f2LBotY.toFixed(1)} L ${(wx + 8).toFixed(1)} ${(wyBase + bh).toFixed(1)} Q ${wx.toFixed(1)} ${(wyBase + bh - 2).toFixed(1)} ${wx.toFixed(1)} ${(wyBase + bh - 12).toFixed(1)} Z"
          fill="url(#${idPrefix}-side-wall)" stroke="#4a443d" stroke-width="1.0" stroke-linejoin="round" />
  `;

  // Center divider horizontal bounds along wall coordinates
  const blendW = 16;
  const topSlotW = (bw - blendW) / 2;
  const wlEnd = wx + topSlotW;
  const wrStart = wlEnd + blendW;

  // Watertight sloped ramp quads connecting per-column Tier 1 front bottom to Tier 2 front top
  const stepRampFace = `
    <polygon points="${f1Lx.toFixed(1)},${f1LRampY.toFixed(1)} ${(wlEnd + t1Ldx).toFixed(1)},${f1LRampY.toFixed(1)} ${(wlEnd + t2Ldx).toFixed(1)},${f2LTopY.toFixed(1)} ${f2Lx.toFixed(1)},${f2LTopY.toFixed(1)}"
             fill="url(#${idPrefix}-ramp-grad)" stroke="#3e3933" stroke-width="0.9" stroke-linejoin="round" />
    <polygon points="${(wlEnd + t1Ldx).toFixed(1)},${f1LRampY.toFixed(1)} ${(wrStart + t1Rdx).toFixed(1)},${f1RRampY.toFixed(1)} ${(wrStart + t2Rdx).toFixed(1)},${f2RTopY.toFixed(1)} ${(wlEnd + t2Ldx).toFixed(1)},${f2LTopY.toFixed(1)}"
             fill="url(#${idPrefix}-ramp-grad)" stroke="#3e3933" stroke-width="0.7" stroke-linejoin="round" />
    <polygon points="${(wrStart + t1Rdx).toFixed(1)},${f1RRampY.toFixed(1)} ${(f1Rx + bw).toFixed(1)},${f1RRampY.toFixed(1)} ${(f2Rx + bw).toFixed(1)},${f2RTopY.toFixed(1)} ${(wrStart + t2Rdx).toFixed(1)},${f2RTopY.toFixed(1)}"
             fill="url(#${idPrefix}-ramp-grad)" stroke="#3e3933" stroke-width="0.9" stroke-linejoin="round" />
  `;

  // Per-column Tier 2 front face + center divider transition
  const pt = (px, py) => `${px.toFixed(1)} ${py.toFixed(1)}`;
  const tier2FrontFace = `
    <path d="M ${pt(f2Lx, f2LTopY)} L ${pt(wlEnd + t2Ldx, f2LTopY)} L ${pt(wrStart + t2Rdx, f2RTopY)} L ${pt(f2Rx + bw, f2RTopY)} L ${pt(f2Rx + bw, f2RBotY - 12)} Q ${pt(f2Rx + bw, f2RBotY)} ${pt(f2Rx + bw - 12, f2RBotY)} L ${pt(wrStart + t2Rdx, f2RBotY)} L ${pt(wlEnd + t2Ldx, f2LBotY)} L ${pt(f2Lx + 12, f2LBotY)} Q ${pt(f2Lx, f2LBotY)} ${pt(f2Lx, f2LBotY - 12)} Z"
          fill="url(#${idPrefix}-t2-face)" stroke="#4c463f" stroke-width="1.2" stroke-linejoin="round" />
    ${
      Math.abs(t2LThick - t2RThick) > 0.5
        ? `<polygon points="${pt(wlEnd + t2Ldx, f2LTopY)} ${pt(wrStart + t2Rdx, f2RTopY)} ${pt(wrStart + t2Rdx, f2RBotY)} ${pt(wlEnd + t2Ldx, f2LBotY)}" fill="${t2LThick > t2RThick ? '#1b1917' : '#302d28'}" stroke="none" />`
        : ''
    }
  `;

  // Per-column Tier 1 front face + smooth center divider depth transition quad (no stray top border under hood)
  const t1CenterFill =
    t1LThick > t1RThick + 0.5 ? '#23211e' : t1RThick > t1LThick + 0.5 ? '#3a3630' : `url(#${idPrefix}-t1-face)`;
  const t1LeftTopY = hasLeftHood ? fTopLBotY : f1Ly + topH;
  const tier1FrontFace = `
    <polygon points="${f1Lx.toFixed(1)},${t1LeftTopY.toFixed(1)} ${(wlEnd + t1Ldx).toFixed(1)},${(f1Ly + topH).toFixed(1)} ${(wlEnd + t1Ldx).toFixed(1)},${f1LRampY.toFixed(1)} ${f1Lx.toFixed(1)},${f1LRampY.toFixed(1)}"
             fill="url(#${idPrefix}-t1-face)" stroke="none" />
    <polygon points="${(wrStart + t1Rdx).toFixed(1)},${(f1Ry + topH).toFixed(1)} ${(f1Rx + bw).toFixed(1)},${(f1Ry + topH).toFixed(1)} ${(f1Rx + bw).toFixed(1)},${f1RRampY.toFixed(1)} ${(wrStart + t1Rdx).toFixed(1)},${f1RRampY.toFixed(1)}"
             fill="url(#${idPrefix}-t1-face)" stroke="none" />
    <polygon points="${(wlEnd + t1Ldx).toFixed(1)},${(f1Ly + topH).toFixed(1)} ${(wrStart + t1Rdx).toFixed(1)},${(f1Ry + topH).toFixed(1)} ${(wrStart + t1Rdx).toFixed(1)},${f1RRampY.toFixed(1)} ${(wlEnd + t1Ldx).toFixed(1)},${f1LRampY.toFixed(1)}"
             fill="${t1CenterFill}" stroke="none" />
    <path d="M ${f1Lx.toFixed(1)} ${t1LeftTopY.toFixed(1)} L ${f1Lx.toFixed(1)} ${f1LRampY.toFixed(1)} L ${(wlEnd + t1Ldx).toFixed(1)} ${f1LRampY.toFixed(1)} L ${(wrStart + t1Rdx).toFixed(1)} ${f1RRampY.toFixed(1)} L ${(f1Rx + bw).toFixed(1)} ${f1RRampY.toFixed(1)} L ${(f1Rx + bw).toFixed(1)} ${(f1Ry + topH).toFixed(1)}"
          fill="none" stroke="#4e4841" stroke-width="1.0" stroke-linejoin="round" />
  `;

  // 4-point counterbored bolt holes (2 upper + 2 lower nested under Tier 2 shelves, matching unlevel_atlas.scad)
  const boltUpperL = { cx: t1LeftX + slotW / 2, cy: f1Ly + boltUpperYRel, dz: t1LThick - 8 };
  const boltUpperR = { cx: t1RightX + slotW / 2, cy: f1Ry + boltUpperYRel, dz: t1RThick - 8 };
  const boltLowerL = { cx: t2LeftX + slotW / 2, cy: t2LY + tierH + 22, dz: t2LThick - 8 };
  const boltLowerR = { cx: t2RightX + slotW / 2, cy: t2RY + tierH + 22, dz: t2RThick - 8 };

  const boltsSvg = [boltUpperL, boltUpperR, boltLowerL, boltLowerR]
    .map((b, idx) => {
      const bdx = Math.max(-3.0, -b.dz * KX * 0.16);
      const bdy = Math.max(-1.9, -b.dz * KY * 0.16);
      const clipId = `${idPrefix}-clip-bolt-${idx}`;
      clipDefs.push(
        `<clipPath id="${clipId}"><circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="7.3" /></clipPath>`,
      );
      return `
        <g aria-hidden="true">
          <circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="7.5" fill="#171614" />
          <g clip-path="url(#${clipId})">
            <circle cx="${(b.cx + bdx * 0.5).toFixed(1)}" cy="${(b.cy + bdy * 0.5).toFixed(1)}" r="5.5" fill="#0e0d0c" />
            <circle cx="${(b.cx + bdx).toFixed(1)}" cy="${(b.cy + bdy).toFixed(1)}" r="2.3" fill="#050505" stroke="#2f2c27" stroke-width="0.7" />
          </g>
          <circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="7.5" fill="none" stroke="#4d4740" stroke-width="1" />
        </g>
      `;
    })
    .join('');

  // Sculpted 3D Top Rail with smooth center blend quad + selected slot rendered on top
  const flY = leftTopProf.frontY;
  const frY = rightTopProf.frontY;
  const blY = leftTopProf.backY;
  const brY = rightTopProf.backY;
  const fTopLBot = wyBase + topLdy;
  const fTopRBot = wyBase + topRdy;
  const blendHoodRim =
    topLdx > t1Ldx + 0.5 || topRdx > t1Rdx + 0.5
      ? `<line x1="${(wlEnd + topLdx).toFixed(1)}" y1="${fTopLBot.toFixed(1)}" x2="${(wrStart + topRdx).toFixed(1)}" y2="${fTopRBot.toFixed(1)}" stroke="#161412" stroke-width="1.2" />`
      : '';
  const topCenterBlend = `
    <polygon points="${(wlEnd + topLdx).toFixed(1)},${flY.toFixed(1)} ${(wrStart + topRdx).toFixed(1)},${frY.toFixed(1)} ${(wrStart + topRdx).toFixed(1)},${fTopRBot.toFixed(1)} ${(wlEnd + topLdx).toFixed(1)},${fTopLBot.toFixed(1)}"
             fill="url(#${idPrefix}-t1-face)" stroke="none" />
    ${blendHoodRim}
    <polygon points="${wlEnd.toFixed(1)},${blY.toFixed(1)} ${wrStart.toFixed(1)},${brY.toFixed(1)} ${(wrStart + topRdx).toFixed(1)},${frY.toFixed(1)} ${(wlEnd + topLdx).toFixed(1)},${flY.toFixed(1)}"
             fill="#35322d" stroke="#47423b" stroke-width="0.7" stroke-linejoin="round" />
  `;
  const topLeftSvg = buildTopZone3DSvg(
    'top_left',
    wx,
    wyBase,
    topSlotW,
    cfg,
    topLdx,
    topLdy,
    t1Ldx,
    t1Ldy,
    selectedSlot === 'top_left',
    idPrefix,
  );
  const topRightSvg = buildTopZone3DSvg(
    'top_right',
    wrStart,
    wyBase,
    topSlotW,
    cfg,
    topRdx,
    topRdy,
    t1Rdx,
    t1Rdy,
    selectedSlot === 'top_right',
    idPrefix,
  );
  const topRailSvg =
    selectedSlot === 'top_left'
      ? `${topCenterBlend}${topRightSvg}${topLeftSvg}`
      : `${topCenterBlend}${topLeftSvg}${topRightSvg}`;

  // Build 4 recessed 3D carved pockets
  const p1L = buildInnerPocket3DSvg(
    't1_left',
    t1LeftX,
    t1LY,
    slotW,
    tierH,
    cfg.t1_left,
    handGeo,
    selectedSlot === 't1_left',
    clipDefs,
    idPrefix,
  );
  const p1R = buildInnerPocket3DSvg(
    't1_right',
    t1RightX,
    t1RY,
    slotW,
    tierH,
    cfg.t1_right,
    handGeo,
    selectedSlot === 't1_right',
    clipDefs,
    idPrefix,
  );
  const p2L = buildInnerPocket3DSvg(
    't2_left',
    t2LeftX,
    t2LY,
    slotW,
    tierH,
    cfg.t2_left,
    handGeo,
    selectedSlot === 't2_left',
    clipDefs,
    idPrefix,
  );
  const p2R = buildInnerPocket3DSvg(
    't2_right',
    t2RightX,
    t2RY,
    slotW,
    tierH,
    cfg.t2_right,
    handGeo,
    selectedSlot === 't2_right',
    clipDefs,
    idPrefix,
  );

  const centerMarkerX = (wlEnd + t1Ldx + wrStart + t1Rdx) / 2;
  const centerMarkerY = (f1Ly + f1Ry) / 2 + boltUpperYRel + 4;

  return `
    <svg class="atlas-blueprint-svg" viewBox="0 0 364 292" role="img" aria-label="Interactive 3/4 view of the Atlas Hangboard facing right">
      <defs>
        <linearGradient id="${idPrefix}-t1-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#36332f" />
          <stop offset="100%" stop-color="#2a2824" />
        </linearGradient>
        <linearGradient id="${idPrefix}-t2-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#292724" />
          <stop offset="100%" stop-color="#22201d" />
        </linearGradient>
        <linearGradient id="${idPrefix}-side-wall" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#191816" />
          <stop offset="100%" stop-color="#252320" />
        </linearGradient>
        <linearGradient id="${idPrefix}-ramp-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#161513" />
          <stop offset="100%" stop-color="#262320" />
        </linearGradient>
        <linearGradient id="${idPrefix}-shelf-lit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#403c36" />
          <stop offset="100%" stop-color="#2c2925" />
        </linearGradient>
        <linearGradient id="${idPrefix}-jug-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#524d46" />
          <stop offset="100%" stop-color="#3a3631" />
        </linearGradient>
        <linearGradient id="${idPrefix}-jug-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#413d38" />
          <stop offset="100%" stop-color="#2e2b27" />
        </linearGradient>
        <linearGradient id="${idPrefix}-sloper-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#282522" />
          <stop offset="100%" stop-color="#433f39" />
        </linearGradient>
        <linearGradient id="${idPrefix}-flat-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4e4942" />
          <stop offset="100%" stop-color="#3d3933" />
        </linearGradient>
        <filter id="${idPrefix}-drop-shadow" x="-8%" y="-8%" width="120%" height="120%">
          <feDropShadow dx="-4" dy="8" stdDeviation="6" flood-color="#100f0d" flood-opacity="0.28" />
        </filter>
        ${clipDefs.join('\n        ')}
      </defs>

      <!-- Watertight 3D Staggered Carbon-Reinforced Composite Half-Board Body -->
      <g filter="url(#${idPrefix}-drop-shadow)">
        <!-- Continuous left side profile -->
        ${leftSideWall}

        <!-- Lower staggered Tier 2 front face -->
        ${tier2FrontFace}

        <!-- Sloped transition ramp between Tier 1 & Tier 2 -->
        ${stepRampFace}

        <!-- Upper Tier 1 front face (per-column Z depth matching unlevel_atlas.scad) -->
        ${tier1FrontFace}
      </g>

      <!-- Sculpted 3D Top Rail (smooth center blend, selected slot rendered cleanly on top) -->
      ${topRailSvg}

      <!-- Recessed Center Hand Marker -->
      <text x="${centerMarkerX.toFixed(1)}" y="${centerMarkerY.toFixed(1)}" text-anchor="middle" fill="#686158"
            font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="800">R</text>

      <!-- 4 Recessed 3D Carved Pockets -->
      ${p1L}
      ${p1R}
      ${p2L}
      ${p2R}

      <!-- 4-Point Counterbored Bolt Holes -->
      ${boltsSvg}
    </svg>
  `;
}

// Whether fitting the board had to change this hold from `wanted`
function isEased(wanted, made) {
  return wanted.type !== made.type || wanted.angle !== made.angle || wanted.profile !== made.profile;
}

let atlasSvgInstanceCounter = 0;

/**
 * Mounts the interactive 6-slot Atlas customizer into a container element.
 * Returns a small controller `{ getConfig, setMetrics, setConfig, destroy }`.
 */
export function mountAtlasCustomizer(
  containerEl,
  { initialConfig = null, metrics = null, onChange = null, persist = true } = {},
) {
  if (!containerEl) return null;

  // The status line outlives re-renders, so screen readers announce the fit note when it changes
  containerEl.innerHTML = '<div data-atlas-view></div><p class="sr-only" role="status"></p>';
  const viewEl = containerEl.querySelector('[data-atlas-view]');
  const statusEl = containerEl.querySelector('[role="status"]');

  atlasSvgInstanceCounter += 1;
  const svgIdPrefix = `atlas-${atlasSvgInstanceCounter}`;

  let config = normalizeAtlasConfig(initialConfig || (persist ? loadSavedAtlasConfig() : null));
  let savedCustomConfig = persist ? loadSavedCustomAtlasConfig() : null;
  if (matchAtlasPresetId(config) === null) {
    savedCustomConfig = cloneAtlasConfig(config);
    if (persist) saveCustomAtlasConfig(savedCustomConfig);
  }
  let currentMetrics = metrics;
  let selectedSlot = 't1_left';
  let pendingPresetId = null;

  // `config` is what they picked; `built` is the closest layout we can make for the scanned hand. Keeping
  // both means a re-scan that comes out smaller gives them their original choice back.
  let built = config;
  let buildable = true;

  function refit() {
    const before = JSON.stringify(built);
    const fit = fitAtlasConfig(currentMetrics, config);
    built = cloneAtlasConfig(fit.config);
    buildable = fit.buildable;
    return JSON.stringify(built) !== before;
  }

  // Whether a pick would stick without shrinking any other hold. Nothing is greyed out when no layout
  // works at all: the note says so instead.
  function canPick(change) {
    if (!buildable) return true;
    const picked = { ...config, [selectedSlot]: { ...config[selectedSlot], ...change } };
    const fit = fitAtlasConfig(currentMetrics, picked);
    const sticks = Object.entries(change).every(([field, value]) => fit.config[selectedSlot][field] === value);
    const othersKept = atlasFits(currentMetrics, { ...built, [selectedSlot]: fit.config[selectedSlot] });
    return fit.buildable && sticks && othersKept;
  }

  function chipHtml({ attr, value, label, active, change, title = '' }) {
    const blocked = !active && !canPick(change);
    return `
      <button type="button" class="atlas-chip ${active ? 'atlas-chip--active' : ''}" ${attr}="${value}"
              aria-pressed="${active ? 'true' : 'false'}"${title ? ` title="${title}"` : ''}${blocked ? ` disabled aria-describedby="${svgIdPrefix}-fit-note"` : ''}>
        ${label}
      </button>
    `;
  }

  function fitNoteText() {
    if (!buildable) {
      return 'Wow, you have really big hands! They need more room than the Atlas has right now. Email support@crimpforge.com and we\u2019ll see what we can do.';
    }
    const swaps = ['top_left', 'top_right', 't2_left', 't2_right']
      .filter((key) => isEased(config[key], built[key]))
      .map((key) => {
        const sloper = built[key].type === 'sloper';
        return `${SLOT_META[key].label} to ${sloper ? `a ${built[key].angle}° sloper` : 'a flat edge'}`;
      });
    if (swaps.length > 0) {
      const list = swaps.length > 1 ? `${swaps.slice(0, -1).join(', ')} and ${swaps.at(-1)}` : swaps[0];
      return `You have really big hands! We changed ${list} so everything fits.`;
    }
    if (SLOT_META[selectedSlot].zone === 'top') {
      const steepest = ATLAS_SLOPER_ANGLES.filter((angle) => canPick({ type: 'sloper', angle })).pop();
      if (!steepest) return 'You have really big hands! A flat edge is the most we can give you here.';
      if (steepest < ATLAS_SLOPER_ANGLES.at(-1)) {
        const jugNote = canPick({ type: 'jug' }) ? '' : ', and a jug won\u2019t fit';
        return `You have really big hands! A ${steepest}° sloper is the steepest we can give you${jugNote}.`;
      }
      return '';
    }
    const { zone } = SLOT_META[selectedSlot];
    const depths = zone === 'tier1' ? ATLAS_TIER1_DEPTHS : ATLAS_TIER2_DEPTHS;
    const limited =
      depths.some((depth) => !canPick({ depth })) || ATLAS_INNER_PROFILES.some((p) => !canPick({ profile: p.id }));
    return limited
      ? 'You have really big hands! The greyed-out options won\u2019t fit with the rest of your layout.'
      : '';
  }

  function emitChange({ fromSlotEdit = false } = {}) {
    refit();
    pendingPresetId = null;
    if (fromSlotEdit && matchAtlasPresetId(config) === null) {
      savedCustomConfig = cloneAtlasConfig(config);
      if (persist) saveCustomAtlasConfig(savedCustomConfig);
    }
    if (persist) {
      saveAtlasConfig(config);
    }
    if (typeof onChange === 'function') {
      onChange(cloneAtlasConfig(built));
    }
  }

  function renderInspectorHtml() {
    const meta = SLOT_META[selectedSlot];
    const slot = built[selectedSlot];
    const rows = [];

    if (meta.zone === 'top') {
      const typeBtns = ATLAS_TOP_TYPES.map((t) =>
        chipHtml({
          attr: 'data-atlas-top-type',
          value: t.id,
          label: t.id === 'jug' ? t.label : `${t.label} (${getTopSlotDepthMm(selectedSlot, built, t.id)}mm)`,
          active: slot.type === t.id,
          change: { type: t.id },
        }),
      );
      rows.push(['Shape', typeBtns]);

      if (slot.type === 'sloper') {
        const angleBtns = ATLAS_SLOPER_ANGLES.map((angle) =>
          chipHtml({
            attr: 'data-atlas-sloper-angle',
            value: angle,
            label: `${angle}°`,
            active: slot.angle === angle,
            change: { angle },
          }),
        );
        rows.push(['Angle', angleBtns]);
      }
    } else {
      const depths = meta.zone === 'tier1' ? ATLAS_TIER1_DEPTHS : ATLAS_TIER2_DEPTHS;
      const depthBtns = depths.map((depth) =>
        chipHtml({
          attr: 'data-atlas-depth',
          value: depth,
          label: `${depth} mm`,
          active: slot.depth === depth,
          change: { depth },
        }),
      );
      const profBtns = ATLAS_INNER_PROFILES.map((p) =>
        chipHtml({
          attr: 'data-atlas-profile',
          value: p.id,
          label: p.label,
          active: slot.profile === p.id,
          change: { profile: p.id },
          title: p.hint,
        }),
      );
      rows.push(['Depth', depthBtns], ['Edge', profBtns]);
    }

    const note = fitNoteText();
    return `
      <div class="atlas-inspector__head">
        <span class="atlas-inspector__slot-name">${meta.label}</span>
        <span class="atlas-inspector__slot-val">${formatSlotBadge(selectedSlot, built)}</span>
      </div>
      ${rows
        .map(
          ([label, btns]) => `
      <div class="atlas-inspector__row">
        <span class="atlas-inspector__label">${label}</span>
        <div class="atlas-chip-group">${btns.join('')}</div>
      </div>`,
        )
        .join('')}
      ${note ? `<p id="${svgIdPrefix}-fit-note" class="atlas-fit-note">${note}</p>` : ''}
    `;
  }

  function captureFocusSelector() {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (!active || !containerEl.contains(active)) return null;
    const attrs = [
      'data-atlas-slot',
      'data-atlas-top-type',
      'data-atlas-sloper-angle',
      'data-atlas-depth',
      'data-atlas-profile',
      'data-atlas-preset',
      'data-atlas-confirm-preset',
    ];
    for (const attr of attrs) {
      const val = active.getAttribute(attr);
      if (val !== null) return `[${attr}="${val}"]`;
    }
    if (active.hasAttribute('data-atlas-cancel-preset')) return '[data-atlas-cancel-preset]';
    return null;
  }

  function render(focusSelectorOverride = null) {
    refit();
    const restoreSelector = focusSelectorOverride || captureFocusSelector();
    const activePreset = matchAtlasPresetId(config);
    const isCustomActive = activePreset === null;
    const presetBtns = ATLAS_PRESETS.map(
      (p) => `
      <button type="button" class="atlas-preset-btn ${activePreset === p.id ? 'atlas-preset-btn--active' : ''}"
              data-atlas-preset="${p.id}" aria-pressed="${activePreset === p.id ? 'true' : 'false'}">
        ${p.label}
      </button>
    `,
    ).join('');

    const customBtn = savedCustomConfig
      ? `
      <button type="button" class="atlas-preset-btn ${isCustomActive ? 'atlas-preset-btn--active' : ''}"
              data-atlas-preset="custom" aria-pressed="${isCustomActive ? 'true' : 'false'}">
        Custom
      </button>
    `
      : '';

    const pendingPreset = pendingPresetId ? ATLAS_PRESETS.find((p) => p.id === pendingPresetId) : null;
    const confirmBar = pendingPreset
      ? `
      <div class="atlas-preset-confirm" role="alert">
        <span>Switch to <strong>${pendingPreset.label}</strong>? Your edits will be replaced (still saved under Custom).</span>
        <div class="atlas-preset-confirm__actions">
          <button type="button" class="atlas-preset-confirm__yes" data-atlas-confirm-preset="${pendingPreset.id}">
            Switch
          </button>
          <button type="button" class="atlas-preset-confirm__no" data-atlas-cancel-preset>
            Cancel
          </button>
        </div>
      </div>
    `
      : '';

    viewEl.innerHTML = `
      <div class="atlas-customizer">
        <div class="atlas-customizer__stage">
          ${renderAtlasBlueprintSvg(built, currentMetrics, selectedSlot, svgIdPrefix)}
        </div>
        <div class="atlas-inspector" role="region" aria-label="Selected slot controls">
          ${renderInspectorHtml()}
        </div>
        <div class="atlas-customizer__presets">
          <span class="atlas-inspector__label">Presets</span>
          <div class="atlas-preset-row">${presetBtns}${customBtn}</div>
        </div>
        ${confirmBar}
      </div>
    `;

    const note = fitNoteText();
    if (statusEl.textContent !== note) statusEl.textContent = note;

    if (restoreSelector) {
      const nextEl = viewEl.querySelector(restoreSelector);
      if (nextEl && typeof nextEl.focus === 'function') {
        nextEl.focus({ preventScroll: true });
      }
    }
  }

  function handleSlotSelect(slotKey) {
    if (!ATLAS_SLOT_KEYS.includes(slotKey)) return;
    selectedSlot = slotKey;
    pendingPresetId = null;
    render(`[data-atlas-slot="${slotKey}"]`);
  }

  const validTopTypes = new Set(ATLAS_TOP_TYPES.map((t) => t.id));
  const validProfiles = new Set(ATLAS_INNER_PROFILES.map((p) => p.id));

  function handleClick(e) {
    const confirmBtn = e.target.closest('[data-atlas-confirm-preset]');
    if (confirmBtn) {
      const preset = ATLAS_PRESETS.find((p) => p.id === confirmBtn.dataset.atlasConfirmPreset);
      if (preset) {
        config = cloneAtlasConfig(preset.config);
        pendingPresetId = null;
        render(`[data-atlas-preset="${preset.id}"]`);
        emitChange();
      }
      return;
    }

    if (e.target.closest('[data-atlas-cancel-preset]')) {
      const cancelledId = pendingPresetId;
      pendingPresetId = null;
      render(cancelledId ? `[data-atlas-preset="${cancelledId}"]` : null);
      return;
    }

    const presetBtn = e.target.closest('[data-atlas-preset]');
    if (presetBtn) {
      const targetId = presetBtn.dataset.atlasPreset;
      if (targetId === 'custom') {
        if (savedCustomConfig) {
          config = cloneAtlasConfig(savedCustomConfig);
          pendingPresetId = null;
          render('[data-atlas-preset="custom"]');
          emitChange();
        }
        return;
      }

      const preset = ATLAS_PRESETS.find((p) => p.id === targetId);
      if (preset) {
        if (matchAtlasPresetId(config) === null) {
          pendingPresetId = preset.id;
          render('[data-atlas-confirm-preset]');
          return;
        }
        config = cloneAtlasConfig(preset.config);
        pendingPresetId = null;
        render(`[data-atlas-preset="${preset.id}"]`);
        emitChange();
      }
      return;
    }

    const slotEl = e.target.closest('[data-atlas-slot]');
    if (slotEl) {
      handleSlotSelect(slotEl.dataset.atlasSlot);
      return;
    }

    const topTypeBtn = e.target.closest('[data-atlas-top-type]');
    if (topTypeBtn && (selectedSlot === 'top_left' || selectedSlot === 'top_right')) {
      const nextType = topTypeBtn.dataset.atlasTopType;
      if (!validTopTypes.has(nextType)) return;
      config[selectedSlot].type = nextType;
      emitChange({ fromSlotEdit: true });
      render(`[data-atlas-top-type="${nextType}"]`);
      return;
    }

    const angleBtn = e.target.closest('[data-atlas-sloper-angle]');
    if (angleBtn && (selectedSlot === 'top_left' || selectedSlot === 'top_right')) {
      const nextAngle = Number(angleBtn.dataset.atlasSloperAngle);
      if (!ATLAS_SLOPER_ANGLES.includes(nextAngle)) return;
      config[selectedSlot].angle = nextAngle;
      emitChange({ fromSlotEdit: true });
      render(`[data-atlas-sloper-angle="${nextAngle}"]`);
      return;
    }

    const depthBtn = e.target.closest('[data-atlas-depth]');
    if (depthBtn && selectedSlot !== 'top_left' && selectedSlot !== 'top_right') {
      const nextDepth = Number(depthBtn.dataset.atlasDepth);
      const allowedDepths = SLOT_META[selectedSlot].zone === 'tier1' ? ATLAS_TIER1_DEPTHS : ATLAS_TIER2_DEPTHS;
      if (!allowedDepths.includes(nextDepth)) return;
      config[selectedSlot].depth = nextDepth;
      emitChange({ fromSlotEdit: true });
      render(`[data-atlas-depth="${nextDepth}"]`);
      return;
    }

    const profBtn = e.target.closest('[data-atlas-profile]');
    if (profBtn && selectedSlot !== 'top_left' && selectedSlot !== 'top_right') {
      const nextProfile = profBtn.dataset.atlasProfile;
      if (!validProfiles.has(nextProfile)) return;
      config[selectedSlot].profile = nextProfile;
      emitChange({ fromSlotEdit: true });
      render(`[data-atlas-profile="${nextProfile}"]`);
    }
  }

  function handleKeydown(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const slotEl = e.target.closest('[data-atlas-slot]');
    if (slotEl) {
      e.preventDefault();
      handleSlotSelect(slotEl.dataset.atlasSlot);
    }
  }

  containerEl.addEventListener('click', handleClick);
  containerEl.addEventListener('keydown', handleKeydown);

  render();

  return {
    /** The layout we would build, already eased to fit the scanned hand. */
    getConfig: () => cloneAtlasConfig(built),
    setMetrics: (nextMetrics) => {
      currentMetrics = nextMetrics;
      const changed = refit();
      render();
      if (changed && typeof onChange === 'function') onChange(cloneAtlasConfig(built));
    },
    setConfig: (nextConfig) => {
      config = normalizeAtlasConfig(nextConfig);
      pendingPresetId = null;
      if (matchAtlasPresetId(config) === null) {
        savedCustomConfig = cloneAtlasConfig(config);
      }
      render();
    },
    destroy: () => {
      containerEl.removeEventListener('click', handleClick);
      containerEl.removeEventListener('keydown', handleKeydown);
    },
  };
}
