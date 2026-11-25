import { extractOrderTokenFromHash, fetchOrderStatus } from './ui/orderClient.js';

const STATUS_LABELS = {
  draft: 'Confirming Payment',
  paid: 'Queued for Custom CAD',
  in_production: 'In Production',
  ready_to_ship: 'Passed QC, Ready to Ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const MFG_LABELS = {
  awaiting_payment: 'Awaiting payment confirmation',
  pending_cad: 'Generating custom 3D model',
  cad_ready: '3D model ready for print batch',
  cad_failed: 'Under engineer review',
  batched: 'Scheduled on print plate',
  printing: 'Printing your custom block',
  qc_passed: 'Passed quality check',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

function formatSlug(slug) {
  return String(slug || '')
    .split('_')
    .filter(Boolean)
    .map((part) => (part.toLowerCase() === 'asa' || part.toLowerCase() === 'sls' || part.toLowerCase() === 'pa12'
      ? part.toUpperCase()
      : part.charAt(0).toUpperCase() + part.slice(1)))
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

let pollTimer = null;
let activeToken = null;

async function loadStatus(token, attempt = 0) {
  clearTimeout(pollTimer);
  if (refreshWrapEl) refreshWrapEl.hidden = true;
  try {
    const data = await fetchOrderStatus({ token });
    if (token !== activeToken) return;
    renderOrder(data);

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
    if (token !== activeToken) return;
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

    showError(
      err.status === 404
        ? 'Your order is still confirming or the status link is invalid. Click Refresh Status to check again.'
        : err.message || 'Could not load order status.',
    );
    if (refreshWrapEl) refreshWrapEl.hidden = false;
  }
}

function renderOrder(data) {
  errorEl.hidden = true;
  headingEl.textContent = data.order_number ? `Order #${data.order_number}` : 'Confirming Your Order';
  const label = STATUS_LABELS[data.status] || data.status;
  pillEl.textContent = label;
  pillEl.classList.toggle('shot-tray__pill--done', data.status === 'shipped' || data.status === 'delivered');
  subtitleEl.textContent =
    data.status === 'draft'
      ? 'Waiting a moment for Stripe payment confirmation...'
      : 'Live custom manufacturing status for your CrimpForge block.';

  itemsListEl.innerHTML = '';
  for (const [idx, item] of (data.items || []).entries()) {
    const row = document.createElement('div');
    row.className = 'order-item-row';
    const title = document.createElement('strong');
    const material = formatSlug(item.material);
    const color = formatSlug(item.color);
    title.textContent = `Block ${idx + 1}: ${material} (${color})`;
    const state = document.createElement('span');
    state.textContent = MFG_LABELS[item.mfg_status] || item.mfg_status;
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
}

function showError(msg) {
  errorEl.hidden = false;
  errorTextEl.textContent = msg;
  pillEl.textContent = 'Unavailable';
  subtitleEl.textContent = 'A valid private status link is required to view order progress.';
}

function initFromHash() {
  clearTimeout(pollTimer);
  activeToken = extractOrderTokenFromHash(window.location.hash);
  if (!activeToken) {
    itemsListEl.innerHTML = '';
    trackingEl.hidden = true;
    if (refreshWrapEl) refreshWrapEl.hidden = true;
    showError('Open the private status link from your CrimpForge checkout confirmation or receipt email.');
  } else {
    loadStatus(activeToken, 0);
  }
}

refreshBtnEl?.addEventListener('click', () => {
  if (activeToken) loadStatus(activeToken, 0);
});
window.addEventListener('hashchange', initFromHash);

initFromHash();
