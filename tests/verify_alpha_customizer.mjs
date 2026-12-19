import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SITE_CONFIG } from '../src/config.js';
import { SHAPE_ART } from '../src/ui/blockShapeArt.js';
import { formatBlockSummary, normalizeBlockConfig } from '../src/ui/blockConfig.js';
import { blockGeometry } from '../src/ui/blockShape.js';
import { insertDesign } from '../src/ui/insertArt.js';
import {
  loadSavedBlockConfig,
  mountAlphaCustomizer,
  renderBlockSvg,
  shapePriceUsd,
} from '../src/ui/alphaCustomizer.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/block_shapes.json', import.meta.url), 'utf8'));
const specOf = (c) => ({ byHand: { left: c.left, right: c.right } });

const segmentDistance = ([px, py], [ax, ay], [bx, by]) => {
  const len = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len ? Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len)) : 0;
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
};
const distanceToRings = (p, rings) =>
  Math.min(...rings.flatMap((ring) => ring.map((a, i) => segmentDistance(p, a, ring[(i + 1) % ring.length]))));
const worstGap = (from, to) => Math.max(...from.flat().map((p) => distanceToRings(p, to)));
const boundsOf = (points) => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

/** Flattens an SVG path (M/L/Z absolute, h/v/a relative; arcs become their chords) to rings */
function flatten(d, map) {
  const rings = [];
  let at = [0, 0];
  for (const [, cmd, args] of d.matchAll(/([MLZhvaz])([^MLZhvaz]*)/g)) {
    const v = (args.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    const push = (p) => {
      rings.at(-1).push(map(p));
      at = p;
    };
    if (cmd === 'M') rings.push([]);
    if (cmd === 'M' || cmd === 'L') for (let i = 0; i < v.length; i += 2) push([v[i], v[i + 1]]);
    if (cmd === 'h') push([at[0] + v[0], at[1]]);
    if (cmd === 'v') push([at[0], at[1] + v[0]]);
    if (cmd === 'a') push([at[0] + v[5], at[1] + v[6]]);
  }
  return rings;
}

/** Even-odd test */
const inside = ([x, y], rings) =>
  rings.reduce(
    (odd, ring) =>
      ring.reduce((o, [x1, y1], i) => {
        const [x2, y2] = ring[(i + 1) % ring.length];
        return y1 > y !== y2 > y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1) ? !o : o;
      }, odd),
    false,
  );
const SIDESTEPS = [
  [0.6, 0],
  [0, 0.6],
  [0.42, 0.42],
  [0.42, -0.42],
];
const covers = ({ points, width }, p) =>
  width ? points.slice(1).some((b, i) => segmentDistance(p, points[i], b) < width / 2) : inside(p, [points]);

/** Every path in the SVG markup between two markers, with its transform applied, as +Y-up rings */
function drawnRings(markup) {
  return [...markup.matchAll(/<path (?:fill-rule="evenodd" )?d="([^"]+)"(?: transform="([^"]+)")?/g)].flatMap(
    ([, d, transform = '']) => {
      const steps = [...transform.matchAll(/(translate|scale)\(([^)]+)\)/g)].map(([, kind, args]) => {
        const [x, y = kind === 'scale' ? x : 0] = args.split(/[ ,]+/).map(Number);
        return kind === 'scale' ? (p) => [p[0] * x, p[1] * y] : (p) => [p[0] + x, p[1] + y];
      });
      return flatten(d, (p) => {
        const [x, y] = steps.reduceRight((q, step) => step(q), p);
        return [x, -y];
      });
    },
  );
}

// 1. The preview's geometry matches the outlines OpenSCAD cuts, for every shape on a range of hands
assert.equal(cases.length, 21);
for (const c of cases) {
  const geo = blockGeometry(specOf(c), c);
  // OpenSCAD's log rounds to 4 digits or so
  assert.ok(Math.abs(geo.blockW - c.block_w) < 0.06, `${c.name} width ${geo.blockW} vs ${c.block_w}`);
  assert.ok(Math.abs(geo.blockH - c.block_h) < 0.06, `${c.name} height ${geo.blockH} vs ${c.block_h}`);
  assert.ok(worstGap([geo.pocket], c.rings.pocket) < 0.35, `${c.name} pocket drawn off the cut outline`);
  assert.ok(worstGap(c.rings.pocket, [geo.pocket]) < 0.35, `${c.name} pocket misses part of the cut outline`);

  const svg = renderBlockSvg(specOf(c), c);
  assert.ok(!/NaN|Infinity|undefined/.test(svg), `${c.name} SVG has a broken number`);
  if (c.shape === 'classic') continue;

  // 2. So does every piece of art
  const recess = svg.match(/<g fill="#13110f">(.*?)<\/g>/s)[1];
  const drawn = drawnRings(recess);
  for (const [, x, y, w] of recess.matchAll(/<rect x="(\S+)" y="(\S+)" width="(\S+)" height="1.5"/g)) {
    const [l, t, r] = [+x, -y, +x + +w];
    drawn.push([
      [l + 0.75, t],
      [r - 0.75, t],
      [r, t - 0.75],
      [r - 0.75, t - 1.5],
      [l + 0.75, t - 1.5],
      [l, t - 0.75],
    ]);
  }
  const off = [worstGap(drawn, c.rings.front_art), worstGap(c.rings.front_art, drawn)];
  // Corners drawn as chords, hence the tolerance
  assert.ok(Math.max(...off) < 0.5, `${c.name} face art is off by ${off}`);
  if (c.shape === 'send_fm') {
    const floor = svg.match(/<g fill="#544c43">(.*?)<\/g>/s)[1];
    assert.ok(worstGap(drawnRings(floor), c.rings.floor_art) < 0.05, `${c.name} spindles are off`);
  }

  // 3. And both inserts: painted on a grid, skipping the holes and points right on an edge
  for (const depth of [10, 5]) {
    const { art, holes } = insertDesign(geo, depth);
    const cutRings = c.rings[`insert_art_${depth}`];
    const holeRings = c.rings[`insert_holes_${depth}`];
    assert.ok(worstGap(holes, holeRings) < 0.1, `${c.name} ${depth} mm hole is off`);
    assert.ok(worstGap(holeRings, holes) < 0.1, `${c.name} ${depth} mm hole is missing`);
    const paint = (p) =>
      inside(p, [geo.pocket]) &&
      distanceToRings(p, [geo.pocket]) > 1.6 &&
      art.reduce((cut, step) => (covers(step, p) ? step.cut : cut), false);
    const wrong = [];
    for (let x = -geo.pocketW / 2 + 0.5; x < geo.pocketW / 2; x += 1) {
      for (let y = -geo.pocketH / 2 + 0.5; y < geo.pocketH / 2; y += 1) {
        const p = [x, y];
        if (distanceToRings(p, cutRings) < 0.35 || inside(p, holeRings)) continue;
        const expected = inside(p, cutRings);
        // The template closes slivers thinner than a printed line; the preview leaves them
        const sliver = SIDESTEPS.some(([dx, dy]) => [1, -1].every((k) => paint([x + k * dx, y + k * dy]) === expected));
        if (paint(p) !== expected && !sliver) wrong.push(p);
      }
    }
    assert.deepEqual(wrong, [], `${c.name} ${depth} mm insert art is off`);

    const seated = renderBlockSvg(specOf(c), c, 'p', depth);
    assert.ok(!/NaN|Infinity|undefined/.test(seated), `${c.name} ${depth} mm SVG has a broken number`);
    assert.ok(seated.includes(`with its ${depth} mm insert`));
  }
  if (c.shape === 'yeti') {
    const horns = [...svg.matchAll(/<g transform="([^"]+)"><path d="([^"]+)" fill="#4a443c"/g)].map(
      ([, transform, d]) => `<path d="${d}" transform="${transform}"`,
    );
    const [a, b] = [boundsOf(drawnRings(horns.join('')).flat()), boundsOf(c.rings.horns.flat())];
    a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.1, `${c.name} horns are off`));
  }
}

assert.equal(Object.keys(SHAPE_ART).length, 16);
assert.ok(!renderBlockSvg(null, null, 'p', 10).includes('insert'), 'classic blocks have no art to preview');

// 4. Config, price and summaries
assert.deepEqual(normalizeBlockConfig({ shape: 'frog' }), { shape: 'classic' });
assert.equal(shapePriceUsd({ shape: 'classic' }), 0);
assert.equal(shapePriceUsd(undefined), 0);
assert.equal(shapePriceUsd({ shape: 'yeti' }), SITE_CONFIG.SHAPE_PRICE_USD);
assert.equal(formatBlockSummary({ shape: 'send_fm' }), 'Send.FM');
assert.equal(formatBlockSummary({ shape: 'yeti' }), 'Yeti Mode');
assert.equal(formatBlockSummary(null), '');

// 5. Broken scans or storage fall back safely
for (const spec of [null, {}, { byHand: { left: {}, right: {} } }, { widthsMm: { index: NaN } }]) {
  assert.ok(!/NaN|Infinity/.test(renderBlockSvg(spec, { shape: 'yeti' })));
}
const realStorage = globalThis.localStorage;
try {
  for (const raw of ['{broken', '[]', '"x"', 'null', '{"shape":{}}', '{"shape":"cassette"}']) {
    globalThis.localStorage = { getItem: () => raw };
    assert.equal(loadSavedBlockConfig().shape, 'classic');
  }
} finally {
  globalThis.localStorage = realStorage;
}

// 6. One scanned hand is mirrored onto both sides, like the API does
const single = { ...cases[0].left };
assert.equal(
  blockGeometry(single, null).blockW,
  blockGeometry({ byHand: { left: single, right: single } }, null).blockW,
);

// 7. The mounted picker: just enough DOM to click buttons
function mount(options) {
  const el = (dataset = {}) => {
    const classes = new Set();
    return {
      dataset,
      attrs: {},
      textContent: '',
      innerHTML: '',
      classList: {
        toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
        contains: (c) => classes.has(c),
      },
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
    };
  };
  const parts = Object.fromEntries(['stage', 'size', 'source', 'inserts', 'note'].map((name) => [name, el()]));
  const buttons = {
    shape: ['classic', 'send_fm', 'yeti'].map((id) => el({ alphaShape: id })),
    insert: ['', '10', '5'].map((id) => el({ alphaInsert: id })),
  };
  const listeners = {};
  const container = {
    ...el(),
    querySelector: (sel) => parts[sel.match(/data-alpha-(\w+)/)[1]],
    querySelectorAll: (sel) => buttons[sel.match(/data-alpha-(\w+)/)[1]],
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: (type) => delete listeners[type],
  };
  const changes = [];
  const ctrl = mountAlphaCustomizer(container, { persist: false, onChange: (c) => changes.push(c), ...options });
  const click = (kind, i) =>
    listeners.click({ target: { closest: (sel) => (sel === `[data-alpha-${kind}]` ? buttons[kind][i] : null) } });
  return { ctrl, parts, buttons, click, changes };
}
const typical = specOf(cases[0]);
const ui = mount({ handSpec: typical });
assert.deepEqual(ui.ctrl.getConfig(), { shape: 'classic' });
assert.equal(ui.parts.inserts.hidden, true);
assert.equal(ui.parts.source.textContent, 'Drawn to scale from your scan');
ui.click('shape', 1);
ui.click('shape', 1);
assert.deepEqual(ui.changes, [{ shape: 'send_fm' }], 'picking the same shape again changes nothing');
assert.equal(ui.parts.inserts.hidden, false);
ui.click('insert', 1);
assert.ok(ui.parts.stage.innerHTML.includes('Send.FM with its 10 mm insert'));
assert.equal(ui.parts.note.textContent, 'The tape. Included with your block.');
ui.click('insert', 2);
assert.equal(ui.parts.note.textContent, 'The eaten tape. Comes in the Insert Kit (+$10).');
assert.equal(ui.buttons.insert[2].attrs['aria-pressed'], 'true');
ui.click('shape', 2);
assert.equal(ui.parts.note.textContent, 'The mountains. Comes in the Insert Kit (+$10).');
assert.equal(ui.changes.length, 2, 'previewing an insert never changes the order');
ui.click('shape', 0);
assert.equal(ui.parts.inserts.hidden, true);
assert.ok(!ui.parts.stage.innerHTML.includes('insert'));
ui.ctrl.setHandSpec(typical, { isExample: true });
assert.ok(ui.parts.source.textContent.includes('Example hand'));

console.log('✓ Alpha shape picker: parity with OpenSCAD, insert previews, pricing and fallbacks');
