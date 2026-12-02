import { SITE_CONFIG } from './config.js';

const ORDER_CONFIRMED_STORAGE_PREFIX = 'cf_order_confirmed_';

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
export function claimOrderConfirmedTracking(
  orderNumber,
  memorySet,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  const hasOrderNum = orderNumber !== null && orderNumber !== undefined && String(orderNumber).trim() !== '';
  const memKey = hasOrderNum ? String(orderNumber).trim() : '__current__';

  if (memorySet?.has(memKey)) return false;

  const storageKey = hasOrderNum ? `${ORDER_CONFIRMED_STORAGE_PREFIX}${memKey}` : null;
  if (storageKey && storage) {
    try {
      if (storage.getItem(storageKey) === '1') {
        memorySet?.add(memKey);
        return false;
      }
    } catch {
      // Ignore storage access errors (private browsing / restricted iframes).
    }
  }

  memorySet?.add(memKey);
  if (storageKey && storage) {
    try {
      storage.setItem(storageKey, '1');
    } catch {
      // Ignore storage quota/access errors.
    }
  }
  return true;
}

/**
 * Lightweight, privacy-respecting analytics wrapper.
 * Tracks only anonymous UI milestones (never photos, never raw hand measurements).
 * Ready for Plausible, Cloudflare Web Analytics, or GA4 when configured.
 */
export function trackEvent(eventName, props = {}) {
  if (SITE_CONFIG.DEBUG_ANALYTICS) {
    console.debug(`[${SITE_CONFIG.APP_NAME} analytics]`, eventName, props);
  }

  if (SITE_CONFIG.ANALYTICS_PROVIDER === 'none') {
    return;
  }

  try {
    if (
      SITE_CONFIG.ANALYTICS_PROVIDER === 'plausible' &&
      typeof window !== 'undefined' &&
      typeof window.plausible === 'function'
    ) {
      window.plausible(eventName, { props });
    } else if (
      SITE_CONFIG.ANALYTICS_PROVIDER === 'ga4' &&
      typeof window !== 'undefined' &&
      typeof window.gtag === 'function'
    ) {
      window.gtag('event', eventName, props);
    }
  } catch {
    // Analytics must never interrupt measurement workflow.
  }
}
