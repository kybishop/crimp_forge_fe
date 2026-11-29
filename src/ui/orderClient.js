import { SITE_CONFIG } from '../config.js';

const FINGER_IDS = ['index', 'middle', 'ring', 'pinky'];
const MAX_PER_HAND_DROP_MM = 40.0;
const MIN_OFFSET_MM = -45.0;
const MAX_INDEX_RING_OFFSET_MM = 10.0;
const MAX_PINKY_OFFSET_MM = 5.0;
const MAX_MIDDLE_ABS_OFFSET_MM = 0.05;
const MIN_WIDTH_MM = 7.0;
const MAX_WIDTH_MM = 34.0;
const MIN_SPAN_MM = 38.0;
const MAX_SPAN_MM = 120.0;
const TOKEN_REGEX = /^[A-Za-z0-9._~-]+$/;

function formatApiError(data, fallback) {
  if (data && typeof data.message === 'string' && data.message.trim()) {
    return data.message;
  }
  if (data && data.details && typeof data.details === 'object') {
    const parts = [];
    for (const [field, msgs] of Object.entries(data.details)) {
      if (Array.isArray(msgs) && msgs.length) {
        parts.push(`${field}: ${msgs.join(', ')}`);
      } else if (typeof msgs === 'string') {
        parts.push(`${field}: ${msgs}`);
      }
    }
    if (parts.length) {
      return `${fallback} (${parts.join('; ')})`;
    }
  }
  if (data && typeof data.error === 'string' && data.error.trim()) {
    return `${fallback} (${data.error})`;
  }
  return fallback;
}

/**
 * Mirrors the backend hand_specs printability bounds before sending a network request.
 */
export function validateSpecForOrdering(specPayload) {
  if (!specPayload || specPayload.units !== 'mm') {
    return { ok: false, message: 'Measurements must be in millimeters before ordering.' };
  }

  const handsToCheck = [];
  if (specPayload.hand === 'both') {
    if (!specPayload.byHand?.left || !specPayload.byHand?.right) {
      return { ok: false, message: 'Both left and right hand measurements are required.' };
    }
    const topMiddle = specPayload.offsetsFromMiddleMm?.middle;
    if (typeof topMiddle !== 'number' || !Number.isFinite(topMiddle) || Math.abs(topMiddle) > MAX_MIDDLE_ABS_OFFSET_MM) {
      return { ok: false, message: 'Middle finger baseline offset must be 0.0 mm.' };
    }
    handsToCheck.push(['Left', specPayload.byHand.left], ['Right', specPayload.byHand.right]);
  } else if (specPayload.hand === 'left' || specPayload.hand === 'right') {
    handsToCheck.push([specPayload.hand === 'left' ? 'Left' : 'Right', specPayload]);
  } else {
    return { ok: false, message: 'Select a valid hand side before ordering.' };
  }

  for (const [label, h] of handsToCheck) {
    const off = h.offsetsFromMiddleMm;
    const widths = h.widthsMm;
    if (!off || !widths) {
      return { ok: false, message: `${label} hand measurements are incomplete.` };
    }

    const offsetVals = [0, off.index, off.ring, off.pinky];
    if (offsetVals.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      return { ok: false, message: `${label} hand finger offsets must be valid numbers.` };
    }
    if (
      typeof off.middle !== 'number' ||
      !Number.isFinite(off.middle) ||
      Math.abs(off.middle) > MAX_MIDDLE_ABS_OFFSET_MM
    ) {
      return { ok: false, message: `${label} middle finger offset must be 0.0 mm.` };
    }
    if (off.index < MIN_OFFSET_MM || off.index > MAX_INDEX_RING_OFFSET_MM) {
      return {
        ok: false,
        message: `${label} index offset must be between ${MIN_OFFSET_MM} and ${MAX_INDEX_RING_OFFSET_MM} mm.`,
      };
    }
    if (off.ring < MIN_OFFSET_MM || off.ring > MAX_INDEX_RING_OFFSET_MM) {
      return {
        ok: false,
        message: `${label} ring offset must be between ${MIN_OFFSET_MM} and ${MAX_INDEX_RING_OFFSET_MM} mm.`,
      };
    }
    if (off.pinky < MIN_OFFSET_MM || off.pinky > MAX_PINKY_OFFSET_MM) {
      return {
        ok: false,
        message: `${label} pinky offset must be between ${MIN_OFFSET_MM} and ${MAX_PINKY_OFFSET_MM} mm.`,
      };
    }
    const maxDrop = Math.max(...offsetVals) - Math.min(...offsetVals);
    if (maxDrop > MAX_PER_HAND_DROP_MM) {
      return {
        ok: false,
        message: `${label} hand finger drop (${maxDrop.toFixed(1)} mm) exceeds the 40.0 mm printable block limit. Recheck your pinky/index markers.`,
      };
    }

    let span = 0;
    for (const id of FINGER_IDS) {
      const w = widths[id];
      if (typeof w !== 'number' || !Number.isFinite(w) || w < MIN_WIDTH_MM || w > MAX_WIDTH_MM) {
        return {
          ok: false,
          message: `${label} ${id} width must be between ${MIN_WIDTH_MM} and ${MAX_WIDTH_MM} mm.`,
        };
      }
      span += w;
    }
    const roundedSpan = Math.round(span * 100) / 100;
    if (roundedSpan < MIN_SPAN_MM || roundedSpan > MAX_SPAN_MM) {
      return {
        ok: false,
        message: `${label} hand total finger width (${roundedSpan.toFixed(1)} mm) must be between ${MIN_SPAN_MM} and ${MAX_SPAN_MM} mm.`,
      };
    }
  }

  return { ok: true };
}

export function generateIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function parseStrictQuantity(value, { fallback, min, max, label }) {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean' || value === null) {
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  }
  let parsed;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
    }
    parsed = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
    }
    parsed = Number(trimmed);
  } else {
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  }
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  }
  return parsed;
}

export async function createCustomOrderCheckout({
  specPayload,
  options = {},
  turnstileToken = null,
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  const check = validateSpecForOrdering(specPayload);
  if (!check.ok) {
    throw new Error(check.message);
  }

  const blockQty = parseStrictQuantity(options.quantity, {
    fallback: 1,
    min: 1,
    max: 20,
    label: 'Block quantity',
  });
  const insertKitQty = parseStrictQuantity(options.insertKitQuantity, {
    fallback: 0,
    min: 0,
    max: 20,
    label: 'Insert kit quantity',
  });
  if (blockQty + insertKitQty > 50) {
    throw new Error('Maximum 50 total items per order.');
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const items = [
    {
      hand_spec: specPayload,
      sku: options.sku || 'unlevel_alpha_v1',
      material: options.material || 'petg_cf',
      color: options.color || 'charcoal_black',
      cord_color: options.cordColor || 'black_silver',
      edge_depth_mm: Number(options.edgeDepthMm ?? 30.0),
      quantity: blockQty,
    },
  ];
  if (insertKitQty > 0) {
    items.push({
      sku: options.insertKitSku || 'insert_kit_v1',
      quantity: insertKitQty,
    });
  }

  const checkoutBody = { items };

  if (typeof turnstileToken === 'string' && turnstileToken.trim()) {
    checkoutBody.turnstile_token = turnstileToken.trim();
  }

  const idempotencyKey = generateIdempotencyKey();
  const sessionRes = await fetchImpl(`${base}/api/v1/checkout-sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(checkoutBody),
  });
  const sessionData = await sessionRes.json().catch(() => ({}));
  if (!sessionRes.ok || !sessionData.checkout_url) {
    throw new Error(formatApiError(sessionData, 'Could not start Stripe Checkout. Please try again.'));
  }

  return {
    checkoutUrl: sessionData.checkout_url,
    statusToken: sessionData.status_token,
  };
}

export function extractOrderTokenFromHash(hashString) {
  if (typeof hashString !== 'string' || !hashString) return null;
  const cleaned = hashString.replace(/^#/, '');
  for (const part of cleaned.split('&')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    try {
      const key = decodeURIComponent(part.slice(0, eqIdx));
      if (key === 'token') {
        const token = decodeURIComponent(part.slice(eqIdx + 1));
        return token.length >= 16 && TOKEN_REGEX.test(token) ? token : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function fetchOrderStatus({
  token,
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  if (!token || token.length < 16) {
    throw new Error('Missing or invalid order status token.');
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const res = await fetchImpl(`${base}/api/v1/orders/status`, {
    method: 'GET',
    headers: { 'X-Order-Token': token },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || 'Could not look up your order status.');
    err.status = res.status;
    throw err;
  }
  return data;
}
