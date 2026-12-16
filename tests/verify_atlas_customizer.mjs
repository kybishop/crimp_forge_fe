import assert from 'node:assert/strict';
import {
  ATLAS_PRESETS,
  ATLAS_TIER1_DEPTHS,
  ATLAS_TIER2_DEPTHS,
  createDefaultAtlasConfig,
  formatAtlasSummary,
  matchAtlasPresetId,
  normalizeAtlasConfig,
  renderAtlasBlueprintSvg,
} from '../src/ui/atlasCustomizer.js';

// 1. Default config matches All-Arounder preset and enforces 3-point mount
const def = createDefaultAtlasConfig();
assert.equal(def.mount_hole_count, 3);
assert.equal(matchAtlasPresetId(def), 'all_arounder');
assert.ok(ATLAS_TIER1_DEPTHS.includes(def.t1_left.depth));
assert.ok(ATLAS_TIER2_DEPTHS.includes(def.t2_right.depth));

// 2. Single-digit Tier 2 depths (10..6 mm) & pockets normalize cleanly; invalid values fall back
const custom = normalizeAtlasConfig({
  top_left: { type: 'sloper', angle: 35 },
  top_right: { type: 'invalid', angle: 99 },
  t1_left: { depth: 25, profile: 'pockets' },
  t2_left: { depth: 6, profile: 'rounded' },
  t2_right: { depth: 7, profile: 'flat' },
  mount_hole_count: 4,
});
assert.equal(custom.top_left.type, 'sloper');
assert.equal(custom.top_left.angle, 35);
assert.equal(custom.top_right.type, 'sloper'); // fallback to default top_right
assert.equal(custom.t1_left.depth, 25);
assert.equal(custom.t1_left.profile, 'pockets');
assert.equal(custom.t2_left.depth, 6);
assert.equal(custom.t2_right.depth, 7);
assert.equal(custom.mount_hole_count, 3); // always locked to 3-point mount
assert.equal(matchAtlasPresetId(custom), null);

// 3. Summary & SVG render cleanly with all 6 interactive slots
const summary = formatAtlasSummary(custom);
assert.ok(summary.includes('35° Sloper'));
assert.ok(summary.includes('6/7 mm'));
assert.ok(summary.includes('3-Point Mount'));

const svg = renderAtlasBlueprintSvg(custom, null, 't1_left');
for (const key of ['top_left', 'top_right', 't1_left', 't1_right', 't2_left', 't2_right']) {
  assert.ok(svg.includes(`data-atlas-slot="${key}"`), `missing slot ${key} in SVG`);
}
assert.equal(ATLAS_PRESETS.length, 3);

console.log('verify_atlas_customizer: all assertions passed');
