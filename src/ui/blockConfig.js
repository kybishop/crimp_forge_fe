/**
 * The shape a customer picked for their Unlevel Alpha (crimp_forge `CrimpForge.Cad.BlockShape`).
 * No art imports, so the order page stays light.
 */

export const BLOCK_SHAPES = [
  { id: 'classic', label: 'Classic' },
  { id: 'send_fm', label: 'Send.FM' },
  { id: 'yeti', label: 'Yeti Mode' },
];

export function normalizeBlockConfig(raw) {
  return { shape: BLOCK_SHAPES.some((s) => s.id === raw?.shape) ? raw.shape : 'classic' };
}

/** Name of the custom shape, or '' for a classic block */
export function formatBlockSummary(config) {
  const { shape } = normalizeBlockConfig(config);
  return shape === 'classic' ? '' : BLOCK_SHAPES.find((s) => s.id === shape).label;
}
