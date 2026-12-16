import assert from 'node:assert/strict';
import {
  ATLAS_PRESETS,
  ATLAS_TIER1_DEPTHS,
  ATLAS_TIER2_DEPTHS,
  applyAtlasSlotDepth,
  createDefaultAtlasConfig,
  formatAtlasSummary,
  loadSavedAtlasConfig,
  loadSavedCustomAtlasConfig,
  matchAtlasPresetId,
  normalizeAtlasConfig,
  renderAtlasBlueprintSvg,
  saveAtlasConfig,
  saveCustomAtlasConfig,
} from '../src/ui/atlasCustomizer.js';

// 1. Default config matches All-Arounder preset and enforces 3-point mount
const def = createDefaultAtlasConfig();
assert.equal(def.mount_hole_count, 3);
assert.equal(matchAtlasPresetId(def), 'all_arounder');
assert.ok(ATLAS_TIER1_DEPTHS.includes(12));
assert.ok(ATLAS_TIER1_DEPTHS.includes(10));
assert.ok(ATLAS_TIER1_DEPTHS.includes(def.t1_left.depth));
assert.ok(ATLAS_TIER2_DEPTHS.includes(def.t2_right.depth));

// 1b. Tier 1/Tier 2 depth ordering invariant & auto-fix in both directions
const clamped = normalizeAtlasConfig({
  t1_left: { depth: 30, profile: 'stepped' },
  t1_right: { depth: 10, profile: 'flat' },
  t2_left: { depth: 15, profile: 'stepped' },
  t2_right: { depth: 12, profile: 'rounded' },
});
assert.equal(clamped.t1_right.depth, 10);
assert.equal(clamped.t2_left.depth, 10);
assert.equal(clamped.t2_right.depth, 10);

const noAdjust = applyAtlasSlotDepth(def, 't1_left', 25);
assert.equal(noAdjust.config.t1_left.depth, 25);
assert.deepEqual(noAdjust.adjusted, []);
assert.equal(noAdjust.confirmPrompt, '');
assert.equal(noAdjust.notice, '');

const dropT1 = applyAtlasSlotDepth(def, 't1_right', 10);
assert.equal(dropT1.config.t1_right.depth, 10);
assert.equal(dropT1.config.t2_left.depth, 10);
assert.equal(dropT1.config.t2_right.depth, 10);
assert.deepEqual(dropT1.adjusted, ['Lower Left']);
assert.ok(dropT1.confirmPrompt.includes('Setting Upper Right to 10 mm will reduce Lower Left to 10 mm'));
assert.ok(dropT1.notice.includes('Lower Left adjusted to 10 mm'));

const raiseT2 = applyAtlasSlotDepth(dropT1.config, 't2_right', 15);
assert.equal(raiseT2.config.t2_right.depth, 15);
assert.equal(raiseT2.config.t1_right.depth, 15);
assert.deepEqual(raiseT2.adjusted, ['Upper Right']);
assert.ok(raiseT2.confirmPrompt.includes('Setting Lower Right to 15 mm will raise Upper Right to 15 mm'));
assert.ok(raiseT2.notice.includes('Upper Right raised to 15 mm'));

// 2. Single-digit Tier 2 depths (10..6 mm) & pockets normalize cleanly; invalid values fall back
const custom = normalizeAtlasConfig({
  top_left: { type: 'sloper', angle: 40 },
  top_right: { type: 'invalid', angle: 99 },
  t1_left: { depth: 25, profile: 'pockets' },
  t2_left: { depth: 6, profile: 'rounded' },
  t2_right: { depth: 7, profile: 'flat' },
  mount_hole_count: 4,
});
assert.equal(custom.top_left.type, 'sloper');
assert.equal(custom.top_left.angle, 40);
assert.equal(custom.top_right.type, 'sloper'); // fallback to default top_right
assert.equal(custom.t1_left.depth, 25);
assert.equal(custom.t1_left.profile, 'pockets');
assert.equal(custom.t2_left.depth, 6);
assert.equal(custom.t2_right.depth, 7);
assert.equal(custom.mount_hole_count, 3); // always locked to 3-point mount
assert.equal(matchAtlasPresetId(custom), null);

// 3. Summary & SVG render cleanly with all 6 interactive slots, zero NaN, and unique idPrefix
const summary = formatAtlasSummary(custom);
assert.ok(summary.includes('40° Sloper'));
assert.ok(summary.includes('6/7 mm'));
assert.ok(!summary.includes('3-Point'));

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
    top_right: { type: 'sloper', angle: 40 },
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
