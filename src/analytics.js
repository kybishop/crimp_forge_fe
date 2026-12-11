import { SITE_CONFIG } from './config.js';

const ORDER_CONFIRMED_STORAGE_PREFIX = 'cf_order_confirmed_';
const VISITOR_STORAGE_KEY = 'cf_vid';
const SESSION_STORAGE_KEY = 'cf_sid';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROP_KEY_REGEX = /^[a-zA-Z0-9_]{1,32}$/;
const REFERRER_HOST_REGEX = /^[a-z0-9.-]+$/;

const MAX_BATCH_SIZE = 25;
const AUTO_FLUSH_THRESHOLD = 10;
const MAX_QUEUE_SIZE = 100;
const FLUSH_DEBOUNCE_MS = 4000;
const MAX_PROPS_KEYS = 12;
const MAX_PROP_STRING_LEN = 64;

const IGNORED_REFERRER_HOSTS = new Set(['crimpforge.com', 'checkout.stripe.com']);
const BEACON_FLUSH_EVENTS = new Set([
  'checkout_started',
  'hero_cta_clicked',
  'hero_demo_clicked',
  'final_cta_clicked',
  'final_cta_demo_clicked',
  'mobile_sticky_cta_clicked',
]);
const IMMEDIATE_FLUSH_EVENTS = new Set(['order_confirmed', 'spec_emailed']);

let memoryVisitorId = null;
let memorySessionId = null;
let initialized = false;
let listenersBound = false;
let flushTimer = null;
const eventQueue = [];

let runtimeConfig = {
  providerOverride: null,
  apiBaseUrlOverride: null,
  fetchImpl: null,
  sendBeaconImpl: null,
};

let pagehideHandler = null;
let visibilityHandler = null;

/**
 * Generates an RFC 4122 UUIDv4 string (safe across HTTPS, localhost, and plain HTTP LAN mobile testing).
 */
export function generateUuidV4() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function readOrCreateStoredUuid(storage, storageKey, getFallback, setFallback) {
  if (storage) {
    try {
      const existing = storage.getItem(storageKey);
      if (isValidUuid(existing)) {
        const clean = existing.trim().toLowerCase();
        setFallback(clean);
        return clean;
      }
    } catch {
      // Ignore storage access errors (private browsing / restricted iframes).
    }
  }

  const existingMem = getFallback();
  if (isValidUuid(existingMem)) {
    return existingMem;
  }

  const fresh = generateUuidV4();
  setFallback(fresh);
  if (storage) {
    try {
      storage.setItem(storageKey, fresh);
    } catch {
      // Ignore storage quota/access errors.
    }
  }
  return fresh;
}

function safeBrowserStorage(kind) {
  try {
    return typeof window !== 'undefined' ? window[kind] : null;
  } catch {
    return null;
  }
}

export function getVisitorId(storage) {
  const targetStorage = storage === undefined ? safeBrowserStorage('localStorage') : storage;
  return readOrCreateStoredUuid(
    targetStorage,
    VISITOR_STORAGE_KEY,
    () => memoryVisitorId,
    (v) => {
      memoryVisitorId = v;
    },
  );
}

export function getSessionId(storage) {
  const targetStorage = storage === undefined ? safeBrowserStorage('sessionStorage') : storage;
  return readOrCreateStoredUuid(
    targetStorage,
    SESSION_STORAGE_KEY,
    () => memorySessionId,
    (v) => {
      memorySessionId = v;
    },
  );
}

export function classifyDeviceType(width = typeof window !== 'undefined' ? window.innerWidth : 1280) {
  const w = Number(width);
  if (!Number.isFinite(w) || w <= 0) return 'desktop';
  if (w <= 767) return 'mobile';
  if (w <= 1024) return 'tablet';
  return 'desktop';
}

export function normalizeAnalyticsPath(pathname = typeof window !== 'undefined' ? window.location?.pathname : '/') {
  if (typeof pathname !== 'string') return '/';
  const clean = pathname.trim().toLowerCase();
  if (clean === '/order' || clean === '/order/' || clean === '/order.html') {
    return '/order';
  }
  if (clean === '/scan' || clean === '/scan/' || clean === '/scan.html') {
    return '/scan';
  }
  if (clean === '/inserts' || clean === '/inserts/' || clean === '/inserts.html') {
    return '/inserts';
  }
  return '/';
}

function truncateCodepoints(str, maxCp) {
  if (typeof str !== 'string') return '';
  return Array.from(str).slice(0, maxCp).join('');
}

export function extractExternalReferrerHost(
  referrer = typeof document !== 'undefined' ? document.referrer : '',
  currentHostname = typeof window !== 'undefined' ? window.location?.hostname : '',
) {
  if (typeof referrer !== 'string' || !referrer.trim()) return null;
  try {
    const parsed = new URL(referrer.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'android-app:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !REFERRER_HOST_REGEX.test(host)) return null;
    const current =
      typeof currentHostname === 'string'
        ? currentHostname
            .trim()
            .toLowerCase()
            .replace(/^www\./, '')
        : '';
    if (host === current || IGNORED_REFERRER_HOSTS.has(host)) return null;
    return truncateCodepoints(host, 128);
  } catch {
    return null;
  }
}

export function extractUtmParams(
  search = typeof window !== 'undefined' ? window.location?.search : '',
  path = normalizeAnalyticsPath(),
) {
  if ((path !== '/' && path !== '/scan') || typeof search !== 'string' || !search) {
    return { utm_source: null, utm_medium: null, utm_campaign: null };
  }
  try {
    const params = new URLSearchParams(search);
    const read = (key) => {
      const raw = params.get(key);
      if (typeof raw !== 'string') return null;
      const trimmed = raw.replace(/\u0000/g, '').trim();
      return trimmed ? truncateCodepoints(trimmed, 64) : null;
    };
    return {
      utm_source: read('utm_source'),
      utm_medium: read('utm_medium'),
      utm_campaign: read('utm_campaign'),
    };
  } catch {
    return { utm_source: null, utm_medium: null, utm_campaign: null };
  }
}

export function sanitizeEventProps(props) {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(props)) {
    if (count >= MAX_PROPS_KEYS) break;
    if (!PROP_KEY_REGEX.test(k)) continue;
    if (typeof v === 'boolean' || v === null) {
      out[k] = v;
      count += 1;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
      count += 1;
    } else if (typeof v === 'string') {
      out[k] = truncateCodepoints(v.replace(/\u0000/g, ''), MAX_PROP_STRING_LEN);
      count += 1;
    }
  }
  return out;
}

function activeProvider() {
  return runtimeConfig.providerOverride ?? SITE_CONFIG.ANALYTICS_PROVIDER;
}

function activeEventsEndpoint() {
  const base = (runtimeConfig.apiBaseUrlOverride ?? SITE_CONFIG.API_BASE_URL ?? '').replace(/\/+$/, '');
  return base ? `${base}/api/v1/events` : null;
}

function clearFlushTimer() {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

function sendBatchPayload(url, body, preferBeacon) {
  if (preferBeacon) {
    const beaconFn =
      runtimeConfig.sendBeaconImpl ??
      (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
        ? (u, data) => navigator.sendBeacon(u, data)
        : null);
    if (beaconFn) {
      try {
        // Pass a plain UTF-8 string (text/plain;charset=UTF-8) — never an application/json Blob,
        // which would trigger a credentialed CORS preflight and fail against allow_credentials: false.
        if (beaconFn(url, body) === true) {
          return;
        }
      } catch {
        // Fall through to fetch(keepalive).
      }
    }
  }

  const fetchFn =
    runtimeConfig.fetchImpl ?? (typeof globalThis.fetch === 'function' ? (u, init) => globalThis.fetch(u, init) : null);
  if (!fetchFn) return;

  try {
    const res = fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body,
      keepalive: true,
      credentials: 'omit',
    });
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {
    // Analytics must never interrupt measurement or checkout workflow.
  }
}

export function flushAnalyticsQueue({ preferBeacon = false } = {}) {
  clearFlushTimer();
  if (eventQueue.length === 0) return;

  const url = activeEventsEndpoint();
  if (!url) {
    eventQueue.length = 0;
    return;
  }

  const visitorId = getVisitorId();
  const sessionId = getSessionId();

  // Atomically drain in <= 25-event chunks synchronously so pagehide + visibilitychange never double-send.
  while (eventQueue.length > 0) {
    const batch = eventQueue.splice(0, MAX_BATCH_SIZE);
    const body = JSON.stringify({
      visitor_id: visitorId,
      session_id: sessionId,
      events: batch,
    });
    sendBatchPayload(url, body, preferBeacon);
  }
}

function enqueueBeaconEvent(eventName, props = {}, extra = {}) {
  const path = normalizeAnalyticsPath();
  const item = {
    event_name: eventName,
    path,
    device_type: classifyDeviceType(),
    props: sanitizeEventProps(props),
  };

  if (extra.referrer_host) item.referrer_host = extra.referrer_host;
  if (extra.utm_source) item.utm_source = extra.utm_source;
  if (extra.utm_medium) item.utm_medium = extra.utm_medium;
  if (extra.utm_campaign) item.utm_campaign = extra.utm_campaign;

  if (eventQueue.length >= MAX_QUEUE_SIZE) {
    eventQueue.shift();
  }
  eventQueue.push(item);

  if (BEACON_FLUSH_EVENTS.has(eventName)) {
    // Synchronous sendBeacon handoff before immediate navigation (Stripe checkout or / -> /scan CTA links).
    flushAnalyticsQueue({ preferBeacon: true });
    return;
  }

  if (IMMEDIATE_FLUSH_EVENTS.has(eventName) || eventQueue.length >= AUTO_FLUSH_THRESHOLD) {
    flushAnalyticsQueue({ preferBeacon: false });
    return;
  }

  if (flushTimer === null) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushAnalyticsQueue({ preferBeacon: false });
    }, FLUSH_DEBOUNCE_MS);
  }
}

/**
 * Initializes persistent visitor_id & per-tab session_id (always, so checkout & leads carry attribution),
 * binds pagehide/visibilitychange flush hooks, and queues the initial `page_view` when beacon is enabled.
 */
export function initAnalytics() {
  if (initialized) return;
  initialized = true;

  getVisitorId();
  getSessionId();

  if (activeProvider() !== 'beacon') return;

  if (!listenersBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
    listenersBound = true;
    pagehideHandler = () => flushAnalyticsQueue({ preferBeacon: true });
    visibilityHandler = () => {
      if (document.visibilityState === 'hidden') {
        flushAnalyticsQueue({ preferBeacon: true });
      }
    };
    window.addEventListener('pagehide', pagehideHandler);
    document.addEventListener('visibilitychange', visibilityHandler);
  }

  const path = normalizeAnalyticsPath();
  const referrerHost = extractExternalReferrerHost();
  const utms = extractUtmParams(typeof window !== 'undefined' ? window.location?.search : '', path);

  enqueueBeaconEvent('page_view', {}, { referrer_host: referrerHost, ...utms });
}

/**
 * Summarize a confirmed paid order into anonymous unit counts only.
 * Returns null for non-paid/pending/cancelled/later-fulfillment statuses so
 * only fresh payment confirmations emit `order_confirmed`. Never includes PII,
 * order tokens, order numbers, or tracking numbers.
 */
export function summarizeConfirmedOrder(data) {
  if (!data || data.status !== 'paid') return null;

  const items = Array.isArray(data.items) ? data.items : [];
  let blockQty = 0;
  let insertKitQty = 0;

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const qty = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1;
    if (item.item_kind === 'accessory' || item.sku === 'insert_kit_v1') {
      insertKitQty += qty;
    } else {
      blockQty += qty;
    }
  }

  return { blockQty, insertKitQty };
}

/**
 * Deduplicate `order_confirmed` firing across status polls, manual refreshes,
 * and repeat visits in the same browser. Stores only a boolean flag keyed by
 * the non-secret order number (never the private status token).
 */
export function claimOrderConfirmedTracking(orderNumber, memorySet, storage) {
  const targetStorage = storage === undefined ? safeBrowserStorage('localStorage') : storage;
  const hasOrderNum = orderNumber !== null && orderNumber !== undefined && String(orderNumber).trim() !== '';
  const memKey = hasOrderNum ? String(orderNumber).trim() : '__current__';

  if (memorySet?.has(memKey)) return false;

  const storageKey = hasOrderNum ? `${ORDER_CONFIRMED_STORAGE_PREFIX}${memKey}` : null;
  if (storageKey && targetStorage) {
    try {
      if (targetStorage.getItem(storageKey) === '1') {
        memorySet?.add(memKey);
        return false;
      }
    } catch {
      // Ignore storage access errors (private browsing / restricted iframes).
    }
  }

  memorySet?.add(memKey);
  if (storageKey && targetStorage) {
    try {
      targetStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage quota/access errors.
    }
  }
  return true;
}

/**
 * Lightweight analytics wrapper.
 * Tracks UI milestones (never photos, never raw hand measurements, never bearer tokens).
 * Supports first-party beacon ('beacon'), Plausible ('plausible'), or GA4 ('ga4').
 */
export function trackEvent(eventName, props = {}) {
  if (SITE_CONFIG.DEBUG_ANALYTICS) {
    console.debug(`[${SITE_CONFIG.APP_NAME} analytics]`, eventName, props);
  }

  const provider = activeProvider();
  if (provider === 'none') {
    return;
  }

  try {
    if (provider === 'beacon') {
      enqueueBeaconEvent(eventName, props);
    } else if (provider === 'plausible' && typeof window !== 'undefined' && typeof window.plausible === 'function') {
      window.plausible(eventName, { props });
    } else if (provider === 'ga4' && typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', eventName, props);
    }
  } catch {
    // Analytics must never interrupt measurement workflow.
  }
}

/** Test-only hooks for deterministic, network-free unit tests in tests/verify_order_client.mjs. */
export function __configureAnalyticsForTests(overrides = {}) {
  runtimeConfig = {
    providerOverride: overrides.provider ?? null,
    apiBaseUrlOverride: overrides.apiBaseUrl ?? null,
    fetchImpl: overrides.fetchImpl ?? null,
    sendBeaconImpl: overrides.sendBeaconImpl ?? null,
  };
}

export function __resetAnalyticsForTests() {
  clearFlushTimer();
  eventQueue.length = 0;
  initialized = false;
  memoryVisitorId = null;
  memorySessionId = null;
  if (listenersBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
    if (pagehideHandler) window.removeEventListener('pagehide', pagehideHandler);
    if (visibilityHandler) document.removeEventListener('visibilitychange', visibilityHandler);
  }
  listenersBound = false;
  pagehideHandler = null;
  visibilityHandler = null;
  runtimeConfig = {
    providerOverride: null,
    apiBaseUrlOverride: null,
    fetchImpl: null,
    sendBeaconImpl: null,
  };
}
