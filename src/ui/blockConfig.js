/**
 * What a customer picked for their Unlevel Alpha: the shape and the cassette's label, cleaned the way the API does
 * (crimp_forge `CrimpForge.Cad.BlockShape.normalize_label/1`). No art imports, so the order page stays light.
 */

export const BLOCK_SHAPES = [
  { id: 'classic', label: 'Classic' },
  { id: 'cassette', label: 'Cassette' },
  { id: 'yeti', label: 'Yeti' },
];

export const LABEL_MAX_CHARS = 12;
export const DEFAULT_LABEL = 'SIDE A';
const LABEL_UNSUPPORTED = /[^A-Z0-9 &!?.'+#/-]/g;

/** Uppercases and drops what we can't print. `dropped` is true when a character was removed. */
export function cleanLabel(raw) {
  const upper = String(raw ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s/g, ' ')
    .replace(/[a-z]/g, (c) => c.toUpperCase());
  const text = upper.replace(LABEL_UNSUPPORTED, '').trimStart();
  return {
    text: text.slice(0, LABEL_MAX_CHARS),
    dropped: text !== upper.trimStart(),
    truncated: text.length > LABEL_MAX_CHARS,
  };
}

/** The label as it prints: single spaces, none at the ends. */
export function finalLabel(text) {
  return cleanLabel(text).text.replace(/ +/g, ' ').trim();
}

export function normalizeBlockConfig(raw) {
  const shape = BLOCK_SHAPES.some((s) => s.id === raw?.shape) ? raw.shape : 'classic';
  const labelText = typeof raw?.labelText === 'string' ? cleanLabel(raw.labelText).text : DEFAULT_LABEL;
  return { shape, labelText };
}

export function formatBlockSummary(config) {
  const { shape, labelText } = normalizeBlockConfig(config);
  if (shape === 'yeti') return 'Yeti shape';
  if (shape !== 'cassette') return '';
  const label = finalLabel(labelText);
  return label ? `Cassette shape, label reads "${label}"` : 'Cassette shape, blank label';
}
