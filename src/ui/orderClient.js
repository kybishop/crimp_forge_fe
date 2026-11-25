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
      off.middle !== undefined &&
      (typeof off.middle !== 'number' || !Number.isFinite(off.middle) || Math.abs(off.middle) > MAX_MIDDLE_ABS_OFFSET_MM)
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
    if (span < MIN_SPAN_MM || span > MAX_SPAN_MM) {
      return {
        ok: false,
        message: `${label} hand total finger width (${span.toFixed(1)} mm) must be between ${MIN_SPAN_MM} and ${MAX_SPAN_MM} mm.`,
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

export async function createCustomOrderCheckout({
  specPayload,
  options = {},
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  const check = validateSpecForOrdering(specPayload);
  if (!check.ok) {
    throw new Error(check.message);
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const specRes = await fetchImpl(`${base}/api/v1/hand-specs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(specPayload),
  });
  const specData = await specRes.json().catch(() => ({}));
  if (!specRes.ok || !specData.public_token) {
    throw new Error(formatApiError(specData, 'Could not save your hand measurements. Please try again.'));
  }

  const checkoutBody = {
    items: [
      {
        hand_spec_token: specData.public_token,
        sku: options.sku || 'unlevel_alpha_v1',
        material: options.material || 'matte_asa',
        color: options.color || 'charcoal_black',
        cord_color: options.cordColor || 'black_silver',
        edge_depth_mm: Number(options.edgeDepthMm ?? 22.0),
        quantity: Number(options.quantity ?? 1),
      },
    ],
  };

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
    handSpecToken: specData.public_token,
    estimatedBboxMm: specData.estimated_bbox_mm,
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
        return token.length >= 16 ? token : null;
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
    throw new Error(data.message || data.error || 'Could not look up your order status.');
  }
  return data;
}
