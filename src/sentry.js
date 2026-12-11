import { SITE_CONFIG } from './config.js';

/**
 * Privacy-first browser Sentry wrapper for CrimpForge.
 * - Zero bundler: lazily loads the official errors-only Sentry CDN bundle with SRI
 *   only when SENTRY_DSN is configured (complete no-op in local dev and tests).
 * - Never sends user photos, base64/binary image data, #token= / #spec= fragments,
 *   emails, cookies, or IP/user PII.
 * - Tracing and Session Replay are disabled (error tracking only).
 */

export const SENTRY_CDN_URL = 'https://browser.sentry-cdn.com/11.23.0/bundle.min.js';
export const SENTRY_CDN_INTEGRITY = 'sha384-MtzG1gXhWq9kOAjItv8+pCbKKAtbSp5/ufU9l+9ZqWgt7T584e4fv3vhon1PJ1Py';

// Must match `_headers` connect-src (`*.ingest.sentry.io`, `*.ingest.us.sentry.io`, `*.ingest.de.sentry.io`).
const SENTRY_HOST_REGEX = /^[a-z0-9-]+\.ingest(?:\.(?:us|de))?\.sentry\.io$/i;
const SENTRY_PROJECT_PATH_REGEX = /^\/\d+$/;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const MAX_PENDING_ERRORS = 10;
const MAX_SCRUB_DEPTH = 6;

const SENSITIVE_KEY_SUBSTRINGS = [
  'email',
  'password',
  'passwd',
  'secret',
  'token',
  'auth',
  'cookie',
  'session',
  'shipping',
  'address',
  'phone',
  'turnstile',
  'photo',
  'image',
  'blob',
  'dataurl',
  'hand_spec',
  'handspec',
];

const SENSITIVE_EXACT_KEYS = new Set(['spec']);

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'authentication',
  'cookie',
  'set-cookie',
  'referer',
  'referrer',
  'x-order-token',
  'x-spec-token',
  'x-insert-token',
]);

const URL_BREADCRUMB_KEYS = new Set(['url', 'from', 'to', 'href', 'location', 'referrer', 'referer']);

const DATA_MEDIA_URL_REGEX = /data:(?:image\/[a-zA-Z0-9.+-]+|application\/octet-stream)(?:;[^;,\s"']*)*,[^\s"']+/gi;
const DATA_BASE64_URL_REGEX = /data:[^,\s"'<>]*;base64,[A-Za-z0-9+/=_-]+/gi;
const HASH_TOKEN_REGEX = /#(?:[^#\s"'<>]*&)?(?:token|spec)=[^\s&#"'<>]+(?:&[^\s#"'<>]*)?/gi;
const QUERY_TOKEN_REGEX = /([?&](?:token|spec)=)[^\s&#"'<>]+/gi;
const HEADER_TOKEN_REGEX =
  /(\b(?:x-order-token|x-spec-token|x-insert-token|authorization)\s*[:=]\s*)(?:Bearer\s+)?[^\s,;'"<>]+/gi;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const SECRET_TOKEN_REGEX =
  /\b(?:(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}|re_[A-Za-z0-9_]{8,}|cf_spec_[A-Za-z0-9_-]{6,}|cf_ins_[A-Za-z0-9_-]{6,}|tok_[A-Za-z0-9_-]{6,})\b/g;

const IGNORED_ERROR_MESSAGES = [
  /ResizeObserver loop/i,
  /^AbortError\b/i,
  /^The operation was aborted\.?$/i,
  /^Load failed$/i,
];

const DENY_URLS = [
  /extensions\//i,
  /^chrome:\/\//i,
  /^chrome-extension:\/\//i,
  /^moz-extension:\/\//i,
  /^safari-extension:\/\//i,
  /^safari-web-extension:\/\//i,
];

/** @type {'idle' | 'loading' | 'ready' | 'failed'} */
let sdkState = 'idle';
let earlyErrorHandler = null;
let earlyRejectionHandler = null;
const pendingCaptures = [];

let runtimeConfig = {
  dsnOverride: undefined,
  environmentOverride: undefined,
  releaseOverride: undefined,
  scriptLoaderImpl: null,
};

export function isValidSentryDsn(dsn) {
  if (typeof dsn !== 'string' || !dsn.trim()) return false;
  try {
    const parsed = new URL(dsn.trim());
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.username || !/^[a-zA-Z0-9]+$/.test(parsed.username)) return false;
    if (parsed.password || parsed.port || parsed.search || parsed.hash) return false;
    if (!SENTRY_HOST_REGEX.test(parsed.hostname)) return false;
    if (!SENTRY_PROJECT_PATH_REGEX.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function resolveSentryEnvironment(
  envOverride = runtimeConfig.environmentOverride ?? SITE_CONFIG.SENTRY_ENVIRONMENT,
  hostname = typeof globalThis.window !== 'undefined' ? globalThis.window.location?.hostname : '',
) {
  if (typeof envOverride === 'string' && envOverride.trim()) {
    return envOverride.trim().toLowerCase();
  }
  const host = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  if (!host || LOCAL_HOSTNAMES.has(host)) return 'development';
  if (host.endsWith('.pages.dev')) return 'preview';
  return 'production';
}

function isSensitiveKey(key) {
  const lower = String(key || '').toLowerCase();
  return SENSITIVE_EXACT_KEYS.has(lower) || SENSITIVE_KEY_SUBSTRINGS.some((needle) => lower.includes(needle));
}

export function scrubSentryString(str) {
  if (typeof str !== 'string' || !str) return str;
  return str
    .replace(DATA_MEDIA_URL_REGEX, '[Filtered ImageData]')
    .replace(DATA_BASE64_URL_REGEX, '[Filtered DataURL]')
    .replace(HASH_TOKEN_REGEX, '#[Filtered]')
    .replace(QUERY_TOKEN_REGEX, '$1[Filtered]')
    .replace(HEADER_TOKEN_REGEX, '$1[Filtered]')
    .replace(EMAIL_REGEX, '[Filtered Email]')
    .replace(SECRET_TOKEN_REGEX, '[Filtered Secret]');
}

export function sanitizeSentryUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return rawUrl;
  const trimmed = rawUrl.trim();
  const isAbsolute = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);

  try {
    const parsed = isAbsolute ? new URL(trimmed) : new URL(trimmed, 'https://crimpforge.invalid');
    if (isAbsolute) {
      if (parsed.protocol === 'data:') return '[Filtered DataURL]';
      if (parsed.protocol === 'blob:') return 'blob:[Filtered]';
      if (parsed.protocol === 'mailto:') return '[Filtered Email]';
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return `${parsed.protocol}[Filtered]`;
      }
    }

    parsed.hash = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (isSensitiveKey(key)) {
        parsed.searchParams.set(key, '[Filtered]');
      } else {
        const val = parsed.searchParams.get(key);
        if (typeof val === 'string') {
          parsed.searchParams.set(key, scrubSentryString(val));
        }
      }
    }

    const cleanPath = scrubSentryString(parsed.pathname);
    return isAbsolute ? `${parsed.origin}${cleanPath}${parsed.search}` : `${cleanPath}${parsed.search}`;
  } catch {
    return scrubSentryString(trimmed.split('#')[0]);
  }
}

function isBinaryObject(value) {
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return true;
  if (typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer) return true;
  return false;
}

function isMediaOrDomObject(value) {
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true;
  if (typeof File !== 'undefined' && value instanceof File) return true;
  if (typeof ImageData !== 'undefined' && value instanceof ImageData) return true;
  if (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) return true;
  if (typeof MediaStream !== 'undefined' && value instanceof MediaStream) return true;
  if (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) return true;
  if (typeof HTMLImageElement !== 'undefined' && value instanceof HTMLImageElement) return true;
  if (typeof HTMLVideoElement !== 'undefined' && value instanceof HTMLVideoElement) return true;
  if (typeof Node !== 'undefined' && value instanceof Node) return true;
  return false;
}

function scrubSentryValue(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubSentryString(value);
  if (typeof value !== 'object') return value;

  if (isBinaryObject(value)) return '[Filtered Binary]';
  if (isMediaOrDomObject(value)) return '[Filtered Media]';
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : '[Invalid Date]';
  if (value instanceof Error || (typeof DOMException !== 'undefined' && value instanceof DOMException)) {
    return {
      name: String(value.name || 'Error'),
      message: scrubSentryString(String(value.message || '')),
    };
  }

  if (seen.has(value)) return '[Circular]';
  if (depth >= MAX_SCRUB_DEPTH) return '[Truncated]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => scrubSentryValue(item, depth + 1, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveKey(k)) {
      out[k] = '[Filtered]';
    } else {
      out[k] = scrubSentryValue(v, depth + 1, seen);
    }
  }
  return out;
}

function scrubQueryString(qs) {
  if (typeof qs === 'string') {
    const trimmed = qs.replace(/^\?/, '');
    if (!trimmed) return '';
    try {
      const params = new URLSearchParams(trimmed);
      for (const key of Array.from(params.keys())) {
        if (isSensitiveKey(key)) {
          params.set(key, '[Filtered]');
        } else {
          const val = params.get(key);
          if (typeof val === 'string') params.set(key, scrubSentryString(val));
        }
      }
      return scrubSentryString(params.toString());
    } catch {
      return scrubSentryString(trimmed);
    }
  }

  if (Array.isArray(qs)) {
    return qs.map((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) return scrubSentryValue(entry, 1);
      const [k, v] = entry;
      return [k, isSensitiveKey(k) ? '[Filtered]' : scrubSentryValue(v, 1)];
    });
  }

  if (qs && typeof qs === 'object') {
    return scrubSentryValue(qs, 0);
  }

  return qs;
}

function scrubStacktraceFrames(stacktrace) {
  if (!stacktrace || typeof stacktrace !== 'object' || !Array.isArray(stacktrace.frames)) {
    return stacktrace;
  }
  return {
    ...stacktrace,
    frames: stacktrace.frames.map((frame) => {
      if (!frame || typeof frame !== 'object') return frame;
      const next = { ...frame };
      if (typeof next.filename === 'string') next.filename = sanitizeSentryUrl(next.filename);
      if (typeof next.abs_path === 'string') next.abs_path = sanitizeSentryUrl(next.abs_path);
      return next;
    }),
  };
}

function shouldDropEvent(event) {
  const candidates = [];
  if (typeof event?.message === 'string') candidates.push(event.message);
  const values = event?.exception?.values;
  if (Array.isArray(values)) {
    for (const exc of values) {
      if (typeof exc?.type === 'string') candidates.push(exc.type);
      if (typeof exc?.value === 'string') candidates.push(exc.value);
    }
  }
  return candidates.some((text) => IGNORED_ERROR_MESSAGES.some((pattern) => pattern.test(text)));
}

export function scrubSentryBreadcrumb(breadcrumb) {
  try {
    if (!breadcrumb || typeof breadcrumb !== 'object') return breadcrumb;

    const cleaned = { ...breadcrumb };
    if (typeof cleaned.message === 'string') {
      cleaned.message = scrubSentryString(cleaned.message);
    }

    if (cleaned.data && typeof cleaned.data === 'object' && !Array.isArray(cleaned.data)) {
      const outData = {};
      for (const [k, v] of Object.entries(cleaned.data)) {
        const lower = k.toLowerCase();
        if (lower === 'request_body' || lower === 'response_body' || lower === 'body') {
          continue;
        }
        if (URL_BREADCRUMB_KEYS.has(lower) && typeof v === 'string') {
          outData[k] = sanitizeSentryUrl(v);
        } else if (isSensitiveKey(k)) {
          outData[k] = '[Filtered]';
        } else {
          outData[k] = scrubSentryValue(v, 1);
        }
      }
      cleaned.data = outData;
    }

    return cleaned;
  } catch {
    return null;
  }
}

export function scrubSentryEvent(event) {
  try {
    if (!event || typeof event !== 'object') return event;
    if (shouldDropEvent(event)) return null;

    const cleaned = { ...event };
    delete cleaned.user;

    if (typeof cleaned.message === 'string') {
      cleaned.message = scrubSentryString(cleaned.message);
    }

    if (typeof cleaned.transaction === 'string') {
      cleaned.transaction = sanitizeSentryUrl(cleaned.transaction);
    }

    if (cleaned.logentry && typeof cleaned.logentry === 'object') {
      const le = { ...cleaned.logentry };
      if (typeof le.message === 'string') le.message = scrubSentryString(le.message);
      if (typeof le.formatted === 'string') le.formatted = scrubSentryString(le.formatted);
      if ('params' in le) le.params = scrubSentryValue(le.params, 1);
      cleaned.logentry = le;
    }

    if (cleaned.request && typeof cleaned.request === 'object') {
      const req = { ...cleaned.request };
      if (typeof req.url === 'string') req.url = sanitizeSentryUrl(req.url);
      if ('query_string' in req) req.query_string = scrubQueryString(req.query_string);
      if (req.headers && typeof req.headers === 'object') {
        const safeHeaders = {};
        for (const [k, v] of Object.entries(req.headers)) {
          if (!SENSITIVE_HEADER_NAMES.has(k.toLowerCase())) {
            safeHeaders[k] = typeof v === 'string' ? scrubSentryString(v) : v;
          }
        }
        req.headers = safeHeaders;
      }
      if ('data' in req) req.data = scrubSentryValue(req.data, 1);
      delete req.cookies;
      cleaned.request = req;
    }

    if (cleaned.exception && Array.isArray(cleaned.exception.values)) {
      cleaned.exception = {
        ...cleaned.exception,
        values: cleaned.exception.values.map((exc) => {
          if (!exc || typeof exc !== 'object') return exc;
          const nextExc = { ...exc };
          if (typeof nextExc.value === 'string') nextExc.value = scrubSentryString(nextExc.value);
          if (nextExc.stacktrace) nextExc.stacktrace = scrubStacktraceFrames(nextExc.stacktrace);
          return nextExc;
        }),
      };
    }

    if (cleaned.threads && Array.isArray(cleaned.threads.values)) {
      cleaned.threads = {
        ...cleaned.threads,
        values: cleaned.threads.values.map((thread) =>
          thread && typeof thread === 'object' && thread.stacktrace
            ? { ...thread, stacktrace: scrubStacktraceFrames(thread.stacktrace) }
            : thread,
        ),
      };
    }

    if (cleaned.extra && typeof cleaned.extra === 'object') {
      cleaned.extra = scrubSentryValue(cleaned.extra, 0);
    }

    if (cleaned.tags && typeof cleaned.tags === 'object') {
      cleaned.tags = scrubSentryValue(cleaned.tags, 0);
    }

    if (cleaned.contexts && typeof cleaned.contexts === 'object') {
      cleaned.contexts = scrubSentryValue(cleaned.contexts, 0);
    }

    if (Array.isArray(cleaned.breadcrumbs)) {
      cleaned.breadcrumbs = cleaned.breadcrumbs.map((bc) => scrubSentryBreadcrumb(bc)).filter(Boolean);
    } else if (cleaned.breadcrumbs && Array.isArray(cleaned.breadcrumbs.values)) {
      cleaned.breadcrumbs = {
        ...cleaned.breadcrumbs,
        values: cleaned.breadcrumbs.values.map((bc) => scrubSentryBreadcrumb(bc)).filter(Boolean),
      };
    }

    return cleaned;
  } catch {
    // Fail closed: never send an unscrubbed event if scrubbing throws unexpectedly.
    return null;
  }
}

function activeDsn() {
  const raw = runtimeConfig.dsnOverride !== undefined ? runtimeConfig.dsnOverride : SITE_CONFIG.SENTRY_DSN;
  return typeof raw === 'string' ? raw.trim() : '';
}

function activeRelease() {
  if (typeof runtimeConfig.releaseOverride === 'string' && runtimeConfig.releaseOverride.trim()) {
    return runtimeConfig.releaseOverride.trim();
  }
  return `crimpforge-web@${SITE_CONFIG.APP_VERSION}`;
}

function detachEarlyListeners() {
  if (typeof window === 'undefined') return;
  if (earlyErrorHandler) {
    window.removeEventListener('error', earlyErrorHandler);
    earlyErrorHandler = null;
  }
  if (earlyRejectionHandler) {
    window.removeEventListener('unhandledrejection', earlyRejectionHandler);
    earlyRejectionHandler = null;
  }
}

function failSdkLoad() {
  sdkState = 'failed';
  detachEarlyListeners();
  pendingCaptures.length = 0;
}

function enqueueEarlyCapture(entry) {
  if (sdkState !== 'loading' || pendingCaptures.length >= MAX_PENDING_ERRORS) return;
  pendingCaptures.push(entry);
}

function flushPendingCaptures(sentrySdk) {
  const batch = pendingCaptures.splice(0, pendingCaptures.length);
  for (const item of batch) {
    try {
      if (item.kind === 'message') {
        sentrySdk.captureMessage(item.message, item.options);
      } else {
        sentrySdk.captureException(item.error, item.options);
      }
    } catch {
      // Sentry must never interrupt the storefront workflow.
    }
  }
}

function configureLoadedSdk(sentrySdk, dsn) {
  if (!sentrySdk || typeof sentrySdk.init !== 'function') {
    failSdkLoad();
    return;
  }

  // Detach early listeners before init() so there is zero overlap with Sentry's global handlers.
  detachEarlyListeners();

  try {
    sentrySdk.init({
      dsn,
      environment: resolveSentryEnvironment(),
      release: activeRelease(),
      sendDefaultPii: false,
      tracesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      maxBreadcrumbs: 30,
      denyUrls: DENY_URLS,
      beforeSend: scrubSentryEvent,
      beforeBreadcrumb: scrubSentryBreadcrumb,
    });
    sdkState = 'ready';
    flushPendingCaptures(sentrySdk);
  } catch {
    failSdkLoad();
  }
}

function defaultLoadSentryScript(onLoad, onError) {
  if (typeof document === 'undefined' || !document.head) {
    onError();
    return;
  }

  const script = document.createElement('script');
  script.src = SENTRY_CDN_URL;
  script.integrity = SENTRY_CDN_INTEGRITY;
  script.crossOrigin = 'anonymous';
  script.referrerPolicy = 'no-referrer';
  script.async = true;
  script.addEventListener('load', onLoad, { once: true });
  script.addEventListener(
    'error',
    () => {
      script.remove();
      onError();
    },
    { once: true },
  );
  document.head.appendChild(script);
}

function isDeniedUrl(url) {
  return typeof url === 'string' && DENY_URLS.some((re) => re.test(url));
}

/**
 * Initializes browser Sentry error reporting when a valid SENTRY_DSN is configured.
 * Complete no-op when unset (local dev and tests).
 */
export function initSentry() {
  if (sdkState !== 'idle') return false;
  const dsn = activeDsn();
  if (!isValidSentryDsn(dsn)) return false;
  if (typeof window === 'undefined') return false;

  sdkState = 'loading';

  if (window.Sentry && typeof window.Sentry.init === 'function') {
    configureLoadedSdk(window.Sentry, dsn);
    return true;
  }

  earlyErrorHandler = (event) => {
    if (isDeniedUrl(event?.filename)) return;
    if (!event?.error && /^Script error\.?$/i.test(String(event?.message || ''))) return;
    const err = event?.error || (event?.message ? new Error(event.message) : null);
    if (err) enqueueEarlyCapture({ kind: 'exception', error: err });
  };
  earlyRejectionHandler = (event) => {
    const reason = event?.reason;
    if (reason === undefined) return;
    const isErrorLike =
      reason instanceof Error || (typeof DOMException !== 'undefined' && reason instanceof DOMException);
    enqueueEarlyCapture({
      kind: 'exception',
      error: isErrorLike ? reason : new Error(String(reason)),
    });
  };
  window.addEventListener('error', earlyErrorHandler);
  window.addEventListener('unhandledrejection', earlyRejectionHandler);

  const loader = runtimeConfig.scriptLoaderImpl || defaultLoadSentryScript;
  try {
    loader(
      () => configureLoadedSdk(window.Sentry, dsn),
      () => failSdkLoad(),
    );
  } catch {
    failSdkLoad();
  }

  return true;
}

export function captureException(error, extra) {
  if ((sdkState !== 'loading' && sdkState !== 'ready') || !error) return;
  try {
    const options = extra ? { extra: scrubSentryValue(extra, 0) } : undefined;
    if (
      sdkState === 'ready' &&
      typeof window !== 'undefined' &&
      typeof window.Sentry?.captureException === 'function'
    ) {
      window.Sentry.captureException(error, options);
    } else if (sdkState === 'loading') {
      enqueueEarlyCapture({ kind: 'exception', error, options });
    }
  } catch {
    // Never throw from telemetry/error reporting.
  }
}

export function captureMessage(message, level = 'error', extra) {
  if ((sdkState !== 'loading' && sdkState !== 'ready') || typeof message !== 'string' || !message) return;
  try {
    const cleanMessage = scrubSentryString(message);
    const options = { level, ...(extra ? { extra: scrubSentryValue(extra, 0) } : {}) };
    if (sdkState === 'ready' && typeof window !== 'undefined' && typeof window.Sentry?.captureMessage === 'function') {
      window.Sentry.captureMessage(cleanMessage, options);
    } else if (sdkState === 'loading') {
      enqueueEarlyCapture({ kind: 'message', message: cleanMessage, options });
    }
  } catch {
    // Never throw from telemetry/error reporting.
  }
}

/** Test-only hooks for deterministic, network-free unit tests in tests/verify_order_client.mjs. */
export function __configureSentryForTests(overrides = {}) {
  runtimeConfig = {
    dsnOverride: 'dsn' in overrides ? overrides.dsn : undefined,
    environmentOverride: 'environment' in overrides ? overrides.environment : undefined,
    releaseOverride: 'release' in overrides ? overrides.release : undefined,
    scriptLoaderImpl: 'scriptLoaderImpl' in overrides ? overrides.scriptLoaderImpl : null,
  };
}

export function __resetSentryForTests() {
  detachEarlyListeners();
  sdkState = 'idle';
  pendingCaptures.length = 0;
  runtimeConfig = {
    dsnOverride: undefined,
    environmentOverride: undefined,
    releaseOverride: undefined,
    scriptLoaderImpl: null,
  };
}
