/**
 * Unlevel Atlas Hangboard — 6-Slot Modular Customizer & 3/4 Oblique 3D SVG Renderer.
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

// Oblique 3/4 projection constants: +dz recedes toward the mounting wall (up-right in screen space)
const KX = 0.62;
const KY = 0.42;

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

function buildInnerPocket3DSvg(slotKey, x, y, w, h, slotCfg, handGeo, isSelected, clipDefs) {
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });
  const rimStroke = isSelected ? '#e06338' : '#57524b';
  const rimWidth = isSelected ? 2.1 : 1.1;

  // Depth vector into the board (+dx right, -dy up) scaled linearly to real mm depth!
  const dx = slotCfg.depth * KX;
  const dy = -slotCfg.depth * KY;

  let recessMarkup = '';

  if (slotCfg.profile === 'pockets') {
    const gap = 10;
    const twoW = Math.round((w - gap) * 0.63);
    const monoW = w - gap - twoW;
    const ph = h * 0.68;
    const rxTwo = 9.5;
    const rxMono = Math.min(monoW / 2 - 1, 13.5);
    const clipTwoId = `atlas-clip-${slotKey}-two`;
    const clipMonoId = `atlas-clip-${slotKey}-mono`;

    clipDefs.push(
      `<clipPath id="${clipTwoId}"><rect x="${x}" y="${y}" width="${twoW}" height="${ph.toFixed(1)}" rx="${rxTwo}" /></clipPath>`,
      `<clipPath id="${clipMonoId}"><rect x="${x + twoW + gap}" y="${y}" width="${monoW}" height="${ph.toFixed(1)}" rx="${rxMono.toFixed(1)}" /></clipPath>`,
    );

    const drawMiniPocket = (px, pw, prx, clipId) => `
      <!-- Base inner shelf & left side wall -->
      <rect x="${px}" y="${y}" width="${pw}" height="${ph.toFixed(1)}" rx="${prx}" fill="url(#atlas-shelf-lit)" />
      <g clip-path="url(#${clipId})">
        <!-- Visible left inner wall -->
        <rect x="${px}" y="${y}" width="${(dx + 2).toFixed(1)}" height="${ph.toFixed(1)}" fill="#1d1b18" />
        <!-- Recessed back wall shifted by true 3D depth -->
        <rect x="${(px + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" width="${pw}" height="${ph.toFixed(1)}" rx="${prx}"
              fill="#0d0c0b" stroke="#2c2824" stroke-width="0.9" />
      </g>
      <!-- Crisp front rim -->
      <rect x="${px}" y="${y}" width="${pw}" height="${ph.toFixed(1)}" rx="${prx}"
            fill="none" stroke="${rimStroke}" stroke-width="${rimWidth}" />
    `;

    recessMarkup =
      drawMiniPocket(x, twoW, rxTwo, clipTwoId) + drawMiniPocket(x + twoW + gap, monoW, rxMono.toFixed(1), clipMonoId);
  } else {
    const clipId = `atlas-clip-${slotKey}`;
    const cavityPath = buildRecessedCavityPath(x, y, w, h, slotCfg.profile, handGeo);
    clipDefs.push(`<clipPath id="${clipId}"><path d="${cavityPath}" /></clipPath>`);

    // Build explicit 3D shelf faces + vertical step risers so depth is unmistakable
    let shelfFaces = '';
    if (slotCfg.profile === 'stepped') {
      const segs = computeSteppedSegments(x, y, w, h, handGeo);
      const quads = segs.map((s, idx) => {
        const quad = `<polygon points="${s.x0.toFixed(1)},${s.y.toFixed(1)} ${s.x1.toFixed(1)},${s.y.toFixed(1)} ${(s.x1 + dx).toFixed(1)},${(s.y + dy).toFixed(1)} ${(s.x0 + dx).toFixed(1)},${(s.y + dy).toFixed(1)}" fill="url(#atlas-shelf-lit)" stroke="#4c4740" stroke-width="0.6" />`;
        // Vertical step side wall facing left (visible when right neighbor is lower)
        let riser = '';
        if (idx > 0 && segs[idx - 1].y > s.y) {
          const yLow = segs[idx - 1].y;
          riser = `<polygon points="${s.x0.toFixed(1)},${s.y.toFixed(1)} ${s.x0.toFixed(1)},${yLow.toFixed(1)} ${(s.x0 + dx).toFixed(1)},${(yLow + dy).toFixed(1)} ${(s.x0 + dx).toFixed(1)},${(s.y + dy).toFixed(1)}" fill="#1e1c19" stroke="#36322d" stroke-width="0.5" />`;
        }
        return riser + quad;
      });
      shelfFaces = quads.join('');
    } else if (slotCfg.profile === 'rounded') {
      const shelfSideY = y + h - h * 0.24;
      const shelfPeakY = y + h - h * 0.44;
      const xm = x + w / 2;
      shelfFaces = `<path d="M ${x.toFixed(1)} ${shelfSideY.toFixed(1)} Q ${xm.toFixed(1)} ${shelfPeakY.toFixed(1)} ${(x + w).toFixed(1)} ${shelfSideY.toFixed(1)} L ${(x + w + dx).toFixed(1)} ${(shelfSideY + dy).toFixed(1)} Q ${(xm + dx).toFixed(1)} ${(shelfPeakY + dy).toFixed(1)} ${(x + dx).toFixed(1)} ${(shelfSideY + dy).toFixed(1)} Z" fill="url(#atlas-shelf-lit)" stroke="#4c4740" stroke-width="0.6" />`;
    } else {
      const shelfY = y + h - h * 0.28;
      shelfFaces = `<polygon points="${x.toFixed(1)},${shelfY.toFixed(1)} ${(x + w).toFixed(1)},${shelfY.toFixed(1)} ${(x + w + dx).toFixed(1)},${(shelfY + dy).toFixed(1)} ${(x + dx).toFixed(1)},${(shelfY + dy).toFixed(1)}" fill="url(#atlas-shelf-lit)" stroke="#4c4740" stroke-width="0.6" />`;
    }

    recessMarkup = `
      <g clip-path="url(#${clipId})">
        <!-- Left inner vertical wall -->
        <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#1b1917" />
        <!-- Recessed back floor shifted by exact 3D depth -->
        <path d="${cavityPath}" transform="translate(${dx.toFixed(1)}, ${dy.toFixed(1)})"
              fill="#0c0b0a" stroke="#2c2824" stroke-width="0.9" />
        <!-- Lit 3D finger contact shelves receding into the pocket -->
        ${shelfFaces}
      </g>
      <!-- Front pocket opening rim -->
      <path d="${cavityPath}" fill="none" stroke="${rimStroke}" stroke-width="${rimWidth}" stroke-linejoin="round" />
    `;
  }

  const labelY = y + h + 12;

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      <rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 18}" rx="6" fill="transparent" />
      ${recessMarkup}
      <text x="${x + w / 2}" y="${labelY}" text-anchor="middle"
            fill="${isSelected ? '#e87a52' : '#7f776c'}"
            font-size="8.8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700"
            letter-spacing="0.04em">
        ${slotCfg.depth}mm
      </text>
    </g>
  `;
}

function buildTopZone3DSvg(slotKey, x, y, w, h, slotCfg, dxFull, dyFull, isSelected) {
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });
  const stroke = isSelected ? '#e06338' : 'rgba(255,255,255,0.14)';
  const strokeW = isSelected ? 2 : 0.9;

  // Front lip + receding 3D top surface (extends dxFull, dyFull back to wall!)
  let shapeMarkup = '';
  if (slotCfg.type === 'jug') {
    const crownLift = -6;
    const fL = [x, y + 6];
    const fR = [x + w, y + 6];
    const bL = [x + dxFull, y + 6 + dyFull];
    const bR = [x + w + dxFull, y + 6 + dyFull];
    shapeMarkup = `
      <!-- 3D pillowed top dome receding to wall -->
      <path d="M ${fL[0].toFixed(1)} ${fL[1].toFixed(1)} Q ${(x + w / 2).toFixed(1)} ${(y + crownLift).toFixed(1)} ${fR[0].toFixed(1)} ${fR[1].toFixed(1)} L ${bR[0].toFixed(1)} ${bR[1].toFixed(1)} Q ${(x + w / 2 + dxFull).toFixed(1)} ${(y + crownLift + dyFull).toFixed(1)} ${bL[0].toFixed(1)} ${bL[1].toFixed(1)} Z"
            fill="url(#atlas-jug-top)" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />
      <!-- Front jug face -->
      <path d="M ${fL[0].toFixed(1)} ${fL[1].toFixed(1)} Q ${(x + w / 2).toFixed(1)} ${(y + crownLift).toFixed(1)} ${fR[0].toFixed(1)} ${fR[1].toFixed(1)} L ${fR[0].toFixed(1)} ${(y + h).toFixed(1)} L ${fL[0].toFixed(1)} ${(y + h).toFixed(1)} Z"
            fill="url(#atlas-jug-front)" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />
    `;
  } else if (slotCfg.type === 'sloper') {
    // Steeper sloper angle visibly drops the front nose lower relative to the back wall edge!
    const frontDrop = 5 + ((slotCfg.angle - 15) / 20) * 12;
    const fL = [x, y + frontDrop];
    const fR = [x + w, y + frontDrop];
    const bL = [x + dxFull, y + 3 + dyFull];
    const bR = [x + w + dxFull, y + 3 + dyFull];
    shapeMarkup = `
      <!-- Angled 3D sloper plane visibly tilting toward climber -->
      <polygon points="${fL[0].toFixed(1)},${fL[1].toFixed(1)} ${fR[0].toFixed(1)},${fR[1].toFixed(1)} ${bR[0].toFixed(1)},${bR[1].toFixed(1)} ${bL[0].toFixed(1)},${bL[1].toFixed(1)}"
               fill="url(#atlas-sloper-top)" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />
      <!-- Front nose below sloper -->
      <polygon points="${fL[0].toFixed(1)},${fL[1].toFixed(1)} ${fR[0].toFixed(1)},${fR[1].toFixed(1)} ${fR[0].toFixed(1)},${(y + h).toFixed(1)} ${fL[0].toFixed(1)},${(y + h).toFixed(1)}"
               fill="url(#atlas-t1-face)" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />
    `;
  } else {
    // Crisp flat 3D top shelf receding to wall
    const fL = [x, y + 5];
    const fR = [x + w, y + 5];
    const bL = [x + dxFull, y + 5 + dyFull];
    const bR = [x + w + dxFull, y + 5 + dyFull];
    shapeMarkup = `
      <polygon points="${fL[0].toFixed(1)},${fL[1].toFixed(1)} ${fR[0].toFixed(1)},${fR[1].toFixed(1)} ${bR[0].toFixed(1)},${bR[1].toFixed(1)} ${bL[0].toFixed(1)},${bL[1].toFixed(1)}"
               fill="url(#atlas-flat-top)" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />
      <polygon points="${fL[0].toFixed(1)},${fL[1].toFixed(1)} ${fR[0].toFixed(1)},${fR[1].toFixed(1)} ${fR[0].toFixed(1)},${(y + h).toFixed(1)} ${fL[0].toFixed(1)},${(y + h).toFixed(1)}"
               fill="url(#atlas-t1-face)" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />
    `;
  }

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      ${shapeMarkup}
      <text x="${(x + w / 2 + dxFull * 0.45).toFixed(1)}" y="${(y + 7 + dyFull * 0.48).toFixed(1)}" text-anchor="middle"
            fill="${isSelected ? '#fcfaf6' : '#d2cbc0'}"
            font-size="8.4" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700"
            letter-spacing="0.04em">
        ${labelText.toUpperCase()}
      </text>
    </g>
  `;
}

export function renderAtlasBlueprintSvg(cfg, metrics = null, selectedSlot = 't1_left') {
  const handGeo = getHandGeometry(metrics);
  const clipDefs = [];

  // Real CAD Z-thicknesses (mm): backplate 8 mm + max tier depth
  const t1Thick = 8 + Math.max(cfg.t1_left.depth, cfg.t1_right.depth); // 23..38 mm
  const t2Thick = 8 + Math.max(cfg.t2_left.depth, cfg.t2_right.depth); // 14..23 mm
  const stepBackMm = Math.max(0, t1Thick - t2Thick);

  const dxT1 = t1Thick * KX;
  const dyT1 = -t1Thick * KY;
  const dxT2 = t2Thick * KX;
  const dyT2 = -t2Thick * KY;
  const dxStep = stepBackMm * KX;
  const dyStep = -stepBackMm * KY;

  // Front-face origin for Tier 1 (shifted slightly down-left so receding 3D top + right side fit cleanly)
  const bx = 18;
  const by = 32;
  const bw = 304;
  const bh = 248;

  const padX = 16;
  const dividerW = 20;
  const slotW = (bw - padX * 2 - dividerW) / 2; // 126
  const leftX = bx + padX;
  const rightX = leftX + slotW + dividerW;

  const topY = by;
  const topH = 30;
  const boltUpperY = topY + topH + 17;
  const t1Y = boltUpperY + 15;
  const tierH = 56;

  // Staggered depth transition line between Tier 1 front face and Tier 2 stepped-back front face
  const rampY = t1Y + tierH + 20;
  // Tier 2 front face sits recessed by (dxStep, dyStep) toward the wall!
  const t2Bx = bx + dxStep;
  const t2LeftX = leftX + dxStep;
  const t2RightX = rightX + dxStep;
  const t2TopY = rampY + dyStep;
  const t2Y = t2TopY + 10;
  const t2BotY = by + bh + dyStep;

  // 3-point triangle bolt centers
  const boltUpperL = { cx: leftX + slotW / 2, cy: boltUpperY, dz: t1Thick - 8 };
  const boltUpperR = { cx: rightX + slotW / 2, cy: boltUpperY, dz: t1Thick - 8 };
  const boltLowerX =
    cfg.t2_left.profile === 'stepped'
      ? t2LeftX + (handGeo.ordered[0].w / handGeo.totalW) * slotW * 0.5
      : t2LeftX + slotW * 0.5;
  const boltLowerY = t2Y + tierH + 2;
  const boltLower = { cx: boltLowerX, cy: boltLowerY, dz: Math.max(4, t2Thick - 8) };

  const boltsSvg = [boltUpperL, boltUpperR, boltLower]
    .map((b) => {
      const bdx = Math.min(4.5, b.dz * KX * 0.25);
      const bdy = Math.max(-3.0, -b.dz * KY * 0.25);
      return `
        <g aria-hidden="true">
          <circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="7.6" fill="#171614" stroke="#4d4740" stroke-width="1" />
          <circle cx="${(b.cx + bdx * 0.5).toFixed(1)}" cy="${(b.cy + bdy * 0.5).toFixed(1)}" r="5.6" fill="#0e0d0c" />
          <circle cx="${(b.cx + bdx).toFixed(1)}" cy="${(b.cy + bdy).toFixed(1)}" r="2.4" fill="#050505" stroke="#2f2c27" stroke-width="0.7" />
        </g>
      `;
    })
    .join('');

  // Right-side 3D thickness profile polygons (visibly shows staggered 38 mm upper -> 23 mm lower!)
  const rx1 = bx + bw;
  const rx2 = t2Bx + bw;
  const rightSideT1 = `
    <polygon points="${rx1.toFixed(1)},${(by + 6).toFixed(1)} ${(rx1 + dxT1).toFixed(1)},${(by + 6 + dyT1).toFixed(1)} ${(rx1 + dxT1).toFixed(1)},${(rampY + dyT1).toFixed(1)} ${rx1.toFixed(1)},${rampY.toFixed(1)}"
             fill="url(#atlas-side-wall)" stroke="#47423b" stroke-width="0.9" stroke-linejoin="round" />
  `;
  const rightSideT2 = `
    <polygon points="${rx2.toFixed(1)},${t2TopY.toFixed(1)} ${(rx2 + dxT2).toFixed(1)},${(t2TopY + dyT2).toFixed(1)} ${(rx2 + dxT2).toFixed(1)},${(t2BotY - 10 + dyT2).toFixed(1)} ${rx2.toFixed(1)},${(t2BotY - 10).toFixed(1)}"
             fill="url(#atlas-side-wall)" stroke="#47423b" stroke-width="0.9" stroke-linejoin="round" />
  `;
  // Visible underside/step ramp connecting Tier 1 bottom edge to stepped-back Tier 2 front face
  const stepRampFace = `
    <polygon points="${(bx + 2).toFixed(1)},${rampY.toFixed(1)} ${(rx1 - 2).toFixed(1)},${rampY.toFixed(1)} ${(rx2 - 2).toFixed(1)},${t2TopY.toFixed(1)} ${(t2Bx + 2).toFixed(1)},${t2TopY.toFixed(1)}"
             fill="url(#atlas-ramp-grad)" stroke="#3e3933" stroke-width="0.8" />
  `;

  // Build inner 3D pockets (populates clipDefs)
  const p1L = buildInnerPocket3DSvg(
    't1_left',
    leftX,
    t1Y,
    slotW,
    tierH,
    cfg.t1_left,
    handGeo,
    selectedSlot === 't1_left',
    clipDefs,
  );
  const p1R = buildInnerPocket3DSvg(
    't1_right',
    rightX,
    t1Y,
    slotW,
    tierH,
    cfg.t1_right,
    handGeo,
    selectedSlot === 't1_right',
    clipDefs,
  );
  const p2L = buildInnerPocket3DSvg(
    't2_left',
    t2LeftX,
    t2Y,
    slotW,
    tierH,
    cfg.t2_left,
    handGeo,
    selectedSlot === 't2_left',
    clipDefs,
  );
  const p2R = buildInnerPocket3DSvg(
    't2_right',
    t2RightX,
    t2Y,
    slotW,
    tierH,
    cfg.t2_right,
    handGeo,
    selectedSlot === 't2_right',
    clipDefs,
  );

  return `
    <svg class="atlas-blueprint-svg" viewBox="0 0 366 292" role="img" aria-label="Interactive 3/4 view of the Unlevel Atlas hangboard showing real hold depths">
      <defs>
        <linearGradient id="atlas-t1-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#36332f" />
          <stop offset="100%" stop-color="#2a2824" />
        </linearGradient>
        <linearGradient id="atlas-t2-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#292724" />
          <stop offset="100%" stop-color="#22201d" />
        </linearGradient>
        <linearGradient id="atlas-side-wall" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#23211e" />
          <stop offset="100%" stop-color="#171614" />
        </linearGradient>
        <linearGradient id="atlas-ramp-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#161513" />
          <stop offset="100%" stop-color="#252320" />
        </linearGradient>
        <linearGradient id="atlas-shelf-lit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3e3a34" />
          <stop offset="100%" stop-color="#2b2824" />
        </linearGradient>
        <linearGradient id="atlas-jug-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#524d46" />
          <stop offset="100%" stop-color="#3a3631" />
        </linearGradient>
        <linearGradient id="atlas-jug-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#413d38" />
          <stop offset="100%" stop-color="#2e2b27" />
        </linearGradient>
        <linearGradient id="atlas-sloper-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#282522" />
          <stop offset="100%" stop-color="#433f39" />
        </linearGradient>
        <linearGradient id="atlas-flat-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4e4942" />
          <stop offset="100%" stop-color="#3d3933" />
        </linearGradient>
        <filter id="atlas-drop-shadow" x="-8%" y="-8%" width="120%" height="120%">
          <feDropShadow dx="4" dy="8" stdDeviation="6" flood-color="#100f0d" flood-opacity="0.3" />
        </filter>
        ${clipDefs.join('\n        ')}
      </defs>

      <!-- 3D Staggered PETG-CF Half-Board Body -->
      <g filter="url(#atlas-drop-shadow)">
        <!-- Right-side 3D thickness walls (shows 38 mm -> 23 mm staggered depth) -->
        ${rightSideT2}
        ${rightSideT1}

        <!-- Lower staggered Tier 2 front face -->
        <path d="M ${t2Bx.toFixed(1)} ${t2TopY.toFixed(1)} L ${(t2Bx + bw).toFixed(1)} ${t2TopY.toFixed(1)} L ${(t2Bx + bw).toFixed(1)} ${(t2BotY - 12).toFixed(1)} Q ${(t2Bx + bw).toFixed(1)} ${t2BotY.toFixed(1)} ${(t2Bx + bw - 12).toFixed(1)} ${t2BotY.toFixed(1)} L ${(t2Bx + 12).toFixed(1)} ${t2BotY.toFixed(1)} Q ${t2Bx.toFixed(1)} ${t2BotY.toFixed(1)} ${t2Bx.toFixed(1)} ${(t2BotY - 12).toFixed(1)} Z"
              fill="url(#atlas-t2-face)" stroke="#4c463f" stroke-width="1.2" />

        <!-- Sloped transition ramp between Tier 1 & Tier 2 -->
        ${stepRampFace}

        <!-- Upper Tier 1 front face -->
        <path d="M ${(bx + 12).toFixed(1)} ${(by + 5).toFixed(1)} L ${(bx + bw - 12).toFixed(1)} ${(by + 5).toFixed(1)} Q ${(bx + bw).toFixed(1)} ${(by + 5).toFixed(1)} ${(bx + bw).toFixed(1)} ${(by + 16).toFixed(1)} L ${(bx + bw).toFixed(1)} ${rampY.toFixed(1)} L ${bx.toFixed(1)} ${rampY.toFixed(1)} L ${bx.toFixed(1)} ${(by + 16).toFixed(1)} Q ${bx.toFixed(1)} ${(by + 5).toFixed(1)} ${(bx + 12).toFixed(1)} ${(by + 5).toFixed(1)} Z"
              fill="url(#atlas-t1-face)" stroke="#524c44" stroke-width="1.2" />
      </g>

      <!-- Sculpted 3D Top Rail (Left + Right slots receding to wall) -->
      ${buildTopZone3DSvg('top_left', bx, topY, bw / 2 - 2, topH, cfg.top_left, dxT1, dyT1, selectedSlot === 'top_left')}
      ${buildTopZone3DSvg('top_right', bx + bw / 2 + 2, topY, bw / 2 - 2, topH, cfg.top_right, dxT1, dyT1, selectedSlot === 'top_right')}

      <!-- Recessed Center Hand Marker -->
      <text x="${(bx + bw / 2).toFixed(1)}" y="${(boltUpperY + 4).toFixed(1)}" text-anchor="middle" fill="#686158"
            font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="800">R</text>

      <!-- 4 Recessed 3D Carved Pockets -->
      ${p1L}
      ${p1R}
      ${p2L}
      ${p2R}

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
