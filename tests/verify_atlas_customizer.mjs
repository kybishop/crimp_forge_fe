import assert from 'node:assert/strict';
import {
  ATLAS_PRESETS,
  ATLAS_TIER1_DEPTHS,
  ATLAS_TIER2_DEPTHS,
  createDefaultAtlasConfig,
  formatAtlasSummary,
  formatSlotBadge,
  getTopSlotDepthMm,
  loadSavedAtlasConfig,
  loadSavedCustomAtlasConfig,
  matchAtlasPresetId,
  normalizeAtlasConfig,
  renderAtlasBlueprintSvg,
  saveAtlasConfig,
  saveCustomAtlasConfig,
} from '../src/ui/atlasCustomizer.js';

// 1. Default config matches All-Arounder preset and enforces 4-point mount
const def = createDefaultAtlasConfig();
assert.equal(def.mount_hole_count, 4);
assert.equal(matchAtlasPresetId(def), 'all_arounder');
assert.ok(ATLAS_TIER1_DEPTHS.includes(12));
assert.ok(ATLAS_TIER1_DEPTHS.includes(10));
assert.ok(ATLAS_TIER1_DEPTHS.includes(def.t1_left.depth));
assert.ok(ATLAS_TIER2_DEPTHS.includes(def.t2_right.depth));

// 1b. Shallow Tier 1 depths (12/10 mm) pair freely with any Tier 2 depth (30 mm Tier 1 Z floor preserves overhang)
const shallowT1 = normalizeAtlasConfig({
  t1_left: { depth: 12, profile: 'stepped' },
  t1_right: { depth: 10, profile: 'flat' },
  t2_left: { depth: 15, profile: 'stepped' },
  t2_right: { depth: 10, profile: 'rounded' },
});
assert.equal(shallowT1.t1_left.depth, 12);
assert.equal(shallowT1.t1_right.depth, 10);
assert.equal(shallowT1.t2_left.depth, 15);
assert.equal(shallowT1.t2_right.depth, 10);
const shallowSvg = renderAtlasBlueprintSvg(shallowT1, null, 't1_right', 'atlas-shallow');
assert.ok(!shallowSvg.includes('NaN'), 'shallow Tier 1 SVG must never contain NaN');

// 1c. Dynamic top-slot depths (Flat Edge tracks column Tier 1 Z floored at 30 mm; Sloper/Jug use 45 mm hood)
assert.equal(getTopSlotDepthMm('top_left', def, 'flat'), 38); // 8 + 30
assert.equal(getTopSlotDepthMm('top_right', def, 'flat'), 30); // max(30, 8 + 20)
assert.equal(getTopSlotDepthMm('top_right', def, 'sloper'), 45);
assert.equal(formatSlotBadge('top_right', def), '24° Sloper (45mm)');
assert.equal(
  formatSlotBadge('top_left', {
    ...def,
    top_left: { type: 'flat', angle: 24 },
    t1_left: { depth: 25, profile: 'stepped' },
  }),
  'Flat Edge (33mm)',
);
assert.equal(ATLAS_PRESETS.find((p) => p.id === 'stepped_and_flat')?.config.top_left.type, 'jug');

// 2. Single-digit Tier 2 depths (10..6 mm) & pockets normalize cleanly; invalid values (incl. 40 deg) fall back
const custom = normalizeAtlasConfig({
  top_left: { type: 'sloper', angle: 35 },
  top_right: { type: 'invalid', angle: 40 },
  t1_left: { depth: 25, profile: 'pockets' },
  t2_left: { depth: 6, profile: 'rounded' },
  t2_right: { depth: 7, profile: 'flat' },
  mount_hole_count: 3,
});
assert.equal(custom.top_left.type, 'sloper');
assert.equal(custom.top_left.angle, 35);
assert.equal(custom.top_right.type, 'sloper'); // fallback to default top_right
assert.equal(custom.top_right.angle, 24); // 40 deg rejected, falls back to 24 deg
assert.equal(custom.t1_left.depth, 25);
assert.equal(custom.t1_left.profile, 'pockets');
assert.equal(custom.t2_left.depth, 6);
assert.equal(custom.t2_right.depth, 7);
assert.equal(custom.mount_hole_count, 4); // always locked to 4-point mount
assert.equal(matchAtlasPresetId(custom), null);

// 3. Summary & SVG render cleanly with all 6 interactive slots, zero NaN, and unique idPrefix
const summary = formatAtlasSummary(custom);
assert.ok(summary.includes('35° Sloper (45mm)'));
assert.ok(summary.includes('6/7 mm'));
assert.ok(!summary.includes('4-Point'));

const svg = renderAtlasBlueprintSvg(custom, null, 't1_left', 'atlas-test');
for (const key of ['top_left', 'top_right', 't1_left', 't1_right', 't2_left', 't2_right']) {
  assert.ok(svg.includes(`data-atlas-slot="${key}"`), `missing slot ${key} in SVG`);
}
assert.ok(!svg.includes('NaN'), 'SVG must never contain NaN');
assert.ok(svg.includes('id="atlas-test-t1-face"'), 'SVG must honor custom idPrefix');
assert.equal(ATLAS_PRESETS.length, 3);

// 4. Full profile/depth matrix + extreme/malformed metrics produce clean SVG with zero NaN
const extremeMetrics = {
  byHand: {
    right: {
      offsetsFromMiddleMm: { index: 12, middle: 0, ring: -6, pinky: -48 },
      widthsMm: { index: NaN, middle: 0, ring: -5, pinky: 99 },
    },
  },
};
const matrixConfigs = [
  ...ATLAS_PRESETS.map((p) => p.config),
  {
    top_left: { type: 'flat', angle: 24 },
    top_right: { type: 'sloper', angle: 35 },
    t1_left: { depth: 15, profile: 'stepped' },
    t1_right: { depth: 15, profile: 'pockets' },
    t2_left: { depth: 6, profile: 'flat' },
    t2_right: { depth: 8, profile: 'rounded' },
  },
  {
    top_left: { type: 'jug', angle: 24 },
    top_right: { type: 'flat', angle: 24 },
    t1_left: { depth: 30, profile: 'stepped' },
    t1_right: { depth: 25, profile: 'rounded' },
    t2_left: { depth: 15, profile: 'pockets' },
    t2_right: { depth: 12, profile: 'stepped' },
  },
];
for (const cfg of matrixConfigs) {
  for (const metrics of [null, extremeMetrics]) {
    const out = renderAtlasBlueprintSvg(cfg, metrics, 'top_left');
    assert.ok(!out.includes('NaN'), 'matrix SVG must never contain NaN');
    assert.ok(!out.includes('Infinity'), 'matrix SVG must never contain Infinity');
  }
}

// 5. Persistence roundtrip & malformed localStorage handling (restore globalThis.localStorage in finally)
const origStorage = globalThis.localStorage;
try {
  const memStore = new Map();
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
  };
  saveAtlasConfig(custom);
  const reloaded = loadSavedAtlasConfig();
  assert.deepEqual(reloaded, custom);

  saveCustomAtlasConfig(custom);
  assert.deepEqual(loadSavedCustomAtlasConfig(), custom);

  // Corrupt JSON falls back cleanly to null (and normalizes to default)
  memStore.set('crimpforge_atlas_config_v1', '{not valid json');
  memStore.set('crimpforge_atlas_custom_v1', 'null');
  assert.equal(loadSavedAtlasConfig(), null);
  assert.deepEqual(normalizeAtlasConfig(loadSavedAtlasConfig()), createDefaultAtlasConfig());
  assert.equal(loadSavedCustomAtlasConfig(), null);

  // Throwing storage fails gracefully without throwing
  globalThis.localStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(loadSavedAtlasConfig(), null);
  assert.equal(loadSavedCustomAtlasConfig(), null);
  saveAtlasConfig(custom);
  saveCustomAtlasConfig(custom);
} finally {
  globalThis.localStorage = origStorage;
}

console.log('verify_atlas_customizer: all assertions passed');
