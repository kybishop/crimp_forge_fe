import { getVisitorId, initAnalytics, trackEvent } from './analytics.js';
import { SITE_CONFIG } from './config.js';
import { initSentry } from './sentry.js';
import { formatBlockSummary } from './ui/blockConfig.js';
import {
  createInsertKitCheckout,
  extractInsertTokenFromHash,
  fetchInsertKitOffer,
  isValidEmail,
  requestInsertKitLink,
} from './ui/orderClient.js';

export function formatUsdFromCents(cents) {
  const numeric = Number(cents || 0);
  if (!Number.isFinite(numeric)) return '$0';
  if (numeric % 100 === 0) return `$${numeric / 100}`;
  return `$${(numeric / 100).toFixed(2)}`;
}

export function validateStripeCheckoutUrl(checkoutUrl) {
  if (typeof checkoutUrl !== 'string' || !checkoutUrl.trim()) {
    throw new Error('Invalid Stripe checkout redirect URL.');
  }
  let parsed;
  try {
    parsed = new URL(checkoutUrl);
  } catch {
    throw new Error('Invalid Stripe checkout redirect URL.');
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || (host !== 'checkout.stripe.com' && !host.endsWith('.stripe.com'))) {
    throw new Error('Unexpected checkout redirect domain.');
  }
  return parsed.toString();
}

export function hasHashTokenFragment(hashString) {
  return typeof hashString === 'string' && /(?:^#|&)token=/.test(hashString);
}

function initInsertsPage() {
  const pausedPanelEl = document.getElementById('inserts-paused-panel');
  const requestPanelEl = document.getElementById('inserts-request-panel');
  const loadingPanelEl = document.getElementById('inserts-loading-panel');
  const tokenErrorPanelEl = document.getElementById('inserts-token-error-panel');
  const tokenErrorTextEl = document.getElementById('inserts-token-error-text');
  const requestNewBtnEl = document.getElementById('inserts-request-new-btn');
  const offerPanelEl = document.getElementById('inserts-offer-panel');

  const requestFormEl = document.getElementById('inserts-request-form');
  const emailInputEl = document.getElementById('inserts-email-input');
  const turnstileSlotEl = document.getElementById('inserts-turnstile-slot');
  const requestErrorEl = document.getElementById('inserts-request-error');
  const requestSuccessEl = document.getElementById('inserts-request-success');
  const requestBtnEl = document.getElementById('inserts-request-btn');

  const verifiedEmailEl = document.getElementById('inserts-verified-email');
  const blocksListEl = document.getElementById('inserts-blocks-list');
  const qtySelectEl = document.getElementById('inserts-qty-select');
  const checkoutErrorEl = document.getElementById('inserts-checkout-error');
  const checkoutBtnEl = document.getElementById('inserts-checkout-btn');

  let activeToken = null;
  let activeOffer = null;
  let selectedOrderItemId = null;
  let offerLoadSeq = 0;
  let checkoutSeq = 0;
  let checkoutInFlight = false;
  let requestInFlight = false;

  let turnstileToken = null;
  let turnstileWidgetId = null;
  let turnstileErrored = false;
  let turnstileScriptLoading = false;

  const panels = {
    paused: pausedPanelEl,
    request: requestPanelEl,
    loading: loadingPanelEl,
    'token-error': tokenErrorPanelEl,
    offer: offerPanelEl,
  };

  function showPanel(panel, { focusHeading = false } = {}) {
    for (const [key, el] of Object.entries(panels)) {
      if (el) el.hidden = key !== panel;
    }
    if (focusHeading) {
      const heading = panels[panel]?.querySelector('h2[tabindex="-1"]');
      heading?.focus();
    }
  }

  function setEmailInvalidState(isInvalid) {
    if (!emailInputEl) return;
    if (isInvalid) {
      emailInputEl.setAttribute('aria-invalid', 'true');
      emailInputEl.setAttribute('aria-describedby', 'inserts-request-error');
    } else {
      emailInputEl.removeAttribute('aria-invalid');
      emailInputEl.removeAttribute('aria-describedby');
    }
  }

  function setRequestFeedback({ error = '', success = '' }) {
    requestErrorEl.textContent = error;
    requestErrorEl.hidden = !error;
    requestSuccessEl.textContent = success;
    requestSuccessEl.hidden = !success;
    setEmailInvalidState(Boolean(error));
  }

  function setCheckoutError(msg) {
    checkoutErrorEl.textContent = msg || '';
    checkoutErrorEl.hidden = !msg;
  }

  function populateQuantityOptions(offer) {
    if (!qtySelectEl) return;
    const minQty = Number.isInteger(offer?.min_quantity) && offer.min_quantity >= 1 ? offer.min_quantity : 1;
    const maxQty = Number.isInteger(offer?.max_quantity) && offer.max_quantity >= minQty ? offer.max_quantity : 4;
    const unitCents =
      Number.isInteger(offer?.unit_price_cents) && offer.unit_price_cents > 0 ? offer.unit_price_cents : 2000;

    qtySelectEl.innerHTML = '';
    for (let qty = minQty; qty <= maxQty; qty += 1) {
      const opt = document.createElement('option');
      opt.value = String(qty);
      const label = qty === 1 ? '1 Kit' : `${qty} Kits`;
      opt.textContent = `${label} (${formatUsdFromCents(unitCents * qty)})`;
      qtySelectEl.appendChild(opt);
    }
    qtySelectEl.value = String(minQty);
  }

  function updateCheckoutButtonLabel() {
    if (!checkoutBtnEl) return;
    const unitCents = activeOffer?.unit_price_cents || 2000;
    const qty = Number(qtySelectEl?.value || 1);
    const total = formatUsdFromCents(unitCents * qty);
    checkoutBtnEl.disabled = checkoutInFlight || !selectedOrderItemId;
    checkoutBtnEl.textContent = checkoutInFlight ? 'Opening Stripe Checkout...' : `Continue to Checkout (${total})`;
  }

  function ensureTurnstileWidget() {
    const siteKey = SITE_CONFIG.TURNSTILE_SITE_KEY;
    if (!siteKey || !turnstileSlotEl) return;
    turnstileSlotEl.hidden = false;

    const renderWidget = () => {
      if (!window.turnstile || turnstileWidgetId !== null) return;
      turnstileErrored = false;
      turnstileWidgetId = window.turnstile.render(turnstileSlotEl, {
        sitekey: siteKey,
        theme: 'light',
        callback: (token) => {
          turnstileToken = token;
          turnstileErrored = false;
        },
        'expired-callback': () => {
          turnstileToken = null;
        },
        'error-callback': () => {
          turnstileToken = null;
          turnstileErrored = true;
        },
      });
    };

    if (window.turnstile) {
      renderWidget();
      return;
    }
    if (turnstileScriptLoading) return;
    turnstileScriptLoading = true;

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      turnstileScriptLoading = false;
      renderWidget();
    };
    script.onerror = () => {
      turnstileScriptLoading = false;
      turnstileErrored = true;
      setRequestFeedback({
        error: 'Bot verification failed to load. Disable content blockers or reload the page and try again.',
      });
    };
    document.head.appendChild(script);
  }

  function resetTurnstile() {
    turnstileToken = null;
    turnstileErrored = false;
    if (window.turnstile && turnstileWidgetId !== null) {
      try {
        window.turnstile.reset(turnstileWidgetId);
      } catch {
        // Ignore widget reset errors.
      }
    }
  }

  function renderEligibleBlocks(offer) {
    blocksListEl.innerHTML = '';
    const blocks = Array.isArray(offer.eligible_blocks) ? offer.eligible_blocks : [];
    selectedOrderItemId = blocks[0]?.order_item_id || null;

    blocks.forEach((block, idx) => {
      const label = document.createElement('label');
      label.className = 'inserts-block-option';
      if (idx === 0) label.classList.add('inserts-block-option--selected');

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'eligible_block';
      radio.value = block.order_item_id;
      radio.checked = idx === 0;
      radio.className = 'inserts-block-option__radio';

      radio.addEventListener('change', () => {
        selectedOrderItemId = block.order_item_id;
        for (const el of blocksListEl.querySelectorAll('.inserts-block-option')) {
          el.classList.remove('inserts-block-option--selected');
        }
        label.classList.add('inserts-block-option--selected');
        updateCheckoutButtonLabel();
      });

      const body = document.createElement('div');
      body.className = 'inserts-block-option__body';

      const top = document.createElement('div');
      top.className = 'inserts-block-option__top';

      const orderTitle = document.createElement('strong');
      orderTitle.textContent = block.order_number ? `Order #${block.order_number}` : 'Unlevel Alpha Block';

      const dateSpan = document.createElement('span');
      dateSpan.className = 'inserts-block-option__date';
      dateSpan.textContent = block.ordered_at || '';

      top.append(orderTitle, dateSpan);

      const meta = document.createElement('div');
      meta.className = 'inserts-block-option__meta';
      const specParts = [formatBlockSummary({ shape: block.shape }), block.hand_label, block.material_label].filter(
        Boolean,
      );
      if (block.block_count > 1) specParts.push(`${block.block_count} blocks`);
      meta.textContent = specParts.join(' · ');

      const offsets = document.createElement('div');
      offsets.className = 'inserts-block-option__offsets';
      offsets.textContent = block.offsets_summary || '';

      body.append(top, meta, offsets);
      label.append(radio, body);
      blocksListEl.appendChild(label);
    });
  }

  async function loadOfferForToken(token, { focusHeading = false } = {}) {
    const seq = ++offerLoadSeq;
    activeToken = token;
    activeOffer = null;
    selectedOrderItemId = null;
    checkoutSeq += 1;
    checkoutInFlight = false;
    setCheckoutError('');
    showPanel('loading');

    try {
      const offer = await fetchInsertKitOffer({ token });
      if (seq !== offerLoadSeq) return;
      activeOffer = offer;
      verifiedEmailEl.textContent = offer.email_masked || '';
      populateQuantityOptions(offer);
      renderEligibleBlocks(offer);
      updateCheckoutButtonLabel();
      showPanel('offer', { focusHeading });
    } catch (err) {
      if (seq !== offerLoadSeq) return;
      activeToken = null;
      tokenErrorTextEl.textContent =
        err.message || 'This checkout link is invalid or has expired. Request a fresh link with your order email.';
      showPanel('token-error', { focusHeading: true });
    }
  }

  async function handleRequestSubmit(event) {
    event.preventDefault();
    if (requestInFlight || !SITE_CONFIG.ORDERING_ENABLED) return;
    setRequestFeedback({});

    const email = emailInputEl.value.trim();
    if (!isValidEmail(email)) {
      setRequestFeedback({ error: 'Please enter a valid email address.' });
      emailInputEl.focus();
      return;
    }

    if (SITE_CONFIG.TURNSTILE_SITE_KEY) {
      if (turnstileErrored) {
        resetTurnstile();
        ensureTurnstileWidget();
        setRequestFeedback({ error: 'Bot verification reset. Please complete the check and try again.' });
        return;
      }
      if (!turnstileToken) {
        setRequestFeedback({ error: 'Please complete the bot verification check first.' });
        return;
      }
    }

    const tokenToSend = turnstileToken;
    turnstileToken = null;
    requestInFlight = true;
    requestBtnEl.disabled = true;
    requestBtnEl.textContent = 'Sending Link...';

    try {
      const result = await requestInsertKitLink({
        email,
        turnstileToken: tokenToSend,
        analyticsVisitorId: getVisitorId(),
      });
      setRequestFeedback({ success: result.message });
      emailInputEl.value = '';
      resetTurnstile();
    } catch (err) {
      setRequestFeedback({ error: err.message || 'Could not send your insert kit link. Please try again.' });
      resetTurnstile();
    } finally {
      requestInFlight = false;
      requestBtnEl.disabled = false;
      requestBtnEl.textContent = 'Email My Checkout Link';
    }
  }

  async function handleCheckoutClick() {
    if (checkoutInFlight || !SITE_CONFIG.ORDERING_ENABLED || !activeToken || !selectedOrderItemId) return;
    const myCheckoutSeq = ++checkoutSeq;
    checkoutInFlight = true;
    setCheckoutError('');
    updateCheckoutButtonLabel();

    try {
      const quantity = Number(qtySelectEl?.value || 1);
      const { checkoutUrl } = await createInsertKitCheckout({
        token: activeToken,
        orderItemId: selectedOrderItemId,
        quantity,
        analyticsVisitorId: getVisitorId(),
      });
      if (myCheckoutSeq !== checkoutSeq) return;

      const safeUrl = validateStripeCheckoutUrl(checkoutUrl);
      trackEvent('checkout_started', {
        sku: 'insert_kit_v1',
        quantity,
        standalone_insert_kit: true,
      });

      window.location.assign(safeUrl);
    } catch (err) {
      if (myCheckoutSeq !== checkoutSeq) return;
      checkoutInFlight = false;
      updateCheckoutButtonLabel();
      if (err.status === 401) {
        activeToken = null;
        tokenErrorTextEl.textContent =
          err.message || 'This checkout link has expired. Request a fresh link with your order email.';
        showPanel('token-error', { focusHeading: true });
        return;
      }
      setCheckoutError(err.message || 'Could not start Stripe Checkout. Please try again.');
    }
  }

  function bindOriginTooltip() {
    const originEl = document.querySelector('.header-origin');
    const flagBtn = originEl?.querySelector('.header-origin__flag-btn');
    if (!originEl || !flagBtn) return;
    flagBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = originEl.classList.toggle('header-origin--open');
      if (!isOpen) flagBtn.blur();
    });
    document.addEventListener('click', (e) => {
      if (!originEl.contains(e.target)) originEl.classList.remove('header-origin--open');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        originEl.classList.remove('header-origin--open');
        if (document.activeElement === flagBtn) flagBtn.blur();
      }
    });
  }

  function extractAndStripHashToken() {
    const rawHash = window.location.hash;
    const token = extractInsertTokenFromHash(rawHash);
    if (token || hasHashTokenFragment(rawHash)) {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        // Ignore history errors in restricted environments.
      }
    }
    return { token, hadRawToken: hasHashTokenFragment(rawHash) };
  }

  function handleRouteState(extracted, { isInitial = false } = {}) {
    offerLoadSeq += 1;
    checkoutSeq += 1;
    checkoutInFlight = false;

    if (!SITE_CONFIG.ORDERING_ENABLED) {
      activeToken = null;
      showPanel('paused', { focusHeading: !isInitial });
      return;
    }

    if (extracted.token) {
      loadOfferForToken(extracted.token, { focusHeading: !isInitial });
    } else if (extracted.hadRawToken) {
      activeToken = null;
      tokenErrorTextEl.textContent =
        'This checkout link is invalid or has expired. Request a fresh link with your order email.';
      showPanel('token-error', { focusHeading: true });
    } else {
      activeToken = null;
      showPanel('request', { focusHeading: !isInitial });
      ensureTurnstileWidget();
    }
  }

  // Strip any #token=... fragment from the URL before loading Sentry, analytics, or Turnstile.
  const initialExtracted = extractAndStripHashToken();

  requestFormEl?.addEventListener('submit', handleRequestSubmit);
  qtySelectEl?.addEventListener('change', updateCheckoutButtonLabel);
  checkoutBtnEl?.addEventListener('click', handleCheckoutClick);
  requestNewBtnEl?.addEventListener('click', () => {
    offerLoadSeq += 1;
    checkoutSeq += 1;
    checkoutInFlight = false;
    activeToken = null;
    setRequestFeedback({});
    showPanel('request', { focusHeading: true });
    ensureTurnstileWidget();
    emailInputEl?.focus();
  });
  window.addEventListener('hashchange', () => {
    handleRouteState(extractAndStripHashToken(), { isInitial: false });
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && checkoutInFlight) {
      checkoutInFlight = false;
      updateCheckoutButtonLabel();
    }
  });

  initSentry();
  initAnalytics();
  bindOriginTooltip();
  handleRouteState(initialExtracted, { isInitial: true });
}

if (typeof document !== 'undefined') {
  initInsertsPage();
}
