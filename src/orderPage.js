import { claimOrderConfirmedTracking, initAnalytics, summarizeConfirmedOrder, trackEvent } from './analytics.js';
import { SITE_CONFIG } from './config.js';
import { initSentry } from './sentry.js';
import { formatBlockSummary } from './ui/alphaCustomizer.js';
import { extractOrderTokenFromHash, fetchOrderStatus } from './ui/orderClient.js';

const STATUS_LABELS = {
  draft: 'Confirming Payment',
  paid: 'Queued for Custom Design',
  in_production: 'In Production',
  ready_to_ship: 'Ready to Ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const MFG_LABELS = {
  awaiting_payment: 'Awaiting payment confirmation',
  pending_cad: 'Building your custom block design',
  cad_ready: 'Custom design ready for production',
  cad_failed: 'Under workshop review',
  batched: 'Scheduled in production batch',
  printing: 'Molding your custom block',
  qc_passed: 'Passed quality check',
  ready_to_pack: 'Queued for custom packing',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

const MATERIAL_LABELS = {
  petg_cf: 'Carbon-Reinforced',
  pet_cf: 'Carbon-Reinforced',
  matte_asa: 'Matte ASA',
  sls_pa12: 'SLS PA12',
};

const ACCESSORY_SKU_LABELS = {
  insert_kit_v1: 'Insert Kit (Extra 10mm + 5mm)',
  base_insert_v1: '10 mm Depth Insert (Included)',
};

function formatSlug(slug) {
  const key = String(slug || '').toLowerCase();
  if (MATERIAL_LABELS[key]) return MATERIAL_LABELS[key];
  return String(slug || '')
    .split('_')
    .filter(Boolean)
    .map((part) =>
      part.toLowerCase() === 'asa' ||
      part.toLowerCase() === 'sls' ||
      part.toLowerCase() === 'pa12' ||
      part.toLowerCase() === 'petg' ||
      part.toLowerCase() === 'cf'
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(' ');
}

const headingEl = document.getElementById('order-heading');
const subtitleEl = document.getElementById('order-subtitle');
const pillEl = document.getElementById('order-state-pill');
const errorEl = document.getElementById('order-error');
const errorTextEl = document.getElementById('order-error-text');
const itemsListEl = document.getElementById('order-items-list');
const refreshWrapEl = document.getElementById('order-refresh-wrap');
const refreshBtnEl = document.getElementById('order-refresh-btn');
const trackingEl = document.getElementById('order-tracking');
const trackingTextEl = document.getElementById('order-tracking-text');
const insertsUpsellEl = document.getElementById('order-inserts-upsell');

let pollTimer = null;
let activeToken = null;
let activeSeq = 0;
const trackedConfirmedOrders = new Set();

function clearOrderDetails() {
  itemsListEl.innerHTML = '';
  trackingEl.hidden = true;
  if (insertsUpsellEl) insertsUpsellEl.hidden = true;
  pillEl.classList.remove('shot-tray__pill--done');
}

function setRefreshing(busy) {
  if (refreshBtnEl) refreshBtnEl.disabled = busy;
}

async function loadStatus(token, attempt = 0) {
  clearTimeout(pollTimer);
  const seq = ++activeSeq;
  errorEl.hidden = true;
  if (attempt === 0) {
    pillEl.textContent = 'Loading';
    pillEl.classList.remove('shot-tray__pill--done');
  }
  if (refreshWrapEl) refreshWrapEl.hidden = true;
  setRefreshing(true);

  try {
    const data = await fetchOrderStatus({ token });
    if (seq !== activeSeq) return;
    setRefreshing(false);
    renderOrder(data);

    const confirmedSummary = summarizeConfirmedOrder(data);
    if (confirmedSummary && claimOrderConfirmedTracking(data.order_number, trackedConfirmedOrders)) {
      trackEvent('order_confirmed', confirmedSummary);
    }

    if (data.status === 'draft') {
      if (attempt < 10) {
        pollTimer = setTimeout(() => loadStatus(token, attempt + 1), 2500);
      } else {
        subtitleEl.textContent =
          'Payment confirmation is taking longer than expected. Click Refresh Status to check again.';
        if (refreshWrapEl) refreshWrapEl.hidden = false;
      }
    }
  } catch (err) {
    if (seq !== activeSeq) return;
    setRefreshing(false);
    clearOrderDetails();

    // Under zero-DB-before-payment, the order row is created when Stripe's webhook completes
    // (typically < 1-2s after redirect), so retry 404 briefly before showing an error.
    if (err.status === 404 && attempt < 10) {
      errorEl.hidden = true;
      headingEl.textContent = 'Confirming Your Order';
      pillEl.textContent = STATUS_LABELS.draft;
      subtitleEl.textContent = 'Waiting a moment for Stripe payment confirmation...';
      pollTimer = setTimeout(() => loadStatus(token, attempt + 1), 2500);
      return;
    }

    const isTokenIssue = err.status === 401 || err.status === 404;
    showError(
      err.status === 404
        ? 'Your order is still confirming or the status link is invalid. Click Refresh Status to check again.'
        : err.status === 401
          ? 'This order status link is invalid. Open the private status link from your checkout confirmation or receipt email.'
          : err.message || 'Could not load order status.',
      isTokenIssue
        ? 'A valid private status link is required to view order progress.'
        : 'Temporary error checking order status. Click Refresh Status to try again.',
    );
    if (refreshWrapEl) refreshWrapEl.hidden = err.status === 401;
  }
}

function isAccessoryItem(item) {
  return item?.item_kind === 'accessory' || item?.sku === 'insert_kit_v1';
}

function formatAccessoryLabel(sku) {
  return ACCESSORY_SKU_LABELS[sku] || formatSlug(sku) || 'Accessory';
}

function renderOrder(data) {
  errorEl.hidden = true;
  headingEl.textContent = data.order_number ? `Order #${data.order_number}` : 'Confirming Your Order';
  const label = STATUS_LABELS[data.status] || formatSlug(data.status);
  pillEl.textContent = label;
  pillEl.classList.toggle('shot-tray__pill--done', data.status === 'shipped' || data.status === 'delivered');

  const items = Array.isArray(data.items) ? data.items : [];
  const hasBlocks = items.some((item) => !isAccessoryItem(item));
  // The included 10 mm base insert ships with every block, so it doesn't make an order an accessory order
  const hasAccessories = items.some((item) => isAccessoryItem(item) && item.sku !== 'base_insert_v1');

  subtitleEl.textContent =
    data.status === 'draft'
      ? 'Waiting a moment for Stripe payment confirmation...'
      : hasBlocks && !hasAccessories
        ? 'Live custom manufacturing status for your CrimpForge block.'
        : 'Live fulfillment status for your CrimpForge order.';

  itemsListEl.innerHTML = '';
  let blockIdx = 0;
  const groupedAccessories = new Map();

  for (const item of items) {
    if (isAccessoryItem(item)) {
      const qty = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1;
      const key = `${item.sku || 'accessory'}::${item.mfg_status || ''}`;
      const existing = groupedAccessories.get(key);
      if (existing) {
        existing.count += qty;
      } else {
        groupedAccessories.set(key, { sku: item.sku, mfg_status: item.mfg_status, count: qty });
      }
      continue;
    }

    blockIdx += 1;
    const row = document.createElement('div');
    row.className = 'order-item-row';
    const title = document.createElement('strong');
    const material = formatSlug(item.material);
    const color = formatSlug(item.color);
    const matLabel = material || 'Custom Block';
    title.textContent = color ? `Block ${blockIdx}: ${matLabel} (${color})` : `Block ${blockIdx}: ${matLabel}`;
    const shape = formatBlockSummary({ shape: item.shape, labelText: item.label_text ?? '' });
    if (shape) title.textContent += ` · ${shape}`;
    const state = document.createElement('span');
    state.textContent = MFG_LABELS[item.mfg_status] || formatSlug(item.mfg_status);
    row.append(title, state);
    itemsListEl.appendChild(row);
  }

  for (const acc of groupedAccessories.values()) {
    const row = document.createElement('div');
    row.className = 'order-item-row';
    const title = document.createElement('strong');
    const name = formatAccessoryLabel(acc.sku);
    title.textContent = acc.count > 1 ? `${acc.count}× ${name}` : name;
    const state = document.createElement('span');
    state.textContent = MFG_LABELS[acc.mfg_status] || formatSlug(acc.mfg_status);
    row.append(title, state);
    itemsListEl.appendChild(row);
  }

  if (data.tracking_number) {
    trackingEl.hidden = false;
    const carrier = (data.tracking_carrier || 'USPS').toUpperCase();
    trackingTextEl.textContent = `${carrier}: ${data.tracking_number}`;
  } else {
    trackingEl.hidden = true;
  }

  if (insertsUpsellEl) {
    insertsUpsellEl.hidden = !(
      SITE_CONFIG.ORDERING_ENABLED &&
      hasBlocks &&
      data.status !== 'draft' &&
      data.status !== 'cancelled'
    );
  }
}

function showError(msg, subtitle = 'A valid private status link is required to view order progress.') {
  clearOrderDetails();
  headingEl.textContent = 'Order Status';
  errorEl.hidden = false;
  errorTextEl.textContent = msg;
  pillEl.textContent = 'Unavailable';
  subtitleEl.textContent = subtitle;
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

function initFromHash() {
  clearTimeout(pollTimer);
  activeSeq += 1;
  setRefreshing(false);
  clearOrderDetails();
  activeToken = extractOrderTokenFromHash(window.location.hash);
  if (!activeToken) {
    if (refreshWrapEl) refreshWrapEl.hidden = true;
    showError('Open the private status link from your CrimpForge checkout confirmation or receipt email.');
  } else {
    headingEl.textContent = 'Order Status';
    pillEl.textContent = 'Loading';
    subtitleEl.textContent = 'Checking your CrimpForge order status...';
    loadStatus(activeToken, 0);
  }
}

refreshBtnEl?.addEventListener('click', () => {
  if (activeToken) loadStatus(activeToken, 0);
});
window.addEventListener('hashchange', initFromHash);

initSentry();
initAnalytics();
bindOriginTooltip();
initFromHash();
