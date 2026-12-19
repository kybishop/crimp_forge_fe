import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SITE_CONFIG } from '../src/config.js';
import { LABEL_FONT, SHAPE_ART } from '../src/ui/blockShapeArt.js';
import { cleanLabel, finalLabel, formatBlockSummary, normalizeBlockConfig } from '../src/ui/blockConfig.js';
import { blockGeometry } from '../src/ui/blockShape.js';
import {
  loadSavedBlockConfig,
  mountAlphaCustomizer,
  renderBlockSvg,
  shapePriceUsd,
} from '../src/ui/alphaCustomizer.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/block_shapes.json', import.meta.url), 'utf8'));
const specOf = (c) => ({ byHand: { left: c.left, right: c.right } });
const configOf = (c) => ({ shape: c.shape, labelText: c.label_text });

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

/** Flattens an SVG path (M/L/H/V/Q/C/Z, absolute) to rings */
function flatten(d, map) {
  const rings = [];
  let ring = [];
  let at = [0, 0];
  for (const [, cmd, args] of d.matchAll(/([MLHVQCZ])([^MLHVQCZ]*)/g)) {
    const v = (args.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    const push = (p) => {
      ring.push(map(p));
      at = p;
    };
    if (cmd === 'M') {
      if (ring.length) rings.push(ring);
      ring = [];
    }
    if (cmd === 'M' || cmd === 'L') for (let i = 0; i < v.length; i += 2) push([v[i], v[i + 1]]);
    if (cmd === 'H') v.forEach((x) => push([x, at[1]]));
    if (cmd === 'V') v.forEach((y) => push([at[0], y]));
    if (cmd === 'Q')
      for (let i = 0; i < v.length; i += 4) {
        const [a, b, c] = [at, [v[i], v[i + 1]], [v[i + 2], v[i + 3]]];
        for (let k = 1; k <= 6; k += 1) {
          const t = k / 6;
          push([0, 1].map((j) => (1 - t) ** 2 * a[j] + 2 * t * (1 - t) * b[j] + t * t * c[j]));
        }
      }
    assert.notEqual(cmd, 'C', 'the label font has quadratic curves only');
  }
  if (ring.length) rings.push(ring);
  return rings;
}

/** Every path in the SVG markup between two markers, with its transform applied, as +Y-up rings */
function drawnRings(markup) {
  return [...markup.matchAll(/<path d="([^"]+)"(?: transform="([^"]+)")?/g)].flatMap(([, d, transform = '']) => {
    const steps = [...transform.matchAll(/(translate|scale)\(([^)]+)\)/g)].map(([, kind, args]) => {
      const [x, y = kind === 'scale' ? x : 0] = args.split(/[ ,]+/).map(Number);
      return kind === 'scale' ? (p) => [p[0] * x, p[1] * y] : (p) => [p[0] + x, p[1] + y];
    });
    return flatten(d, (p) => {
      const [x, y] = steps.reduceRight((q, step) => step(q), p);
      return [x, -y];
    });
  });
}

// 1. The preview's geometry matches the outlines OpenSCAD cuts, for every shape on a range of hands
assert.equal(cases.length, 21);
for (const c of cases) {
  const geo = blockGeometry(specOf(c), configOf(c));
  // OpenSCAD's log rounds to 4 digits or so
  assert.ok(Math.abs(geo.blockW - c.block_w) < 0.06, `${c.name} width ${geo.blockW} vs ${c.block_w}`);
  assert.ok(Math.abs(geo.blockH - c.block_h) < 0.06, `${c.name} height ${geo.blockH} vs ${c.block_h}`);
  assert.ok(worstGap([geo.pocket], c.rings.pocket) < 0.35, `${c.name} pocket drawn off the cut outline`);
  assert.ok(worstGap(c.rings.pocket, [geo.pocket]) < 0.35, `${c.name} pocket misses part of the cut outline`);

  const svg = renderBlockSvg(specOf(c), configOf(c));
  assert.ok(!/NaN|Infinity|undefined/.test(svg), `${c.name} SVG has a broken number`);
  if (c.shape === 'classic') continue;

  // 2. So does every piece of art, including the label's letters
  const recess = svg.match(/<g fill="#13110f">(.*?)<\/g>/s)[1];
  const letters = c.shape === 'cassette' ? svg.match(/<g fill="#8a8073">(.*?)<\/g>/s)[1] : '';
  const drawn = [...drawnRings(recess), ...drawnRings(letters)];
  assert.ok(
    worstGap(drawn, c.rings.front_art) < 0.12,
    `${c.name} face art is off by ${worstGap(drawn, c.rings.front_art)}`,
  );
  if (c.shape === 'cassette') {
    const { x0, x1, y0, y1 } = geo.label;
    drawn.push([
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]);
    const floor = svg.match(/<g fill="#544c43">(.*?)<\/g>/s)[1];
    assert.ok(worstGap(drawnRings(floor), c.rings.floor_art) < 0.05, `${c.name} floor art is off`);
  }
  // Label corners are rounded 1.5 mm, hence the wider tolerance in this direction
  assert.ok(worstGap(c.rings.front_art, drawn) < 0.65, `${c.name} misses printed art`);
  if (c.shape === 'yeti') {
    const horns = [...svg.matchAll(/<g transform="([^"]+)"><path d="([^"]+)" fill="#4a443c"/g)].map(
      ([, transform, d]) => `<path d="${d}" transform="${transform}"`,
    );
    const [a, b] = [boundsOf(drawnRings(horns.join('')).flat()), boundsOf(c.rings.horns.flat())];
    a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.1, `${c.name} horns are off`));
  }
}

// 3. Labels: same clean-up and limits as the API
assert.deepEqual(cleanLabel('ava\u2019s mix'), { text: "AVA'S MIX", dropped: false, truncated: false });
assert.deepEqual(cleanLabel('caf\u00e9 "1"; \\'), { text: 'CAF 1 ', dropped: true, truncated: false });
assert.equal(cleanLabel('a'.repeat(40)).text.length, 12);
assert.equal(finalLabel('  side   b '), 'SIDE B');
const typical = specOf(cases[0]);
const narrow = specOf(cases.find((c) => c.name === 'narrow/classic'));
const labelOn = (spec, labelText) => blockGeometry(spec, { shape: 'cassette', labelText }).label;
assert.ok(labelOn(typical, 'SEND MIXTAPE').fits);
assert.ok(!labelOn(typical, 'WWWWWWWWWWWW').fits);
assert.ok(labelOn(narrow, 'KYLE').fits);
assert.ok(!labelOn(narrow, 'CHRISTOPHER').fits);
assert.equal(labelOn(typical, 'KYLE').capMm, 7);
assert.ok(labelOn(typical, '').fits);
for (const ch of Object.keys(LABEL_FONT.paths))
  assert.ok(cleanLabel(`A${ch}`).text === `A${ch}`, `font has unsupported "${ch}"`);
assert.equal(Object.keys(SHAPE_ART).length, 11);

// 4. Config, price and summaries
assert.deepEqual(normalizeBlockConfig({ shape: 'frog', labelText: 5 }), { shape: 'classic', labelText: 'SIDE A' });
assert.equal(shapePriceUsd({ shape: 'classic' }), 0);
assert.equal(shapePriceUsd(undefined), 0);
assert.equal(shapePriceUsd({ shape: 'yeti' }), SITE_CONFIG.SHAPE_PRICE_USD);
assert.equal(formatBlockSummary({ shape: 'cassette', labelText: ' side a' }), 'Cassette shape, label reads "SIDE A"');
assert.equal(formatBlockSummary({ shape: 'cassette', labelText: '' }), 'Cassette shape, blank label');
assert.equal(formatBlockSummary(null), '');

// 5. Markup can't be injected through the label, and broken scans or storage fall back safely
const hostile = renderBlockSvg(null, { shape: 'cassette', labelText: '<img src=x>&"' });
assert.ok(!hostile.includes('<img'));
assert.ok(hostile.includes('&amp;'));
for (const spec of [null, {}, { byHand: { left: {}, right: {} } }, { widthsMm: { index: NaN } }]) {
  assert.ok(!/NaN|Infinity/.test(renderBlockSvg(spec, { shape: 'yeti' })));
}
const realStorage = globalThis.localStorage;
try {
  for (const raw of ['{broken', '[]', '"x"', 'null', '{"shape":{},"labelText":{}}']) {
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

// 7. The mounted picker: just enough DOM to click shapes and type labels
function mount(options) {
  const el = (dataset = {}) => {
    const listeners = {};
    const classes = new Set();
    return {
      dataset,
      attrs: {},
      textContent: '',
      innerHTML: '',
      value: '',
      listeners,
      classList: {
        toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
        contains: (c) => classes.has(c),
      },
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
      addEventListener: (type, fn) => (listeners[type] = fn),
      removeEventListener: (type) => delete listeners[type],
      setSelectionRange(a) {
        this.selectionStart = a;
      },
      focus() {},
    };
  };
  const parts = {};
  for (const name of ['stage', 'size', 'source', 'text', 'count', 'note']) parts[name] = el();
  const input = el();
  parts.text.querySelector = () => input;
  const buttons = ['classic', 'cassette', 'yeti'].map((id) => el({ alphaShape: id }));
  const container = el();
  container.querySelector = (sel) => parts[sel.match(/data-alpha-(\w+)/)[1]];
  container.querySelectorAll = () => buttons;
  const changes = [];
  const ctrl = mountAlphaCustomizer(container, { persist: false, onChange: (c) => changes.push(c), ...options });
  const pick = (id) =>
    container.listeners.click({ target: { closest: () => buttons.find((b) => b.dataset.alphaShape === id) } });
  const type = (value, event = {}) => {
    input.value = value;
    input.selectionStart = value.length;
    input.listeners.input(event);
  };
  return { ctrl, parts, input, pick, type, changes };
}
const ui = mount({ handSpec: typical });
assert.deepEqual(ui.ctrl.getConfig(), { shape: 'classic', labelText: 'SIDE A' });
assert.equal(ui.parts.text.hidden, true);
assert.equal(ui.parts.source.textContent, 'Drawn to scale from your scan');
ui.pick('cassette');
ui.pick('cassette');
assert.equal(ui.changes.length, 1, 'picking the same shape again changes nothing');
assert.equal(ui.parts.text.hidden, false);
ui.type('send ');
assert.equal(ui.input.value, 'SEND ', 'a space you are still typing after stays put');
assert.equal(ui.ctrl.getConfig().labelText, 'SEND');
ui.type('send mi', { isComposing: true });
assert.equal(ui.input.value, 'send mi', 'the field is left alone while a phone keyboard composes');
assert.equal(ui.ctrl.getConfig().labelText, 'SEND MI');
ui.input.listeners.compositionend({});
assert.equal(ui.input.value, 'SEND MI');
ui.type('  "Send Mixtape"');
assert.equal(ui.input.value, 'SEND MIXTAPE', 'pasted quotes and spaces never push real letters out');
assert.equal(ui.ctrl.getIssue(), null);
ui.type('Send Mixtape Two');
assert.ok(ui.parts.note.textContent.includes('cut off at 12'));
const changesBefore = ui.changes.length;
ui.type('SEND MIXTAPE~');
assert.equal(ui.changes.length, changesBefore, 'a rejected character is not a change');
ui.type('WWWWWWWWWWWW');
assert.ok(ui.ctrl.getIssue().includes('too wide'));
assert.equal(ui.input.attrs['aria-invalid'], 'true');
ui.pick('yeti');
assert.equal(ui.ctrl.getIssue(), null, 'a label that does not apply never blocks the order');
ui.pick('cassette');
ui.type('KYLE');
ui.ctrl.setHandSpec(narrow, { isExample: true });
assert.equal(ui.ctrl.getIssue(), null);
assert.ok(ui.parts.source.textContent.includes('Example hand'));

console.log('✓ Alpha shape picker: parity with OpenSCAD, label rules, pricing and fallbacks');
