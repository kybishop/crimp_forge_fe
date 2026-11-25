import { resolveApiBaseUrl } from '../src/config.js';
import {
  createCustomOrderCheckout,
  extractOrderTokenFromHash,
  fetchOrderStatus,
  generateIdempotencyKey,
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

const k1 = generateIdempotencyKey();
const k2 = generateIdempotencyKey();
assert(k1.length >= 16 && k1 !== k2, 'idempotency keys are unique and >= 16 chars');

assert(
  extractOrderTokenFromHash('#token=abcdefghijklmnopqrstuvwxyz123456') === 'abcdefghijklmnopqrstuvwxyz123456',
  'extracts #token from URL fragment',
);
assert(extractOrderTokenFromHash('#token=short') === null, 'rejects short order tokens');
assert(extractOrderTokenFromHash('#token=%E0%A4%A') === null, 'returns null on malformed percent-encoding');
assert(extractOrderTokenFromHash('') === null, 'handles empty hash');

assert(resolveApiBaseUrl(null, 'localhost') === 'http://localhost:4000', 'defaults to localhost:4000 on localhost');
assert(resolveApiBaseUrl(null, '127.0.0.1') === 'http://localhost:4000', 'defaults to localhost:4000 on 127.0.0.1');
assert(resolveApiBaseUrl(null, 'crimpforge.com') === 'https://api.crimpforge.com', 'defaults to prod API on crimpforge.com');
assert(
  resolveApiBaseUrl('https://staging.crimpforge.com/', 'localhost') === 'https://staging.crimpforge.com',
  'respects explicit ENV.API_BASE_URL override',
);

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
        items: [{ sku: 'unlevel_alpha_v1', material: 'matte_asa', color: 'charcoal_black', mfg_status: 'printing' }],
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
  assert(sentBody.items[0].material === 'matte_asa', 'defaults material to matte_asa');
  assert(sentBody.items[0].color === 'charcoal_black', 'defaults color to charcoal_black');
  assert(sentBody.items[0].edge_depth_mm === 30, 'defaults edge_depth_mm to 30mm');
  assert(
    typeof calls[0].init.headers['Idempotency-Key'] === 'string' &&
      calls[0].init.headers['Idempotency-Key'].length >= 16,
    'sent Idempotency-Key header on checkout',
  );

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

  log(`Order client tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    if (typeof process !== 'undefined') process.exitCode = 1;
    throw new Error('Order client tests failed');
  }
})();
