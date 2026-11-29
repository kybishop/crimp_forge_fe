import { SITE_CONFIG } from './config.js';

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
