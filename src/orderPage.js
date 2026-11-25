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
  printing: 'Printing in Matte ASA',
  qc_passed: 'Passed quality check',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

const headingEl = document.getElementById('order-heading');
const subtitleEl = document.getElementById('order-subtitle');
const pillEl = document.getElementById('order-state-pill');
const errorEl = document.getElementById('order-error');
const errorTextEl = document.getElementById('order-error-text');
const itemsListEl = document.getElementById('order-items-list');
const trackingEl = document.getElementById('order-tracking');
const trackingTextEl = document.getElementById('order-tracking-text');

async function loadStatus(token, attempt = 0) {
  try {
    const data = await fetchOrderStatus({ token });
    renderOrder(data);

    if (data.status === 'draft' && attempt < 10) {
      setTimeout(() => loadStatus(token, attempt + 1), 2500);
    }
  } catch (err) {
    showError(err.message || 'Could not load order status.');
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
    title.textContent = `Block ${idx + 1}: ${item.material.replace('_', ' ')} (${item.color.replace('_', ' ')})`;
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
}

const token = extractOrderTokenFromHash(window.location.hash);
if (!token) {
  showError('Open the private status link from your CrimpForge checkout confirmation or receipt email.');
} else {
  loadStatus(token);
}
