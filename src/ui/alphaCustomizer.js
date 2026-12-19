/**
 * Unlevel Alpha shape picker: a to-scale front view of the scanned hand's own block, with the shape and the
 * cassette's label drawn from the same outlines the printer gets.
 */

import { SITE_CONFIG } from '../config.js';
import { LABEL_FONT, SHAPE_ART } from './blockShapeArt.js';
import {
  BLOCK_SHAPES,
  LABEL_MAX_CHARS,
  cleanLabel,
  finalLabel,
  formatBlockSummary,
  normalizeBlockConfig,
} from './blockConfig.js';
import { blockGeometry } from './blockShape.js';

const STORAGE_KEY = 'crimpforge_alpha_shape_v1';
const FACE = '#35312c';
const RECESS = '#13110f';
const EDGE_LIGHT = '#5d554b';
const FLOOR = '#1f1c19';
// Same plastic as the face, lit a little so the label reads at phone size
const LETTERS = '#8a8073';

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

function labelPlate({ x0, x1, y0, y1 }) {
  return `<rect x="${n(x0)}" y="${n(-y1)}" width="${n(x1 - x0)}" height="${n(y1 - y0)}" rx="1.5"/>`;
}

function labelLetters({ placed, originX, scale, capMm, y0, y1 }) {
  const baseline = -((y0 + y1) / 2 - capMm / 2);
  return placed
    .map(
      ({ ch, x }) =>
        `<path d="${LABEL_FONT.paths[ch]}" transform="translate(${n(originX + x * scale)} ${n(baseline)}) scale(${scale.toFixed(5)})"/>`,
    )
    .join('');
}

export function renderBlockSvg(handSpec, rawConfig, idPrefix = 'alpha') {
  const config = normalizeBlockConfig(rawConfig);
  const geo = blockGeometry(handSpec, config);
  const { blockW: w, blockH: h, boreX, shape } = geo;
  const sides = [-1, 1];
  let behind = '';
  let recess = '';
  let raised = '';
  let letters = '';

  if (shape === 'cassette') {
    recess = [
      ...sides.map((s) => piece('reel', s * boreX, 0, s)),
      ...sides.flatMap((sx) => sides.map((sy) => piece('screw', sx * (w / 2 - 5.3), sy * (h / 2 - 5.3)))),
      piece('tapeHead', 0, -h / 2, geo.tapeHeadScale),
      labelPlate(geo.label),
    ].join('');
    raised = [...sides.map((s) => piece('floorReel', s * boreX, 0, s)), piece('floorTicks', 0, 0)].join('');
    letters = `<g fill="${LETTERS}">${labelLetters(geo.label)}</g>`;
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
  const name = formatBlockSummary(config) || 'Classic shape';

  return `
    <svg class="alpha-shape-svg" viewBox="${n(-w / 2 - padX)} ${n(-h / 2 - padTop)} ${n(w + 2 * padX)} ${n(h + padTop + padBot)}"
         role="img" aria-labelledby="${idPrefix}-title">
      <title id="${idPrefix}-title">Front view of your Unlevel Alpha. ${name.replaceAll('&', '&amp;')}.</title>
      <defs><clipPath id="${idPrefix}-pocket"><path d="${pocket}"/></clipPath></defs>
      ${behind}
      <rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" rx="${geo.cornerR}" fill="#24211e"/>
      <rect x="${n(-w / 2 + 0.9)}" y="${n(-h / 2 + 0.9)}" width="${n(w - 1.8)}" height="${n(h - 1.8)}" rx="${geo.cornerR - 0.9}" fill="${FACE}"/>
      <g fill="${EDGE_LIGHT}" transform="translate(0 0.35)">${recess}</g>
      <g fill="${RECESS}">${recess}</g>
      ${letters}
      ${bores}
      <path d="${pocket}" fill="${FLOOR}" stroke="#47413a" stroke-width="3.2" stroke-linejoin="round"/>
      <g clip-path="url(#${idPrefix}-pocket)">
        <path d="${pocket}" fill="${FLOOR}"/>
        <path d="${pocket}" fill="none" stroke="#0d0c0b" stroke-opacity="0.55" stroke-width="3" transform="translate(0 0.8)"/>
        <g fill="#0d0c0b" transform="translate(0.25 0.4)">${raised}</g>
        <g fill="#544c43">${raised}</g>
      </g>
      ${hand(-h / 2 - padTop + 4, 'LEFT HAND')}
      ${hand(h / 2 + padBot - 2.6, 'RIGHT HAND')}
    </svg>
  `;
}

let instanceCounter = 0;

/** Mounts the picker. Returns `{ getConfig, getIssue, setHandSpec, destroy }`. */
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
  let droppedCharacter = false;
  let tooLong = false;

  // The label field stays in place between updates, so typing never loses the cursor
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
      <div class="alpha-customizer__text" data-alpha-text hidden>
        <div class="alpha-customizer__text-head">
          <label class="alpha-customizer__label" for="${id}-label">Label text</label>
          <span class="alpha-customizer__count" data-alpha-count></span>
        </div>
        <input id="${id}-label" type="text" class="alpha-customizer__input"
               autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Leave blank for a plain label"
               aria-describedby="${id}-note" />
        <p id="${id}-note" class="alpha-customizer__note" role="status" data-alpha-note></p>
      </div>
    </div>
  `;

  const find = (name) => containerEl.querySelector(`[data-alpha-${name}]`);
  const stageEl = find('stage');
  const sizeEl = find('size');
  const sourceEl = find('source');
  const textEl = find('text');
  const countEl = find('count');
  const noteEl = find('note');
  const inputEl = textEl.querySelector('input');
  const shapeBtns = [...containerEl.querySelectorAll('[data-alpha-shape]')];
  inputEl.value = config.labelText;

  function issue() {
    if (config.shape !== 'cassette') return null;
    return blockGeometry(currentSpec, config).label.fits
      ? null
      : 'That label is too wide to print cleanly on your block. Try something shorter.';
  }

  function render() {
    const geo = blockGeometry(currentSpec, config);
    stageEl.innerHTML = renderBlockSvg(currentSpec, config, id);
    sizeEl.textContent = `${Math.round(geo.overallW)} × ${Math.round(geo.overallH)} × 38 mm`;
    sourceEl.textContent = example || !currentSpec ? 'Example hand, drawn to scale' : 'Drawn to scale from your scan';
    shapeBtns.forEach((btn) => {
      const active = btn.dataset.alphaShape === config.shape;
      btn.classList.toggle('atlas-chip--active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    textEl.hidden = config.shape !== 'cassette';
    countEl.textContent = `${config.labelText.length} / ${LABEL_MAX_CHARS}`;
    const problem = issue();
    inputEl.setAttribute('aria-invalid', problem ? 'true' : 'false');
    noteEl.classList.toggle('alpha-customizer__note--error', Boolean(problem));
    const note =
      problem ||
      (droppedCharacter
        ? "We can print letters A to Z, numbers and & ! ? . ' + # / -"
        : tooLong
          ? `Labels are cut off at ${LABEL_MAX_CHARS} characters.`
          : 'Raised letters on a recessed label. Wide letters take more room.');
    if (noteEl.textContent !== note) noteEl.textContent = note;
  }

  function update(next) {
    const before = config;
    config = normalizeBlockConfig({ ...config, ...next });
    if (persist) saveBlockConfig(config);
    render();
    // A rejected character changes nothing, so it must not cancel a checkout that is starting
    if (config.shape !== before.shape || config.labelText !== before.labelText) onChange?.({ ...config });
  }

  function handleClick(e) {
    const btn = e.target.closest('[data-alpha-shape]');
    if (btn && btn.dataset.alphaShape !== config.shape) update({ shape: btn.dataset.alphaShape });
  }

  function handleInput(e) {
    const caret = inputEl.selectionStart ?? inputEl.value.length;
    const before = cleanLabel(inputEl.value.slice(0, caret)).text.length;
    const { text, dropped, truncated } = cleanLabel(inputEl.value);
    droppedCharacter = dropped;
    tooLong = truncated;
    // Phone keyboards compose words as you type: rewriting the field mid-word can drop letters
    if (!e?.isComposing && inputEl.value !== text) {
      inputEl.value = text;
      inputEl.setSelectionRange?.(before, before);
    }
    update({ labelText: text });
  }

  containerEl.addEventListener('click', handleClick);
  inputEl.addEventListener('input', handleInput);
  inputEl.addEventListener('compositionend', handleInput);
  render();

  return {
    getConfig: () => ({ shape: config.shape, labelText: finalLabel(config.labelText) }),
    /** Why this block can't be ordered yet, or null */
    getIssue: issue,
    focusLabel: () => inputEl.focus(),
    setHandSpec: (next, { isExample: nextExample = false } = {}) => {
      currentSpec = next;
      example = nextExample;
      render();
    },
    destroy: () => {
      containerEl.removeEventListener('click', handleClick);
      inputEl.removeEventListener('input', handleInput);
      inputEl.removeEventListener('compositionend', handleInput);
      containerEl.innerHTML = '';
    },
  };
}
