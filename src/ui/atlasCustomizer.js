/**
 * Unlevel Atlas Hangboard — 6-Slot Modular Customizer & Live SVG Blueprint.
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
    if (s.type === 'flat') return 'Flat Top';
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
  const ordered = [
    { id: 'index', off: Number(offsets.index ?? -8), w: Number(widths.index ?? 19), color: '#38bdf8' },
    { id: 'middle', off: Number(offsets.middle ?? 0), w: Number(widths.middle ?? 20.5), color: '#22c55e' },
    { id: 'ring', off: Number(offsets.ring ?? -5), w: Number(widths.ring ?? 19), color: '#f59e0b' },
    { id: 'pinky', off: Number(offsets.pinky ?? -20), w: Number(widths.pinky ?? 16), color: '#f43f5e' },
  ];
  const maxOff = Math.max(...ordered.map((f) => f.off));
  const drops = ordered.map((f) => Math.max(0, maxOff - f.off));
  const maxDrop = Math.max(12, Math.min(34, Math.max(...drops)));
  const totalW = ordered.reduce((acc, f) => acc + f.w, 0) || 74.5;
  return { ordered, drops, maxDrop, totalW };
}

function buildInnerSlotSvg(slotKey, x, y, w, h, slotCfg, handGeo, isSelected) {
  const stroke = isSelected ? '#c4491f' : '#4a453e';
  const strokeW = isSelected ? 2 : 1.1;
  const bgFill = isSelected ? 'rgba(196, 73, 31, 0.14)' : '#23211e';
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });

  let innerArt = '';
  if (slotCfg.profile === 'stepped') {
    const padX = 5;
    const innerW = w - padX * 2;
    const shelfScale = Math.min(0.46, (h * 0.44) / handGeo.maxDrop);
    let cx = x + padX;
    const stepBars = handGeo.ordered.map((f, idx) => {
      const fw = (f.w / handGeo.totalW) * innerW;
      const prot = (handGeo.maxDrop - handGeo.drops[idx]) * shelfScale;
      const barH = Math.max(5, 5 + prot);
      const barY = y + h - 4 - barH;
      const rect = `<rect x="${cx.toFixed(1)}" y="${barY.toFixed(1)}" width="${Math.max(2, fw - 1.2).toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="${f.color}" fill-opacity="${isSelected ? '0.88' : '0.68'}" />`;
      cx += fw;
      return rect;
    });
    innerArt = stepBars.join('');
  } else if (slotCfg.profile === 'flat') {
    const shelfY = y + h - 13;
    innerArt = `<rect x="${x + 6}" y="${shelfY}" width="${w - 12}" height="8" rx="2.5" fill="#9c9487" fill-opacity="${isSelected ? '0.75' : '0.5'}" />`;
  } else if (slotCfg.profile === 'rounded') {
    const x1 = x + 6;
    const x2 = x + w - 6;
    const xm = x + w / 2;
    const yb = y + h - 5;
    const ys = y + h - 12;
    const yp = y + h - 22;
    innerArt = `<path d="M ${x1} ${yb} L ${x1} ${ys} Q ${xm} ${yp} ${x2} ${ys} L ${x2} ${yb} Z" fill="#9c9487" fill-opacity="${isSelected ? '0.75' : '0.5'}" />`;
  } else if (slotCfg.profile === 'pockets') {
    const py = y + 18;
    const ph = h - 25;
    const twoW = Math.round((w - 22) * 0.62);
    const monoW = w - 22 - twoW;
    innerArt = `
      <rect x="${x + 7}" y="${py}" width="${twoW}" height="${ph}" rx="7" fill="#141311" stroke="${isSelected ? '#c4491f' : '#6c655b'}" stroke-width="1.2" />
      <rect x="${x + 15 + twoW}" y="${py}" width="${monoW}" height="${ph}" rx="9" fill="#141311" stroke="${isSelected ? '#c4491f' : '#6c655b'}" stroke-width="1.2" />
    `;
  }

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${bgFill}" stroke="${stroke}" stroke-width="${strokeW}" />
      ${innerArt}
      <text x="${x + w / 2}" y="${y + 13}" text-anchor="middle" fill="${isSelected ? '#fcfaf6' : '#d9d1c3'}"
            font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600">
        ${labelText}
      </text>
    </g>
  `;
}

function buildTopSlotSvg(slotKey, x, y, w, h, slotCfg, isSelected) {
  const stroke = isSelected ? '#c4491f' : '#4a453e';
  const strokeW = isSelected ? 2 : 1.1;
  const bgFill = isSelected ? 'rgba(196, 73, 31, 0.16)' : '#252320';
  const labelText = formatSlotBadge(slotKey, { [slotKey]: slotCfg });

  let contour = '';
  if (slotCfg.type === 'jug') {
    contour = `<path d="M ${x + 8} ${y + h - 7} Q ${x + w / 2} ${y + 5} ${x + w - 8} ${y + h - 7}" fill="none" stroke="${isSelected ? '#f7f4ee' : '#9c9487'}" stroke-width="2" stroke-linecap="round" />`;
  } else if (slotCfg.type === 'sloper') {
    const drop = Math.round(((slotCfg.angle - 15) / 25) * 10 + 5);
    contour = `<line x1="${x + 10}" y1="${y + 9}" x2="${x + w - 10}" y2="${y + 9 + drop}" stroke="${isSelected ? '#f7f4ee' : '#9c9487'}" stroke-width="2" stroke-linecap="round" />`;
  } else {
    contour = `<line x1="${x + 10}" y1="${y + 11}" x2="${x + w - 10}" y2="${y + 11}" stroke="${isSelected ? '#f7f4ee' : '#9c9487'}" stroke-width="2" stroke-linecap="round" />`;
  }

  return `
    <g class="atlas-svg-slot ${isSelected ? 'atlas-svg-slot--selected' : ''}"
       data-atlas-slot="${slotKey}" role="button" tabindex="0"
       aria-pressed="${isSelected ? 'true' : 'false'}"
       aria-label="${SLOT_META[slotKey].label}: ${labelText}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${bgFill}" stroke="${stroke}" stroke-width="${strokeW}" />
      ${contour}
      <text x="${x + w / 2}" y="${y + h - 8}" text-anchor="middle" fill="${isSelected ? '#fcfaf6' : '#d9d1c3'}"
            font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600">
        ${labelText}
      </text>
    </g>
  `;
}

export function renderAtlasBlueprintSvg(cfg, metrics = null, selectedSlot = 'top_left') {
  const handGeo = getHandGeometry(metrics);
  const slotW = 136;
  const leftX = 20;
  const rightX = 184;
  const topY = 18;
  const topH = 42;
  const t1Y = 92;
  const t2Y = 174;
  const tierH = 66;

  // 3-point triangle mount holes (2 upper + 1 lower under Tier 2 left index/shelf)
  const boltUpperLeft = { cx: leftX + slotW / 2, cy: 76 };
  const boltUpperRight = { cx: rightX + slotW / 2, cy: 76 };
  const boltLower = {
    cx: cfg.t2_left.profile === 'stepped' ? leftX + 22 : leftX + slotW / 2,
    cy: t2Y + tierH + 10,
  };

  const boltsSvg = [boltUpperLeft, boltUpperRight, boltLower]
    .map(
      (b) => `
      <circle cx="${b.cx}" cy="${b.cy}" r="6.2" fill="#121110" stroke="#5b544c" stroke-width="1" />
      <circle cx="${b.cx}" cy="${b.cy}" r="2.4" fill="#322e2a" />
    `,
    )
    .join('');

  return `
    <svg class="atlas-blueprint-svg" viewBox="0 0 340 270" role="img" aria-label="Interactive Unlevel Atlas 6-slot hangboard blueprint (half-board)">
      <rect x="6" y="6" width="328" height="258" rx="10" fill="#181715" stroke="#3c3731" stroke-width="1.4" />
      <!-- Subtle corner registration ticks -->
      <path d="M 14 22 L 14 14 L 22 14 M 326 22 L 326 14 L 318 14 M 14 248 L 14 256 L 22 256 M 326 248 L 326 256 L 318 256"
            fill="none" stroke="#4a453e" stroke-width="1" />

      <!-- 3-Point Mount Counterbores -->
      ${boltsSvg}
      <text x="170" y="79" text-anchor="middle" fill="#6f685e" font-size="8.5"
            font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700">L / R PAIR</text>

      <!-- 6 Interactive Slots -->
      ${buildTopSlotSvg('top_left', leftX, topY, slotW, topH, cfg.top_left, selectedSlot === 'top_left')}
      ${buildTopSlotSvg('top_right', rightX, topY, slotW, topH, cfg.top_right, selectedSlot === 'top_right')}
      ${buildInnerSlotSvg('t1_left', leftX, t1Y, slotW, tierH, cfg.t1_left, handGeo, selectedSlot === 't1_left')}
      ${buildInnerSlotSvg('t1_right', rightX, t1Y, slotW, tierH, cfg.t1_right, handGeo, selectedSlot === 't1_right')}
      ${buildInnerSlotSvg('t2_left', leftX, t2Y, slotW, tierH, cfg.t2_left, handGeo, selectedSlot === 't2_left')}
      ${buildInnerSlotSvg('t2_right', rightX, t2Y, slotW, tierH, cfg.t2_right, handGeo, selectedSlot === 't2_right')}

      <text x="170" y="256" text-anchor="middle" fill="#8b8378" font-size="8.5"
            font-family="ui-monospace, SFMono-Regular, Menlo, monospace">
        Tap any of the 6 slots to customize · 3-point triangle mount
      </text>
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
          <span class="atlas-customizer__eyebrow">Quick Presets</span>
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
