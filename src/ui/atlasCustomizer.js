/**
 * Unlevel Atlas Hangboard — 6-Slot Modular Customizer & Realistic Front-Elevation SVG.
 * Pure client-side ES module, zero dependencies, 3-point inverted triangle mount.
 */

export const ATLAS_SLOT_KEYS = ['top_left', 'top_right', 't1_left', 't1_right', 't2_left', 't2_right'];

export const ATLAS_TOP_TYPES = [
  { id: 'jug', label: 'Bubble Jug' },
  { id: 'sloper', label: 'Sloper' },
  { id: 'flat', label: 'Flat Edge' },
];

export const ATLAS_SLOPER_ANGLES = [20, 24, 30, 35];

export const ATLAS_TIER1_DEPTHS = [30, 25, 20, 15];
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
      mount_hole_count: 3,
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
      mount_hole_count: 3,
    },
  },
  {
    id: 'stepped_and_flat',
    label: 'Stepped + Classic',
    config: {
      top_left: { type: 'flat', angle: 24 },
      top_right: { type: 'sloper', angle: 24 },
      t1_left: { depth: 25, profile: 'stepped' },
      t1_right: { depth: 20, profile: 'flat' },
      t2_left: { depth: 12, profile: 'stepped' },
      t2_right: { depth: 10, profile: 'flat' },
      mount_hole_count: 3,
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

export function cloneAtlasConfig(cfg) {
  return {
    top_left: { ...cfg.top_left },
    top_right: { ...cfg.top_right },
    t1_left: { ...cfg.t1_left },
    t1_right: { ...cfg.t1_right },
    t2_left: { ...cfg.t2_left },
    t2_right: { ...cfg.t2_right },
    mount_hole_count: 3,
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

  base.mount_hole_count = 3;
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

export function formatSlotBadge(slotKey, cfg) {
  const s = cfg[slotKey];
  if (slotKey === 'top_left' || slotKey === 'top_right') {
    if (s.type === 'sloper') return `${s.angle}° Sloper`;
    if (s.type === 'flat') return 'Flat Edge';
    return 'Bubble Jug';
  }
  const profLabel = ATLAS_INNER_PROFILES.find((p) => p.id === s.profile)?.label || s.profile;
  return `${s.depth} mm · ${profLabel}`;
}

export function formatAtlasSummary(cfg) {
  const top = `${formatSlotBadge('top_left', cfg)} + ${formatSlotBadge('top_right', cfg)}`;
  const t1 = `${cfg.t1_left.depth}/${cfg.t1_right.depth} mm`;
  const t2 = `${cfg.t2_left.depth}/${cfg.t2_right.depth} mm`;
  return `Top: ${top} · Upper: ${t1} · Lower: ${t2} · 3-Point Mount`;
}

function getHandGeometry(metrics) {
  const src = metrics?.byHand?.right || metrics?.byHand?.left || metrics;
  const offsets = src?.offsetsFromMiddleMm || DEFAULT_OFFSETS;
  const widths = src?.widthsMm || DEFAULT_WIDTHS;
  // Right half-board anatomical order left-to-right: [Index, Middle, Ring, Pinky]
  const ordered = [
    { id: 'index', off: Number(offsets.index ?? -8), w: Number(widths.index ?? 19) },
    { id: 'middle', off: Number(offsets.middle ?? 0), w: Number(widths.middle ?? 20.5) },
    { id: 'ring', off: Number(offsets.ring ?? -5), w: Number(widths.ring ?? 19) },
    { id: 'pinky', off: Number(offsets.pinky ?? -20), w: Number(widths.pinky ?? 16) },
  ];
  const maxOff = Math.max(...ordered.map((f) => f.off));
  const drops = ordered.map((f) => Math.max(0, maxOff - f.off));
  const maxDrop = Math.max(12, Math.min(34, Math.max(...drops)));
  const totalW = ordered.reduce((acc, f) => acc + f.w, 0) || 74.5;
  return { ordered, drops, maxDrop, totalW };
}

/**
 * Builds the exact continuous recessed pocket cavity path for a stepped, flat, or rounded slot.
 */
function buildRecessedCavityPath(x, y, w, h, profile, handGeo) {
  const r = 4.5;
  if (profile === 'stepped') {
    const stepMax = h * 0.46;
    const scale = stepMax / handGeo.maxDrop;
    let cx = x;
    const segs = handGeo.ordered.map((f, idx) => {
      const fw = (f.w / handGeo.totalW) * w;
      const prot = (handGeo.maxDrop - handGeo.drops[idx]) * scale;
      const shelfY = y + h - prot;
      const seg = { x0: cx, x1: cx + fw, y: shelfY };
      cx += fw;
      return seg;
    });

    // Trace clockwise: top-left -> top-right -> down right wall -> along stepped bottom shelf -> up left wall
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

  // "flat"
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

function buildInnerPocketSvg(slotKey, x, y, w, h, slotCfg, handGeo, isSelected) {
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });
  const rimStroke = isSelected ? '#e06338' : '#57524b';
  const rimWidth = isSelected ? 2.1 : 1.1;
  // Deeper holds have darker recessed floor shading
  const floorFill = slotCfg.depth >= 20 ? '#0d0c0b' : slotCfg.depth >= 12 ? '#141311' : '#1b1a17';

  let recessMarkup = '';
  if (slotCfg.profile === 'pockets') {
    const gap = 11;
    const twoW = Math.round((w - gap) * 0.63);
    const monoW = w - gap - twoW;
    const ph = h * 0.68;
    const rxTwo = 10;
    const rxMono = Math.min(monoW / 2 - 1, 14);
    recessMarkup = `
      <rect x="${x}" y="${y}" width="${twoW}" height="${ph.toFixed(1)}" rx="${rxTwo}"
            fill="url(#atlas-pocket-grad)" stroke="${rimStroke}" stroke-width="${rimWidth}" />
      <rect x="${x + 2.2}" y="${y + 3.2}" width="${twoW - 4.4}" height="${(ph - 5.4).toFixed(1)}" rx="${Math.max(4, rxTwo - 2)}"
            fill="${floorFill}" opacity="0.92" />
      <rect x="${x + twoW + gap}" y="${y}" width="${monoW}" height="${ph.toFixed(1)}" rx="${rxMono.toFixed(1)}"
            fill="url(#atlas-pocket-grad)" stroke="${rimStroke}" stroke-width="${rimWidth}" />
      <rect x="${x + twoW + gap + 2.2}" y="${y + 3.2}" width="${monoW - 4.4}" height="${(ph - 5.4).toFixed(1)}" rx="${Math.max(4, rxMono - 2).toFixed(1)}"
            fill="${floorFill}" opacity="0.92" />
    `;
  } else {
    const cavityPath = buildRecessedCavityPath(x, y, w, h, slotCfg.profile, handGeo);
    recessMarkup = `
      <path d="${cavityPath}" fill="url(#atlas-pocket-grad)" stroke="${rimStroke}" stroke-width="${rimWidth}" stroke-linejoin="round" />
      <path d="${cavityPath}" fill="${floorFill}" opacity="0.55" transform="translate(0, 3.2) scale(0.985 0.94)" transform-origin="${(x + w / 2).toFixed(1)} ${(y + h / 2).toFixed(1)}" />
    `;
  }

  // Embossed depth label cleanly centered in the flat band below each pocket
  const labelY = y + h + 12;

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      <!-- Invisible hit-box covering full slot + embossed label -->
      <rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 20}" rx="6" fill="transparent" />
      ${recessMarkup}
      <text x="${x + w / 2}" y="${labelY}" text-anchor="middle"
            fill="${isSelected ? '#e87a52' : '#7a7369'}"
            font-size="9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700"
            letter-spacing="0.04em">
        ${slotCfg.depth}mm
      </text>
    </g>
  `;
}

function buildTopZoneSvg(slotKey, x, y, w, h, slotCfg, isSelected, isLeftSlot) {
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });
  const stroke = isSelected ? '#e06338' : 'rgba(255,255,255,0.12)';
  const strokeW = isSelected ? 2 : 1;

  // Sculpted top-surface shading to visually differentiate Bubble Jug vs Sloper vs Flat Edge
  let shapeMarkup = '';
  if (slotCfg.type === 'jug') {
    const archPath = isLeftSlot
      ? `M ${x} ${y + h} L ${x} ${y + 10} Q ${x + w * 0.52} ${y - 4} ${x + w} ${y + 8} L ${x + w} ${y + h} Z`
      : `M ${x} ${y + h} L ${x} ${y + 8} Q ${x + w * 0.48} ${y - 4} ${x + w} ${y + 10} L ${x + w} ${y + h} Z`;
    shapeMarkup = `
      <path d="${archPath}" fill="url(#atlas-jug-grad)" stroke="${stroke}" stroke-width="${strokeW}" />
      <path d="M ${x + 12} ${y + 12} Q ${x + w / 2} ${y + 4} ${x + w - 12} ${y + 12}"
            fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.6" stroke-linecap="round" />
    `;
  } else if (slotCfg.type === 'sloper') {
    const shadeOpacity = ((slotCfg.angle - 15) / 25) * 0.32 + 0.16;
    shapeMarkup = `
      <rect x="${x}" y="${y + 4}" width="${w}" height="${h - 4}" rx="4"
            fill="url(#atlas-sloper-grad)" stroke="${stroke}" stroke-width="${strokeW}" />
      <rect x="${x + 1}" y="${y + 5}" width="${w - 2}" height="${(h - 6) * 0.55}" rx="3"
            fill="#0b0a09" opacity="${shadeOpacity.toFixed(2)}" />
      <line x1="${x + 10}" y1="${y + h - 8}" x2="${x + w - 10}" y2="${y + h - 8}"
            stroke="rgba(255,255,255,0.16)" stroke-width="1.2" />
    `;
  } else {
    shapeMarkup = `
      <rect x="${x}" y="${y + 4}" width="${w}" height="${h - 4}" rx="3"
            fill="url(#atlas-flat-top-grad)" stroke="${stroke}" stroke-width="${strokeW}" />
      <line x1="${x + 8}" y1="${y + 8}" x2="${x + w - 8}" y2="${y + 8}"
            stroke="rgba(255,255,255,0.28)" stroke-width="1.5" stroke-linecap="round" />
    `;
  }

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      ${shapeMarkup}
      <text x="${x + w / 2}" y="${y + h - 10}" text-anchor="middle"
            fill="${isSelected ? '#fcfaf6' : '#c6bfb4'}"
            font-size="8.8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700"
            letter-spacing="0.04em">
        ${labelText.toUpperCase()}
      </text>
    </g>
  `;
}

export function renderAtlasBlueprintSvg(cfg, metrics = null, selectedSlot = 't1_left') {
  const handGeo = getHandGeometry(metrics);
  // Board proportions mirroring unlevel_atlas.scad (189 W × 146.5 H -> scaled ~1.7× inside 360×290 viewBox)
  const bx = 20;
  const by = 14;
  const bw = 320;
  const bh = 258;

  const padX = 18;
  const dividerW = 22;
  const slotW = (bw - padX * 2 - dividerW) / 2; // 131
  const leftX = bx + padX;
  const rightX = leftX + slotW + dividerW;

  const topY = by + 4;
  const topH = 38;
  const boltUpperY = topY + topH + 19;

  const t1Y = boltUpperY + 16;
  const tierH = 58;

  // Staggered depth ramp line between Tier 1 (38 mm) and Tier 2 (23 mm)
  const rampY = t1Y + tierH + 20;
  const t2Y = rampY + 8;

  // 3-point triangle counterbore centers (2 upper + 1 lower nested below Tier 2 left index/shelf)
  const boltUpperL = { cx: leftX + slotW / 2, cy: boltUpperY };
  const boltUpperR = { cx: rightX + slotW / 2, cy: boltUpperY };
  const boltLowerX =
    cfg.t2_left.profile === 'stepped'
      ? leftX + (handGeo.ordered[0].w / handGeo.totalW) * slotW * 0.5
      : leftX + slotW * 0.5;
  const boltLowerY = t2Y + tierH + 2;
  const boltLower = { cx: boltLowerX, cy: boltLowerY };

  const boltsSvg = [boltUpperL, boltUpperR, boltLower]
    .map(
      (b) => `
      <g aria-hidden="true">
        <circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="8.2" fill="#171614" stroke="#47423b" stroke-width="1" />
        <circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="6.4" fill="#100f0e" />
        <circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="2.7" fill="#070606" stroke="#302d28" stroke-width="0.8" />
      </g>
    `,
    )
    .join('');

  return `
    <svg class="atlas-blueprint-svg" viewBox="0 0 360 286" role="img" aria-label="Interactive Unlevel Atlas half-board front elevation">
      <defs>
        <linearGradient id="atlas-t1-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#35322e" />
          <stop offset="100%" stop-color="#292724" />
        </linearGradient>
        <linearGradient id="atlas-t2-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#272522" />
          <stop offset="100%" stop-color="#211f1d" />
        </linearGradient>
        <linearGradient id="atlas-ramp-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#191816" />
          <stop offset="100%" stop-color="#2f2c28" />
        </linearGradient>
        <linearGradient id="atlas-pocket-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0e0d0c" />
          <stop offset="45%" stop-color="#171513" />
          <stop offset="100%" stop-color="#24211e" />
        </linearGradient>
        <linearGradient id="atlas-jug-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4a4640" />
          <stop offset="55%" stop-color="#34312d" />
          <stop offset="100%" stop-color="#272421" />
        </linearGradient>
        <linearGradient id="atlas-sloper-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#23211e" />
          <stop offset="100%" stop-color="#383530" />
        </linearGradient>
        <linearGradient id="atlas-flat-top-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#44403a" />
          <stop offset="100%" stop-color="#2e2b27" />
        </linearGradient>
        <filter id="atlas-drop-shadow" x="-6%" y="-6%" width="112%" height="116%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#0f0e0c" flood-opacity="0.28" />
        </filter>
      </defs>

      <!-- Physical PETG-CF Half-Board Body (38 mm upper tier -> 23 mm lower tier) -->
      <g filter="url(#atlas-drop-shadow)">
        <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="15"
              fill="url(#atlas-t1-face)" stroke="#4d4740" stroke-width="1.4" />
        <!-- Lower staggered tier face (stepped back from 38 mm to 23 mm) -->
        <path d="M ${bx + 1} ${rampY} L ${bx + bw - 1} ${rampY} L ${bx + bw - 1} ${by + bh - 14} Q ${bx + bw - 1} ${by + bh - 1} ${bx + bw - 15} ${by + bh - 1} L ${bx + 15} ${by + bh - 1} Q ${bx + 1} ${by + bh - 1} ${bx + 1} ${by + bh - 14} Z"
              fill="url(#atlas-t2-face)" />
        <!-- Subtle 45-deg outer chamfer highlight -->
        <rect x="${bx + 3}" y="${by + 3}" width="${bw - 6}" height="${bh - 6}" rx="12.5"
              fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
        <!-- Staggered depth transition slope -->
        <rect x="${bx + 2}" y="${rampY - 5}" width="${bw - 4}" height="6" fill="url(#atlas-ramp-grad)" opacity="0.85" />
      </g>

      <!-- Sculpted Top Rail (Left + Right slots) -->
      ${buildTopZoneSvg('top_left', bx + 8, topY, bw / 2 - 12, topH, cfg.top_left, selectedSlot === 'top_left', true)}
      ${buildTopZoneSvg('top_right', bx + bw / 2 + 4, topY, bw / 2 - 12, topH, cfg.top_right, selectedSlot === 'top_right', false)}

      <!-- Recessed Center Hand Marker -->
      <text x="${bx + bw / 2}" y="${boltUpperY + 4}" text-anchor="middle" fill="#635d55"
            font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="800">R</text>

      <!-- 4 Inner Carved Pockets -->
      ${buildInnerPocketSvg('t1_left', leftX, t1Y, slotW, tierH, cfg.t1_left, handGeo, selectedSlot === 't1_left')}
      ${buildInnerPocketSvg('t1_right', rightX, t1Y, slotW, tierH, cfg.t1_right, handGeo, selectedSlot === 't1_right')}
      ${buildInnerPocketSvg('t2_left', leftX, t2Y, slotW, tierH, cfg.t2_left, handGeo, selectedSlot === 't2_left')}
      ${buildInnerPocketSvg('t2_right', rightX, t2Y, slotW, tierH, cfg.t2_right, handGeo, selectedSlot === 't2_right')}

      <!-- 3-Point Triangle Counterbored Bolt Holes -->
      ${boltsSvg}
    </svg>
  `;
}

/**
 * Mounts the interactive 6-slot Atlas customizer into a container element.
 * Returns a small controller `{ getConfig, setMetrics, setConfig }`.
 */
export function mountAtlasCustomizer(containerEl, { initialConfig = null, metrics = null, onChange = null } = {}) {
  if (!containerEl) return null;

  let config = normalizeAtlasConfig(initialConfig);
  let currentMetrics = metrics;
  let selectedSlot = 't1_left';

  function emitChange() {
    if (typeof onChange === 'function') {
      onChange(cloneAtlasConfig(config));
    }
  }

  function renderInspectorHtml() {
    const meta = SLOT_META[selectedSlot];
    const slot = config[selectedSlot];

    if (meta.zone === 'top') {
      const typeBtns = ATLAS_TOP_TYPES.map(
        (t) => `
        <button type="button" class="atlas-chip ${slot.type === t.id ? 'atlas-chip--active' : ''}"
                data-atlas-top-type="${t.id}" aria-pressed="${slot.type === t.id ? 'true' : 'false'}">
          ${t.label}
        </button>
      `,
      ).join('');

      const angleRow =
        slot.type === 'sloper'
          ? `
        <div class="atlas-inspector__row">
          <span class="atlas-inspector__label">Angle</span>
          <div class="atlas-chip-group">
            ${ATLAS_SLOPER_ANGLES.map(
              (ang) => `
              <button type="button" class="atlas-chip ${slot.angle === ang ? 'atlas-chip--active' : ''}"
                      data-atlas-sloper-angle="${ang}" aria-pressed="${slot.angle === ang ? 'true' : 'false'}">
                ${ang}°
              </button>
            `,
            ).join('')}
          </div>
        </div>
      `
          : '';

      return `
        <div class="atlas-inspector__head">
          <span class="atlas-inspector__slot-name">${meta.label}</span>
          <span class="atlas-inspector__slot-val">${formatSlotBadge(selectedSlot, config)}</span>
        </div>
        <div class="atlas-inspector__row">
          <span class="atlas-inspector__label">Shape</span>
          <div class="atlas-chip-group">${typeBtns}</div>
        </div>
        ${angleRow}
      `;
    }

    const depths = meta.zone === 'tier1' ? ATLAS_TIER1_DEPTHS : ATLAS_TIER2_DEPTHS;
    const depthBtns = depths
      .map(
        (d) => `
      <button type="button" class="atlas-chip ${slot.depth === d ? 'atlas-chip--active' : ''}"
              data-atlas-depth="${d}" aria-pressed="${slot.depth === d ? 'true' : 'false'}">
        ${d} mm
      </button>
    `,
      )
      .join('');

    const profBtns = ATLAS_INNER_PROFILES.map(
      (p) => `
      <button type="button" class="atlas-chip ${slot.profile === p.id ? 'atlas-chip--active' : ''}"
              data-atlas-profile="${p.id}" aria-pressed="${slot.profile === p.id ? 'true' : 'false'}"
              title="${p.hint}">
        ${p.label}
      </button>
    `,
    ).join('');

    return `
      <div class="atlas-inspector__head">
        <span class="atlas-inspector__slot-name">${meta.label}</span>
        <span class="atlas-inspector__slot-val">${formatSlotBadge(selectedSlot, config)}</span>
      </div>
      <div class="atlas-inspector__row">
        <span class="atlas-inspector__label">Depth</span>
        <div class="atlas-chip-group">${depthBtns}</div>
      </div>
      <div class="atlas-inspector__row">
        <span class="atlas-inspector__label">Edge</span>
        <div class="atlas-chip-group">${profBtns}</div>
      </div>
    `;
  }

  function render() {
    const activePreset = matchAtlasPresetId(config);
    const presetBtns = ATLAS_PRESETS.map(
      (p) => `
      <button type="button" class="atlas-preset-btn ${activePreset === p.id ? 'atlas-preset-btn--active' : ''}"
              data-atlas-preset="${p.id}" aria-pressed="${activePreset === p.id ? 'true' : 'false'}">
        ${p.label}
      </button>
    `,
    ).join('');

    containerEl.innerHTML = `
      <div class="atlas-customizer">
        <div class="atlas-customizer__presets">
          <span class="atlas-customizer__eyebrow">Click any slot to customize</span>
          <div class="atlas-preset-row">${presetBtns}</div>
        </div>
        <div class="atlas-customizer__stage">
          ${renderAtlasBlueprintSvg(config, currentMetrics, selectedSlot)}
        </div>
        <div class="atlas-inspector" role="region" aria-label="Selected slot controls">
          ${renderInspectorHtml()}
        </div>
      </div>
    `;
  }

  function handleSlotSelect(slotKey) {
    if (!ATLAS_SLOT_KEYS.includes(slotKey)) return;
    selectedSlot = slotKey;
    render();
  }

  containerEl.addEventListener('click', (e) => {
    const presetBtn = e.target.closest('[data-atlas-preset]');
    if (presetBtn) {
      const preset = ATLAS_PRESETS.find((p) => p.id === presetBtn.dataset.atlasPreset);
      if (preset) {
        config = cloneAtlasConfig(preset.config);
        render();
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
      config[selectedSlot].type = topTypeBtn.dataset.atlasTopType;
      render();
      emitChange();
      return;
    }

    const angleBtn = e.target.closest('[data-atlas-sloper-angle]');
    if (angleBtn && (selectedSlot === 'top_left' || selectedSlot === 'top_right')) {
      config[selectedSlot].angle = Number(angleBtn.dataset.atlasSloperAngle);
      render();
      emitChange();
      return;
    }

    const depthBtn = e.target.closest('[data-atlas-depth]');
    if (depthBtn && selectedSlot !== 'top_left' && selectedSlot !== 'top_right') {
      config[selectedSlot].depth = Number(depthBtn.dataset.atlasDepth);
      render();
      emitChange();
      return;
    }

    const profBtn = e.target.closest('[data-atlas-profile]');
    if (profBtn && selectedSlot !== 'top_left' && selectedSlot !== 'top_right') {
      config[selectedSlot].profile = profBtn.dataset.atlasProfile;
      render();
      emitChange();
    }
  });

  containerEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const slotEl = e.target.closest('[data-atlas-slot]');
    if (slotEl) {
      e.preventDefault();
      handleSlotSelect(slotEl.dataset.atlasSlot);
    }
  });

  render();

  return {
    getConfig: () => cloneAtlasConfig(config),
    setMetrics: (nextMetrics) => {
      currentMetrics = nextMetrics;
      render();
    },
    setConfig: (nextConfig) => {
      config = normalizeAtlasConfig(nextConfig);
      render();
    },
  };
}
