/**
 * Unlevel Alpha shape picker: a to-scale front view of the scanned hand's own block, with the shape and its
 * inserts drawn from the same outlines the printer gets.
 */

import { SITE_CONFIG } from '../config.js';
import { SHAPE_ART } from './blockShapeArt.js';
import { BLOCK_SHAPES, formatBlockSummary, normalizeBlockConfig } from './blockConfig.js';
import { blockGeometry } from './blockShape.js';
import { INSERT_ART_BORDER, INSERT_NAMES, insertDesign, reelLayout } from './insertArt.js';

const STORAGE_KEY = 'crimpforge_alpha_shape_v1';
const FACE = '#35312c';
const RECESS = '#13110f';
const EDGE_LIGHT = '#5d554b';
const FLOOR = '#1f1c19';
const INSERT = '#6b6357';
const INSERT_CUT = '#1b1815';

const n = (v) => Number(v.toFixed(2));

export function loadSavedBlockConfig() {
  try {
    return normalizeBlockConfig(JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return normalizeBlockConfig(null);
  }
}

function saveBlockConfig(config) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function shapePriceUsd(config) {
  return config?.shape && config.shape !== 'classic' ? SITE_CONFIG.SHAPE_PRICE_USD : 0;
}

const polygon = (points) => `M${points.map(([x, y]) => `${n(x)} ${n(-y)}`).join('L')}Z`;

/** One art piece at (x, y) in block coordinates, optionally mirrored or narrowed */
const piece = (name, x, y, sx = 1) =>
  `<path d="${SHAPE_ART[name]}" transform="translate(${n(x)} ${n(-y)})${sx === 1 ? '' : ` scale(${n(sx)} 1)`}"/>`;

const line = (points) => `M${points.map(([x, y]) => `${n(x)} ${n(-y)}`).join('L')}`;

/** Send.FM's piano keys: the gaps around them, then each symbol */
function deckKeys({ x0, x1, y0, y1, names }) {
  const gap = 1.5;
  const w = (x1 - x0 - gap) / names.length;
  const cy = (y0 + y1) / 2;
  const roundRect = (cx, width, height, r) => {
    const [l, t] = [n(cx - width / 2 + r), n(-cy - height / 2)];
    const [h, v] = [n(width - 2 * r), n(height - 2 * r)];
    return `M${l} ${t}h${h}a${r} ${r} 0 0 1 ${r} ${r}v${v}a${r} ${r} 0 0 1 -${r} ${r}h-${h}a${r} ${r} 0 0 1 -${r} -${r}v-${v}a${r} ${r} 0 0 1 ${r} -${r}z`;
  };
  const centers = names.map((_, i) => x0 + gap / 2 + w * (i + 0.5));
  const panel = [
    roundRect((x0 + x1) / 2, x1 - x0, y1 - y0, 1.6),
    ...centers.map((cx) => roundRect(cx, w - gap, y1 - y0 - 2 * gap, 0.9)),
  ];
  const scale = Math.min(1, w / 13).toFixed(4);
  return [
    `<path fill-rule="evenodd" d="${panel.join('')}"/>`,
    ...names.map(
      (name, i) => `<path d="${SHAPE_ART[name]}" transform="translate(${n(centers[i])} ${n(-cy)}) scale(${scale})"/>`,
    ),
  ].join('');
}

function deckArt({ boreX, blockH, deck }) {
  const { keys, ventsX, lampX } = deck;
  const lampY = -blockH / 2 + 10;
  const lineW = lampX === null ? 0 : ventsX - 7 - (lampX + 5);
  return [
    ...[-1, 1].map((s) => piece('speaker', s * boreX, 0, s)),
    deckKeys(keys),
    piece('vents', ventsX, -blockH / 2),
    lampX === null ? '' : piece('lamp', lampX, lampY),
    lineW >= 6
      ? `<rect x="${n(lampX + 4.25)}" y="${n(-lampY - 0.75)}" width="${n(lineW + 1.5)}" height="1.5" rx="0.75"/>`
      : '',
  ].join('');
}

/** One insert seated in the pocket, over whatever shows through its holes */
function renderInsert(geo, depth, idPrefix) {
  const { art, holes } = insertDesign(geo, depth);
  const pocket = polygon(geo.pocket);
  const steps = art
    .map(({ cut, points, width }) => {
      const color = cut ? INSERT_CUT : INSERT;
      return width
        ? `<path d="${line(points)}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<path d="${polygon(points)}" fill="${color}"/>`;
    })
    .join('');
  return `
      <mask id="${idPrefix}-art"><path d="${pocket}" fill="#fff" stroke="#000" stroke-width="${2 * INSERT_ART_BORDER}"/></mask>
      <mask id="${idPrefix}-insert"><path d="${pocket}" fill="#fff"/>${holes.map((h) => `<path d="${polygon(h)}" fill="#000"/>`).join('')}</mask>
      <g mask="url(#${idPrefix}-insert)">
        <path d="${pocket}" fill="${INSERT}"/>
        <g mask="url(#${idPrefix}-art)">${steps}</g>
      </g>
      ${holes.map((h) => `<path d="${polygon(h)}" fill="none" stroke="#0d0c0b" stroke-opacity="0.6" stroke-width="0.6"/>`).join('')}`;
}

/** `insertDepth` 10 or 5 seats that insert in a custom shape's pocket */
export function renderBlockSvg(handSpec, rawConfig, idPrefix = 'alpha', insertDepth = null) {
  const config = normalizeBlockConfig(rawConfig);
  const geo = blockGeometry(handSpec, config);
  const { blockW: w, blockH: h, boreX, shape } = geo;
  const sides = [-1, 1];
  let behind = '';
  let recess = '';
  let raised = '';

  if (shape === 'send_fm') {
    recess = deckArt(geo);
    const { k, x } = reelLayout(geo);
    raised = sides
      .map((s) => `<path d="${SHAPE_ART.spindle}" transform="translate(${n(s * x)} 0) scale(${k.toFixed(4)})"/>`)
      .join('');
  } else if (shape === 'yeti') {
    recess = [
      ...sides.flatMap((s) => [
        piece('eye', geo.faceDx + s * 9.5, h / 2 - 12.8, s),
        piece('brow', geo.faceDx, h / 2, s),
        ...geo.furYs.map((y) => piece('fur', s * (boreX + 0.4), y)),
      ]),
      piece('scar', geo.faceDx, h / 2),
    ].join('');
    behind = sides
      .map((s) => {
        const at = `translate(${n(s * (w / 2 + 2.2))} ${n(-h / 2)}) scale(${n(s * geo.hornScale)} 1) translate(-2.2 0)`;
        return `<g transform="${at}"><path d="${SHAPE_ART.horn}" fill="#4a443c" stroke="${EDGE_LIGHT}" stroke-width="0.4"/><path d="${SHAPE_ART.hornRidges}" fill="${RECESS}"/></g>`;
      })
      .join('');
  }

  const padX = 5;
  const padTop = shape === 'yeti' ? 13 : 9;
  const padBot = 9;
  const pocket = polygon(geo.pocket);
  const bores = sides
    .map(
      (s) =>
        `<circle cx="${n(s * boreX)}" cy="0" r="5.75" fill="#262320"/><circle cx="${n(s * boreX)}" cy="0" r="3.75" fill="#0b0a09"/>`,
    )
    .join('');
  const hand = (y, text) =>
    `<text x="0" y="${n(y)}" text-anchor="middle" font-size="4.6" letter-spacing="0.3" fill="#635c53" font-family="ui-monospace, SFMono-Regular, monospace">${text}</text>`;
  const seated = insertDepth && shape !== 'classic' ? insertDepth : null;
  const name = [formatBlockSummary(config) || 'Classic', seated && `with its ${seated} mm insert`]
    .filter(Boolean)
    .join(' ');

  return `
    <svg class="alpha-shape-svg" viewBox="${n(-w / 2 - padX)} ${n(-h / 2 - padTop)} ${n(w + 2 * padX)} ${n(h + padTop + padBot)}"
         role="img" aria-labelledby="${idPrefix}-title">
      <title id="${idPrefix}-title">Front view of your Unlevel Alpha. ${name}.</title>
      <defs><clipPath id="${idPrefix}-pocket"><path d="${pocket}"/></clipPath></defs>
      ${behind}
      <rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" rx="${geo.cornerR}" fill="#24211e"/>
      <rect x="${n(-w / 2 + 0.9)}" y="${n(-h / 2 + 0.9)}" width="${n(w - 1.8)}" height="${n(h - 1.8)}" rx="${geo.cornerR - 0.9}" fill="${FACE}"/>
      <g fill="${EDGE_LIGHT}" transform="translate(0 0.35)">${recess}</g>
      <g fill="${RECESS}">${recess}</g>
      ${bores}
      <path d="${pocket}" fill="${FLOOR}" stroke="#47413a" stroke-width="3.2" stroke-linejoin="round"/>
      <g clip-path="url(#${idPrefix}-pocket)">
        <path d="${pocket}" fill="${FLOOR}"/>
        <path d="${pocket}" fill="none" stroke="#0d0c0b" stroke-opacity="0.55" stroke-width="3" transform="translate(0 0.8)"/>
        <g fill="#0d0c0b" transform="translate(0.25 0.4)">${raised}</g>
        <g fill="#544c43">${raised}</g>
      </g>
      ${seated ? renderInsert(geo, seated, idPrefix) : ''}
      ${hand(-h / 2 - padTop + 4, 'LEFT HAND')}
      ${hand(h / 2 + padBot - 2.6, 'RIGHT HAND')}
    </svg>
  `;
}

let instanceCounter = 0;

const INSERT_VIEWS = [
  { depth: null, label: 'No insert' },
  { depth: 10, label: '10 mm' },
  { depth: 5, label: '5 mm' },
];

/** Mounts the picker. Returns `{ getConfig, setHandSpec, destroy }`. */
export function mountAlphaCustomizer(
  containerEl,
  { handSpec = null, isExample = false, onChange = null, persist = true } = {},
) {
  if (!containerEl) return null;
  instanceCounter += 1;
  const id = `alpha-shape-${instanceCounter}`;
  const price = SITE_CONFIG.SHAPE_PRICE_USD;

  let config = persist ? loadSavedBlockConfig() : normalizeBlockConfig(null);
  let currentSpec = handSpec;
  let example = isExample;
  // Only changes the picture: the 10 mm insert always ships, the 5 mm one is in the Insert Kit
  let insertDepth = null;

  containerEl.innerHTML = `
    <div class="alpha-customizer">
      <div class="alpha-customizer__stage" data-alpha-stage></div>
      <div class="alpha-customizer__meta">
        <span data-alpha-size></span>
        <span data-alpha-source></span>
      </div>
      <fieldset class="alpha-customizer__row">
        <legend class="alpha-customizer__label">Shape</legend>
        <div class="atlas-chip-group">
          ${BLOCK_SHAPES.map(
            (s) => `
          <button type="button" class="atlas-chip" data-alpha-shape="${s.id}">
            ${s.label}${s.id === 'classic' ? '' : ` <span class="alpha-customizer__price">+$${price}</span>`}
          </button>`,
          ).join('')}
        </div>
      </fieldset>
      <fieldset class="alpha-customizer__row" data-alpha-inserts hidden>
        <legend class="alpha-customizer__label">Preview its inserts</legend>
        <div class="atlas-chip-group">
          ${INSERT_VIEWS.map(
            (v) => `
          <button type="button" class="atlas-chip" data-alpha-insert="${v.depth ?? ''}">${v.label}</button>`,
          ).join('')}
        </div>
        <p class="alpha-customizer__note" role="status" data-alpha-note></p>
      </fieldset>
    </div>
  `;

  const find = (name) => containerEl.querySelector(`[data-alpha-${name}]`);
  const stageEl = find('stage');
  const sizeEl = find('size');
  const sourceEl = find('source');
  const insertsEl = find('inserts');
  const noteEl = find('note');
  const shapeBtns = [...containerEl.querySelectorAll('[data-alpha-shape]')];
  const insertBtns = [...containerEl.querySelectorAll('[data-alpha-insert]')];

  function insertNote() {
    const names = INSERT_NAMES[config.shape];
    if (!names) return '';
    if (insertDepth === 10) return `${names[10]}. Included with your block.`;
    if (insertDepth === 5) return `${names[5]}. Comes in the Insert Kit (+$${SITE_CONFIG.INSERT_KIT_PRICE_USD}).`;
    return 'Each depth has its own art on this shape.';
  }

  function press(btn, active) {
    btn.classList.toggle('atlas-chip--active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  function render() {
    const geo = blockGeometry(currentSpec, config);
    stageEl.innerHTML = renderBlockSvg(currentSpec, config, id, insertDepth);
    sizeEl.textContent = `${Math.round(geo.overallW)} × ${Math.round(geo.overallH)} × 38 mm`;
    sourceEl.textContent = example || !currentSpec ? 'Example hand, drawn to scale' : 'Drawn to scale from your scan';
    shapeBtns.forEach((btn) => press(btn, btn.dataset.alphaShape === config.shape));
    insertBtns.forEach((btn) => press(btn, btn.dataset.alphaInsert === String(insertDepth ?? '')));
    insertsEl.hidden = config.shape === 'classic';
    noteEl.textContent = insertNote();
  }

  function handleClick(e) {
    const shapeBtn = e.target.closest('[data-alpha-shape]');
    const insertBtn = e.target.closest('[data-alpha-insert]');
    if (insertBtn) {
      insertDepth = Number(insertBtn.dataset.alphaInsert) || null;
      render();
    } else if (shapeBtn && shapeBtn.dataset.alphaShape !== config.shape) {
      config = normalizeBlockConfig({ shape: shapeBtn.dataset.alphaShape });
      if (persist) saveBlockConfig(config);
      render();
      onChange?.({ ...config });
    }
  }

  containerEl.addEventListener('click', handleClick);
  render();

  return {
    getConfig: () => ({ ...config }),
    setHandSpec: (next, { isExample: nextExample = false } = {}) => {
      currentSpec = next;
      example = nextExample;
      render();
    },
    destroy: () => {
      containerEl.removeEventListener('click', handleClick);
      containerEl.innerHTML = '';
    },
  };
}
