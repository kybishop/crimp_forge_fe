import {
  __configureAnalyticsForTests,
  __resetAnalyticsForTests,
  claimOrderConfirmedTracking,
  classifyDeviceType,
  extractExternalReferrerHost,
  extractUtmParams,
  flushAnalyticsQueue,
  generateUuidV4,
  getSessionId,
  getVisitorId,
  initAnalytics,
  isValidUuid,
  normalizeAnalyticsPath,
  sanitizeEventProps,
  summarizeConfirmedOrder,
  trackEvent,
} from '../src/analytics.js';
import { resolveApiBaseUrl } from '../src/config.js';
import {
  __configureSentryForTests,
  __resetSentryForTests,
  captureException,
  captureMessage,
  initSentry,
  isValidSentryDsn,
  resolveSentryEnvironment,
  sanitizeSentryUrl,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryString,
} from '../src/sentry.js';
import { formatUsdFromCents, hasHashTokenFragment, validateStripeCheckoutUrl } from '../src/insertsPage.js';
import { isLocalDevHost } from '../src/devShotStore.js';
import { formatBatchCountdown, getNextBatchCutoffMs } from '../src/ui/batchCountdown.js';
import { formatSpecJson } from '../src/ui/exporter.js';
import {
  buildCombinedMetricsFromSavedSpec,
  createCustomOrderCheckout,
  createInsertKitCheckout,
  extractInsertTokenFromHash,
  extractOrderTokenFromHash,
  extractSpecTokenFromHash,
  fetchInsertKitOffer,
  fetchOrderStatus,
  fetchSavedSpec,
  generateIdempotencyKey,
  requestInsertKitLink,
  saveSpecLead,
  validateSpecForOrdering,
} from '../src/ui/orderClient.js';

const log = typeof print === 'function' ? print : console.log;

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed += 1;
  } else {
    failed += 1;
    log(`FAIL: ${msg}`);
  }
}

const validSpec = {
  generator: 'CrimpForge',
  version: '1.0.0',
  hand: 'both',
  units: 'mm',
  offsetsFromMiddleMm: { index: -8.0, middle: 0.0, ring: -5.0, pinky: -20.0 },
  widthsMm: { index: 19.0, middle: 20.5, ring: 19.0, pinky: 16.0 },
  byHand: {
    left: {
      shotCount: 2,
      offsetsFromMiddleMm: { index: -8.0, middle: 0.0, ring: -5.0, pinky: -20.0 },
      widthsMm: { index: 19.0, middle: 20.5, ring: 19.0, pinky: 16.0 },
    },
    right: {
      shotCount: 2,
      offsetsFromMiddleMm: { index: -8.5, middle: 0.0, ring: -5.5, pinky: -20.5 },
      widthsMm: { index: 19.5, middle: 21.0, ring: 19.5, pinky: 16.5 },
    },
  },
};

assert(validateSpecForOrdering(validSpec).ok === true, 'valid bilateral spec passes');

// Single-hand left & right validation
const singleLeft = {
  hand: 'left',
  units: 'mm',
  offsetsFromMiddleMm: { index: -7.0, middle: 0.0, ring: -4.5, pinky: -19.0 },
  widthsMm: { index: 18.5, middle: 19.5, ring: 18.0, pinky: 15.5 },
};
assert(validateSpecForOrdering(singleLeft).ok === true, 'valid single left-hand spec passes');
assert(validateSpecForOrdering({ ...singleLeft, hand: 'right' }).ok === true, 'valid single right-hand spec passes');
assert(validateSpecForOrdering({ ...singleLeft, units: 'in' }).ok === false, 'non-mm units rejected');

const tooDeepSpec = JSON.parse(JSON.stringify(validSpec));
tooDeepSpec.byHand.left.offsetsFromMiddleMm.index = 5.0;
tooDeepSpec.byHand.left.offsetsFromMiddleMm.pinky = -35.5;
assert(validateSpecForOrdering(tooDeepSpec).ok === false, 'asymmetric 40.5mm drop rejected');

const exactMaxDropSpec = JSON.parse(JSON.stringify(validSpec));
exactMaxDropSpec.byHand.left.offsetsFromMiddleMm.index = 5.0;
exactMaxDropSpec.byHand.left.offsetsFromMiddleMm.pinky = -35.0;
assert(validateSpecForOrdering(exactMaxDropSpec).ok === true, 'exact 40.0mm drop passes');

const badIndexOffset = JSON.parse(JSON.stringify(validSpec));
badIndexOffset.byHand.left.offsetsFromMiddleMm.index = 12.0;
assert(validateSpecForOrdering(badIndexOffset).ok === false, 'index offset > 10mm rejected');

const badPinkyOffset = JSON.parse(JSON.stringify(validSpec));
badPinkyOffset.byHand.right.offsetsFromMiddleMm.pinky = 6.0;
assert(validateSpecForOrdering(badPinkyOffset).ok === false, 'pinky offset > 5mm rejected');

const badMiddleOffset = JSON.parse(JSON.stringify(validSpec));
badMiddleOffset.byHand.right.offsetsFromMiddleMm.middle = 1.0;
assert(validateSpecForOrdering(badMiddleOffset).ok === false, 'non-zero middle offset rejected');

const missingMiddle = JSON.parse(JSON.stringify(validSpec));
delete missingMiddle.byHand.right.offsetsFromMiddleMm.middle;
assert(validateSpecForOrdering(missingMiddle).ok === false, 'missing per-hand middle offset rejected');

const missingTopMiddle = JSON.parse(JSON.stringify(validSpec));
delete missingTopMiddle.offsetsFromMiddleMm.middle;
assert(validateSpecForOrdering(missingTopMiddle).ok === false, 'missing top-level middle offset rejected');

// Width & span bounds + floating-point boundary precision
const narrowWidth = JSON.parse(JSON.stringify(singleLeft));
narrowWidth.widthsMm.pinky = 6.5;
assert(validateSpecForOrdering(narrowWidth).ok === false, 'width < 7mm rejected');

const wideWidth = JSON.parse(JSON.stringify(singleLeft));
wideWidth.widthsMm.middle = 34.5;
assert(validateSpecForOrdering(wideWidth).ok === false, 'width > 34mm rejected');

const narrowSpan = JSON.parse(JSON.stringify(singleLeft));
narrowSpan.widthsMm = { index: 9.0, middle: 9.0, ring: 9.0, pinky: 9.0 };
assert(validateSpecForOrdering(narrowSpan).ok === false, 'total span < 38mm rejected');

const wideSpan = JSON.parse(JSON.stringify(singleLeft));
wideSpan.widthsMm = { index: 31.0, middle: 31.0, ring: 31.0, pinky: 31.0 };
assert(validateSpecForOrdering(wideSpan).ok === false, 'total span > 120mm rejected');

const exactMaxSpanFloat = JSON.parse(JSON.stringify(singleLeft));
exactMaxSpanFloat.widthsMm = { index: 30.1, middle: 30.1, ring: 30.1, pinky: 29.7 };
assert(validateSpecForOrdering(exactMaxSpanFloat).ok === true, 'exact 120.0mm float sum passes');

const nanOffset = JSON.parse(JSON.stringify(singleLeft));
nanOffset.offsetsFromMiddleMm.index = Number.NaN;
assert(validateSpecForOrdering(nanOffset).ok === false, 'NaN offset rejected');

const infWidth = JSON.parse(JSON.stringify(singleLeft));
infWidth.widthsMm.index = Number.POSITIVE_INFINITY;
assert(validateSpecForOrdering(infWidth).ok === false, 'Infinity width rejected');

const k1 = generateIdempotencyKey();
const k2 = generateIdempotencyKey();
assert(k1.length >= 16 && k1 !== k2, 'idempotency keys are unique and >= 16 chars');

// Hash token extraction & ASCII/multi-param validation
assert(
  extractOrderTokenFromHash('#token=abcdefghijklmnopqrstuvwxyz123456') === 'abcdefghijklmnopqrstuvwxyz123456',
  'extracts #token from URL fragment',
);
assert(
  extractOrderTokenFromHash('#foo=bar&token=abcdefghijklmnopqrstuvwxyz123456&baz=1') ===
    'abcdefghijklmnopqrstuvwxyz123456',
  'extracts #token from multi-param fragment',
);
assert(extractOrderTokenFromHash('#token=short') === null, 'rejects short order tokens');
assert(extractOrderTokenFromHash('#token=%E0%A4%A') === null, 'returns null on malformed percent-encoding');
assert(
  extractOrderTokenFromHash('#token=abcdefghijklmnop%E2%80%8B') === null,
  'rejects non-ASCII / zero-width characters in token',
);
assert(extractOrderTokenFromHash('') === null, 'handles empty hash');

// API base URL & local-dev isolation checks
assert(resolveApiBaseUrl(null, 'localhost') === 'http://localhost:4000', 'defaults to localhost:4000 on localhost');
assert(resolveApiBaseUrl(null, '127.0.0.1') === 'http://localhost:4000', 'defaults to localhost:4000 on 127.0.0.1');
assert(resolveApiBaseUrl(null, '[::1]') === 'http://localhost:4000', 'defaults to localhost:4000 on [::1]');
assert(resolveApiBaseUrl(null, '::1') === 'http://localhost:4000', 'defaults to localhost:4000 on ::1');
assert(
  resolveApiBaseUrl(null, 'crimpforge.com') === 'https://api.crimpforge.com',
  'defaults to prod API on crimpforge.com',
);
assert(resolveApiBaseUrl('   ', 'crimpforge.com') === 'https://api.crimpforge.com', 'ignores whitespace ENV override');
assert(
  resolveApiBaseUrl('https://staging.crimpforge.com/', 'localhost') === 'https://staging.crimpforge.com',
  'respects explicit ENV.API_BASE_URL override',
);
assert(isLocalDevHost('crimpforge.com', true) === false, 'devShotStore disabled on production host');
assert(isLocalDevHost('localhost', true) === true, 'devShotStore enabled on localhost with IndexedDB');
assert(isLocalDevHost('localhost', false) === false, 'devShotStore disabled when IndexedDB unavailable');

// Weekly Wednesday 9:00 AM America/New_York batch countdown tests (EST + EDT)
{
  // Sun Nov 29, 2026 16:00:00 EST (21:00:00Z) -> Wed Dec 2, 2026 09:00:00 EST (14:00:00Z) = 2d 17h 0m 0s
  const sunEst = Date.UTC(2026, 10, 29, 21, 0, 0);
  assert(
    getNextBatchCutoffMs(sunEst) === Date.UTC(2026, 11, 2, 14, 0, 0),
    'computes next Wednesday 9:00 AM EST cutoff accurately',
  );
  assert(
    formatBatchCountdown(sunEst) === 'Next batch ships in 2d 17h 0m 0s',
    'formats multi-day batch countdown with seconds cleanly',
  );

  // Sun Nov 29, 2026 16:00:15 EST (21:00:15Z) -> 2d 16h 59m 45s remaining
  const sunEstNonZeroSecs = Date.UTC(2026, 10, 29, 21, 0, 15);
  assert(
    formatBatchCountdown(sunEstNonZeroSecs) === 'Next batch ships in 2d 16h 59m 45s',
    'formats multi-day batch countdown with non-zero seconds cleanly',
  );

  // Wed Dec 2, 2026 08:59:30 EST (13:59:30Z) -> 30s remaining
  const wedBefore = Date.UTC(2026, 11, 2, 13, 59, 30);
  assert(
    formatBatchCountdown(wedBefore) === 'Next batch ships in 0m 30s',
    'formats sub-hour batch countdown with seconds',
  );

  // Wed Dec 2, 2026 09:00:01 EST (14:00:01Z) -> rolls to Wed Dec 9, 2026 09:00 EST (14:00Z)
  const wedAfter = Date.UTC(2026, 11, 2, 14, 0, 1);
  assert(
    getNextBatchCutoffMs(wedAfter) === Date.UTC(2026, 11, 9, 14, 0, 0),
    'rolls past Wednesday 9:00 AM ET to following Wednesday',
  );

  // Summer EDT check: Tue Jul 7, 2026 10:00 EDT (14:00Z) -> Wed Jul 8, 2026 09:00 EDT (13:00Z) = 23h 0m 0s
  const tueEdt = Date.UTC(2026, 6, 7, 14, 0, 0);
  assert(
    getNextBatchCutoffMs(tueEdt) === Date.UTC(2026, 6, 8, 13, 0, 0),
    'handles EDT daylight-saving offset accurately',
  );
  assert(formatBatchCountdown(tueEdt) === 'Next batch ships in 23h 0m 0s', 'formats sub-day countdown cleanly');
}

// End-to-end mocked single-step checkout (zero DB before payment + Turnstile) & status flow
const calls = [];
const mockFetch = async (url, init) => {
  calls.push({ url, init });
  if (url.endsWith('/api/v1/checkout-sessions')) {
    return {
      ok: true,
      status: 201,
      json: async () => ({
        checkout_url: 'https://checkout.stripe.com/pay/cs_test_999',
        status_token: 'tok_status_12345678901234567890',
      }),
    };
  }
  if (url.endsWith('/api/v1/orders/status')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        order_number: 1042,
        status: 'in_production',
        items: [{ sku: 'unlevel_alpha_v1', material: 'petg_cf', color: 'charcoal_black', mfg_status: 'printing' }],
      }),
    };
  }
  return { ok: false, status: 404, json: async () => ({ error: 'unexpected_url' }) };
};

(async () => {
  const res = await createCustomOrderCheckout({
    specPayload: validSpec,
    turnstileToken: 'cf-turnstile-token-abc123',
    options: { quantity: 2 },
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: mockFetch,
  });

  assert(res.checkoutUrl === 'https://checkout.stripe.com/pay/cs_test_999', 'returns checkoutUrl');
  assert(res.statusToken === 'tok_status_12345678901234567890', 'returns statusToken');
  assert(calls.length === 1, 'made 1 API call for zero-DB checkout');
  const sentBody = JSON.parse(calls[0].init.body);
  assert(sentBody.turnstile_token === 'cf-turnstile-token-abc123', 'sent turnstile_token on checkout');
  assert(sentBody.items[0].hand_spec.hand === 'both', 'sent inline hand_spec in checkout payload');
  assert(sentBody.items[0].material === 'petg_cf', 'defaults material to petg_cf');
  assert(sentBody.items[0].color === 'charcoal_black', 'defaults color to charcoal_black');
  assert(sentBody.items[0].edge_depth_mm === 30, 'defaults edge_depth_mm to 30mm');
  assert(
    typeof calls[0].init.headers['Idempotency-Key'] === 'string' &&
      calls[0].init.headers['Idempotency-Key'].length >= 16,
    'sent Idempotency-Key header on checkout',
  );

  // Custom shapes travel as shape + label_text; classic blocks and yetis never send a label
  const itemFor = async (options) => {
    let body = null;
    await createCustomOrderCheckout({
      specPayload: validSpec,
      options,
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async (_url, init) => {
        body = JSON.parse(init.body);
        return {
          ok: true,
          status: 201,
          json: async () => ({ checkout_url: 'https://checkout.stripe.com/pay/cs_s', status_token: 'tok_s' }),
        };
      },
    });
    return body.items[0];
  };
  const classicItem = await itemFor({ shape: 'classic', labelText: 'SIDE A' });
  assert(!('shape' in classicItem) && !('label_text' in classicItem), 'classic blocks send no shape fields');
  const cassetteItem = await itemFor({ shape: 'cassette', labelText: 'SIDE A' });
  assert(cassetteItem.shape === 'cassette' && cassetteItem.label_text === 'SIDE A', 'cassette sends its label');
  const yetiItem = await itemFor({ shape: 'yeti', labelText: 'SIDE A' });
  assert(yetiItem.shape === 'yeti' && !('label_text' in yetiItem), 'yeti sends no label');

  // Verify blank/null turnstileToken omits turnstile_token key
  let capturedBlankBody = null;
  await createCustomOrderCheckout({
    specPayload: validSpec,
    turnstileToken: '   ',
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      capturedBlankBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({
          checkout_url: 'https://checkout.stripe.com/pay/cs_2',
          status_token: 'tok_2_12345678901234',
        }),
      };
    },
  });
  assert(!('turnstile_token' in capturedBlankBody), 'omits turnstile_token when blank');

  const status = await fetchOrderStatus({
    token: res.statusToken,
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: mockFetch,
  });
  assert(status.order_number === 1042, 'fetched order status');
  assert(calls[1].init.headers['X-Order-Token'] === res.statusToken, 'sent X-Order-Token header');

  // Verify 404 error carries status code for webhook confirmation retry
  let status404 = 0;
  try {
    await fetchOrderStatus({
      token: res.statusToken,
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({ error: 'not_found' }) }),
    });
  } catch (err) {
    status404 = err.status;
  }
  assert(status404 === 404, 'fetchOrderStatus preserves HTTP status code on 404');

  // Verify non-JSON 502, missing checkout_url, 403, and 429 error handling
  for (const [label, resp, expectedSub] of [
    [
      'non-JSON 502',
      {
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('bad json');
        },
      },
      'Could not start Stripe Checkout',
    ],
    [
      '200 missing checkout_url',
      { ok: true, status: 200, json: async () => ({ status_token: 'abc' }) },
      'Could not start Stripe Checkout',
    ],
    [
      '403 bot_verification_failed',
      {
        ok: false,
        status: 403,
        json: async () => ({ error: 'bot_verification_failed', message: 'Bot check failed.' }),
      },
      'Bot check failed.',
    ],
    [
      '429 rate_limited',
      { ok: false, status: 429, json: async () => ({ error: 'rate_limited', message: 'Too many requests' }) },
      'Too many requests',
    ],
  ]) {
    let msg = '';
    try {
      await createCustomOrderCheckout({
        specPayload: validSpec,
        apiBaseUrl: 'https://api.crimpforge.com',
        fetchImpl: async () => resp,
      });
    } catch (err) {
      msg = err.message;
    }
    assert(msg.includes(expectedSub), `handles ${label} cleanly`);
  }

  // Verify details formatting when server returns validation_failed without message
  let formattedErr = '';
  try {
    await createCustomOrderCheckout({
      specPayload: validSpec,
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async () => ({
        ok: false,
        status: 422,
        json: async () => ({
          error: 'validation_failed',
          details: { left_pinky_offset_mm: ['must be less than or equal to 5.0'] },
        }),
      }),
    });
  } catch (err) {
    formattedErr = err.message;
  }
  assert(
    formattedErr.includes('left_pinky_offset_mm: must be less than or equal to 5.0'),
    'formats server validation details into readable error message',
  );

  // Verify Insert Kit add-on line item inclusion & strict integer quantity validation
  let capturedKitBody = null;
  await createCustomOrderCheckout({
    specPayload: validSpec,
    options: { quantity: 1, insertKitQuantity: 2 },
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      capturedKitBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({
          checkout_url: 'https://checkout.stripe.com/pay/cs_kit',
          status_token: 'tok_kit_12345678901234',
        }),
      };
    },
  });
  assert(capturedKitBody.items.length === 2, 'appends insert_kit_v1 line item when insertKitQuantity > 0');
  assert(capturedKitBody.items[1].sku === 'insert_kit_v1', 'uses insert_kit_v1 SKU');
  assert(capturedKitBody.items[1].quantity === 2, 'sends requested insertKitQuantity');
  assert(!('hand_spec' in capturedKitBody.items[1]), 'omits duplicate hand_spec on bundled insert_kit_v1');

  let capturedZeroKitBody = null;
  await createCustomOrderCheckout({
    specPayload: validSpec,
    options: { quantity: 1, insertKitQuantity: 0 },
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      capturedZeroKitBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({
          checkout_url: 'https://checkout.stripe.com/pay/cs_kit0',
          status_token: 'tok_kit0_1234567890123',
        }),
      };
    },
  });
  assert(capturedZeroKitBody.items.length === 1, 'omits insert_kit_v1 when insertKitQuantity is 0');

  // Verify numeric string quantities are accepted cleanly
  let capturedStringQtyBody = null;
  await createCustomOrderCheckout({
    specPayload: validSpec,
    options: { quantity: '2', insertKitQuantity: '3' },
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      capturedStringQtyBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({
          checkout_url: 'https://checkout.stripe.com/pay/cs_str',
          status_token: 'tok_str_12345678901234',
        }),
      };
    },
  });
  assert(capturedStringQtyBody.items[0].quantity === 2, 'accepts numeric string block quantity');
  assert(capturedStringQtyBody.items[1].quantity === 3, 'accepts numeric string insertKitQuantity');

  for (const [label, opts] of [
    ['negative insertKitQuantity', { quantity: 1, insertKitQuantity: -1 }],
    ['float insertKitQuantity', { quantity: 1, insertKitQuantity: 1.5 }],
    ['over-max insertKitQuantity', { quantity: 1, insertKitQuantity: 21 }],
    ['over-max block quantity', { quantity: 21, insertKitQuantity: 0 }],
    ['NaN insertKitQuantity', { quantity: 1, insertKitQuantity: Number.NaN }],
    ['Infinity insertKitQuantity', { quantity: 1, insertKitQuantity: Number.POSITIVE_INFINITY }],
    ['empty-string insertKitQuantity', { quantity: 1, insertKitQuantity: '' }],
    ['whitespace insertKitQuantity', { quantity: 1, insertKitQuantity: '   ' }],
    ['boolean insertKitQuantity', { quantity: 1, insertKitQuantity: true }],
    ['null insertKitQuantity', { quantity: 1, insertKitQuantity: null }],
    ['zero block quantity', { quantity: 0, insertKitQuantity: 1 }],
  ]) {
    let rejected = false;
    try {
      await createCustomOrderCheckout({
        specPayload: validSpec,
        options: opts,
        apiBaseUrl: 'https://api.crimpforge.com',
        fetchImpl: mockFetch,
      });
    } catch {
      rejected = true;
    }
    assert(rejected, `rejects ${label}`);
  }

  // Saved-spec hash extraction (#spec=<token>)
  assert(
    extractSpecTokenFromHash('#spec=cf_spec_abcDEF1234567890') === 'cf_spec_abcDEF1234567890',
    'extracts valid spec token from hash',
  );
  assert(
    extractSpecTokenFromHash('#foo=bar&spec=cf_spec_abcDEF1234567890') === 'cf_spec_abcDEF1234567890',
    'extracts spec token from multi-param hash',
  );
  assert(extractSpecTokenFromHash('#token=cf_spec_abcDEF1234567890') === null, 'ignores order token param');
  assert(extractSpecTokenFromHash('#spec=short') === null, 'rejects short spec token');
  assert(extractSpecTokenFromHash('#spec=cf_spec_invalid%20space123') === null, 'rejects invalid chars in spec token');
  assert(extractSpecTokenFromHash('#spec=%E0%A4%A') === null, 'handles malformed percent-encoding in spec token');

  // saveSpecLead (POST /api/v1/leads)
  let capturedLeadReq = null;
  const sampleQuality = {
    shot_count: 3,
    high_quality_count: 3,
    left_count: 1,
    right_count: 2,
    combined_error_mm: 0.72,
    repeatability_mm: 0.85,
    grade: 'great',
    unreliable: false,
  };
  const savedLead = await saveSpecLead({
    email: '  climber@example.com  ',
    specPayload: validSpec,
    qualitySummary: sampleQuality,
    turnstileToken: 'cf-lead-turnstile-tok',
    apiBaseUrl: 'https://api.crimpforge.com/',
    fetchImpl: async (url, init) => {
      capturedLeadReq = { url, init, body: JSON.parse(init.body) };
      return {
        ok: true,
        status: 201,
        json: async () => ({ ok: true, spec_token: 'cf_spec_saved_token_123456' }),
      };
    },
  });
  assert(
    savedLead.ok === true && savedLead.specToken === 'cf_spec_saved_token_123456',
    'saveSpecLead returns specToken',
  );
  assert(capturedLeadReq.url === 'https://api.crimpforge.com/api/v1/leads', 'saveSpecLead posts to /api/v1/leads');
  assert(capturedLeadReq.body.email === 'climber@example.com', 'saveSpecLead trims email');
  assert(capturedLeadReq.body.turnstile_token === 'cf-lead-turnstile-tok', 'saveSpecLead sends turnstile_token');
  assert(capturedLeadReq.body.quality_summary.high_quality_count === 3, 'saveSpecLead sends quality_summary');
  assert(!('source' in capturedLeadReq.body), 'saveSpecLead omits source when not provided');

  let capturedWaitlistReq = null;
  await saveSpecLead({
    email: 'waitlist@example.com',
    specPayload: validSpec,
    qualitySummary: sampleQuality,
    turnstileToken: 'cf-waitlist-turnstile',
    analyticsVisitorId: '00000000-0000-4000-8000-000000000042',
    source: '  batch_full_waitlist  ',
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (url, init) => {
      capturedWaitlistReq = { url, body: JSON.parse(init.body) };
      return {
        ok: true,
        status: 201,
        json: async () => ({ ok: true, spec_token: 'cf_spec_waitlist_token_12345' }),
      };
    },
  });
  assert(
    capturedWaitlistReq.body.source === 'batch_full_waitlist',
    'saveSpecLead trims and forwards optional batch_full_waitlist source',
  );
  assert(
    capturedWaitlistReq.body.turnstile_token === 'cf-waitlist-turnstile' &&
      capturedWaitlistReq.body.analytics_visitor_id === '00000000-0000-4000-8000-000000000042',
    'saveSpecLead forwards turnstile_token and analytics_visitor_id with waitlist source',
  );

  for (const blankSource of ['   ', null, 123]) {
    let blankReqBody = null;
    await saveSpecLead({
      email: 'blank@example.com',
      specPayload: validSpec,
      qualitySummary: sampleQuality,
      source: blankSource,
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async (_url, init) => {
        blankReqBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 201,
          json: async () => ({ ok: true, spec_token: 'cf_spec_blank_src_123456' }),
        };
      },
    });
    assert(!('source' in blankReqBody), `saveSpecLead omits blank/non-string source (${String(blankSource)})`);
  }

  for (const [status, payload, expectedSubstr] of [
    [403, { error: 'bot_verification_failed', message: 'Bot verification failed.' }, 'Bot verification failed'],
    [429, { error: 'rate_limited', message: 'Please wait a minute.' }, 'wait a minute'],
    [422, { error: 'validation_failed', message: 'Invalid email address.' }, 'Invalid email'],
  ]) {
    let caughtErr = null;
    try {
      await saveSpecLead({
        email: 'waitlist@example.com',
        specPayload: validSpec,
        qualitySummary: sampleQuality,
        source: 'batch_full_waitlist',
        apiBaseUrl: 'https://api.crimpforge.com',
        fetchImpl: async () => ({ ok: false, status, json: async () => payload }),
      });
    } catch (err) {
      caughtErr = err;
    }
    assert(
      caughtErr && caughtErr.status === status && caughtErr.message.includes(expectedSubstr),
      `saveSpecLead preserves HTTP ${status} error status and message`,
    );
  }

  for (const [label, args] of [
    ['invalid email', { email: 'not-an-email', specPayload: validSpec, qualitySummary: sampleQuality }],
    ['missing qualitySummary', { email: 'a@b.co', specPayload: validSpec, qualitySummary: null }],
  ]) {
    let rejected = false;
    try {
      await saveSpecLead({ ...args, apiBaseUrl: 'https://api.crimpforge.com', fetchImpl: mockFetch });
    } catch {
      rejected = true;
    }
    assert(rejected, `saveSpecLead rejects ${label}`);
  }

  // fetchSavedSpec (GET /api/v1/saved-specs)
  let capturedSavedSpecReq = null;
  const fetchedSaved = await fetchSavedSpec({
    token: 'cf_spec_saved_token_123456',
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (url, init) => {
      capturedSavedSpecReq = { url, init };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          spec_token: 'cf_spec_saved_token_123456',
          hand_spec: validSpec,
          quality_summary: { ...sampleQuality, grade_label: 'Great', is_bilateral: true },
        }),
      };
    },
  });
  assert(
    capturedSavedSpecReq.url === 'https://api.crimpforge.com/api/v1/saved-specs',
    'fetchSavedSpec targets /api/v1/saved-specs',
  );
  assert(
    capturedSavedSpecReq.init.headers['X-Spec-Token'] === 'cf_spec_saved_token_123456',
    'fetchSavedSpec sends X-Spec-Token header',
  );
  assert(capturedSavedSpecReq.init.cache === 'no-store', 'fetchSavedSpec uses cache: no-store');
  assert(fetchedSaved.hand_spec.hand === 'both', 'fetchSavedSpec returns hand_spec');

  let savedSpec404 = 0;
  try {
    await fetchSavedSpec({
      token: 'cf_spec_missing_token_1234',
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({ error: 'not_found' }) }),
    });
  } catch (err) {
    savedSpec404 = err.status;
  }
  assert(savedSpec404 === 404, 'fetchSavedSpec preserves HTTP 404 status');

  // buildCombinedMetricsFromSavedSpec (bilateral + single-hand round-trip through formatSpecJson)
  const hydratedBilateral = buildCombinedMetricsFromSavedSpec(fetchedSaved.hand_spec, fetchedSaved.quality_summary);
  assert(hydratedBilateral.multiShot.isBilateral === true, 'hydrates bilateral flag');
  assert(hydratedBilateral.multiShot.isSavedSpec === true, 'marks hydrated spec as saved session');
  assert(hydratedBilateral.multiShot.highQualityCount === 3, 'preserves saved highQualityCount');
  assert(
    hydratedBilateral.multiShot.grade === 'great' && hydratedBilateral.multiShot.gradeLabel === 'Great',
    'preserves grade & label',
  );
  assert(
    Math.abs(hydratedBilateral.offsetsFromMiddleMm.pinky - -20.25) < 0.01,
    'averages bilateral offsets for preview',
  );
  assert(
    hydratedBilateral.parallaxPct <= 0 && hydratedBilateral.parallaxPct > -25,
    'hydrated bilateral parallaxPct uses negative sign convention matching fingerDetector',
  );
  const roundTrippedBilateral = JSON.parse(formatSpecJson(hydratedBilateral, hydratedBilateral.multiShot.hand));
  assert(
    validateSpecForOrdering(roundTrippedBilateral).ok,
    'hydrated bilateral spec round-trips through formatSpecJson + validateSpecForOrdering',
  );
  assert(
    roundTrippedBilateral.byHand.left.offsetsFromMiddleMm.pinky === -20.0,
    'preserves exact left pinky offset on round-trip',
  );
  assert(
    roundTrippedBilateral.byHand.right.offsetsFromMiddleMm.pinky === -20.5,
    'preserves exact right pinky offset on round-trip',
  );

  const singleLeftSpec = {
    hand: 'left',
    units: 'mm',
    offsetsFromMiddleMm: { index: -7.5, middle: 0, ring: -6.5, pinky: -20.5 },
    widthsMm: { index: 18, middle: 19, ring: 17.5, pinky: 15 },
  };
  const hydratedSingle = buildCombinedMetricsFromSavedSpec(singleLeftSpec, {
    shot_count: 1,
    high_quality_count: 1,
    left_count: 1,
    right_count: 0,
    combined_error_mm: 1.4,
    grade: 'good',
    unreliable: true,
  });
  assert(hydratedSingle.multiShot.isBilateral === false, 'hydrates single-hand spec');
  assert(hydratedSingle.multiShot.hand === 'left', 'preserves single-hand side');
  assert(hydratedSingle.multiShot.highQualityCount === 0, 'forces highQualityCount to 0 when unreliable');
  const roundTrippedSingle = JSON.parse(formatSpecJson(hydratedSingle, hydratedSingle.multiShot.hand));
  assert(validateSpecForOrdering(roundTrippedSingle).ok, 'hydrated single-hand spec round-trips cleanly');
  assert(roundTrippedSingle.hand === 'left', 'round-tripped single-hand preserves left hand');
  assert(
    hydratedSingle.multiShot.grade === 'poor' && hydratedSingle.multiShot.gradeLabel === 'Retake or Verify',
    'forces grade=poor when unreliable',
  );

  // Bilateral spec with empty qualitySummary uses byHand.*.shotCount and preserves bilateral >=2 shotCount
  const hydratedBilateralEmptyQs = buildCombinedMetricsFromSavedSpec(validSpec, {});
  assert(hydratedBilateralEmptyQs.multiShot.leftCount === 2, 'bilateral empty qs falls back to byHand.left.shotCount');
  assert(
    hydratedBilateralEmptyQs.multiShot.rightCount === 2,
    'bilateral empty qs falls back to byHand.right.shotCount',
  );

  // fetchOrderStatus rejects non-token chars and maps HTTP 401 cleanly instead of leaking raw error codes
  let badOrderTokenErr = null;
  try {
    await fetchOrderStatus({ token: 'bad token with spaces!!', fetchImpl: mockFetch });
  } catch (err) {
    badOrderTokenErr = err.message;
  }
  assert(
    badOrderTokenErr && /invalid order status token/i.test(badOrderTokenErr),
    'fetchOrderStatus rejects bad chars',
  );

  let order401Err = null;
  try {
    await fetchOrderStatus({
      token: 'valid_order_token_123456',
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: 'missing_order_token' }),
      }),
    });
  } catch (err) {
    order401Err = err;
  }
  assert(
    order401Err && order401Err.status === 401 && !order401Err.message.includes('missing_order_token'),
    'fetchOrderStatus formats HTTP 401 into friendly copy without leaking snake_case error code',
  );

  // saveSpecLead rejects consecutive/leading dots in email local part (matching backend Lead.@email_regex)
  let dottedEmailErr = null;
  try {
    await saveSpecLead({
      email: 'bad..email@example.com',
      specPayload: validSpec,
      qualitySummary: { shot_count: 1, high_quality_count: 1, grade: 'good', unreliable: false },
      fetchImpl: mockFetch,
    });
  } catch (err) {
    dottedEmailErr = err.message;
  }
  assert(
    dottedEmailErr && /valid email/i.test(dottedEmailErr),
    'saveSpecLead rejects consecutive dots in email local part',
  );
  assert(hydratedBilateralEmptyQs.multiShot.shotCount === 4, 'bilateral empty qs sums left + right shotCount');

  // Non-finite / inconsistent counts cannot produce NaN or false bilateral hand flags
  const hydratedBadCounts = buildCombinedMetricsFromSavedSpec(singleLeftSpec, {
    shot_count: Number.NaN,
    high_quality_count: Number.NaN,
    left_count: 0,
    right_count: 3,
    combined_error_mm: Number.NaN,
    grade: 'great',
  });
  assert(hydratedBadCounts.multiShot.shotCount === 1, 'guards NaN shot_count to 1');
  assert(
    hydratedBadCounts.multiShot.leftCount === 1 && hydratedBadCounts.multiShot.rightCount === 0,
    'enforces unilateral hand counts',
  );
  assert(hydratedBadCounts.multiShot.highQualityCount === 0, 'guards NaN high_quality_count to 0');
  assert(Number.isFinite(hydratedBadCounts.multiShot.combinedErrorMm), 'guards NaN combined_error_mm');

  // Preserves saved centerSpacingMm, totalSpanMm, and parallaxCalibration when provided
  const specWithSpacing = {
    ...singleLeftSpec,
    centerSpacingMm: { indexToMiddle: 20.5, middleToRing: 19.8, ringToPinky: 18.2 },
    totalSpanMm: 76.4,
    parallaxCalibration: { estimatedCameraHeightMm: 420, fingerHeightMm: 16 },
  };
  const hydratedSpacing = buildCombinedMetricsFromSavedSpec(specWithSpacing, {
    shot_count: 1,
    left_count: 1,
    right_count: 0,
  });
  assert(hydratedSpacing.centerSpacingMm.indexToMiddle === 20.5, 'preserves saved centerSpacingMm');
  assert(hydratedSpacing.totalSpanMm === 76.4, 'preserves saved totalSpanMm');
  assert(
    hydratedSpacing.cameraHeightMm === 420 && hydratedSpacing.fingerHeightMm === 16,
    'preserves parallaxCalibration',
  );

  // saveSpecLead edge cases: blank turnstile omitted, >254 email, comma/NUL email, invalid spec, 403/429/502/missing token
  let capturedLeadBlankTok = null;
  await saveSpecLead({
    email: 'valid@example.com',
    specPayload: validSpec,
    qualitySummary: sampleQuality,
    turnstileToken: '   ',
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      capturedLeadBlankTok = JSON.parse(init.body);
      return { ok: true, status: 201, json: async () => ({ ok: true, spec_token: 'cf_spec_blank_tok_12345678' }) };
    },
  });
  assert(!('turnstile_token' in capturedLeadBlankTok), 'saveSpecLead omits blank turnstile_token');

  for (const [label, args] of [
    ['>254 char email', { email: `${'a'.repeat(250)}@b.co`, specPayload: validSpec, qualitySummary: sampleQuality }],
    ['comma in email', { email: 'a,b@c.com', specPayload: validSpec, qualitySummary: sampleQuality }],
    ['NUL byte in email', { email: 'a\u0000@c.com', specPayload: validSpec, qualitySummary: sampleQuality }],
    [
      'invalid specPayload',
      { email: 'ok@example.com', specPayload: { hand: 'left', units: 'in' }, qualitySummary: sampleQuality },
    ],
  ]) {
    let rejected = false;
    try {
      await saveSpecLead({ ...args, apiBaseUrl: 'https://api.crimpforge.com', fetchImpl: mockFetch });
    } catch {
      rejected = true;
    }
    assert(rejected, `saveSpecLead rejects ${label}`);
  }

  for (const [label, resp, expectedSub] of [
    [
      'non-JSON 502',
      {
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('bad');
        },
      },
      'Could not email',
    ],
    ['201 missing spec_token', { ok: true, status: 201, json: async () => ({ ok: true }) }, 'Could not email'],
    [
      '403 bot check',
      { ok: false, status: 403, json: async () => ({ message: 'Bot check failed' }) },
      'Bot check failed',
    ],
    [
      '429 cooldown',
      { ok: false, status: 429, json: async () => ({ message: 'Please wait a minute' }) },
      'Please wait a minute',
    ],
  ]) {
    let msg = '';
    try {
      await saveSpecLead({
        email: 'ok@example.com',
        specPayload: validSpec,
        qualitySummary: sampleQuality,
        apiBaseUrl: 'https://api.crimpforge.com',
        fetchImpl: async () => resp,
      });
    } catch (err) {
      msg = err.message;
    }
    assert(msg.includes(expectedSub), `saveSpecLead handles ${label}`);
  }

  for (const badTok of ['', 'short', 'cf_spec_bad space 123456']) {
    let rejected = false;
    try {
      await fetchSavedSpec({ token: badTok, apiBaseUrl: 'https://api.crimpforge.com', fetchImpl: mockFetch });
    } catch {
      rejected = true;
    }
    assert(rejected, `fetchSavedSpec rejects invalid token "${badTok}"`);
  }

  // batchCountdown DST transitions + exact Wednesday 9:00:00 AM ET rollover + sub-second before cutoff
  // Spring-forward 2026: Sun Mar 8 2026 02:00 EST -> EDT; Wed Mar 11 2026 09:00 EDT = 13:00Z
  const beforeSpringDst = Date.UTC(2026, 2, 7, 14, 0, 0); // Sat Mar 7 09:00 EST
  assert(
    getNextBatchCutoffMs(beforeSpringDst) === Date.UTC(2026, 2, 11, 13, 0, 0),
    'spring-forward DST crossing targets Wed 09:00 EDT (13:00Z)',
  );
  // Fall-back 2026: Sun Nov 1 2026 02:00 EDT -> EST; Wed Nov 4 2026 09:00 EST = 14:00Z
  const beforeFallDst = Date.UTC(2026, 9, 31, 13, 0, 0); // Sat Oct 31 09:00 EDT
  assert(
    getNextBatchCutoffMs(beforeFallDst) === Date.UTC(2026, 10, 4, 14, 0, 0),
    'fall-back DST crossing targets Wed 09:00 EST (14:00Z)',
  );
  // Exact Wed Dec 2 2026 09:00:00.000 EST (14:00:00Z) rolls over to next Wed Dec 9 2026 14:00:00Z
  assert(
    getNextBatchCutoffMs(Date.UTC(2026, 11, 2, 14, 0, 0)) === Date.UTC(2026, 11, 9, 14, 0, 0),
    'exact Wednesday 9:00:00 AM ET rolls over to next week',
  );
  // 500ms before Wed Dec 2 2026 09:00:00 EST stays on same day & formats as <1m
  const subSecBefore = Date.UTC(2026, 11, 2, 13, 59, 59, 500);
  assert(
    getNextBatchCutoffMs(subSecBefore) === Date.UTC(2026, 11, 2, 14, 0, 0),
    'sub-second before Wednesday 9:00 AM ET targets same day',
  );
  assert(
    formatBatchCountdown(subSecBefore) === 'Next batch ships in 0m 1s',
    'formats sub-second remaining time cleanly as 0m 1s',
  );

  // Order confirmation analytics helpers (privacy + deduplication)
  assert(summarizeConfirmedOrder(null) === null, 'ignores null order data');
  assert(summarizeConfirmedOrder({ status: 'draft', items: [] }) === null, 'ignores draft status');
  assert(summarizeConfirmedOrder({ status: 'shipped', items: [] }) === null, 'ignores shipped status');
  assert(summarizeConfirmedOrder({ status: 'cancelled', items: [] }) === null, 'ignores cancelled status');

  const paidSummary = summarizeConfirmedOrder({
    order_number: 1042,
    status: 'paid',
    tracking_number: '9400111899223',
    items: [
      { sku: 'unlevel_alpha_v1', material: 'petg_cf', color: 'charcoal_black' },
      { sku: 'unlevel_alpha_v1', material: 'petg_cf', color: 'charcoal_black', quantity: 2 },
      { item_kind: 'accessory', sku: 'insert_kit_v1', quantity: 2 },
    ],
  });
  assert(paidSummary && paidSummary.blockQty === 3, 'counts paid block quantity accurately');
  assert(paidSummary && paidSummary.insertKitQty === 2, 'counts paid insert kit quantity accurately');
  assert(
    Object.keys(paidSummary).sort().join(',') === 'blockQty,insertKitQty',
    'order_confirmed payload includes only anonymous counts (no PII or order_number)',
  );

  const memSet = new Set();
  const fakeStoreMap = new Map();
  const fakeStorage = {
    getItem: (k) => (fakeStoreMap.has(k) ? fakeStoreMap.get(k) : null),
    setItem: (k, v) => fakeStoreMap.set(k, String(v)),
  };
  assert(claimOrderConfirmedTracking(1042, memSet, fakeStorage) === true, 'claims new paid order once');
  assert(claimOrderConfirmedTracking(1042, memSet, fakeStorage) === false, 'dedupes same order in memory');
  assert(
    claimOrderConfirmedTracking(1042, new Set(), fakeStorage) === false,
    'dedupes same order across reloads via storage',
  );
  assert(claimOrderConfirmedTracking(1043, memSet, fakeStorage) === true, 'allows distinct order number');

  const throwingStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  const errMem = new Set();
  assert(
    claimOrderConfirmedTracking(1044, errMem, throwingStorage) === true,
    'succeeds gracefully when localStorage throws',
  );
  assert(
    claimOrderConfirmedTracking(1044, errMem, throwingStorage) === false,
    'still dedupes in memory when localStorage throws',
  );

  const noNumMem = new Set();
  assert(claimOrderConfirmedTracking(null, noNumMem, fakeStorage) === true, 'handles missing order_number once');
  assert(claimOrderConfirmedTracking(null, noNumMem, fakeStorage) === false, 'dedupes missing order_number in memory');
  assert(!fakeStoreMap.has('cf_order_confirmed___current__'), 'does not persist missing order_number to localStorage');

  // First-party beacon helpers: UUIDv4, storage healing, device/path/referrer/UTM/props sanitization, batching & sendBeacon
  __resetAnalyticsForTests();
  const u1 = generateUuidV4();
  const u2 = generateUuidV4();
  assert(isValidUuid(u1) && isValidUuid(u2) && u1 !== u2, 'generates distinct RFC 4122 UUIDv4 strings');

  const vidMap = new Map([['cf_vid', 'corrupted-not-a-uuid']]);
  const vidStorage = {
    getItem: (k) => (vidMap.has(k) ? vidMap.get(k) : null),
    setItem: (k, v) => vidMap.set(k, String(v)),
  };
  const healedVid = getVisitorId(vidStorage);
  assert(isValidUuid(healedVid), 'regenerates valid UUID when stored cf_vid is corrupted');
  assert(vidMap.get('cf_vid') === healedVid, 'overwrites corrupted cf_vid in storage');
  assert(getVisitorId(vidStorage) === healedVid, 'reuses persisted valid cf_vid');

  const sidMap = new Map();
  const sidStorage = {
    getItem: (k) => (sidMap.has(k) ? sidMap.get(k) : null),
    setItem: (k, v) => sidMap.set(k, String(v)),
  };
  const sid = getSessionId(sidStorage);
  assert(isValidUuid(sid) && getSessionId(sidStorage) === sid, 'persists per-tab session UUID');

  assert(classifyDeviceType(390) === 'mobile', 'classifies 390px as mobile');
  assert(classifyDeviceType(820) === 'tablet', 'classifies 820px as tablet');
  assert(classifyDeviceType(1440) === 'desktop', 'classifies 1440px as desktop');

  assert(normalizeAnalyticsPath('/') === '/', 'normalizes root path');
  assert(normalizeAnalyticsPath('/index.html') === '/', 'normalizes index.html to /');
  assert(normalizeAnalyticsPath('/scan') === '/scan', 'normalizes /scan');
  assert(normalizeAnalyticsPath('/scan/') === '/scan', 'normalizes /scan/');
  assert(normalizeAnalyticsPath('/scan.html') === '/scan', 'normalizes /scan.html to /scan');
  assert(normalizeAnalyticsPath('/order') === '/order', 'normalizes /order');
  assert(normalizeAnalyticsPath('/order/') === '/order', 'normalizes /order/');
  assert(normalizeAnalyticsPath('/order.html') === '/order', 'normalizes /order.html to /order');

  assert(
    extractExternalReferrerHost('https://www.reddit.com/r/climbharder/comments/abc', 'crimpforge.com') === 'reddit.com',
    'extracts external referrer host without www',
  );
  assert(
    extractExternalReferrerHost('android-app://com.reddit.frontpage/', 'crimpforge.com') === 'com.reddit.frontpage',
    'extracts android-app referrer host',
  );
  assert(
    extractExternalReferrerHost('https://checkout.stripe.com/c/pay/cs_123', 'crimpforge.com') === null,
    'ignores checkout.stripe.com referrer',
  );
  assert(
    extractExternalReferrerHost('https://www.crimpforge.com/', 'crimpforge.com') === null,
    'ignores crimpforge.com self-referrer',
  );
  assert(
    extractExternalReferrerHost('javascript:alert(1)', 'crimpforge.com') === null,
    'rejects non-http/https/android-app referrer protocols',
  );

  const longUtm = 'c'.repeat(90);
  const utms = extractUtmParams(`?utm_source=red%00dit&utm_medium=social&utm_campaign=${longUtm}`, '/');
  assert(utms.utm_source === 'reddit' && utms.utm_medium === 'social', 'extracts UTM params and strips NUL on /');
  assert(utms.utm_campaign.length === 64, 'truncates over-length utm_campaign to 64 chars');
  const scanUtms = extractUtmParams('?utm_source=reddit&utm_medium=qr', '/scan');
  assert(
    scanUtms.utm_source === 'reddit' && scanUtms.utm_medium === 'qr',
    'extracts UTM params on /scan for direct QR and campaign links',
  );
  const orderUtms = extractUtmParams('?utm_source=reddit', '/order');
  assert(orderUtms.utm_source === null, 'omits UTM extraction on /order');

  const cleanProps = sanitizeEventProps({
    shots: 3,
    isBilateral: true,
    note: `hello\u0000${'x'.repeat(80)}`,
    nested: { bad: 1 },
    arr: [1, 2],
    'bad-key!': 'skip',
  });
  assert(cleanProps.shots === 3 && cleanProps.isBilateral === true, 'preserves scalar number and boolean props');
  assert(
    !('nested' in cleanProps) && !('arr' in cleanProps) && !('bad-key!' in cleanProps),
    'drops non-scalar/bad keys',
  );
  assert(!cleanProps.note.includes('\u0000') && cleanProps.note.length === 64, 'strips NUL and truncates prop strings');

  // Beacon batching, immediate sendBeacon on checkout_started, fallback when sendBeacon returns false, & auto-flush at 10
  const beaconCalls = [];
  const fetchCalls = [];
  let beaconReturnValue = true;

  __configureAnalyticsForTests({
    provider: 'beacon',
    apiBaseUrl: 'https://api.crimpforge.com/',
    sendBeaconImpl: (url, body) => {
      beaconCalls.push({ url, body, isString: typeof body === 'string' });
      return beaconReturnValue;
    },
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, init });
      return { ok: true, status: 204 };
    },
  });

  // 1. checkout_started immediately flushes via plain-string sendBeacon (zero preflight)
  trackEvent('section_viewed', { section: 'capture' });
  assert(beaconCalls.length === 0 && fetchCalls.length === 0, 'buffers normal events before debounce/threshold');
  trackEvent('checkout_started', { shots: 3, blockQty: 1, insertKitQty: 1 });
  assert(beaconCalls.length === 1, 'flushes checkout_started immediately via sendBeacon');
  assert(beaconCalls[0].url === 'https://api.crimpforge.com/api/v1/events', 'targets /api/v1/events');
  assert(beaconCalls[0].isString === true, 'passes plain UTF-8 string (never Blob) to sendBeacon');
  const parsedCheckoutBatch = JSON.parse(beaconCalls[0].body);
  assert(isValidUuid(parsedCheckoutBatch.visitor_id) && isValidUuid(parsedCheckoutBatch.session_id), 'includes UUIDs');
  assert(parsedCheckoutBatch.events.length === 2, 'batches buffered section_viewed with checkout_started');
  assert(fetchCalls.length === 0, 'skips fetch fallback when sendBeacon returns true');

  // Atomic drain: calling flush again sends nothing
  flushAnalyticsQueue({ preferBeacon: true });
  assert(beaconCalls.length === 1 && fetchCalls.length === 0, 'atomic drain prevents duplicate flush');

  // 1b. Landing navigation CTA events also flush immediately via sendBeacon before / -> /scan navigation
  trackEvent('hero_cta_clicked');
  assert(beaconCalls.length === 2, 'flushes hero_cta_clicked immediately via sendBeacon');
  assert(
    JSON.parse(beaconCalls[1].body).events[0].event_name === 'hero_cta_clicked',
    'beacon payload carries hero_cta_clicked',
  );

  // 2. When sendBeacon returns false, falls back to fetch(text/plain, keepalive, credentials: omit)
  beaconReturnValue = false;
  trackEvent('checkout_started', { shots: 1, blockQty: 1, insertKitQty: 0 });
  assert(beaconCalls.length === 3, 'attempts sendBeacon first');
  assert(fetchCalls.length === 1, 'falls back to fetch when sendBeacon returns false');
  assert(fetchCalls[0].init.headers['Content-Type'] === 'text/plain;charset=UTF-8', 'uses text/plain Content-Type');
  assert(fetchCalls[0].init.keepalive === true && fetchCalls[0].init.credentials === 'omit', 'uses keepalive + omit');

  // 3. Auto-flush at 10 buffered events via fetch
  for (let i = 0; i < 10; i += 1) {
    trackEvent('section_viewed', { section: `s${i}` });
  }
  assert(fetchCalls.length === 2, 'auto-flushes at 10 buffered events');
  assert(JSON.parse(fetchCalls[1].init.body).events.length === 10, 'sends all 10 buffered events in one batch');

  // 4. Optional attribution params forwarded on checkout & saveSpecLead (omitted when absent)
  let attrCheckoutBody = null;
  await createCustomOrderCheckout({
    specPayload: validSpec,
    analyticsVisitorId: healedVid,
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      attrCheckoutBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({
          checkout_url: 'https://checkout.stripe.com/pay/cs_attr',
          status_token: 'tok_attr_12345678901234',
        }),
      };
    },
  });
  assert(attrCheckoutBody.analytics_visitor_id === healedVid, 'forwards analytics_visitor_id on checkout');

  let attrLeadBody = null;
  await saveSpecLead({
    email: 'attr@example.com',
    specPayload: validSpec,
    qualitySummary: sampleQuality,
    analyticsVisitorId: healedVid,
    holdbackReason: 'checking_price',
    apiBaseUrl: 'https://api.crimpforge.com',
    fetchImpl: async (_url, init) => {
      attrLeadBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({ ok: true, spec_token: 'cf_spec_attr_token_123456' }),
      };
    },
  });
  assert(attrLeadBody.analytics_visitor_id === healedVid, 'forwards analytics_visitor_id on saveSpecLead');
  assert(attrLeadBody.holdback_reason === 'checking_price', 'forwards holdback_reason on saveSpecLead');

  // Verify analytics_visitor_id and holdback_reason are omitted when unset
  assert(!('analytics_visitor_id' in capturedBlankBody), 'omits analytics_visitor_id on checkout when absent');
  assert(!('analytics_visitor_id' in capturedLeadBlankTok), 'omits analytics_visitor_id on saveSpecLead when absent');
  assert(!('holdback_reason' in capturedLeadBlankTok), 'omits holdback_reason on saveSpecLead when absent');

  // 5. SecurityError on window.localStorage / window.sessionStorage getters never crashes init, checkout, or /order
  __resetAnalyticsForTests();
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    const winListeners = new Map();
    const docListeners = new Map();
    const restrictedWindow = {
      innerWidth: 390,
      location: { pathname: '/', hostname: 'crimpforge.com', search: '?utm_source=reddit&utm_campaign=launch' },
      addEventListener: (ev, fn) => winListeners.set(ev, fn),
      removeEventListener: (ev) => winListeners.delete(ev),
    };
    Object.defineProperty(restrictedWindow, 'localStorage', {
      get() {
        throw new Error('SecurityError: localStorage disabled');
      },
    });
    Object.defineProperty(restrictedWindow, 'sessionStorage', {
      get() {
        throw new Error('SecurityError: sessionStorage disabled');
      },
    });
    globalThis.window = restrictedWindow;
    globalThis.document = {
      referrer: 'https://www.reddit.com/r/climbharder/',
      visibilityState: 'hidden',
      addEventListener: (ev, fn) => docListeners.set(ev, fn),
      removeEventListener: (ev) => docListeners.delete(ev),
    };

    const initBeacons = [];
    __configureAnalyticsForTests({
      provider: 'beacon',
      apiBaseUrl: 'https://api.crimpforge.com',
      sendBeaconImpl: (url, body) => {
        initBeacons.push({ url, body });
        return true;
      },
    });

    assert(isValidUuid(getVisitorId()), 'getVisitorId falls back safely when window.localStorage getter throws');
    assert(isValidUuid(getSessionId()), 'getSessionId falls back safely when window.sessionStorage getter throws');
    assert(
      claimOrderConfirmedTracking(1099, new Set()) === true,
      'claimOrderConfirmedTracking falls back safely when window.localStorage getter throws',
    );

    initAnalytics();
    initAnalytics(); // idempotent: should not queue a second page_view
    winListeners.get('pagehide')?.();
    docListeners.get('visibilitychange')?.(); // atomic drain: should not double-send
    assert(initBeacons.length === 1, 'initAnalytics sends exactly one page_view across pagehide + visibilitychange');
    const pvBatch = JSON.parse(initBeacons[0].body);
    assert(pvBatch.events.length === 1 && pvBatch.events[0].event_name === 'page_view', 'queues single page_view');
    assert(pvBatch.events[0].referrer_host === 'reddit.com', 'attaches external referrer_host to page_view');
    assert(pvBatch.events[0].utm_source === 'reddit', 'attaches utm_source to page_view');
  } finally {
    __resetAnalyticsForTests();
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }

  // Sentry DSN validation, environment resolution, PII/photo/token scrubbing, and safe lazy-init tests
  assert(
    isValidSentryDsn('https://abc123def456@o123456.ingest.us.sentry.io/7890123') === true,
    'accepts valid US Sentry Cloud DSN',
  );
  assert(
    isValidSentryDsn('https://abc123@o123456.ingest.de.sentry.io/42') === true,
    'accepts valid EU Sentry Cloud DSN',
  );
  assert(
    isValidSentryDsn('https://abc123@o123456.ingest.sentry.io/42') === true,
    'accepts valid legacy ingest.sentry.io DSN',
  );
  assert(isValidSentryDsn('') === false, 'rejects empty Sentry DSN');
  assert(isValidSentryDsn('http://abc123@o1.ingest.sentry.io/42') === false, 'rejects insecure http Sentry DSN');
  assert(
    isValidSentryDsn('https://abc123:secret@o1.ingest.sentry.io/42') === false,
    'rejects DSN with secret password',
  );
  assert(isValidSentryDsn('https://abc123@o1.ingest.sentry.io:8443/42') === false, 'rejects DSN with custom port');
  assert(isValidSentryDsn('https://abc123@o1.ingest.sentry.io/42?x=1') === false, 'rejects DSN with query string');
  assert(isValidSentryDsn('https://abc123@o1.ingest.sentry.io/42/') === false, 'rejects DSN with trailing slash');
  assert(isValidSentryDsn('https://abc123@evil.sentry.io/42') === false, 'rejects non-ingest sentry.io host');
  assert(isValidSentryDsn('https://abc123@evil.example.com/42') === false, 'rejects non-sentry.io host');
  assert(isValidSentryDsn('https://abc123@o1.ingest.sentry.io/not-a-number') === false, 'rejects non-numeric project');

  assert(resolveSentryEnvironment('', 'localhost') === 'development', 'defaults localhost to development env');
  assert(
    resolveSentryEnvironment('', 'abc123.crimp-forge.pages.dev') === 'preview',
    'defaults pages.dev preview deploy to preview env',
  );
  assert(resolveSentryEnvironment('', 'crimpforge.com') === 'production', 'defaults prod host to production env');
  assert(
    resolveSentryEnvironment('Staging', 'crimpforge.com') === 'staging',
    'respects explicit SENTRY_ENVIRONMENT override',
  );

  assert(
    sanitizeSentryUrl('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD') === '[Filtered DataURL]',
    'sanitizeSentryUrl completely redacts data:image base64 URLs',
  );
  assert(
    sanitizeSentryUrl('data:application/octet-stream;base64,AAAA') === '[Filtered DataURL]',
    'sanitizeSentryUrl completely redacts data:octet-stream URLs',
  );
  assert(
    sanitizeSentryUrl('blob:https://crimpforge.com/550e8400-e29b-41d4-a716-446655440000') === 'blob:[Filtered]',
    'sanitizeSentryUrl redacts blob: URLs cleanly',
  );
  assert(
    sanitizeSentryUrl('mailto:climber@example.com') === '[Filtered Email]',
    'sanitizeSentryUrl redacts mailto: URLs cleanly',
  );
  assert(
    sanitizeSentryUrl('https://crimpforge.com/order#token=abcdefghijklmnopqrstuvwxyz1234567890ABCD123') ===
      'https://crimpforge.com/order',
    'sanitizeSentryUrl strips raw base64 #token= fragment completely',
  );
  assert(
    sanitizeSentryUrl(
      'https://crimpforge.com/?utm_source=reddit&email=climber@example.com&spec=raw_spec_12345#spec=cf_spec_secret12345',
    ) === 'https://crimpforge.com/?utm_source=reddit&email=%5BFiltered%5D&spec=%5BFiltered%5D',
    'sanitizeSentryUrl strips #spec= fragment and redacts email & spec query params while keeping utm_source',
  );
  assert(
    sanitizeSentryUrl('https://crimpforge.com/u/climber@example.com/status') ===
      'https://crimpforge.com/u/[Filtered Email]/status',
    'sanitizeSentryUrl scrubs emails inside URL paths',
  );
  assert(
    sanitizeSentryUrl('/order.html#token=abc12345678901234') === '/order.html',
    'sanitizeSentryUrl strips hash from relative URLs',
  );

  const scrubbedStr = scrubSentryString(
    'Failed for climber@example.com with tok_secret_123456 and cf_spec_abc12345 on /order#token=rawBase64Token999 and ?token=rawQueryToken999 and X-Order-Token: rawHeaderToken999',
  );
  assert(!scrubbedStr.includes('climber@example.com'), 'scrubSentryString redacts email');
  assert(!scrubbedStr.includes('tok_secret_123456'), 'scrubSentryString redacts tok_ secret');
  assert(!scrubbedStr.includes('cf_spec_abc12345'), 'scrubSentryString redacts cf_spec_ secret');
  assert(!scrubbedStr.includes('rawBase64Token999'), 'scrubSentryString redacts raw #token= substring');
  assert(!scrubbedStr.includes('rawQueryToken999'), 'scrubSentryString redacts raw ?token= substring');
  assert(!scrubbedStr.includes('rawHeaderToken999'), 'scrubSentryString redacts X-Order-Token header value');

  const scrubbedImgMsg = scrubSentryString(
    'Failed to decode data:image/png;base64,iVBORw0KGgo= because canvas timed out',
  );
  assert(!scrubbedImgMsg.includes('iVBORw0KGgo='), 'scrubSentryString redacts base64 image payload');
  assert(
    scrubbedImgMsg.endsWith('because canvas timed out'),
    'scrubSentryString preserves trailing error text after data:image URL',
  );
  assert(
    !scrubSentryString('svg data:image/svg+xml;utf8,<svg/> end').includes('<svg/>'),
    'scrubSentryString redacts non-base64 data:image/svg+xml payloads',
  );
  assert(
    scrubSentryString(`data:image/png${';'.repeat(40)}`).startsWith('data:image/png'),
    'scrubSentryString handles repeated semicolons in linear time (no ReDoS)',
  );

  const scrubbedBc = scrubSentryBreadcrumb({
    category: 'navigation',
    message: 'navigated by climber@example.com',
    data: {
      from: 'https://crimpforge.com/#spec=cf_spec_secret999',
      to: 'https://crimpforge.com/order#token=order_secret_999',
      referrer: 'https://crimpforge.com/order#token=ref_secret_999',
      href: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      request_body: '{"email":"climber@example.com"}',
      status_code: 200,
    },
  });
  assert(scrubbedBc.data.from === 'https://crimpforge.com/', 'scrubSentryBreadcrumb strips #spec from navigation from');
  assert(
    scrubbedBc.data.to === 'https://crimpforge.com/order',
    'scrubSentryBreadcrumb strips #token from navigation to',
  );
  assert(
    scrubbedBc.data.referrer === 'https://crimpforge.com/order',
    'scrubSentryBreadcrumb strips #token from referrer URL',
  );
  assert(scrubbedBc.data.href === '[Filtered DataURL]', 'scrubSentryBreadcrumb redacts data:image href');
  assert(!('request_body' in scrubbedBc.data), 'scrubSentryBreadcrumb drops request_body');
  assert(scrubbedBc.data.status_code === 200, 'scrubSentryBreadcrumb keeps non-sensitive fields');
  assert(!scrubbedBc.message.includes('climber@example.com'), 'scrubSentryBreadcrumb scrubs email in message');

  assert(
    scrubSentryEvent({ exception: { values: [{ type: 'Error', value: 'ResizeObserver loop limit exceeded' }] } }) ===
      null,
    'scrubSentryEvent drops noisy ResizeObserver loop error',
  );
  assert(
    scrubSentryEvent({ exception: { values: [{ type: 'AbortError', value: 'The operation was aborted.' }] } }) === null,
    'scrubSentryEvent drops AbortError noise',
  );

  const cyclicExtra = {
    stage: 'checkout',
    rgba: new Uint8ClampedArray([255, 128, 64, 255]),
    ts: new Date('2026-12-03T00:00:00.000Z'),
    badDate: new Date(Number.NaN),
    email: 'climber@example.com',
    photoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    handSpec: { left: 10 },
    aspectRatio: 1.585,
    causeErr: new Error('inner error for bob@example.com'),
  };
  cyclicExtra.self = cyclicExtra;

  const scrubbedEvt = scrubSentryEvent({
    user: { id: 'u1', email: 'climber@example.com', ip_address: '203.0.113.10' },
    message: 'Checkout crashed for climber@example.com',
    transaction: 'https://crimpforge.com/order#token=rawBase64OrderToken123456',
    logentry: {
      message: 'Failed for %s',
      formatted: 'Failed for climber@example.com',
      params: ['climber@example.com'],
    },
    request: {
      url: 'https://crimpforge.com/order#token=rawBase64OrderToken123456',
      query_string: 'token=rawBase64OrderToken123456&utm_source=ig',
      headers: {
        'User-Agent': 'TestBrowser/1.0',
        Cookie: 'session=abc',
        Authorization: 'Bearer secret',
        'X-Order-Token': 'rawBase64OrderToken123456',
        Referer: 'https://crimpforge.com/#spec=cf_spec_secret',
      },
      cookies: 'session=abc',
    },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: 'Cannot read property for user@example.com',
          stacktrace: {
            frames: [
              {
                filename: 'https://crimpforge.com/order#token=rawBase64OrderToken123456',
                abs_path: 'https://crimpforge.com/order#token=rawBase64OrderToken123456',
              },
            ],
          },
        },
      ],
    },
    threads: {
      values: [
        {
          id: 0,
          stacktrace: {
            frames: [{ abs_path: 'https://crimpforge.com/#spec=cf_spec_secret12345' }],
          },
        },
      ],
    },
    extra: cyclicExtra,
    breadcrumbs: {
      values: [
        {
          category: 'fetch',
          data: { url: 'https://api.crimpforge.com/api/v1/orders/status?token=rawBase64Token999' },
        },
      ],
    },
  });
  assert(!('user' in scrubbedEvt), 'scrubSentryEvent removes user object');
  assert(scrubbedEvt.transaction === 'https://crimpforge.com/order', 'scrubSentryEvent strips #token from transaction');
  assert(
    !scrubbedEvt.logentry.formatted.includes('climber@example.com') &&
      !scrubbedEvt.logentry.params[0].includes('climber@example.com'),
    'scrubSentryEvent scrubs logentry formatted and params',
  );
  assert(scrubbedEvt.request.url === 'https://crimpforge.com/order', 'scrubSentryEvent strips #token from request.url');
  assert(
    !scrubbedEvt.request.query_string.includes('rawBase64OrderToken123456') &&
      scrubbedEvt.request.query_string.includes('utm_source=ig'),
    'scrubSentryEvent filters sensitive params in request.query_string while preserving utm_source',
  );
  assert(!('cookies' in scrubbedEvt.request), 'scrubSentryEvent removes request.cookies');
  assert(
    Object.keys(scrubbedEvt.request.headers).length === 1 &&
      scrubbedEvt.request.headers['User-Agent'] === 'TestBrowser/1.0',
    'scrubSentryEvent drops sensitive headers and preserves User-Agent',
  );
  assert(
    !scrubbedEvt.exception.values[0].value.includes('user@example.com'),
    'scrubSentryEvent scrubs exception value',
  );
  assert(
    scrubbedEvt.exception.values[0].stacktrace.frames[0].filename === 'https://crimpforge.com/order' &&
      scrubbedEvt.exception.values[0].stacktrace.frames[0].abs_path === 'https://crimpforge.com/order',
    'scrubSentryEvent sanitizes stacktrace frame filename and abs_path',
  );
  assert(
    scrubbedEvt.threads.values[0].stacktrace.frames[0].abs_path === 'https://crimpforge.com/',
    'scrubSentryEvent sanitizes thread stacktrace abs_path',
  );
  assert(scrubbedEvt.extra.rgba === '[Filtered Binary]', 'scrubSentryEvent short-circuits TypedArray pixel buffers');
  assert(scrubbedEvt.extra.self === '[Circular]', 'scrubSentryEvent handles circular references safely');
  assert(scrubbedEvt.extra.ts === '2026-12-03T00:00:00.000Z', 'scrubSentryEvent preserves Date as ISO string');
  assert(
    scrubbedEvt.extra.badDate === '[Invalid Date]',
    'scrubSentryEvent handles invalid Date without dropping event',
  );
  assert(
    scrubbedEvt.extra.causeErr.name === 'Error' && !scrubbedEvt.extra.causeErr.message.includes('bob@example.com'),
    'scrubSentryEvent preserves scrubbed Error metadata',
  );
  assert(scrubbedEvt.extra.aspectRatio === 1.585, 'scrubSentryEvent does not mangle aspectRatio key');
  assert(scrubbedEvt.extra.email === '[Filtered]', 'scrubSentryEvent redacts extra.email');
  assert(scrubbedEvt.extra.photoDataUrl === '[Filtered]', 'scrubSentryEvent redacts extra.photoDataUrl');
  assert(scrubbedEvt.extra.handSpec === '[Filtered]', 'scrubSentryEvent redacts extra.handSpec');
  assert(scrubbedEvt.extra.stage === 'checkout', 'scrubSentryEvent keeps safe diagnostic extra fields');
  assert(
    scrubbedEvt.breadcrumbs.values[0].data.url ===
      'https://api.crimpforge.com/api/v1/orders/status?token=%5BFiltered%5D',
    'scrubSentryEvent sanitizes breadcrumb.values fetch URLs',
  );

  // Structured object query_string + fail-closed scrubbing on throwing getter
  const objQsEvt = scrubSentryEvent({ request: { query_string: { token: 'rawToken123456', page: '1' } } });
  assert(
    objQsEvt.request.query_string.token === '[Filtered]' && objQsEvt.request.query_string.page === '1',
    'scrubSentryEvent scrubs object-shaped request.query_string',
  );
  const throwingEvent = {};
  Object.defineProperty(throwingEvent, 'message', {
    enumerable: true,
    get() {
      throw new Error('getter boom');
    },
  });
  assert(scrubSentryEvent(throwingEvent) === null, 'scrubSentryEvent fails closed to null if scrubbing throws');

  // Sentry init lifecycle: no-op without DSN, lazy script load + early-error flush, failed-load state
  const prevWinSentry = globalThis.window;
  try {
    __resetSentryForTests();
    let loaderCalled = false;
    __configureSentryForTests({
      dsn: '',
      scriptLoaderImpl: () => {
        loaderCalled = true;
      },
    });
    assert(initSentry() === false && loaderCalled === false, 'initSentry is a no-op when SENTRY_DSN is empty');

    __resetSentryForTests();
    const sentryWinListeners = new Map();
    const capturedExceptions = [];
    const capturedMessages = [];
    let initOptsReceived = null;
    let triggerScriptLoad = null;

    globalThis.window = {
      location: { hostname: 'crimpforge.com' },
      addEventListener: (ev, fn) => sentryWinListeners.set(ev, fn),
      removeEventListener: (ev) => sentryWinListeners.delete(ev),
    };

    __configureSentryForTests({
      dsn: 'https://abc123def@o999.ingest.us.sentry.io/4242',
      environment: 'production',
      scriptLoaderImpl: (onLoad) => {
        triggerScriptLoad = () => {
          globalThis.window.Sentry = {
            init: (opts) => {
              initOptsReceived = opts;
            },
            captureException: (err, opts) => capturedExceptions.push({ err, opts }),
            captureMessage: (msg, opts) => capturedMessages.push({ msg, opts }),
          };
          onLoad();
        };
      },
    });

    assert(initSentry() === true, 'initSentry activates when valid SENTRY_DSN is provided');
    assert(initSentry() === false, 'initSentry is idempotent on repeat calls');

    // Extension errors and cross-origin "Script error." should be dropped by early listener
    sentryWinListeners.get('error')?.({ filename: 'chrome-extension://abc/inject.js', message: 'ext boom' });
    sentryWinListeners.get('error')?.({ message: 'Script error.' });
    // Real early error and manual capture before CDN finishes loading should be queued and flushed on load
    sentryWinListeners.get('error')?.({ error: new Error('early boom') });
    captureMessage('Early alert for climber@example.com', 'warning', { email: 'climber@example.com', step: 2 });
    assert(capturedExceptions.length === 0 && capturedMessages.length === 0, 'buffers captures until SDK loads');

    triggerScriptLoad();
    assert(
      initOptsReceived && initOptsReceived.dsn === 'https://abc123def@o999.ingest.us.sentry.io/4242',
      'passes DSN',
    );
    assert(initOptsReceived.environment === 'production', 'passes resolved Sentry environment');
    assert(initOptsReceived.sendDefaultPii === false, 'disables default PII collection');
    assert(initOptsReceived.tracesSampleRate === 0, 'disables tracing');
    assert(initOptsReceived.replaysSessionSampleRate === 0, 'disables session replay');
    assert(!sentryWinListeners.has('error'), 'detaches early error listener after SDK init');
    assert(
      capturedExceptions.length === 1 && capturedExceptions[0].err.message === 'early boom',
      'flushes real early error while dropping extension/Script error noise',
    );
    assert(
      capturedMessages.length === 1 &&
        !capturedMessages[0].msg.includes('climber@example.com') &&
        capturedMessages[0].opts.extra.email === '[Filtered]' &&
        capturedMessages[0].opts.extra.step === 2,
      'flushes scrubbed early captureMessage',
    );

    captureException(new Error('live err'), { stage: 'scan', token: 'raw_secret_999' });
    assert(
      capturedExceptions.length === 2 &&
        capturedExceptions[1].opts.extra.stage === 'scan' &&
        capturedExceptions[1].opts.extra.token === '[Filtered]',
      'captureException forwards scrubbed extra after SDK init',
    );

    // Throwing extra getter never propagates out of captureException
    const badExtra = {};
    Object.defineProperty(badExtra, 'x', {
      enumerable: true,
      get() {
        throw new Error('extra getter boom');
      },
    });
    let threwOnBadExtra = false;
    try {
      captureException(new Error('safe'), badExtra);
    } catch {
      threwOnBadExtra = true;
    }
    assert(threwOnBadExtra === false, 'captureException swallows throwing extra getters safely');

    // Script load failure (ad-blocker / SRI failure) transitions to failed state and stops queuing
    __resetSentryForTests();
    const failWinListeners = new Map();
    let triggerScriptError = null;
    globalThis.window = {
      location: { hostname: 'crimpforge.com' },
      addEventListener: (ev, fn) => failWinListeners.set(ev, fn),
      removeEventListener: (ev) => failWinListeners.delete(ev),
    };
    __configureSentryForTests({
      dsn: 'https://abc123def@o999.ingest.us.sentry.io/4242',
      scriptLoaderImpl: (_onLoad, onError) => {
        triggerScriptError = onError;
      },
    });
    assert(initSentry() === true, 'starts loading Sentry script');
    triggerScriptError();
    assert(!failWinListeners.has('error'), 'detaches early listeners on script load failure');
    assert(initSentry() === false, 'does not retry loading after script load failure');
    captureException(new Error('post-fail err'));
    assert(true, 'captureException is a safe no-op after script load failure');
  } finally {
    __resetSentryForTests();
    if (prevWinSentry === undefined) delete globalThis.window;
    else globalThis.window = prevWinSentry;
  }

  // Standalone Insert Kit magic-link client & /inserts analytics path tests
  {
    assert(normalizeAnalyticsPath('/inserts') === '/inserts', 'normalizes /inserts analytics path');
    assert(normalizeAnalyticsPath('/inserts/') === '/inserts', 'normalizes /inserts/ analytics path');
    assert(normalizeAnalyticsPath('/inserts.html') === '/inserts', 'normalizes /inserts.html analytics path');

    const validInsertToken = 'cf_ins_AbCdEfGhIjKlMnOpQrStUvWxYz';
    assert(
      extractInsertTokenFromHash(`#token=${validInsertToken}`) === validInsertToken,
      'extracts cf_ins_ token from hash',
    );
    assert(
      extractInsertTokenFromHash('#token=not_an_insert_token_1234567890') === null,
      'rejects non-cf_ins_ token in insert hash extractor',
    );
    assert(extractInsertTokenFromHash('#token=cf_ins_short') === null, 'rejects too-short insert token');

    // requestInsertKitLink validates email & posts payload
    let badEmailThrew = false;
    try {
      await requestInsertKitLink({ email: 'bad-email', fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
    } catch {
      badEmailThrew = true;
    }
    assert(badEmailThrew, 'requestInsertKitLink rejects invalid email before network call');

    let capturedLinkReq = null;
    const linkRes = await requestInsertKitLink({
      email: ' owner@example.com ',
      turnstileToken: 'ts-tok',
      analyticsVisitorId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrl: 'https://api.crimpforge.com/',
      fetchImpl: async (url, init) => {
        capturedLinkReq = { url, init };
        return {
          ok: true,
          status: 202,
          json: async () => ({ status: 'accepted', message: 'Check your inbox.' }),
        };
      },
    });
    assert(capturedLinkReq.url === 'https://api.crimpforge.com/api/v1/insert-kit-links', 'posts to /insert-kit-links');
    assert(JSON.parse(capturedLinkReq.init.body).email === 'owner@example.com', 'trims email on link request');
    assert(JSON.parse(capturedLinkReq.init.body).turnstile_token === 'ts-tok', 'forwards turnstile token');
    assert(linkRes.ok === true && linkRes.message === 'Check your inbox.', 'returns neutral accepted message');

    // fetchInsertKitOffer sends X-Insert-Token header
    let capturedOfferReq = null;
    const offerData = await fetchInsertKitOffer({
      token: validInsertToken,
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async (url, init) => {
        capturedOfferReq = { url, init };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            email_masked: 'o***@example.com',
            unit_price_cents: 2000,
            eligible_blocks: [{ order_item_id: '22222222-2222-4222-8222-222222222222', order_number: 1042 }],
          }),
        };
      },
    });
    assert(capturedOfferReq.url === 'https://api.crimpforge.com/api/v1/insert-kit-offers', 'gets /insert-kit-offers');
    assert(capturedOfferReq.init.headers['X-Insert-Token'] === validInsertToken, 'sends X-Insert-Token header');
    assert(offerData.eligible_blocks.length === 1, 'returns eligible_blocks array');

    // createInsertKitCheckout validates quantity 1..4 and posts with X-Insert-Token + Idempotency-Key
    let badQtyThrew = false;
    try {
      await createInsertKitCheckout({
        token: validInsertToken,
        orderItemId: '22222222-2222-4222-8222-222222222222',
        quantity: 5,
        fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
      });
    } catch {
      badQtyThrew = true;
    }
    assert(badQtyThrew, 'createInsertKitCheckout rejects quantity > 4');

    let capturedCoReq = null;
    const coRes = await createInsertKitCheckout({
      token: validInsertToken,
      orderItemId: '22222222-2222-4222-8222-222222222222',
      quantity: 2,
      apiBaseUrl: 'https://api.crimpforge.com',
      fetchImpl: async (url, init) => {
        capturedCoReq = { url, init };
        return {
          ok: true,
          status: 201,
          json: async () => ({
            checkout_url: 'https://checkout.stripe.com/c/pay/cs_ins_test',
            status_token: 'tok_status_1234567890',
          }),
        };
      },
    });
    assert(
      capturedCoReq.url === 'https://api.crimpforge.com/api/v1/insert-kit-checkout-sessions',
      'posts to /insert-kit-checkout-sessions',
    );
    assert(capturedCoReq.init.headers['X-Insert-Token'] === validInsertToken, 'sends X-Insert-Token on checkout');
    assert(Boolean(capturedCoReq.init.headers['Idempotency-Key']), 'sends Idempotency-Key on checkout');
    assert(JSON.parse(capturedCoReq.init.body).quantity === 2, 'sends selected quantity');
    assert(coRes.checkoutUrl === 'https://checkout.stripe.com/c/pay/cs_ins_test', 'returns Stripe checkoutUrl');

    // Sentry client-side scrubber redacts cf_ins_ tokens and x-insert-token headers
    assert(
      !scrubSentryString(`Header x-insert-token: ${validInsertToken}`).includes('cf_ins_'),
      'scrubs cf_ins_ token and x-insert-token header from Sentry strings',
    );
    const scrubbedInsEvent = scrubSentryEvent({
      request: {
        url: `https://crimpforge.com/inserts#token=${validInsertToken}`,
        headers: { 'X-Insert-Token': validInsertToken },
      },
    });
    assert(
      !JSON.stringify(scrubbedInsEvent).includes(validInsertToken),
      'scrubSentryEvent redacts X-Insert-Token header and #token=cf_ins_ URL',
    );

    // Negative / error-path coverage for insert kit client functions & insertsPage helpers
    assert(formatUsdFromCents(2000) === '$20', 'formats whole-dollar cents cleanly');
    assert(formatUsdFromCents(2050) === '$20.50', 'formats fractional cents accurately');
    assert(
      validateStripeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_123') ===
        'https://checkout.stripe.com/c/pay/cs_123',
      'accepts valid https Stripe checkout URL',
    );
    let badUrlThrew = false;
    try {
      validateStripeCheckoutUrl('https://evil.example.com/pay');
    } catch {
      badUrlThrew = true;
    }
    assert(badUrlThrew, 'rejects non-Stripe redirect domain');
    assert(hasHashTokenFragment('#token=short') === true, 'detects malformed #token= fragment for stripping');

    // requestInsertKitLink surfaces HTTP status (403, 429)
    let linkErrStatus = null;
    try {
      await requestInsertKitLink({
        email: 'owner@example.com',
        fetchImpl: async () => ({
          ok: false,
          status: 403,
          json: async () => ({ error: 'bot_verification_failed', message: 'Bot check failed.' }),
        }),
      });
    } catch (e) {
      linkErrStatus = e.status;
    }
    assert(linkErrStatus === 403, 'requestInsertKitLink propagates HTTP 403 status');

    // fetchInsertKitOffer rejects short/malformed tokens and empty eligible_blocks
    let badTokStatus = null;
    try {
      await fetchInsertKitOffer({ token: 'cf_ins_too_short', fetchImpl: async () => ({ ok: true }) });
    } catch (e) {
      badTokStatus = e.status;
    }
    assert(badTokStatus === 401, 'fetchInsertKitOffer rejects <16-char suffix token with 401');

    let emptyBlocksStatus = null;
    try {
      await fetchInsertKitOffer({
        token: validInsertToken,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => ({ email_masked: 'o***@example.com', eligible_blocks: [] }),
        }),
      });
    } catch (e) {
      emptyBlocksStatus = e.status;
    }
    assert(emptyBlocksStatus === 404, 'fetchInsertKitOffer rejects empty eligible_blocks with 404');

    // createInsertKitCheckout rejects quantity 0, missing orderItemId, and 401 expiry
    let qtyZeroThrew = false;
    try {
      await createInsertKitCheckout({
        token: validInsertToken,
        orderItemId: '22222222-2222-4222-8222-222222222222',
        quantity: 0,
        fetchImpl: async () => ({ ok: true }),
      });
    } catch {
      qtyZeroThrew = true;
    }
    assert(qtyZeroThrew, 'createInsertKitCheckout rejects quantity 0');

    let co401Status = null;
    try {
      await createInsertKitCheckout({
        token: validInsertToken,
        orderItemId: '22222222-2222-4222-8222-222222222222',
        quantity: 1,
        analyticsVisitorId: '11111111-1111-4111-8111-111111111111',
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          json: async () => ({ error: 'invalid_or_expired_token', message: 'Expired' }),
        }),
      });
    } catch (e) {
      co401Status = e.status;
    }
    assert(co401Status === 401, 'createInsertKitCheckout propagates HTTP 401 status');
  }

  log(`Order client tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    if (typeof process !== 'undefined') process.exitCode = 1;
    throw new Error('Order client tests failed');
  }
})();
