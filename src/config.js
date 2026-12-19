import { ENV } from './env.js';

/**
 * CrimpForge configuration & physical constants.
 * All image processing runs 100% locally in the browser; no photos are uploaded.
 */

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function resolveApiBaseUrl(
  envApiBaseUrl = ENV.API_BASE_URL,
  hostname = typeof globalThis.window !== 'undefined' ? globalThis.window.location?.hostname : '',
) {
  if (typeof envApiBaseUrl === 'string' && envApiBaseUrl.trim()) {
    return envApiBaseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof hostname === 'string' && LOCAL_HOSTNAMES.has(hostname)) {
    return 'http://localhost:4000';
  }
  return 'https://api.crimpforge.com';
}

export const CARD = {
  /** ISO/IEC 7810 ID-1 standard card width in millimeters */
  WIDTH_MM: 85.6,
  /** ISO/IEC 7810 ID-1 standard card height in millimeters */
  HEIGHT_MM: 53.98,
  /** Exact aspect ratio (width / height) */
  ASPECT_RATIO: 85.6 / 53.98,
  /** Standard rounded corner radius in millimeters */
  CORNER_RADIUS_MM: 3.18,
  /** Standard thickness in millimeters */
  THICKNESS_MM: 0.76,
};

/**
 * Default Z-height (mm) of curled half-crimp PIP knuckles above the table/card plane
 * used as fallback when hand span is unavailable, plus dynamic scaling bounds.
 */
export const DEFAULT_FINGER_HEIGHT_MM = 32;

export const FINGER_HEIGHT_MODEL = {
  /** Ratio of curled half-crimp PIP knuckle Z-height to true 4-finger span */
  SPAN_RATIO: 0.42,
  MIN_MM: 24,
  MAX_MM: 42,
};

/** Default smartphone main-camera 35mm-equivalent focal length when EXIF is unavailable */
export const DEFAULT_FOCAL_LENGTH_35MM = 26;

export const FINGER_META = {
  index: { id: 'index', label: 'Index', short: 'I', color: '#38bdf8' },
  middle: { id: 'middle', label: 'Middle', short: 'M', color: '#22c55e' },
  ring: { id: 'ring', label: 'Ring', short: 'R', color: '#f59e0b' },
  pinky: { id: 'pinky', label: 'Pinky', short: 'P', color: '#f43f5e' },
};

/**
 * Storefront & analytics configuration.
 * Set ANALYTICS_PROVIDER via .env / Cloudflare Pages ('beacon' | 'plausible' | 'ga4') to capture funnel metrics.
 */
export const SITE_CONFIG = {
  APP_NAME: 'CrimpForge',
  APP_VERSION: '1.0.0',
  UNIT_PRICE_USD: 110,
  ATLAS_PRICE_USD: 249,
  /** Added for a Send.FM or Yeti Mode block; the API charges its own copy (Catalog shape_price_cents) */
  SHAPE_PRICE_USD: 20,
  INSERT_KIT_PRICE_USD: 10,
  INSERT_KIT_REGULAR_PRICE_USD: 20,
  API_BASE_URL: resolveApiBaseUrl(),
  ORDERING_ENABLED: typeof ENV.ORDERING_ENABLED === 'boolean' ? ENV.ORDERING_ENABLED : true,
  /** Cloudflare Turnstile public site key (empty in local dev unless set in .env) */
  TURNSTILE_SITE_KEY: typeof ENV.TURNSTILE_SITE_KEY === 'string' ? ENV.TURNSTILE_SITE_KEY : '',
  /** 'none' | 'beacon' | 'plausible' | 'ga4' */
  ANALYTICS_PROVIDER:
    typeof ENV.ANALYTICS_PROVIDER === 'string' && ENV.ANALYTICS_PROVIDER.trim()
      ? ENV.ANALYTICS_PROVIDER.trim().toLowerCase()
      : 'none',
  /** Optional Sentry Browser DSN (empty in local dev unless set in .env) */
  SENTRY_DSN: typeof ENV.SENTRY_DSN === 'string' ? ENV.SENTRY_DSN.trim() : '',
  /** Optional Sentry environment override ('production' | 'preview' | 'development') */
  SENTRY_ENVIRONMENT: typeof ENV.SENTRY_ENVIRONMENT === 'string' ? ENV.SENTRY_ENVIRONMENT.trim() : '',
  DEBUG_ANALYTICS: false,
};
