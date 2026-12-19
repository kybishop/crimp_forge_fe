import { DEFAULT_FINGER_HEIGHT_MM, SITE_CONFIG } from '../config.js';
import { computeParallaxFactor } from '../cv/homography.js';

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
const INSERT_TOKEN_REGEX = /^cf_ins_[A-Za-z0-9_-]{16,64}$/;
// Matches backend Lead.@email_regex (dot-separated local segments, max 64-char local part, max 254 total)
const EMAIL_REGEX =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0 || atIdx > 64) return false;
  return EMAIL_REGEX.test(trimmed);
}
const GRADE_LABELS = {
  great: 'Great',
  good: 'Good',
  fair: 'Fair',
  poor: 'Retake or Verify',
};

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
    if (
      typeof topMiddle !== 'number' ||
      !Number.isFinite(topMiddle) ||
      Math.abs(topMiddle) > MAX_MIDDLE_ABS_OFFSET_MM
    ) {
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

/** Classic blocks send neither field; only the cassette carries a label */
function shapeItemFields({ shape, labelText }) {
  if (!shape || shape === 'classic') return {};
  return shape === 'cassette' ? { shape, label_text: labelText ?? '' } : { shape };
}

export async function createCustomOrderCheckout({
  specPayload,
  options = {},
  turnstileToken = null,
  analyticsVisitorId = null,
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
      ...shapeItemFields(options),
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
  if (typeof analyticsVisitorId === 'string' && analyticsVisitorId.trim()) {
    checkoutBody.analytics_visitor_id = analyticsVisitorId.trim();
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
  return extractHashParamToken(hashString, 'token');
}

export function extractSpecTokenFromHash(hashString) {
  return extractHashParamToken(hashString, 'spec');
}

export function extractInsertTokenFromHash(hashString) {
  const token = extractHashParamToken(hashString, 'token');
  return token && INSERT_TOKEN_REGEX.test(token) ? token : null;
}

function extractHashParamToken(hashString, paramName) {
  if (typeof hashString !== 'string' || !hashString) return null;
  const cleaned = hashString.replace(/^#/, '');
  for (const part of cleaned.split('&')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    try {
      const key = decodeURIComponent(part.slice(0, eqIdx));
      if (key === paramName) {
        const token = decodeURIComponent(part.slice(eqIdx + 1));
        return token.length >= 16 && TOKEN_REGEX.test(token) ? token : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveSpecLead({
  email,
  specPayload,
  qualitySummary,
  turnstileToken = null,
  analyticsVisitorId = null,
  holdbackReason = null,
  source = null,
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  if (!isValidEmail(trimmedEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  const check = validateSpecForOrdering(specPayload);
  if (!check.ok) {
    throw new Error(check.message);
  }

  if (!qualitySummary || typeof qualitySummary !== 'object') {
    throw new Error('Missing scan quality summary.');
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const body = {
    email: trimmedEmail,
    hand_spec: specPayload,
    quality_summary: qualitySummary,
  };
  if (typeof turnstileToken === 'string' && turnstileToken.trim()) {
    body.turnstile_token = turnstileToken.trim();
  }
  if (typeof analyticsVisitorId === 'string' && analyticsVisitorId.trim()) {
    body.analytics_visitor_id = analyticsVisitorId.trim();
  }
  if (typeof holdbackReason === 'string' && holdbackReason.trim()) {
    body.holdback_reason = holdbackReason.trim();
  }
  if (typeof source === 'string' && source.trim()) {
    body.source = source.trim();
  }

  const res = await fetchImpl(`${base}/api/v1/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.spec_token) {
    const err = new Error(formatApiError(data, 'Could not email your spec sheet. Please try again.'));
    err.status = res.status;
    throw err;
  }

  return {
    ok: true,
    specToken: data.spec_token,
  };
}

export async function fetchSavedSpec({ token, apiBaseUrl = SITE_CONFIG.API_BASE_URL, fetchImpl = globalThis.fetch }) {
  if (!token || token.length < 16 || !TOKEN_REGEX.test(token)) {
    throw new Error('Missing or invalid saved spec token.');
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const res = await fetchImpl(`${base}/api/v1/saved-specs`, {
    method: 'GET',
    headers: { 'X-Spec-Token': token },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.hand_spec) {
    const err = new Error(formatApiError(data, 'Could not load your saved hand profile.'));
    err.status = res.status;
    throw err;
  }

  return data;
}

function toFiniteInt(val, fallback) {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) return Number(val.trim());
  return fallback;
}

function toFinitePos(val, fallback) {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallback;
}

function buildSideMetricsFromSaved(side) {
  const offsetsFromMiddleMm = {
    index: Number(side.offsetsFromMiddleMm.index),
    middle: 0,
    ring: Number(side.offsetsFromMiddleMm.ring),
    pinky: Number(side.offsetsFromMiddleMm.pinky),
  };
  const maxOff = Math.max(
    offsetsFromMiddleMm.index,
    offsetsFromMiddleMm.middle,
    offsetsFromMiddleMm.ring,
    offsetsFromMiddleMm.pinky,
  );
  const offsetsFromLongestMm = {
    index: offsetsFromMiddleMm.index - maxOff,
    middle: offsetsFromMiddleMm.middle - maxOff,
    ring: offsetsFromMiddleMm.ring - maxOff,
    pinky: offsetsFromMiddleMm.pinky - maxOff,
  };
  const widthsMm = {
    index: Number(side.widthsMm.index),
    middle: Number(side.widthsMm.middle),
    ring: Number(side.widthsMm.ring),
    pinky: Number(side.widthsMm.pinky),
  };
  const rawSp = side.centerSpacingMm || {};
  const centerSpacingMm = {
    indexToMiddle: toFinitePos(rawSp.indexToMiddle, (widthsMm.index + widthsMm.middle) * 0.5),
    middleToRing: toFinitePos(rawSp.middleToRing, (widthsMm.middle + widthsMm.ring) * 0.5),
    ringToPinky: toFinitePos(rawSp.ringToPinky, (widthsMm.ring + widthsMm.pinky) * 0.5),
  };
  const defaultSpan = widthsMm.index + widthsMm.middle + widthsMm.ring + widthsMm.pinky;
  const totalSpanMm = toFinitePos(side.totalSpanMm, defaultSpan);

  return {
    offsetsFromMiddleMm,
    offsetsFromLongestMm,
    widthsMm,
    centerSpacingMm,
    totalSpanMm,
  };
}

/**
 * Hydrates a saved API hand_spec + quality_summary into the same combinedMetrics shape
 * expected by renderResults, renderEdgePreviewSvg, formatSpecJson, and downloadSpecCardPng.
 */
export function buildCombinedMetricsFromSavedSpec(handSpec, qualitySummary = {}) {
  const check = validateSpecForOrdering(handSpec);
  if (!check.ok) {
    throw new Error(check.message);
  }

  const qs = qualitySummary && typeof qualitySummary === 'object' ? qualitySummary : {};
  const isBilateral = Boolean(handSpec.hand === 'both' && handSpec.byHand?.left && handSpec.byHand?.right);

  let leftCount;
  let rightCount;
  let shotCount;
  if (isBilateral) {
    leftCount = Math.max(
      1,
      toFiniteInt(
        qs.left_count,
        toFiniteInt(handSpec.multiShot?.leftCount, toFiniteInt(handSpec.byHand.left.shotCount, 1)),
      ),
    );
    rightCount = Math.max(
      1,
      toFiniteInt(
        qs.right_count,
        toFiniteInt(handSpec.multiShot?.rightCount, toFiniteInt(handSpec.byHand.right.shotCount, 1)),
      ),
    );
    shotCount = Math.max(
      leftCount + rightCount,
      toFiniteInt(qs.shot_count, toFiniteInt(handSpec.multiShot?.usedCount, leftCount + rightCount)),
    );
  } else {
    const rawSideCount =
      handSpec.hand === 'left'
        ? toFiniteInt(qs.left_count, toFiniteInt(handSpec.multiShot?.leftCount, 1))
        : toFiniteInt(qs.right_count, toFiniteInt(handSpec.multiShot?.rightCount, 1));
    shotCount = Math.max(
      1,
      toFiniteInt(qs.shot_count, toFiniteInt(handSpec.multiShot?.shotCount, Math.max(1, rawSideCount))),
    );
    leftCount = handSpec.hand === 'left' ? shotCount : 0;
    rightCount = handSpec.hand === 'right' ? shotCount : 0;
  }

  const unreliable = Boolean(qs.unreliable);
  const rawGrade = typeof qs.grade === 'string' ? qs.grade : 'good';
  const grade = unreliable ? 'poor' : Object.prototype.hasOwnProperty.call(GRADE_LABELS, rawGrade) ? rawGrade : 'good';
  const gradeLabel = unreliable
    ? GRADE_LABELS.poor
    : typeof qs.grade_label === 'string' && qs.grade_label.trim()
      ? qs.grade_label
      : GRADE_LABELS[grade];
  const highQualityCount = unreliable ? 0 : Math.max(0, Math.min(shotCount, toFiniteInt(qs.high_quality_count, 0)));
  const combinedErrorMm =
    typeof qs.combined_error_mm === 'number' && Number.isFinite(qs.combined_error_mm) && qs.combined_error_mm >= 0
      ? qs.combined_error_mm
      : typeof handSpec.multiShot?.combinedErrorMm === 'number' &&
          Number.isFinite(handSpec.multiShot.combinedErrorMm) &&
          handSpec.multiShot.combinedErrorMm >= 0
        ? handSpec.multiShot.combinedErrorMm
        : 1.0;
  const repeatabilityMm =
    typeof qs.repeatability_mm === 'number' && Number.isFinite(qs.repeatability_mm) && qs.repeatability_mm >= 0
      ? qs.repeatability_mm
      : typeof handSpec.multiShot?.repeatabilityMm === 'number' &&
          Number.isFinite(handSpec.multiShot.repeatabilityMm) &&
          handSpec.multiShot.repeatabilityMm >= 0
        ? handSpec.multiShot.repeatabilityMm
        : null;

  let primaryMetrics;
  let perHand = null;
  if (isBilateral) {
    const leftSide = buildSideMetricsFromSaved(handSpec.byHand.left);
    const rightSide = buildSideMetricsFromSaved(handSpec.byHand.right);
    const avgSide = {
      offsetsFromMiddleMm: {
        index: (leftSide.offsetsFromMiddleMm.index + rightSide.offsetsFromMiddleMm.index) * 0.5,
        middle: 0,
        ring: (leftSide.offsetsFromMiddleMm.ring + rightSide.offsetsFromMiddleMm.ring) * 0.5,
        pinky: (leftSide.offsetsFromMiddleMm.pinky + rightSide.offsetsFromMiddleMm.pinky) * 0.5,
      },
      widthsMm: {
        index: (leftSide.widthsMm.index + rightSide.widthsMm.index) * 0.5,
        middle: (leftSide.widthsMm.middle + rightSide.widthsMm.middle) * 0.5,
        ring: (leftSide.widthsMm.ring + rightSide.widthsMm.ring) * 0.5,
        pinky: (leftSide.widthsMm.pinky + rightSide.widthsMm.pinky) * 0.5,
      },
      centerSpacingMm: {
        indexToMiddle: (leftSide.centerSpacingMm.indexToMiddle + rightSide.centerSpacingMm.indexToMiddle) * 0.5,
        middleToRing: (leftSide.centerSpacingMm.middleToRing + rightSide.centerSpacingMm.middleToRing) * 0.5,
        ringToPinky: (leftSide.centerSpacingMm.ringToPinky + rightSide.centerSpacingMm.ringToPinky) * 0.5,
      },
      totalSpanMm: (leftSide.totalSpanMm + rightSide.totalSpanMm) * 0.5,
    };
    primaryMetrics = buildSideMetricsFromSaved(avgSide);
    perHand = {
      left: { shotCount: leftCount, ...leftSide },
      right: { shotCount: rightCount, ...rightSide },
    };
  } else {
    primaryMetrics = buildSideMetricsFromSaved(handSpec);
  }

  const cameraHeightMm = toFinitePos(handSpec.parallaxCalibration?.estimatedCameraHeightMm, 350);
  const fingerHeightMm =
    typeof handSpec.parallaxCalibration?.fingerHeightMm === 'number' &&
    Number.isFinite(handSpec.parallaxCalibration.fingerHeightMm) &&
    handSpec.parallaxCalibration.fingerHeightMm >= 0
      ? handSpec.parallaxCalibration.fingerHeightMm
      : DEFAULT_FINGER_HEIGHT_MM;
  const parallaxPct = (computeParallaxFactor(cameraHeightMm, fingerHeightMm) - 1) * 100;

  return {
    ...primaryMetrics,
    cameraHeightMm,
    fingerHeightMm,
    parallaxPct,
    multiShot: {
      hand: isBilateral ? 'right' : handSpec.hand,
      isBilateral,
      isSavedSpec: true,
      shotCount,
      usedCount: shotCount,
      leftCount,
      rightCount,
      highQualityCount,
      repeatabilityMm,
      combinedErrorMm,
      grade,
      gradeLabel,
      unreliable,
      unreliableReasons: [],
      hasOutliers: false,
      hasUnreliableShots: false,
      shotStatuses: [],
      perFingerSpreadMm: null,
      perHand,
    },
  };
}

export async function fetchOrderStatus({ token, apiBaseUrl = SITE_CONFIG.API_BASE_URL, fetchImpl = globalThis.fetch }) {
  if (!token || typeof token !== 'string' || token.length < 16 || !TOKEN_REGEX.test(token)) {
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
    const fallback =
      res.status === 401
        ? 'Your order status link is missing or invalid. Please open the link from your receipt email.'
        : 'Could not look up your order status.';
    const err = new Error(res.status === 401 ? fallback : formatApiError(data, fallback));
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function requestInsertKitLink({
  email,
  turnstileToken = null,
  analyticsVisitorId = null,
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  if (!isValidEmail(trimmedEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const body = { email: trimmedEmail };
  if (typeof turnstileToken === 'string' && turnstileToken.trim()) {
    body.turnstile_token = turnstileToken.trim();
  }
  if (typeof analyticsVisitorId === 'string' && analyticsVisitorId.trim()) {
    body.analytics_visitor_id = analyticsVisitorId.trim();
  }

  const res = await fetchImpl(`${base}/api/v1/insert-kit-links`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(formatApiError(data, 'Could not send your insert kit link. Please try again.'));
    err.status = res.status;
    throw err;
  }

  return {
    ok: true,
    message:
      typeof data.message === 'string' && data.message.trim()
        ? data.message
        : "If we have a CrimpForge block order on file for that email, we've sent a private checkout link. Check your inbox in a minute.",
  };
}

export async function fetchInsertKitOffer({
  token,
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  if (!token || typeof token !== 'string' || !INSERT_TOKEN_REGEX.test(token)) {
    const err = new Error('This checkout link is invalid or has expired. Request a fresh link with your order email.');
    err.status = 401;
    throw err;
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const res = await fetchImpl(`${base}/api/v1/insert-kit-offers`, {
    method: 'GET',
    headers: { 'X-Insert-Token': token },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.eligible_blocks) || data.eligible_blocks.length === 0) {
    const err = new Error(
      formatApiError(data, 'This checkout link is invalid or has expired. Request a fresh link with your order email.'),
    );
    err.status = res.ok ? 404 : res.status;
    throw err;
  }
  return data;
}

export async function createInsertKitCheckout({
  token,
  orderItemId,
  quantity = 1,
  analyticsVisitorId = null,
  apiBaseUrl = SITE_CONFIG.API_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  if (!token || typeof token !== 'string' || !INSERT_TOKEN_REGEX.test(token)) {
    const err = new Error('This checkout link is invalid or has expired. Request a fresh link with your order email.');
    err.status = 401;
    throw err;
  }
  if (typeof orderItemId !== 'string' || !orderItemId.trim()) {
    throw new Error('Select a block order on file before continuing to checkout.');
  }

  const qty = parseStrictQuantity(quantity, {
    fallback: 1,
    min: 1,
    max: 4,
    label: 'Insert kit quantity',
  });

  const base = apiBaseUrl.replace(/\/+$/, '');
  const body = {
    order_item_id: orderItemId.trim(),
    quantity: qty,
  };
  if (typeof analyticsVisitorId === 'string' && analyticsVisitorId.trim()) {
    body.analytics_visitor_id = analyticsVisitorId.trim();
  }

  const idempotencyKey = generateIdempotencyKey();
  const res = await fetchImpl(`${base}/api/v1/insert-kit-checkout-sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Insert-Token': token,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.checkout_url) {
    const err = new Error(formatApiError(data, 'Could not start Stripe Checkout. Please try again.'));
    err.status = res.status;
    throw err;
  }

  return {
    checkoutUrl: data.checkout_url,
    statusToken: data.status_token,
  };
}
