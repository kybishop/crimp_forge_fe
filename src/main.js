import { CARD, FINGER_META, SITE_CONFIG } from './config.js';
import { getVisitorId, initAnalytics, trackEvent } from './analytics.js';
import { initSentry } from './sentry.js';
import { parseJpegExif } from './cv/exif.js';
import { buildCardCalibration } from './cv/homography.js';
import { detectCardQuad } from './cv/cardDetector.js';
import { computeFingerMetrics, detectFingers } from './cv/fingerDetector.js';
import { evaluatePhotoQuality } from './cv/qualityScore.js';
import { combineShotMetrics, MAX_SHOTS, RECOMMENDED_SHOTS } from './cv/multiShot.js';
import { renderSampleDemoCanvas } from './cv/sampleGenerator.js';
import { CanvasEditor } from './ui/canvasEditor.js';
import { CameraModal } from './ui/cameraModal.js';
import { renderEdgePreviewSvg } from './ui/edgePreview.js';
import { mountAlphaCustomizer, shapePriceUsd } from './ui/alphaCustomizer.js';
import { formatAtlasSummary, mountAtlasCustomizer } from './ui/atlasCustomizer.js';
import { formatBlockSummary } from './ui/blockConfig.js';
import { downloadSpecCardPng, formatSpecJson, formatVal } from './ui/exporter.js';
import { formatBatchCountdown } from './ui/batchCountdown.js';
import { renderQrCodeSvg } from './ui/qrCode.js';
import {
  buildCombinedMetricsFromSavedSpec,
  createCustomOrderCheckout,
  extractSpecTokenFromHash,
  fetchSavedSpec,
  isValidEmail,
  saveSpecLead,
  validateSpecForOrdering,
} from './ui/orderClient.js';
import { clearDevSession, isLocalDevHost, loadDevSession, saveDevSession } from './devShotStore.js';

/**
 * CrimpForge: Main application controller.
 * 100% client-side static web app: photo decoding, ID-1 card calibration,
 * hand silhouette detection, uniform parallax correction, multi-photo consensus,
 * and spec exports.
 */

const state = {
  viewMode: 'original', // 'original' | 'rectified'

  shots: [],
  activeShotId: null,
  nextShotSeq: 1,
  sessionGen: 0,

  combinedMetrics: null,
  savedSpecSession: null, // { specToken, handSpec, qualitySummary } when resumed from #spec=<token>
  trackedResultsReady: false,
  trackedGuaranteeUnlocked: false,
  handTipDismissed: false,
};

// DOM references
const dom = {
  viewBtns: document.querySelectorAll('[data-view]'),
  handBtns: document.querySelectorAll('[data-hand]'),

  phoneHandoffToggle: document.getElementById('phone-handoff-toggle'),
  phoneHandoffPanel: document.getElementById('phone-handoff-panel'),
  phoneHandoffQr: document.getElementById('phone-handoff-qr'),
  phoneHandoffCopyBtn: document.getElementById('phone-handoff-copy-btn'),
  galleryTabs: document.querySelectorAll('[data-gallery-tab]'),
  gallerySlides: document.querySelectorAll('[data-gallery-slide]'),
  tipsGrid: document.getElementById('tips-grid'),
  tipDots: document.querySelectorAll('[data-tip-dot]'),

  dropZone: document.getElementById('drop-zone'),
  fileInput: document.getElementById('file-input'),
  uploadBtn: document.getElementById('upload-btn'),
  cameraBtn: document.getElementById('camera-btn'),
  demoBtn: document.getElementById('demo-btn'),

  addPhotoBtn: document.getElementById('add-photo-btn'),
  addCameraBtn: document.getElementById('add-camera-btn'),
  clearShotsBtn: document.getElementById('clear-shots-btn'),

  shotTray: document.getElementById('shot-tray'),
  shotTrayList: document.getElementById('shot-tray-list'),
  shotTrayPill: document.getElementById('shot-tray-pill'),
  shotTrayNudge: document.getElementById('shot-tray-nudge'),
  shotTrayHandTip: document.getElementById('shot-tray-hand-tip'),

  captureSection: document.getElementById('capture-section'),
  workspaceSection: document.getElementById('workspace-section'),
  resultsSection: document.getElementById('results-section'),
  scanPrescanGuide: document.getElementById('scan-prescan-guide'),
  resultsSubtitle: document.getElementById('results-subtitle'),

  statusBanner: document.getElementById('status-banner'),
  statusText: document.getElementById('status-text'),

  resetMarkersBtn: document.getElementById('reset-markers-btn'),

  baselineDetails: document.getElementById('baseline-details'),
  baselineSlider: document.getElementById('baseline-slider'),
  baselineVal: document.getElementById('baseline-val'),
  baselineResetBtn: document.getElementById('baseline-reset-btn'),
  baselineTip: document.getElementById('baseline-tip'),
  baselineTipBtn: document.getElementById('baseline-tip-btn'),

  editorCanvas: document.getElementById('editor-canvas'),
  edgePreviewContainer: document.getElementById('edge-preview-container'),
  specCardsGrid: document.getElementById('spec-cards-grid'),
  spacingSummary: document.getElementById('spacing-summary'),

  qualityBadgeWrap: document.getElementById('quality-badge-wrap'),
  qualityBadge: document.getElementById('quality-badge'),
  qualityBadgeText: document.getElementById('quality-badge-text'),
  qualityBadgeTip: document.getElementById('quality-badge-tip'),
  savedSpecBanner: document.getElementById('saved-spec-banner'),
  savedSpecBannerText: document.getElementById('saved-spec-banner-text'),
  savedSpecClearBtn: document.getElementById('saved-spec-clear-btn'),
  unreliableBanner: document.getElementById('unreliable-banner'),
  unreliableBannerText: document.getElementById('unreliable-banner-text'),
  specSheetToggleBtn: document.getElementById('spec-sheet-toggle-btn'),
  specSheetBody: document.getElementById('spec-sheet-body'),
  edgePreviewNote: document.getElementById('edge-preview-note'),
  edgeDiagnosis: document.getElementById('edge-diagnosis'),

  orderCard: document.getElementById('order-card'),
  orderTabAlpha: document.getElementById('order-tab-alpha'),
  orderTabAtlas: document.getElementById('order-tab-atlas'),
  orderAlphaMedia: document.getElementById('order-alpha-media'),
  scanAlphaCustomizer: document.getElementById('scan-alpha-customizer'),
  orderAlphaPrice: document.getElementById('order-alpha-price'),
  orderAtlasMedia: document.getElementById('order-atlas-media'),
  scanAtlasCustomizer: document.getElementById('scan-atlas-customizer'),
  orderAlphaCopy: document.getElementById('order-alpha-copy'),
  orderAtlasCopy: document.getElementById('order-atlas-copy'),
  orderAtlasSummary: document.getElementById('order-atlas-summary'),
  orderInsertBump: document.getElementById('order-insert-bump'),
  orderCheckoutPane: document.getElementById('order-checkout-pane'),
  orderCheckoutFoot: document.getElementById('order-checkout-foot'),
  orderWaitlistPane: document.getElementById('order-waitlist-pane'),
  waitlistForm: document.getElementById('order-waitlist-form'),
  waitlistEmailInput: document.getElementById('order-waitlist-email'),
  waitlistStatus: document.getElementById('order-waitlist-status'),
  waitlistSubmitBtn: document.getElementById('order-waitlist-submit-btn'),
  turnstileWidget: document.getElementById('turnstile-widget'),
  orderInsertKitCheck: document.getElementById('order-insert-kit-check'),
  orderCheckoutBtn: document.getElementById('order-checkout-btn'),
  orderCardNote: document.getElementById('order-card-note'),
  orderSaveSpecLink: document.getElementById('order-save-spec-link'),
  batchCountdownText: document.getElementById('batch-countdown-text'),
  orderGuarantee: document.getElementById('order-guarantee'),
  orderGuaranteePill: document.getElementById('order-guarantee-pill'),
  orderGuaranteeText: document.getElementById('order-guarantee-text'),
  orderGuaranteeHandTip: document.getElementById('order-guarantee-hand-tip'),
  orderGuaranteeActions: document.getElementById('order-guarantee-actions'),
  guaranteeCameraBtn: document.getElementById('guarantee-camera-btn'),
  guaranteeAddPhotoBtn: document.getElementById('guarantee-add-photo-btn'),
  orderCardSubtitle: document.getElementById('order-card-subtitle'),
  guaranteeTips: document.querySelectorAll('.guarantee-tip'),
  downloadSpecPngBtn: document.getElementById('download-spec-png-btn'),

  saveSpecModal: {
    modal: document.getElementById('save-spec-modal'),
    form: document.getElementById('save-spec-form'),
    emailInput: document.getElementById('save-spec-email'),
    pollChips: document.querySelectorAll('#save-spec-poll-chips [data-poll-reason]'),
    turnstileSlot: document.getElementById('save-spec-turnstile'),
    status: document.getElementById('save-spec-status'),
    submitBtn: document.getElementById('save-spec-submit-btn'),
    closeBtn: document.getElementById('save-spec-close-btn'),
    cancelBtn: document.getElementById('save-spec-cancel-btn'),
  },

  toast: document.getElementById('toast'),
  poseHint: document.getElementById('pose-hint'),
  poseHintBtn: document.getElementById('pose-hint-btn'),

  cameraModal: {
    modal: document.getElementById('camera-modal'),
    video: document.getElementById('camera-video'),
    closeBtn: document.getElementById('camera-close-btn'),
    snapBtn: document.getElementById('camera-snap-btn'),
    statusText: document.getElementById('camera-status'),
    levelPill: document.getElementById('level-pill'),
    levelDot: document.getElementById('level-dot'),
    levelText: document.getElementById('level-text'),
    hudBadges: document.getElementById('camera-hud-badges'),
  },
};

function setOrderCardNote(msg = '') {
  if (!dom.orderCardNote) return;
  dom.orderCardNote.textContent = msg;
  dom.orderCardNote.hidden = !msg;
}

function isDemoOnlySession() {
  return state.shots.length > 0 && state.shots.every((s) => s.isDemo) && !state.savedSpecSession;
}

let activeProduct = new URLSearchParams(window.location.search).get('product') === 'atlas' ? 'atlas' : 'alpha';
let atlasController = null;
let alphaController = null;

function alphaUnitPrice() {
  return (SITE_CONFIG.UNIT_PRICE_USD || 110) + shapePriceUsd(alphaController?.getConfig());
}

/** The rounded numbers we send to checkout, so the preview is drawn from exactly what we would print */
function currentHandSpec() {
  if (!state.combinedMetrics) return null;
  try {
    const hand = state.combinedMetrics.multiShot?.hand || getActiveShot()?.hand || 'right';
    return JSON.parse(formatSpecJson(state.combinedMetrics, hand));
  } catch {
    return null;
  }
}

function syncOrderCardSubtitle() {
  if (!dom.orderCardSubtitle) return;
  const shape = formatBlockSummary(alphaController?.getConfig());
  const base = isDemoOnlySession()
    ? 'Example preview · Scan your own hand above to build your custom profile.'
    : 'Molded from your profile above in carbon-reinforced matte black.';
  dom.orderCardSubtitle.textContent = shape ? `${base} ${shape}.` : base;
}

function syncAlphaShape() {
  if (!alphaController) return;
  if (dom.orderAlphaPrice) dom.orderAlphaPrice.textContent = `$${alphaUnitPrice()}`;
  syncOrderCardSubtitle();
  if (dom.orderCheckoutBtn && !checkoutInFlight) dom.orderCheckoutBtn.textContent = formatCheckoutBtnText();
}

function formatCheckoutBtnText() {
  if (isDemoOnlySession()) {
    return 'Scan My Own Hand Free (30s)';
  }
  if (activeProduct === 'atlas') {
    const atlasPrice = SITE_CONFIG.ATLAS_PRICE_USD || 249;
    return `Build My Atlas Hangboard ($${atlasPrice})`;
  }
  const includeKit = Boolean(dom.orderInsertKitCheck?.checked);
  const unitPrice = alphaUnitPrice();
  const insertKitPrice = SITE_CONFIG.INSERT_KIT_PRICE_USD ?? 10;
  const total = unitPrice + (includeKit ? insertKitPrice : 0);

  return includeKit ? `Build My Custom Block + Insert Kit ($${total})` : `Build My Custom Block ($${total})`;
}

function setActiveProduct(nextProduct) {
  if (checkoutInFlight) invalidatePendingCheckout();
  activeProduct = nextProduct === 'atlas' ? 'atlas' : 'alpha';
  const isAtlas = activeProduct === 'atlas';

  if (dom.orderCard) {
    dom.orderCard.classList.toggle('order-card--atlas', isAtlas);
  }
  if (dom.orderTabAlpha) {
    dom.orderTabAlpha.classList.toggle('order-product-tabs__btn--active', !isAtlas);
    dom.orderTabAlpha.setAttribute('aria-selected', !isAtlas ? 'true' : 'false');
    dom.orderTabAlpha.tabIndex = !isAtlas ? 0 : -1;
  }
  if (dom.orderTabAtlas) {
    dom.orderTabAtlas.classList.toggle('order-product-tabs__btn--active', isAtlas);
    dom.orderTabAtlas.setAttribute('aria-selected', isAtlas ? 'true' : 'false');
    dom.orderTabAtlas.tabIndex = isAtlas ? 0 : -1;
  }
  if (dom.orderAlphaMedia) dom.orderAlphaMedia.hidden = isAtlas;
  if (dom.orderAtlasMedia) dom.orderAtlasMedia.hidden = !isAtlas;
  if (dom.orderAlphaCopy) dom.orderAlphaCopy.hidden = isAtlas;
  if (dom.orderAtlasCopy) dom.orderAtlasCopy.hidden = !isAtlas;
  if (dom.orderInsertBump) dom.orderInsertBump.hidden = isAtlas;

  if (isAtlas && !atlasController && dom.scanAtlasCustomizer) {
    atlasController = mountAtlasCustomizer(dom.scanAtlasCustomizer, {
      metrics: state.combinedMetrics,
      onChange: (cfg) => {
        if (dom.orderAtlasSummary) {
          dom.orderAtlasSummary.textContent = formatAtlasSummary(cfg);
        }
      },
    });
    if (atlasController && dom.orderAtlasSummary) {
      dom.orderAtlasSummary.textContent = formatAtlasSummary(atlasController.getConfig());
    }
  } else if (isAtlas && atlasController && state.combinedMetrics) {
    atlasController.setMetrics(state.combinedMetrics);
  }

  if (!isAtlas && !alphaController && dom.scanAlphaCustomizer) {
    alphaController = mountAlphaCustomizer(dom.scanAlphaCustomizer, {
      handSpec: currentHandSpec(),
      isExample: isDemoOnlySession(),
      onChange: () => {
        // A checkout already on its way carries the old shape and label
        if (checkoutInFlight) invalidatePendingCheckout();
        setOrderCardNote('');
        syncAlphaShape();
      },
    });
    syncAlphaShape();
  } else if (!isAtlas) {
    alphaController?.setHandSpec(currentHandSpec(), { isExample: isDemoOnlySession() });
  }

  setOrderCardNote('');
  if (dom.orderCheckoutBtn && !checkoutInFlight) {
    dom.orderCheckoutBtn.textContent = formatCheckoutBtnText();
  }
  if (typeof renderGuaranteeStatus === 'function' && state?.combinedMetrics) {
    renderGuaranteeStatus(state.combinedMetrics.multiShot);
  }
}

let turnstileToken = null;
let turnstileWidgetId = null;
let turnstileErrored = false;
let turnstileNeedsReset = false;
let turnstileScriptLoading = false;
let checkoutInFlight = false;
let checkoutGen = 0;

let saveSpecTurnstileToken = null;
let saveSpecTurnstileWidgetId = null;
let saveSpecTurnstileErrored = false;
let saveSpecTurnstileNeedsReset = false;
let saveSpecLastTriggerEl = null;
let saveSpecInFlight = false;
let saveSpecSubmitGen = 0;
let waitlistInFlight = false;
let waitlistSubmitGen = 0;
let specLoadGen = 0;

function resetWaitlistUI({ clearEmail = false } = {}) {
  waitlistSubmitGen += 1;
  const wasInFlight = waitlistInFlight;
  waitlistInFlight = false;
  setWaitlistStatus('');
  if (dom.waitlistEmailInput) {
    dom.waitlistEmailInput.disabled = false;
    dom.waitlistEmailInput.removeAttribute('aria-invalid');
    dom.waitlistEmailInput.removeAttribute('aria-describedby');
    if (clearEmail) dom.waitlistEmailInput.value = '';
  }
  if (dom.waitlistSubmitBtn) {
    dom.waitlistSubmitBtn.disabled = false;
    dom.waitlistSubmitBtn.textContent = "Join Next Week's Waitlist";
  }
  if (wasInFlight) {
    resetTurnstileWidget();
  }
}

function invalidatePendingCheckout() {
  checkoutGen += 1;
  if (checkoutInFlight) {
    checkoutInFlight = false;
    resetCheckoutButton();
    resetTurnstileWidget();
  }
  resetWaitlistUI({ clearEmail: false });
}

function setBackgroundInert(inert) {
  document.querySelectorAll('header.site-header, main.main-content, footer.site-footer').forEach((el) => {
    if ('inert' in el) el.inert = inert;
  });
}

function loadTurnstileScript(onReady, onError) {
  if (window.turnstile) {
    onReady();
    return;
  }

  const existing = document.querySelector('script[data-turnstile-script]');
  if (existing) {
    existing.addEventListener(
      'load',
      () => {
        if (window.turnstile) onReady();
        else if (onError) onError();
      },
      { once: true },
    );
    if (onError) existing.addEventListener('error', onError, { once: true });
    return;
  }

  if (turnstileScriptLoading) return;
  turnstileScriptLoading = true;
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.defer = true;
  script.dataset.turnstileScript = '1';
  script.addEventListener(
    'load',
    () => {
      turnstileScriptLoading = false;
      if (!window.turnstile) {
        if (onError) onError();
        script.remove();
        return;
      }
      onReady();
    },
    { once: true },
  );
  script.addEventListener(
    'error',
    () => {
      turnstileScriptLoading = false;
      if (onError) onError();
      script.remove();
    },
    { once: true },
  );
  document.head.appendChild(script);
}

function ensureTurnstileWidget() {
  const siteKey = SITE_CONFIG.TURNSTILE_SITE_KEY;
  if (!siteKey || !dom.turnstileWidget) return;
  if (dom.resultsSection?.hidden || isCheckoutBlocked()) return;

  dom.turnstileWidget.hidden = false;
  if (turnstileWidgetId !== null) {
    if (turnstileNeedsReset || turnstileErrored) {
      resetTurnstileWidget();
    }
    return;
  }

  const renderWidget = () => {
    if (!window.turnstile || turnstileWidgetId !== null || dom.resultsSection?.hidden || isCheckoutBlocked()) return;
    const widgetSize =
      dom.turnstileWidget.clientWidth > 0 && dom.turnstileWidget.clientWidth < 300 ? 'compact' : 'flexible';
    const widgetId = window.turnstile.render(dom.turnstileWidget, {
      sitekey: siteKey,
      theme: 'dark',
      size: widgetSize,
      callback: (token) => {
        turnstileToken = token;
        turnstileErrored = false;
        turnstileNeedsReset = false;
      },
      'expired-callback': () => {
        turnstileToken = null;
        turnstileErrored = false;
        resetTurnstileWidget();
      },
      'timeout-callback': () => {
        turnstileToken = null;
        turnstileErrored = true;
      },
      'error-callback': () => {
        turnstileToken = null;
        turnstileErrored = true;
      },
    });
    if (widgetId !== undefined && widgetId !== null) {
      turnstileWidgetId = widgetId;
    } else {
      turnstileErrored = true;
    }
  };

  loadTurnstileScript(renderWidget, () => {
    turnstileToken = null;
    turnstileErrored = true;
  });
}

function ensureSaveSpecTurnstileWidget() {
  const siteKey = SITE_CONFIG.TURNSTILE_SITE_KEY;
  const slot = dom.saveSpecModal?.turnstileSlot;
  if (!siteKey || !slot) {
    if (slot) slot.hidden = true;
    return;
  }

  slot.hidden = false;
  if (saveSpecTurnstileWidgetId !== null) {
    if (saveSpecTurnstileNeedsReset || saveSpecTurnstileErrored) {
      resetSaveSpecTurnstileWidget();
    }
    return;
  }

  const renderWidget = () => {
    if (!window.turnstile || saveSpecTurnstileWidgetId !== null || dom.saveSpecModal?.modal?.hidden) return;
    const widgetSize = slot.clientWidth > 0 && slot.clientWidth < 300 ? 'compact' : 'flexible';
    const widgetId = window.turnstile.render(slot, {
      sitekey: siteKey,
      theme: 'dark',
      size: widgetSize,
      callback: (token) => {
        saveSpecTurnstileToken = token;
        saveSpecTurnstileErrored = false;
        saveSpecTurnstileNeedsReset = false;
      },
      'expired-callback': () => {
        saveSpecTurnstileToken = null;
        saveSpecTurnstileErrored = false;
        resetSaveSpecTurnstileWidget();
      },
      'timeout-callback': () => {
        saveSpecTurnstileToken = null;
        saveSpecTurnstileErrored = true;
      },
      'error-callback': () => {
        saveSpecTurnstileToken = null;
        saveSpecTurnstileErrored = true;
      },
    });
    if (widgetId !== undefined && widgetId !== null) {
      saveSpecTurnstileWidgetId = widgetId;
    } else {
      saveSpecTurnstileErrored = true;
    }
  };

  loadTurnstileScript(renderWidget, () => {
    saveSpecTurnstileToken = null;
    saveSpecTurnstileErrored = true;
  });
}

function resetSaveSpecTurnstileWidget() {
  saveSpecTurnstileToken = null;
  saveSpecTurnstileErrored = false;
  if (saveSpecTurnstileWidgetId === null) {
    saveSpecTurnstileNeedsReset = false;
    return;
  }
  if (dom.saveSpecModal?.modal?.hidden || !window.turnstile) {
    saveSpecTurnstileNeedsReset = true;
    return;
  }
  saveSpecTurnstileNeedsReset = false;
  try {
    window.turnstile.reset(saveSpecTurnstileWidgetId);
  } catch {
    // Ignore reset errors if widget was unmounted
  }
}

function resetTurnstileWidget() {
  turnstileToken = null;
  turnstileErrored = false;
  if (turnstileWidgetId === null) {
    turnstileNeedsReset = false;
    return;
  }
  if (dom.resultsSection?.hidden || dom.turnstileWidget?.hidden || isCheckoutBlocked() || !window.turnstile) {
    turnstileNeedsReset = true;
    return;
  }
  turnstileNeedsReset = false;
  try {
    window.turnstile.reset(turnstileWidgetId);
  } catch {
    // Ignore reset errors if widget was unmounted
  }
}

function resetCheckoutButton() {
  if (!dom.orderCheckoutBtn) return;
  dom.orderCheckoutBtn.disabled = false;
  dom.orderCheckoutBtn.textContent = formatCheckoutBtnText();
}

function getActiveShot() {
  return state.shots.find((s) => s.id === state.activeShotId) || null;
}

function isCheckoutBlocked() {
  const realPhotoMsg = SITE_CONFIG.ORDERING_ENABLED
    ? 'Upload or snap a real photo of your hand before ordering a custom block.'
    : "Upload or snap a real photo of your hand so we can save your real profile for next week's batch.";
  if (state.shots.length === 0 && !state.savedSpecSession) {
    return realPhotoMsg;
  }
  const isDemoOnly = state.shots.length > 0 && state.shots.every((s) => s.isDemo);
  if (isDemoOnly) {
    return realPhotoMsg;
  }
  const activeShot = getActiveShot();
  const ms = state.combinedMetrics?.multiShot;
  const isUnreliable = Boolean(ms ? ms.unreliable : activeShot?.qualityReport?.unreliable);
  if (isUnreliable) {
    return state.savedSpecSession && state.shots.length === 0
      ? SITE_CONFIG.ORDERING_ENABLED
        ? "We couldn't get a clean read from this saved scan. Snap a fresh overhead photo above before ordering."
        : "We couldn't get a clean read from this saved scan. Snap a fresh overhead photo above before joining the waitlist."
      : "We couldn't get a clean read on this photo. Retake it or drag the dots onto your card and fingertips first.";
  }
  return null;
}

function buildCurrentQualitySummary(specPayload = null) {
  const m = state.combinedMetrics;
  const ms = m?.multiShot;
  const specHand = specPayload?.hand || (ms?.isBilateral ? 'both' : ms?.hand || getActiveShot()?.hand || 'right');

  const normalizeHandCounts = (rawLeft, rawRight, rawTotal) => {
    if (specHand === 'both') {
      const lc = Math.max(1, Math.min(MAX_SHOTS - 1, Math.round(rawLeft || 1)));
      const rc = Math.max(1, Math.min(MAX_SHOTS - lc, Math.round(rawRight || 1)));
      return { shotCount: lc + rc, leftCount: lc, rightCount: rc };
    }
    const sc = Math.max(1, Math.min(MAX_SHOTS, Math.round(rawTotal || 1)));
    return {
      shotCount: sc,
      leftCount: specHand === 'left' ? sc : 0,
      rightCount: specHand === 'right' ? sc : 0,
    };
  };

  if (state.savedSpecSession && state.shots.length === 0 && ms) {
    const isUnreliable = Boolean(ms.unreliable);
    const { shotCount, leftCount, rightCount } = normalizeHandCounts(ms.leftCount, ms.rightCount, ms.shotCount);
    const grade = isUnreliable ? 'poor' : ['great', 'good', 'fair', 'poor'].includes(ms.grade) ? ms.grade : 'good';
    return {
      shot_count: shotCount,
      high_quality_count: isUnreliable ? 0 : Math.max(0, Math.min(shotCount, Math.round(ms.highQualityCount || 0))),
      left_count: leftCount,
      right_count: rightCount,
      combined_error_mm: Number(
        Math.max(0, Math.min(25, Number.isFinite(ms.combinedErrorMm) ? ms.combinedErrorMm : 1.0)).toFixed(2),
      ),
      repeatability_mm:
        typeof ms.repeatabilityMm === 'number' && Number.isFinite(ms.repeatabilityMm)
          ? Number(Math.max(0, Math.min(25, ms.repeatabilityMm)).toFixed(2))
          : null,
      grade,
      unreliable: isUnreliable,
    };
  }

  const realShots = state.shots.filter((s) => !s.isDemo);
  const statusById = new Map((ms?.shotStatuses || []).map((st) => [st.id, st]));
  let highQualityCount = 0;
  let validLeftCount = 0;
  let validRightCount = 0;
  for (const s of realShots) {
    const st = statusById.get(s.id);
    const isShotUnreliable = Boolean(s.qualityReport?.unreliable || st?.unreliable);
    if (!isShotUnreliable) {
      if (s.hand === 'left') validLeftCount += 1;
      else if (s.hand === 'right') validRightCount += 1;
    }
    const grade = s.qualityReport?.grade;
    const isGoodOrGreat = !isShotUnreliable && (grade === 'great' || grade === 'good');
    if (isGoodOrGreat && !st?.isOutlier) {
      highQualityCount += 1;
    }
  }

  const activeShot = getActiveShot();
  const isMulti = Boolean(ms && ms.shotCount > 1);
  const isUnreliable = Boolean(ms ? ms.unreliable : activeShot?.qualityReport?.unreliable);
  const rawTotal = validLeftCount + validRightCount || realShots.length || 1;
  const { shotCount, leftCount, rightCount } = normalizeHandCounts(
    ms?.leftCount ?? validLeftCount,
    ms?.rightCount ?? validRightCount,
    rawTotal,
  );
  const rawErr = isMulti ? ms.combinedErrorMm : activeShot?.qualityReport?.estimatedErrorMm;
  const rawGrade = isMulti ? ms.grade : activeShot?.qualityReport?.grade;
  const grade = isUnreliable ? 'poor' : ['great', 'good', 'fair', 'poor'].includes(rawGrade) ? rawGrade : 'good';

  return {
    shot_count: shotCount,
    high_quality_count: isUnreliable ? 0 : Math.min(shotCount, highQualityCount),
    left_count: leftCount,
    right_count: rightCount,
    combined_error_mm: Number(Math.max(0, Math.min(25, Number.isFinite(rawErr) ? rawErr : 1.0)).toFixed(2)),
    repeatability_mm:
      isMulti && shotCount > 1 && typeof ms.repeatabilityMm === 'number' && Number.isFinite(ms.repeatabilityMm)
        ? Number(Math.max(0, Math.min(25, ms.repeatabilityMm)).toFixed(2))
        : null,
    grade,
    unreliable: isUnreliable,
  };
}

const editor = new CanvasEditor(dom.editorCanvas, {
  onCardCornersChange: (cornersPx, committed) => {
    const shot = getActiveShot();
    if (!shot) return;
    const calib = buildCardCalibration(cornersPx, shot.sourceW, shot.sourceH, shot.focalLength35mm, {
      preserveCornerOrder: true,
    });
    if (!calib) return;
    invalidatePendingCheckout();
    shot.calibration = calib;
    shot.calibrationManuallyEdited = true;

    if (committed && !shot.fingersManuallyEdited) {
      runFingerDetectionForShot(shot);
      syncActiveShotToUI();
    } else {
      recomputeShotMetrics(shot);
      recomputeCombinedAndRender();
    }
  },
  onFingerChange: (id, updatedFinger) => {
    const shot = getActiveShot();
    if (!shot) return;
    invalidatePendingCheckout();
    shot.fingersManuallyEdited = true;
    shot.fingers = { ...shot.fingers, [id]: updatedFinger };
    recomputeShotMetrics(shot);
    recomputeCombinedAndRender();
  },
});

const cameraModal = new CameraModal(dom.cameraModal, (capturedCanvas) => {
  devRestoreGen += 1;
  if (addDecodedCanvasAsShot(capturedCanvas, null, false, true) === true) {
    trackEvent('photo_captured_camera', { shotCount: state.shots.length });
  }
});

let devSaveTimer = null;
let devRestoreGen = 0;
let restoringDevSession = false;

function scheduleSaveDevSession() {
  if (!isLocalDevHost() || restoringDevSession) return;
  clearTimeout(devSaveTimer);
  devSaveTimer = setTimeout(() => {
    saveDevSession(state.shots, state.activeShotId, state.viewMode);
  }, 250);
}

async function restoreDevSessionIfPresent() {
  if (!isLocalDevHost()) return;
  const restoreGen = devRestoreGen;
  const saved = await loadDevSession();
  if (restoreGen !== devRestoreGen) return;
  if (!saved || !Array.isArray(saved.shots) || !saved.shots.length) return;

  const restoredShots = [];
  let restoredActiveId = null;

  for (const item of saved.shots) {
    if (restoreGen !== devRestoreGen) {
      restoredShots.forEach(releaseShotResources);
      return;
    }
    if (restoredShots.length >= MAX_SHOTS) break;
    if (!item?.imageBlob) continue;
    try {
      const blobUrl = URL.createObjectURL(item.imageBlob);
      let img;
      try {
        img = await loadImageElement(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      if (restoreGen !== devRestoreGen) {
        restoredShots.forEach(releaseShotResources);
        return;
      }
      if (!img.naturalWidth || !img.naturalHeight) continue;

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const shot = {
        id: `shot-${state.nextShotSeq++}`,
        isDemo: false,
        fileHash: item.fileHash ?? null,
        _cachedDevBlob: item.imageBlob,
        thumbUrl: createThumbnailDataUrl(canvas),
        sourceCanvas: canvas,
        sourceRgba: imgData.data,
        sourceW: canvas.width,
        sourceH: canvas.height,
        focalLength35mm: item.focalLength35mm ?? null,

        hand: item.hand === 'left' || item.hand === 'right' ? item.hand : 'right',
        handAuto: item.hand === 'left' || item.hand === 'right' ? Boolean(item.handAuto) : true,
        fingerHeightMm: null,
        baselineAngleDeg:
          typeof item.baselineAngleDeg === 'number' && Number.isFinite(item.baselineAngleDeg)
            ? item.baselineAngleDeg
            : 0,

        calibration: null,
        cardDetected: false,
        cardConfidence: 0,
        cardInfo: null,
        fingerInfo: null,
        calibrationManuallyEdited: false,

        fingers: null,
        fingersManuallyEdited: false,
        silhouetteImg: [],
        metrics: null,
        qualityReport: null,
        lastElapsedMs: 0,
      };

      const manualCalib =
        item.calibrationManuallyEdited && Array.isArray(item.cardCornersPx) && item.cardCornersPx.length === 4
          ? buildCardCalibration(item.cardCornersPx, shot.sourceW, shot.sourceH, shot.focalLength35mm, {
              preserveCornerOrder: true,
            })
          : null;

      if (manualCalib) {
        shot.calibration = manualCalib;
        shot.calibrationManuallyEdited = true;
        if (item.fingersManuallyEdited && item.fingers) {
          shot.fingers = item.fingers;
          shot.fingersManuallyEdited = true;
          recomputeShotMetrics(shot);
        } else {
          runFingerDetectionForShot(shot);
        }
      } else {
        runFullDetectionForShot(shot);
        if (item.fingersManuallyEdited && item.fingers) {
          shot.fingers = item.fingers;
          shot.fingersManuallyEdited = true;
          recomputeShotMetrics(shot);
        }
      }

      restoredShots.push(shot);
      if (item.wasActive) restoredActiveId = shot.id;
    } catch {
      // Ignore any corrupted local dev shot
    }
  }

  if (restoreGen !== devRestoreGen) {
    restoredShots.forEach(releaseShotResources);
    return;
  }
  if (!restoredShots.length) return;

  restoringDevSession = true;
  try {
    state.shots.push(...restoredShots);
    if (saved.viewMode === 'original' || saved.viewMode === 'rectified') {
      state.viewMode = saved.viewMode;
    }
    state.activeShotId = restoredActiveId || state.shots[state.shots.length - 1].id;
    dom.workspaceSection.hidden = false;
    dom.resultsSection.hidden = false;
    if (dom.scanPrescanGuide) dom.scanPrescanGuide.hidden = true;
    syncActiveShotToUI();
  } finally {
    restoringDevSession = false;
  }
}

function updateBatchCountdownDisplay() {
  if (!dom.batchCountdownText) return;
  const nextText = formatBatchCountdown(Date.now());
  if (dom.batchCountdownText.textContent !== nextText) {
    dom.batchCountdownText.textContent = nextText;
  }
}

function setSaveSpecStatus(msg = '', kind = '') {
  const statusEl = dom.saveSpecModal?.status;
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.hidden = !msg;
  statusEl.className = `save-spec-status${kind ? ` save-spec-status--${kind}` : ''}`;
}

function setWaitlistStatus(msg = '', kind = '') {
  const statusEl = dom.waitlistStatus;
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.hidden = !msg;
  statusEl.className = `save-spec-status${kind ? ` save-spec-status--${kind}` : ''}`;
}

function handleSaveSpecModalKeydown(e) {
  const modal = dom.saveSpecModal?.modal;
  if (!modal || modal.hidden) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    closeSaveSpecModal();
    return;
  }

  if (e.key !== 'Tab') return;
  const focusable = Array.from(
    modal.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null);
  if (focusable.length === 0) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!modal.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return;
  }
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function closeSaveSpecModal({ restoreFocus = true } = {}) {
  const m = dom.saveSpecModal;
  if (!m?.modal || m.modal.hidden) return;
  m.modal.hidden = true;
  document.body.style.overflow = '';
  setBackgroundInert(false);
  document.removeEventListener('keydown', handleSaveSpecModalKeydown);
  if (restoreFocus && saveSpecLastTriggerEl instanceof HTMLElement && saveSpecLastTriggerEl.isConnected) {
    saveSpecLastTriggerEl.focus({ preventScroll: true });
  }
  saveSpecLastTriggerEl = null;
}

function resetSessionTransientUI() {
  invalidatePendingCheckout();
  resetWaitlistUI({ clearEmail: true });
  saveSpecSubmitGen += 1;
  saveSpecInFlight = false;
  setSaveSpecPollDisabled(false);
  closeSaveSpecModal({ restoreFocus: false });
  if (dom.saveSpecModal?.emailInput) {
    dom.saveSpecModal.emailInput.value = '';
  }
  resetSaveSpecPoll();
  setSaveSpecStatus('');
  resetSaveSpecTurnstileWidget();
  state.handTipDismissed = false;
  if (dom.baselineDetails) {
    dom.baselineDetails.open = false;
  }
  if (dom.shotTrayHandTip) {
    dom.shotTrayHandTip.hidden = true;
    dom.shotTrayHandTip.innerHTML = '';
    dom.shotTrayHandTip.dataset.tipKey = '';
  }
  closeAllPopovers();
}

function resetSaveSpecPoll() {
  dom.saveSpecModal?.pollChips?.forEach((btn) => {
    btn.setAttribute('aria-pressed', 'false');
    btn.classList.remove('save-spec-poll__chip--active');
  });
}

function setSaveSpecPollDisabled(disabled) {
  dom.saveSpecModal?.pollChips?.forEach((btn) => {
    btn.disabled = disabled;
  });
}

async function hydrateSavedSpecFromToken(token, { replaceExisting = false } = {}) {
  devRestoreGen += 1;
  const mySpecGen = ++specLoadGen;
  const loadGen = state.sessionGen;
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    // Ignore history API restrictions in unusual environments
  }

  try {
    const data = await fetchSavedSpec({ token });
    if (mySpecGen !== specLoadGen || loadGen !== state.sessionGen) return;
    if (!replaceExisting && state.shots.length > 0) return;

    const combinedMetrics = buildCombinedMetricsFromSavedSpec(data.hand_spec, data.quality_summary || {});

    if (replaceExisting) {
      state.sessionGen += 1;
      resetSessionTransientUI();
      if (state.shots.length > 0) {
        state.shots.forEach(releaseShotResources);
        state.shots = [];
        state.activeShotId = null;
        editor.clear();
        dom.shotTray.hidden = true;
        dom.shotTrayList.innerHTML = '';
        dom.shotTrayList.dataset.layoutKey = '';
        syncCaptureSectionMode();
      }
    }

    state.savedSpecSession = {
      specToken: data.spec_token || token,
      handSpec: data.hand_spec,
      qualitySummary: data.quality_summary || {},
    };
    state.combinedMetrics = combinedMetrics;
    state.trackedResultsReady = false;
    state.trackedGuaranteeUnlocked = false;

    dom.workspaceSection.hidden = true;
    dom.resultsSection.hidden = false;
    if (dom.scanPrescanGuide) dom.scanPrescanGuide.hidden = true;
    renderResults();
    dom.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(
      SITE_CONFIG.ORDERING_ENABLED
        ? 'Loaded your saved hand profile. Ready to order!'
        : 'Loaded your saved hand profile.',
    );
    trackEvent('saved_spec_resumed', {
      isBilateral: Boolean(combinedMetrics.multiShot?.isBilateral),
      shots: combinedMetrics.multiShot?.shotCount || 1,
    });
  } catch {
    if (mySpecGen !== specLoadGen || loadGen !== state.sessionGen) return;
    if (!replaceExisting && state.shots.length > 0) return;
    showToast("We couldn't load that saved spec link. Scan your hand in 30 seconds to build a fresh one.");
  }
}

function loadSampleDemo(source = 'scanner') {
  devRestoreGen += 1;
  specLoadGen += 1;
  state.sessionGen += 1;
  resetSessionTransientUI();
  trackEvent('demo_loaded', { source });
  const { canvas, focalLength35mm } = renderSampleDemoCanvas();
  addDecodedCanvasAsShot(canvas, focalLength35mm, true, true);
}

function init() {
  initSentry();
  initAnalytics();
  bindControls();
  syncToggleUI();
  resetCheckoutButton();
  const initialSpecToken = extractSpecTokenFromHash(window.location.hash);
  const initialDemoParam = new URLSearchParams(window.location.search).get('demo') === '1';
  if (initialSpecToken) {
    hydrateSavedSpecFromToken(initialSpecToken);
  } else if (initialDemoParam) {
    loadSampleDemo('url_param');
  } else {
    restoreDevSessionIfPresent();
  }
  window.addEventListener('hashchange', () => {
    const nextToken = extractSpecTokenFromHash(window.location.hash);
    if (nextToken) {
      hydrateSavedSpecFromToken(nextToken, { replaceExisting: true });
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (!checkoutInFlight) {
      resetCheckoutButton();
    }
    if (event.persisted) {
      checkoutInFlight = false;
      resetCheckoutButton();
      resetWaitlistUI({ clearEmail: false });
      resetTurnstileWidget();
      resetSaveSpecTurnstileWidget();
    }
  });
}

function bindControls() {
  // Canvas view switch (original / rectified)
  dom.viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.view;
      syncToggleUI();
      if (getActiveShot()) {
        editor.setState({ viewMode: state.viewMode }, { render: false });
        editor.resizeAndRender();
      }
      scheduleSaveDevSession();
    });
  });

  // Hand side toggle (applies to active shot)
  dom.handBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const shot = getActiveShot();
      const nextHand = btn.dataset.hand;
      if (!shot || nextHand === shot.hand) return;
      invalidatePendingCheckout();
      shot.hand = nextHand;
      shot.handAuto = false;
      swapFingerLabels(shot);
      recomputeShotMetrics(shot);
      syncToggleUI();
      recomputeCombinedAndRender();
    });
  });

  // File select + drag & drop (supports 1–12 photos)
  const triggerFilePicker = () => {
    if (state.shots.length >= MAX_SHOTS && !(state.shots.length === 1 && state.shots[0].isDemo)) {
      showToast(`Maximum of ${MAX_SHOTS} photos reached. Remove a shot to add another.`);
      return;
    }
    dom.fileInput.click();
  };

  const openCameraIfAllowed = (source = 'capture') => {
    if (state.shots.length >= MAX_SHOTS && !(state.shots.length === 1 && state.shots[0].isDemo)) {
      showToast(`Maximum of ${MAX_SHOTS} photos reached. Remove a shot to snap another.`);
      return;
    }
    specLoadGen += 1;
    closeAllPopovers();
    const existingShots = state.shots.filter((s) => !s.isDemo).length;
    trackEvent('camera_opened', { source, existingShots });
    cameraModal.open();
  };

  const scrollToPhotoControls = () => {
    const target = dom.captureSection;
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.remove('hero-panel--pulse');
    void target.offsetWidth;
    target.classList.add('hero-panel--pulse');
  };

  dom.uploadBtn?.addEventListener('click', triggerFilePicker);
  dom.addPhotoBtn?.addEventListener('click', triggerFilePicker);
  dom.addCameraBtn?.addEventListener('click', () => openCameraIfAllowed('workspace'));
  dom.guaranteeCameraBtn?.addEventListener('click', () => openCameraIfAllowed('guarantee'));
  dom.guaranteeAddPhotoBtn?.addEventListener('click', triggerFilePicker);
  dom.clearShotsBtn?.addEventListener('click', clearAllShots);
  dom.savedSpecClearBtn?.addEventListener('click', clearAllShots);

  // Guarantee '*' tooltip toggle (hover on desktop + tap/outside-tap/Esc on mobile)
  dom.guaranteeTips.forEach((tip) => {
    const btn = tip.querySelector('.guarantee-ref');
    if (!btn) return;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = !tip.classList.contains('guarantee-tip--open');
      closeAllPopovers({ except: willOpen ? tip : null });
      tip.classList.toggle('guarantee-tip--open', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
  });

  dom.fileInput?.addEventListener('change', async (e) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    try {
      if (files.length) await handleUploadedFiles(files);
    } finally {
      input.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach((ev) => {
    dom.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      dom.dropZone.classList.add('drop-zone--drag');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    dom.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      dom.dropZone.classList.remove('drop-zone--drag');
    });
  });
  dom.dropZone.addEventListener('drop', (e) => {
    const files = Array.from(e.dataTransfer?.files || []).filter(
      (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(f.name || ''),
    );
    if (files.length) {
      handleUploadedFiles(files);
    }
  });

  // Guided camera
  dom.cameraBtn.addEventListener('click', () => openCameraIfAllowed('capture'));

  // Built-in synthetic demo photo
  dom.demoBtn.addEventListener('click', () => loadSampleDemo('scanner'));

  // Desktop-to-Phone QR handoff toggle & copy link
  const getPhoneScanUrl = () => {
    const base =
      window.location.origin && window.location.origin !== 'null'
        ? `${window.location.origin}/scan`
        : 'https://crimpforge.com/scan';
    return activeProduct === 'atlas' ? `${base}?product=atlas` : base;
  };

  if (dom.phoneHandoffToggle && dom.phoneHandoffPanel) {
    let qrRendered = false;
    dom.phoneHandoffToggle.addEventListener('click', () => {
      const willOpen = dom.phoneHandoffPanel.hidden;
      if (willOpen && !qrRendered && dom.phoneHandoffQr) {
        dom.phoneHandoffQr.innerHTML = renderQrCodeSvg(getPhoneScanUrl(), {
          label: 'Scan to open CrimpForge hand scanner on your phone',
        });
        qrRendered = true;
      }
      dom.phoneHandoffPanel.hidden = !willOpen;
      dom.phoneHandoffToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen) trackEvent('phone_qr_opened');
    });
  }

  dom.phoneHandoffCopyBtn?.addEventListener('click', async () => {
    const url = getPhoneScanUrl();
    try {
      await navigator.clipboard.writeText(url);
      showToast('Scan link copied! Send it to your phone to measure.');
      trackEvent('phone_scan_link_copied');
    } catch {
      showToast(`Open on your phone: ${url}`);
    }
  });

  // Funnel section-reach milestones on /scan (fires at most once per page load)
  if (dom.captureSection && typeof IntersectionObserver !== 'undefined') {
    const captureObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.target.hidden) continue;
          trackEvent('section_viewed', { section: 'capture' });
          captureObserver.unobserve(entry.target);
        }
      },
      { threshold: 0.15 },
    );
    captureObserver.observe(dom.captureSection);
  }

  // Pose reference gallery tabs (click + WAI-ARIA Arrow/Home/End keyboard navigation)
  const galleryTabsArr = Array.from(dom.galleryTabs);
  const activateGalleryTab = (targetIdx, { focus = false } = {}) => {
    galleryTabsArr.forEach((t) => {
      const active = t.dataset.galleryTab === String(targetIdx);
      t.classList.toggle('hero-gallery__tab--active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
      t.tabIndex = active ? 0 : -1;
      if (active && focus) t.focus();
    });
    dom.gallerySlides.forEach((slide) => {
      const active = slide.dataset.gallerySlide === String(targetIdx);
      slide.hidden = !active;
      slide.classList.toggle('hero-gallery__slide--active', active);
    });
  };
  galleryTabsArr.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateGalleryTab(tab.dataset.galleryTab));
    tab.addEventListener('keydown', (e) => {
      let nextIdx = null;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % galleryTabsArr.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + galleryTabsArr.length) % galleryTabsArr.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = galleryTabsArr.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        activateGalleryTab(galleryTabsArr[nextIdx].dataset.galleryTab, { focus: true });
      }
    });
  });

  // Mobile horizontal scroll-snap carousel pagination dots (Proof Strip & Step 1 Measure Steps)
  const bindScrollSnapCarousel = (trackEl, cardSelector, dotsNodeList, activeClass) => {
    if (!trackEl || !dotsNodeList?.length) return;
    const cards = Array.from(trackEl.querySelectorAll(cardSelector));
    const dotsArr = Array.from(dotsNodeList);
    if (!cards.length) return;

    const setActiveDot = (activeIdx) => {
      dotsArr.forEach((dot, i) => {
        const active = i === activeIdx;
        dot.classList.toggle(activeClass, active);
        dot.setAttribute('aria-current', active ? 'true' : 'false');
      });
    };
    let programmaticLock = false;
    let programmaticTimer = 0;
    const clearProgrammaticLock = () => {
      programmaticLock = false;
      if (programmaticTimer) {
        window.clearTimeout(programmaticTimer);
        programmaticTimer = 0;
      }
    };
    const scrollToCard = (idx, { focusDot = false } = {}) => {
      const clamped = Math.max(0, Math.min(cards.length - 1, idx));
      const card = cards[clamped];
      if (!card) return;
      const trackRect = trackEl.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const padLeft = parseFloat(window.getComputedStyle(trackEl).paddingLeft) || 0;
      const maxScroll = Math.max(0, trackEl.scrollWidth - trackEl.clientWidth);
      const targetLeft = Math.min(
        maxScroll,
        Math.max(0, trackEl.scrollLeft + (cardRect.left - trackRect.left) - padLeft),
      );
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      clearProgrammaticLock();
      if (!reduceMotion && Math.abs(targetLeft - trackEl.scrollLeft) > 2) {
        programmaticLock = true;
        programmaticTimer = window.setTimeout(() => {
          clearProgrammaticLock();
          syncDotFromScroll();
        }, 500);
      }
      trackEl.scrollTo({ left: targetLeft, behavior: reduceMotion ? 'auto' : 'smooth' });
      setActiveDot(clamped);
      if (focusDot) dotsArr[clamped]?.focus();
    };
    const syncDotFromScroll = () => {
      if (programmaticLock) return;
      const maxScroll = trackEl.scrollWidth - trackEl.clientWidth;
      let activeIdx = 0;
      if (maxScroll <= 1 || trackEl.scrollLeft <= 4) {
        activeIdx = 0;
      } else if (trackEl.scrollLeft >= maxScroll - 4) {
        activeIdx = cards.length - 1;
      } else {
        const trackRect = trackEl.getBoundingClientRect();
        const padLeft = parseFloat(window.getComputedStyle(trackEl).paddingLeft) || 0;
        const anchorX = trackRect.left + padLeft;
        let bestDist = Infinity;
        cards.forEach((card, i) => {
          const dist = Math.abs(card.getBoundingClientRect().left - anchorX);
          if (dist < bestDist) {
            bestDist = dist;
            activeIdx = i;
          }
        });
      }
      setActiveDot(activeIdx);
    };

    dotsArr.forEach((dot, idx) => {
      dot.addEventListener('click', () => scrollToCard(idx));
      dot.addEventListener('keydown', (e) => {
        let nextIdx = null;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % dotsArr.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + dotsArr.length) % dotsArr.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = dotsArr.length - 1;
        if (nextIdx !== null) {
          e.preventDefault();
          scrollToCard(nextIdx, { focusDot: true });
        }
      });
    });

    let scrollRaf = 0;
    const scheduleSync = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = 0;
        syncDotFromScroll();
      });
    };
    trackEl.addEventListener('scroll', scheduleSync, { passive: true });
    trackEl.addEventListener('scrollend', () => {
      clearProgrammaticLock();
      syncDotFromScroll();
    });
    window.addEventListener('resize', scheduleSync, { passive: true });
  };

  bindScrollSnapCarousel(dom.tipsGrid, '.tip-card', dom.tipDots, 'carousel-dots__btn--active');

  // Dismiss any open popover/tooltip on outside tap/click (pointerdown works reliably on iOS Safari) or Escape
  document.addEventListener('pointerdown', (e) => {
    const target = e.target;
    if (
      target?.closest?.(
        '.guarantee-tip, #baseline-tip, #pose-hint, #quality-badge-wrap, .shot-card__grade-wrap, .header-origin',
      )
    ) {
      return;
    }
    closeAllPopovers();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllPopovers();
    }
  });

  // Collapsible 1:1 Edge Profile & Millimeter Spec Breakdown toggle
  dom.specSheetToggleBtn?.addEventListener('click', () => {
    if (!dom.specSheetBody) return;
    const willOpen = dom.specSheetBody.hidden;
    dom.specSheetBody.hidden = !willOpen;
    dom.specSheetToggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    syncEdgePreviewNote();
  });

  // Shareable PNG Spec Card download
  dom.downloadSpecPngBtn?.addEventListener('click', async () => {
    if (!state.combinedMetrics) return;
    const hand = state.combinedMetrics.multiShot?.hand || getActiveShot()?.hand || 'right';
    try {
      await downloadSpecCardPng(state.combinedMetrics, hand);
      trackEvent('spec_card_downloaded', {
        isBilateral: Boolean(state.combinedMetrics.multiShot?.isBilateral),
        shots: state.shots.length || state.combinedMetrics.multiShot?.shotCount || 1,
      });
      showToast('Downloaded CrimpForge Spec Card PNG.');
    } catch (err) {
      showToast(err.message || 'Could not export Spec Card PNG.');
    }
  });

  const getSelectedSaveSpecPollReason = () => {
    const activeChip = Array.from(dom.saveSpecModal?.pollChips || []).find(
      (btn) => btn.getAttribute('aria-pressed') === 'true',
    );
    return activeChip?.dataset?.pollReason || null;
  };

  let trackedPollReasonsInOpen = new Set();

  dom.saveSpecModal?.pollChips?.forEach((chip) => {
    chip.addEventListener('click', () => {
      if (saveSpecInFlight) return;
      const wasActive = chip.getAttribute('aria-pressed') === 'true';
      resetSaveSpecPoll();
      if (!wasActive) {
        chip.setAttribute('aria-pressed', 'true');
        chip.classList.add('save-spec-poll__chip--active');
        const reason = chip.dataset.pollReason;
        if (reason && !trackedPollReasonsInOpen.has(reason)) {
          trackedPollReasonsInOpen.add(reason);
          trackEvent('save_spec_poll_selected', { reason });
        }
      }
    });
  });

  // Email Me My Spec Sheet modal (saves numeric spec + scan quality for instant-checkout resume)
  const openSaveSpecModal = (triggerEl = null) => {
    if (!state.combinedMetrics) return;
    const isDemoOnly = state.shots.length > 0 && state.shots.every((s) => s.isDemo);
    if (isDemoOnly) {
      showToast('Scan your own hand first so we can email your real millimeter profile.');
      return;
    }
    const blockReason = isCheckoutBlocked();
    if (blockReason) {
      showToast(blockReason);
      return;
    }

    const m = dom.saveSpecModal;
    if (!m?.modal) return;
    saveSpecLastTriggerEl = triggerEl || document.activeElement;
    if (!saveSpecInFlight) {
      trackedPollReasonsInOpen = new Set();
      setSaveSpecPollDisabled(false);
      if (m.submitBtn?.textContent === 'Sent ✓') {
        resetSaveSpecPoll();
      }
      setSaveSpecStatus('');
      if (m.submitBtn) {
        m.submitBtn.disabled = false;
        m.submitBtn.textContent = 'Send My Spec Sheet';
      }
    } else if (m.submitBtn) {
      setSaveSpecPollDisabled(true);
      m.submitBtn.disabled = true;
      m.submitBtn.textContent = 'Sending...';
    }
    closeAllPopovers();
    m.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    setBackgroundInert(true);
    document.addEventListener('keydown', handleSaveSpecModalKeydown);
    ensureSaveSpecTurnstileWidget();
    requestAnimationFrame(() => m.emailInput?.focus());
  };

  dom.orderSaveSpecLink?.addEventListener('click', (e) => openSaveSpecModal(e.currentTarget));
  dom.saveSpecModal?.closeBtn?.addEventListener('click', () => closeSaveSpecModal());
  dom.saveSpecModal?.cancelBtn?.addEventListener('click', () => closeSaveSpecModal());
  dom.saveSpecModal?.modal?.addEventListener('click', (e) => {
    if (e.target === dom.saveSpecModal.modal) closeSaveSpecModal();
  });
  dom.saveSpecModal?.emailInput?.addEventListener('input', () => {
    if (saveSpecInFlight) return;
    setSaveSpecStatus('');
    if (dom.saveSpecModal?.submitBtn) {
      dom.saveSpecModal.submitBtn.disabled = false;
      dom.saveSpecModal.submitBtn.textContent = 'Send My Spec Sheet';
    }
  });

  dom.saveSpecModal?.form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const m = dom.saveSpecModal;
    if (saveSpecInFlight || !state.combinedMetrics || !m?.emailInput || !m.submitBtn) return;

    const email = m.emailInput.value.trim();
    if (!isValidEmail(email)) {
      setSaveSpecStatus('Please enter a valid email address.', 'error');
      m.emailInput.focus();
      return;
    }

    const hand = state.combinedMetrics.multiShot?.hand || getActiveShot()?.hand || 'right';
    const isBilateral = Boolean(state.combinedMetrics.multiShot?.isBilateral);
    const specPayload = JSON.parse(formatSpecJson(state.combinedMetrics, hand));
    const check = validateSpecForOrdering(specPayload);
    if (!check.ok) {
      setSaveSpecStatus(check.message, 'error');
      return;
    }

    if (SITE_CONFIG.TURNSTILE_SITE_KEY && !saveSpecTurnstileToken) {
      ensureSaveSpecTurnstileWidget();
      setSaveSpecStatus('Please complete the quick bot check above, then click Send again.', 'error');
      return;
    }

    const tokenToSend = saveSpecTurnstileToken;
    saveSpecTurnstileToken = null;
    const mySubmitGen = ++saveSpecSubmitGen;
    saveSpecInFlight = true;
    setSaveSpecPollDisabled(true);
    setSaveSpecStatus('');
    m.submitBtn.disabled = true;
    m.submitBtn.textContent = 'Sending...';
    const qualitySummary = buildCurrentQualitySummary(specPayload);
    const holdbackReason = getSelectedSaveSpecPollReason();

    try {
      await saveSpecLead({
        email,
        specPayload,
        qualitySummary,
        turnstileToken: tokenToSend,
        analyticsVisitorId: getVisitorId(),
        holdbackReason,
      });
      if (mySubmitGen !== saveSpecSubmitGen) return;
      setSaveSpecStatus(
        'Sent! Check your inbox for your millimeter spec sheet and one-click checkout link.',
        'success',
      );
      m.submitBtn.textContent = 'Sent ✓';
      trackEvent('spec_emailed', {
        shots: qualitySummary.shot_count,
        isBilateral,
        grade: qualitySummary.grade,
        holdbackReason: holdbackReason || 'none',
      });
      showToast('Spec sheet emailed! Check your inbox.');
    } catch (err) {
      if (mySubmitGen !== saveSpecSubmitGen) return;
      setSaveSpecStatus(err.message || 'Could not email your spec sheet. Please try again.', 'error');
      m.submitBtn.disabled = false;
      m.submitBtn.textContent = 'Send My Spec Sheet';
    } finally {
      if (mySubmitGen === saveSpecSubmitGen) {
        saveSpecInFlight = false;
        setSaveSpecPollDisabled(false);
        resetSaveSpecTurnstileWidget();
      }
    }
  });

  // Live Wednesday 9:00 AM ET batch shipping countdown beside the checkout CTA
  if (SITE_CONFIG.ORDERING_ENABLED && dom.batchCountdownText) {
    updateBatchCountdownDisplay();
    setInterval(() => {
      if (document.hidden || dom.resultsSection?.hidden) return;
      updateBatchCountdownDisplay();
    }, 1000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !dom.resultsSection?.hidden) {
        updateBatchCountdownDisplay();
      }
    });
  }

  // Keep checkout button price & checkbox Order Bump synchronized with selected quantities
  const syncCheckoutBtnText = () => {
    if (dom.orderCheckoutBtn && !dom.orderCheckoutBtn.disabled) {
      dom.orderCheckoutBtn.textContent = formatCheckoutBtnText();
    }
  };

  const syncOrderBumpUI = () => {
    const checked = Boolean(dom.orderInsertKitCheck?.checked);
    if (dom.orderInsertBump) dom.orderInsertBump.classList.toggle('order-bump--checked', checked);
    syncCheckoutBtnText();
  };

  dom.orderInsertKitCheck?.addEventListener('change', () => {
    invalidatePendingCheckout();
    const checked = Boolean(dom.orderInsertKitCheck.checked);
    syncOrderBumpUI();
    trackEvent('order_bump_toggled', { checked, qty: checked ? 1 : 0 });
  });
  syncOrderBumpUI();

  // Reset markers back to original auto-detected positions
  dom.resetMarkersBtn?.addEventListener('click', () => {
    const shot = getActiveShot();
    if (!shot) return;
    invalidatePendingCheckout();
    shot.handAuto = true;
    shot.baselineAngleDeg = 0;
    shot.calibrationManuallyEdited = false;
    shot.fingersManuallyEdited = false;
    runFullDetectionForShot(shot);
    syncActiveShotToUI();
    showToast('Markers reset to auto-detected positions.');
  });

  // Hand baseline angle trim (applies to active shot)
  dom.baselineSlider.addEventListener('input', () => {
    const shot = getActiveShot();
    if (!shot) return;
    invalidatePendingCheckout();
    const deg = parseFloat(dom.baselineSlider.value) || 0;
    shot.baselineAngleDeg = deg;
    dom.baselineVal.textContent = Math.abs(deg) < 0.05 ? '0.0°' : `${deg > 0 ? '+' : ''}${deg.toFixed(1)}°`;
    recomputeShotMetrics(shot);
    recomputeCombinedAndRender();
  });
  dom.baselineResetBtn.addEventListener('click', () => {
    const shot = getActiveShot();
    if (!shot) return;
    invalidatePendingCheckout();
    shot.baselineAngleDeg = 0;
    dom.baselineSlider.value = '0';
    dom.baselineVal.textContent = '0.0°';
    recomputeShotMetrics(shot);
    recomputeCombinedAndRender();
  });

  // Inline '?' baseline angle trim tooltip (hover on desktop + tap/outside-tap/Esc on mobile)
  if (dom.baselineTip && dom.baselineTipBtn) {
    dom.baselineTipBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = !dom.baselineTip.classList.contains('baseline-tip--open');
      closeAllPopovers({ except: willOpen ? dom.baselineTip : null });
      dom.baselineTip.classList.toggle('baseline-tip--open', willOpen);
      dom.baselineTipBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
  }

  // Inline '?' pose example toggle (supports tap on mobile + Esc/outside-tap dismiss)
  if (dom.poseHint && dom.poseHintBtn) {
    dom.poseHintBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !dom.poseHint.classList.contains('pose-hint--open');
      closeAllPopovers({ except: willOpen ? dom.poseHint : null });
      dom.poseHint.classList.toggle('pose-hint--open', willOpen);
      dom.poseHintBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
  }

  // Quality badge tap/Escape toggle (desktop also works on hover)
  if (dom.qualityBadgeWrap && dom.qualityBadge) {
    dom.qualityBadge.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !dom.qualityBadgeWrap.classList.contains('quality-badge-wrap--open');
      closeAllPopovers({ except: willOpen ? dom.qualityBadgeWrap : null });
      dom.qualityBadgeWrap.classList.toggle('quality-badge-wrap--open', willOpen);
      dom.qualityBadge.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
  }

  // Header US flag origin tap/Escape toggle (desktop also works on hover)
  const originEl = document.querySelector('.header-origin');
  const originFlagBtn = originEl?.querySelector('.header-origin__flag-btn');
  if (originEl && originFlagBtn) {
    originFlagBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !originEl.classList.contains('header-origin--open');
      closeAllPopovers({ except: willOpen ? originEl : null });
      originEl.classList.toggle('header-origin--open', willOpen);
    });
  }

  if (!SITE_CONFIG.ORDERING_ENABLED) {
    if (dom.orderCheckoutPane) dom.orderCheckoutPane.hidden = true;
    if (dom.orderCheckoutFoot) dom.orderCheckoutFoot.hidden = true;
    if (dom.orderWaitlistPane) dom.orderWaitlistPane.hidden = false;
    if (dom.turnstileWidget && dom.waitlistForm) {
      dom.waitlistForm.prepend(dom.turnstileWidget);
    }
    if (dom.savedSpecBannerText) {
      dom.savedSpecBannerText.textContent =
        'Your millimeter measurements and scan quality are loaded below, or upload new photos in Step 1 to update.';
    }
  }

  dom.waitlistEmailInput?.addEventListener('input', () => {
    if (waitlistInFlight) return;
    setWaitlistStatus('');
    dom.waitlistEmailInput.removeAttribute('aria-invalid');
    dom.waitlistEmailInput.removeAttribute('aria-describedby');
    if (dom.waitlistSubmitBtn) {
      dom.waitlistSubmitBtn.disabled = false;
      dom.waitlistSubmitBtn.textContent = "Join Next Week's Waitlist";
    }
  });

  dom.waitlistForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (waitlistInFlight || !state.combinedMetrics || !dom.waitlistEmailInput || !dom.waitlistSubmitBtn) return;

    const blockReason = isCheckoutBlocked();
    if (blockReason) {
      setWaitlistStatus(blockReason, 'error');
      showToast(blockReason);
      return;
    }

    const email = dom.waitlistEmailInput.value.trim();
    if (!isValidEmail(email)) {
      setWaitlistStatus('Please enter a valid email address.', 'error');
      dom.waitlistEmailInput.setAttribute('aria-invalid', 'true');
      dom.waitlistEmailInput.setAttribute('aria-describedby', 'order-waitlist-status');
      dom.waitlistEmailInput.focus();
      return;
    }

    const hand = state.combinedMetrics.multiShot?.hand || getActiveShot()?.hand || 'right';
    const isBilateral = Boolean(state.combinedMetrics.multiShot?.isBilateral);
    const specPayload = JSON.parse(formatSpecJson(state.combinedMetrics, hand));
    const check = validateSpecForOrdering(specPayload);
    if (!check.ok) {
      setWaitlistStatus(check.message, 'error');
      return;
    }

    if (SITE_CONFIG.TURNSTILE_SITE_KEY && !turnstileToken) {
      ensureTurnstileWidget();
      setWaitlistStatus('Please complete the quick bot check above, then click Join again.', 'error');
      return;
    }

    const tokenToSend = turnstileToken;
    turnstileToken = null;
    const mySubmitGen = ++waitlistSubmitGen;
    waitlistInFlight = true;
    setWaitlistStatus('');
    dom.waitlistEmailInput.removeAttribute('aria-invalid');
    dom.waitlistEmailInput.removeAttribute('aria-describedby');
    dom.waitlistEmailInput.disabled = true;
    dom.waitlistSubmitBtn.disabled = true;
    dom.waitlistSubmitBtn.textContent = 'Saving...';
    const qualitySummary = buildCurrentQualitySummary(specPayload);

    try {
      await saveSpecLead({
        email,
        specPayload,
        qualitySummary,
        turnstileToken: tokenToSend,
        analyticsVisitorId: getVisitorId(),
        source: 'batch_full_waitlist',
      });
      if (mySubmitGen !== waitlistSubmitGen) return;
      setWaitlistStatus(
        "You're on the waitlist! We emailed your saved millimeter profile and will notify you as soon as next week's batch opens.",
        'success',
      );
      dom.waitlistSubmitBtn.textContent = 'On the Waitlist ✓';
      trackEvent('spec_emailed', {
        shots: qualitySummary.shot_count,
        isBilateral,
        grade: qualitySummary.grade,
        source: 'batch_full_waitlist',
      });
      showToast("You're on next week's waitlist! Check your inbox.");
    } catch (err) {
      if (mySubmitGen !== waitlistSubmitGen) return;
      setWaitlistStatus(err.message || 'Could not join the waitlist. Please try again.', 'error');
      dom.waitlistSubmitBtn.disabled = false;
      dom.waitlistSubmitBtn.textContent = "Join Next Week's Waitlist";
    } finally {
      if (mySubmitGen === waitlistSubmitGen) {
        waitlistInFlight = false;
        if (dom.waitlistEmailInput) dom.waitlistEmailInput.disabled = false;
        resetTurnstileWidget();
      }
    }
  });

  // Alpha <-> Atlas 2-tab product switcher on Step 3 Order Card (click + WAI-ARIA Arrow/Home/End)
  const orderProductTabs = [dom.orderTabAlpha, dom.orderTabAtlas].filter(Boolean);
  orderProductTabs.forEach((tabEl, idx) => {
    tabEl.addEventListener('click', () => {
      const next = tabEl.dataset.orderProduct;
      if (next && next !== activeProduct) {
        setActiveProduct(next);
        trackEvent('product_switched', { product: next });
      }
    });
    tabEl.addEventListener('keydown', (e) => {
      let nextIdx = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        nextIdx = (idx + 1) % orderProductTabs.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        nextIdx = (idx - 1 + orderProductTabs.length) % orderProductTabs.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = orderProductTabs.length - 1;
      }
      if (nextIdx !== null) {
        e.preventDefault();
        const target = orderProductTabs[nextIdx];
        const next = target.dataset.orderProduct;
        if (next && next !== activeProduct) {
          setActiveProduct(next);
          trackEvent('product_switched', { product: next });
        }
        target.focus();
      }
    });
  });
  setActiveProduct(activeProduct);

  dom.orderCheckoutBtn?.addEventListener('click', async () => {
    if (checkoutInFlight || !state.combinedMetrics) return;
    if (isDemoOnlySession()) {
      scrollToPhotoControls();
      return;
    }
    if (activeProduct === 'atlas') {
      const msg =
        'Atlas Hangboard online checkout is launching soon. Your 6-slot layout is saved in this browser; click "Email me my spec sheet" below to save your hand scan for launch.';
      setOrderCardNote(msg);
      showToast('Atlas Hangboard online checkout is launching soon.');
      return;
    }
    const blockReason = isCheckoutBlocked();
    if (blockReason) {
      setOrderCardNote(blockReason);
      showToast(blockReason);
      return;
    }

    const hand = state.combinedMetrics.multiShot?.hand || getActiveShot()?.hand || 'right';
    const specPayload = JSON.parse(formatSpecJson(state.combinedMetrics, hand));
    const check = validateSpecForOrdering(specPayload);
    if (!check.ok) {
      setOrderCardNote(check.message);
      showToast(check.message);
      return;
    }
    const shapeIssue = alphaController?.getIssue();
    if (shapeIssue) {
      setOrderCardNote(shapeIssue);
      showToast(shapeIssue);
      alphaController.focusLabel();
      return;
    }
    if (SITE_CONFIG.TURNSTILE_SITE_KEY && !turnstileToken) {
      if (turnstileWidgetId === null) {
        ensureTurnstileWidget();
      } else if (turnstileErrored || turnstileNeedsReset) {
        resetTurnstileWidget();
      }
      const msg = 'Please complete the bot check above, then click Order again.';
      setOrderCardNote(msg);
      showToast(msg);
      return;
    }
    setOrderCardNote('');

    const tokenToSend = turnstileToken;
    turnstileToken = null;
    const shotsCount = state.shots.length || state.combinedMetrics.multiShot?.shotCount || 1;
    const resumedFromEmail = Boolean(state.savedSpecSession);
    const myCheckoutGen = ++checkoutGen;
    checkoutInFlight = true;

    dom.orderCheckoutBtn.disabled = true;
    dom.orderCheckoutBtn.textContent = 'Starting Stripe Checkout...';
    try {
      const blockQty = 1;
      const insertKitQty = dom.orderInsertKitCheck?.checked ? 1 : 0;
      const blockConfig = alphaController?.getConfig() ?? { shape: 'classic' };
      const { checkoutUrl } = await createCustomOrderCheckout({
        specPayload,
        turnstileToken: tokenToSend,
        analyticsVisitorId: getVisitorId(),
        options: {
          quantity: blockQty,
          insertKitQuantity: insertKitQty,
          shape: blockConfig.shape,
          labelText: blockConfig.labelText,
        },
      });
      if (myCheckoutGen !== checkoutGen) return;
      const parsedUrl = new URL(checkoutUrl);
      if (
        parsedUrl.protocol !== 'https:' ||
        (parsedUrl.hostname !== 'checkout.stripe.com' && !parsedUrl.hostname.endsWith('.stripe.com'))
      ) {
        throw new Error('Unexpected checkout redirect host.');
      }
      trackEvent('checkout_started', {
        shots: shotsCount,
        resumedFromEmail,
        blockQty,
        insertKitQty,
        shape: blockConfig.shape,
      });
      window.location.assign(parsedUrl.toString());
    } catch (err) {
      if (myCheckoutGen !== checkoutGen) return;
      checkoutInFlight = false;
      setOrderCardNote(err.message || 'Could not start checkout.');
      showToast(err.message || 'Could not start checkout.');
      resetCheckoutButton();
      resetTurnstileWidget();
    }
  });
}

function syncToggleUI() {
  const shot = getActiveShot();
  const activeHand = shot?.hand || 'right';

  dom.viewBtns.forEach((b) => {
    const active = b.dataset.view === state.viewMode;
    b.classList.toggle('seg-btn--active', active);
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  dom.handBtns.forEach((b) => {
    const active = b.dataset.hand === activeHand;
    b.classList.toggle('seg-btn--active', active);
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  if (shot) {
    dom.baselineSlider.value = String(shot.baselineAngleDeg);
    dom.baselineVal.textContent =
      Math.abs(shot.baselineAngleDeg) < 0.05
        ? '0.0°'
        : `${shot.baselineAngleDeg > 0 ? '+' : ''}${shot.baselineAngleDeg.toFixed(1)}°`;
  }
  syncResetButton(shot);
}

function syncResetButton(shot) {
  if (!dom.resetMarkersBtn) return;
  if (!shot) {
    dom.resetMarkersBtn.disabled = true;
    return;
  }
  const hasEdits =
    shot.calibrationManuallyEdited ||
    shot.fingersManuallyEdited ||
    !shot.handAuto ||
    Math.abs(shot.baselineAngleDeg) >= 0.05;
  dom.resetMarkersBtn.disabled = !hasEdits;
}

function releaseShotResources(shot) {
  if (!shot) return;
  if (shot.sourceCanvas) {
    shot.sourceCanvas.width = 0;
    shot.sourceCanvas.height = 0;
    shot.sourceCanvas = null;
  }
  shot.sourceRgba = null;
}

async function hashArrayBuffer(buf) {
  if (globalThis.crypto?.subtle?.digest) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fall through to deterministic JS hash
    }
  }
  const bytes = new Uint8Array(buf);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${bytes.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

async function handleUploadedFiles(files) {
  devRestoreGen += 1;
  specLoadGen += 1;
  const gen = state.sessionGen;
  const isDemoOnly = state.shots.length === 1 && state.shots[0].isDemo;
  const wasEmpty = state.shots.length === 0 || isDemoOnly;
  const effectiveCount = isDemoOnly ? 0 : state.shots.length;

  const remaining = Math.max(0, MAX_SHOTS - effectiveCount);
  if (remaining === 0) {
    showToast(`Maximum of ${MAX_SHOTS} photos reached. Remove a shot to add more.`);
    return;
  }

  const seenHashes = new Set(isDemoOnly ? [] : state.shots.map((s) => s.fileHash).filter(Boolean));

  let added = 0;
  let skippedDuplicates = 0;
  let failedCount = 0;
  let lastErrorMsg = '';
  let cappedByMax = false;

  for (let i = 0; i < files.length; i++) {
    if (gen !== state.sessionGen) return;
    if (added >= remaining) {
      cappedByMax = true;
      break;
    }
    const file = files[i];
    try {
      const buf = await file.arrayBuffer();
      if (gen !== state.sessionGen) return;

      const fileHash = await hashArrayBuffer(buf);
      if (gen !== state.sessionGen) return;
      if (seenHashes.has(fileHash)) {
        skippedDuplicates++;
        continue;
      }

      const exif = parseJpegExif(buf);
      const focal35 = exif.focalLengthIn35mm || null;

      const blobUrl = URL.createObjectURL(file);
      let img;
      try {
        img = await loadImageElement(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      if (gen !== state.sessionGen) return;

      if (!img.naturalWidth || !img.naturalHeight) {
        throw new Error('Invalid image dimensions');
      }

      // Cap working canvas at 1800 px max dimension for crisp accuracy + instant mobile speed
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);

      const addResult = addDecodedCanvasAsShot(canvas, focal35, false, false, fileHash);
      if (addResult === true) {
        seenHashes.add(fileHash);
        added++;
      } else {
        if (addResult === 'duplicate') {
          seenHashes.add(fileHash);
          skippedDuplicates++;
        }
        canvas.width = 0;
        canvas.height = 0;
      }
    } catch (err) {
      if (gen !== state.sessionGen) return;
      failedCount++;
      lastErrorMsg = `Could not load ${file.name}: ${err.message}`;
    }
  }

  if (gen !== state.sessionGen) return;
  if (added > 0) {
    trackEvent('photo_uploaded', { count: added, totalShots: state.shots.length });
    if (wasEmpty) {
      dom.workspaceSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  if (failedCount > 0 && added === 0 && skippedDuplicates === 0) {
    showToast(lastErrorMsg);
  } else if (skippedDuplicates > 0 && added === 0) {
    showToast(
      skippedDuplicates === 1
        ? 'Duplicate photo skipped. Please use a different photo for each shot.'
        : `Skipped ${skippedDuplicates} duplicate photos. Please use a different photo for each shot.`,
    );
  } else if (skippedDuplicates > 0 && added > 0) {
    showToast(
      `Added ${added} photo${added > 1 ? 's' : ''} (skipped ${skippedDuplicates} duplicate${skippedDuplicates > 1 ? 's' : ''}).`,
    );
  } else if (failedCount > 0 && added > 0) {
    showToast(`Added ${added} photo${added > 1 ? 's' : ''} (${failedCount} couldn't be loaded).`);
  } else if (cappedByMax) {
    showToast(`Added first ${added} photo${added > 1 ? 's' : ''} (max ${MAX_SHOTS} per session).`);
  } else if (added > 1) {
    const used = state.combinedMetrics?.multiShot?.usedCount ?? state.shots.length;
    showToast(used > 1 ? `Added ${added} photos (averaging ${used} valid shots).` : `Added ${added} photos.`);
  }
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported image format'));
    img.src = src;
  });
}

function createThumbnailDataUrl(srcCanvas) {
  const size = 96;
  const tc = document.createElement('canvas');
  tc.width = size;
  tc.height = size;
  const ctx = tc.getContext('2d');
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const minSide = Math.min(sw, sh);
  const sx = Math.round((sw - minSide) * 0.5);
  const sy = Math.round((sh - minSide) * 0.5);
  ctx.drawImage(srcCanvas, sx, sy, minSide, minSide, 0, 0, size, size);
  try {
    return tc.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

function addDecodedCanvasAsShot(canvas, focalLength35mm = null, isDemo = false, shouldScroll = false, fileHash = null) {
  invalidatePendingCheckout();
  state.savedSpecSession = null;

  if (isDemo || (state.shots.length === 1 && state.shots[0].isDemo)) {
    state.shots.forEach(releaseShotResources);
    state.shots = [];
    state.activeShotId = null;
  }

  if (!isDemo && fileHash && state.shots.some((s) => !s.isDemo && s.fileHash === fileHash)) {
    return 'duplicate';
  }

  if (state.shots.length >= MAX_SHOTS) {
    showToast(`Maximum of ${MAX_SHOTS} photos reached.`);
    return false;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const shot = {
    id: `shot-${state.nextShotSeq++}`,
    isDemo,
    fileHash,
    thumbUrl: createThumbnailDataUrl(canvas),
    sourceCanvas: canvas,
    sourceRgba: imgData.data,
    sourceW: canvas.width,
    sourceH: canvas.height,
    focalLength35mm,

    hand: 'right',
    handAuto: true,
    // For synthetic planar demo, default Z=0; real shots estimate Z dynamically from hand span
    fingerHeightMm: isDemo ? 0 : null,
    baselineAngleDeg: 0,

    calibration: null,
    cardDetected: false,
    cardConfidence: 0,
    cardInfo: null,
    fingerInfo: null,
    calibrationManuallyEdited: false,

    fingers: null,
    fingersManuallyEdited: false,
    silhouetteImg: [],
    metrics: null,
    qualityReport: null,
    lastElapsedMs: 0,
  };

  runFullDetectionForShot(shot);

  state.shots.push(shot);
  state.activeShotId = shot.id;
  state.viewMode = 'original';

  dom.workspaceSection.hidden = false;
  dom.resultsSection.hidden = false;
  if (dom.scanPrescanGuide) dom.scanPrescanGuide.hidden = true;

  syncActiveShotToUI();

  if (shouldScroll) {
    dom.workspaceSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return true;
}

function selectShot(shotId, { restoreTrayFocus = false } = {}) {
  if (!state.shots.some((s) => s.id === shotId)) return;
  state.activeShotId = shotId;
  syncActiveShotToUI({ restoreTrayFocus });
}

function removeShot(shotId, { restoreTrayFocus = false } = {}) {
  const idx = state.shots.findIndex((s) => s.id === shotId);
  if (idx < 0) return;
  invalidatePendingCheckout();
  const [removed] = state.shots.splice(idx, 1);
  releaseShotResources(removed);

  if (state.shots.length === 0) {
    clearAllShots();
    return;
  }

  if (state.activeShotId === shotId) {
    const nextIdx = Math.min(idx, state.shots.length - 1);
    state.activeShotId = state.shots[nextIdx].id;
  }
  syncActiveShotToUI({ restoreTrayFocus });
}

function clearAllShots() {
  devRestoreGen += 1;
  specLoadGen += 1;
  state.sessionGen += 1;
  state.shots.forEach(releaseShotResources);
  state.shots = [];
  state.activeShotId = null;
  state.combinedMetrics = null;
  state.savedSpecSession = null;
  state.trackedResultsReady = false;
  state.trackedGuaranteeUnlocked = false;
  editor.clear();
  dom.workspaceSection.hidden = true;
  dom.resultsSection.hidden = true;
  if (dom.scanPrescanGuide) dom.scanPrescanGuide.hidden = false;
  if (dom.savedSpecBanner) {
    dom.savedSpecBanner.hidden = true;
  }
  if (dom.specSheetBody) {
    dom.specSheetBody.hidden = true;
  }
  if (dom.specSheetToggleBtn) {
    dom.specSheetToggleBtn.setAttribute('aria-expanded', 'false');
  }
  if (dom.edgeDiagnosis) {
    dom.edgeDiagnosis.hidden = true;
    dom.edgeDiagnosis.innerHTML = '';
  }
  syncEdgePreviewNote();
  dom.shotTray.hidden = true;
  dom.shotTrayList.innerHTML = '';
  dom.shotTrayList.dataset.layoutKey = '';
  resetSessionTransientUI();
  resetTurnstileWidget();
  if (dom.turnstileWidget) {
    dom.turnstileWidget.hidden = true;
  }
  syncCaptureSectionMode();
  clearTimeout(devSaveTimer);
  clearDevSession();
  dom.captureSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function runFullDetectionForShot(shot) {
  const t0 = performance.now();

  const cardRes = detectCardQuad(shot.sourceRgba, shot.sourceW, shot.sourceH);

  shot.calibrationManuallyEdited = false;
  shot.fingersManuallyEdited = false;
  shot.cardInfo = cardRes;
  shot.cardDetected = cardRes.detected;
  shot.cardConfidence = cardRes.confidence;
  shot.calibration = buildCardCalibration(cardRes.corners, shot.sourceW, shot.sourceH, shot.focalLength35mm);

  // Fallback guard so calibration/metrics are never left uninitialized if detector returns degenerate geometry
  if (!shot.calibration) {
    shot.cardDetected = false;
    shot.cardConfidence = 0;
    shot.cardInfo = { ...cardRes, detected: false, confidence: 0, method: 'fallback' };
    const ch = Math.min((shot.sourceW * 0.45) / CARD.ASPECT_RATIO, shot.sourceH * 0.46);
    const cw = ch * CARD.ASPECT_RATIO;
    const x0 = (shot.sourceW - cw) * 0.5;
    const y0 = Math.max(8, shot.sourceH * 0.14);
    shot.calibration = buildCardCalibration(
      [
        { x: x0, y: y0 },
        { x: x0 + cw, y: y0 },
        { x: x0 + cw, y: y0 + ch },
        { x: x0, y: y0 + ch },
      ],
      shot.sourceW,
      shot.sourceH,
      shot.focalLength35mm,
    );
  }

  runFingerDetectionForShot(shot, t0);
}

function runFingerDetectionForShot(shot, t0 = performance.now()) {
  if (!shot.calibration) return;

  const fingerRes = detectFingers(shot.sourceRgba, shot.sourceW, shot.sourceH, shot.calibration, {
    handPreference: shot.handAuto ? 'auto' : shot.hand,
    fingerHeightMm: shot.fingerHeightMm,
    baselineAngleDeg: shot.baselineAngleDeg,
  });

  shot.fingerInfo = fingerRes;
  shot.fingers = fingerRes.fingers;
  shot.silhouetteImg = fingerRes.silhouetteImg;
  shot.hand = fingerRes.hand;
  shot.metrics = fingerRes.metrics;
  shot.lastElapsedMs = Math.round(performance.now() - t0);
  shot.qualityReport = computeShotQuality(shot);
}

function recomputeShotMetrics(shot) {
  if (!shot.calibration || !shot.fingers) return;
  shot.metrics = computeFingerMetrics(shot.fingers, shot.calibration, shot.fingerHeightMm, shot.baselineAngleDeg);
  shot.qualityReport = computeShotQuality(shot);
}

function computeShotQuality(shot) {
  return evaluatePhotoQuality({
    calibration: shot.calibration,
    metrics: shot.metrics,
    cardInfo: shot.cardInfo,
    fingerInfo: shot.fingerInfo,
    calibrationManuallyEdited: shot.calibrationManuallyEdited,
    fingersManuallyEdited: shot.fingersManuallyEdited,
    hasExifFocal: Boolean(shot.focalLength35mm),
    baselineAngleDeg: shot.baselineAngleDeg,
  });
}

function syncActiveShotToUI({ restoreTrayFocus = false } = {}) {
  const shot = getActiveShot();
  if (!shot) return;

  syncToggleUI();
  if (dom.baselineDetails && Math.abs(shot.baselineAngleDeg) >= 0.05) {
    dom.baselineDetails.open = true;
  }
  editor.setImage(shot.sourceCanvas, shot.sourceRgba, { render: false });
  editor.setState(
    {
      calibration: shot.calibration,
      fingers: shot.fingers,
      metrics: shot.metrics,
      silhouetteImg: shot.silhouetteImg,
      viewMode: state.viewMode,
    },
    { render: false },
  );
  editor.resizeAndRender();
  recomputeCombinedAndRender({ skipEditorSync: true, restoreTrayFocus });
}

function recomputeCombinedAndRender({ skipEditorSync = false, restoreTrayFocus = false } = {}) {
  const shot = getActiveShot();
  if (!shot) return;

  state.combinedMetrics = combineShotMetrics(state.shots, shot.hand);
  updateStatusBanner(shot);
  syncResetButton(shot);

  if (!skipEditorSync) {
    editor.setState({
      calibration: shot.calibration,
      fingers: shot.fingers,
      metrics: shot.metrics,
      viewMode: state.viewMode,
    });
  }

  renderShotTray({ restoreFocus: restoreTrayFocus });
  renderResults();
  scheduleSaveDevSession();
}

function swapFingerLabels(shot) {
  if (!shot?.fingers) return;
  const f = shot.fingers;
  // Flip left-to-right labels when user toggles Right <-> Left hand
  shot.fingers = {
    index: { ...f.pinky, id: 'index' },
    middle: { ...f.ring, id: 'middle' },
    ring: { ...f.middle, id: 'ring' },
    pinky: { ...f.index, id: 'pinky' },
  };
}

function updateStatusBanner(shot) {
  dom.statusBanner.classList.remove('status-banner--ok', 'status-banner--warn', 'status-banner--bad');

  const shotIdx = state.shots.findIndex((s) => s.id === shot.id) + 1;
  const shotTag = state.shots.length > 1 ? `Shot ${shotIdx}/${state.shots.length} · ` : '';

  const cardReady = shot.cardDetected || shot.calibrationManuallyEdited;
  const fingersReady = Boolean(shot.fingerInfo?.detected) || shot.fingersManuallyEdited;

  if (shot.qualityReport?.unreliable || shot.qualityReport?.grade === 'poor') {
    dom.statusBanner.hidden = false;
    dom.statusBanner.classList.add('status-banner--bad');
    const reason =
      shot.qualityReport.unreliableReasons?.[0] ||
      shot.qualityReport.topTip ||
      "Couldn't find your card and 4 fingers clearly.";
    dom.statusText.textContent = `${shotTag}Couldn't read photo cleanly: ${reason} Retake it or drag the dots into place.`;
  } else if (shot.qualityReport?.grade === 'fair') {
    dom.statusBanner.hidden = false;
    dom.statusBanner.classList.add('status-banner--warn');
    dom.statusText.textContent = `${shotTag}Verify alignment: ${shot.qualityReport.topTip}`;
  } else if (cardReady && fingersReady) {
    dom.statusBanner.hidden = true;
    dom.statusText.textContent = '';
  } else if (cardReady) {
    dom.statusBanner.hidden = false;
    dom.statusBanner.classList.add('status-banner--warn');
    dom.statusText.textContent = `${shotTag}Card ready, but finger contrast was low. Drag the 4 colored markers onto your finger tips.`;
  } else {
    dom.statusBanner.hidden = false;
    dom.statusBanner.classList.add('status-banner--warn');
    dom.statusText.textContent = `${shotTag}Low card contrast: drag the 4 blue corners onto your card edges, or retake with a contrasting card.`;
  }
}

function syncCaptureSectionMode() {
  const realCount = state.shots.filter((s) => !s.isDemo).length;
  const atMaxShots = realCount >= MAX_SHOTS;

  if (dom.addPhotoBtn) dom.addPhotoBtn.disabled = atMaxShots;
  if (dom.addCameraBtn) dom.addCameraBtn.disabled = atMaxShots;
  if (dom.cameraBtn) dom.cameraBtn.disabled = atMaxShots;
  if (dom.uploadBtn) dom.uploadBtn.disabled = atMaxShots;
  if (dom.guaranteeCameraBtn) dom.guaranteeCameraBtn.disabled = atMaxShots;
  if (dom.guaranteeAddPhotoBtn) dom.guaranteeAddPhotoBtn.disabled = atMaxShots;
}

function closeAllPopovers({ except = null } = {}) {
  dom.guaranteeTips?.forEach((tip) => {
    if (tip === except) return;
    tip.classList.remove('guarantee-tip--open');
    const btn = tip.querySelector('.guarantee-ref');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
  if (dom.baselineTip && dom.baselineTip !== except) {
    dom.baselineTip.classList.remove('baseline-tip--open');
    dom.baselineTipBtn?.setAttribute('aria-expanded', 'false');
  }
  if (dom.poseHint && dom.poseHint !== except) {
    dom.poseHint.classList.remove('pose-hint--open');
    dom.poseHintBtn?.setAttribute('aria-expanded', 'false');
  }
  if (dom.qualityBadgeWrap && dom.qualityBadgeWrap !== except) {
    dom.qualityBadgeWrap.classList.remove('quality-badge-wrap--open');
    dom.qualityBadge?.setAttribute('aria-expanded', 'false');
  }
  const originEl = document.querySelector('.header-origin');
  if (originEl && originEl !== except) {
    originEl.classList.remove('header-origin--open');
  }
  closeAllShotGradeTips({ except });
}

function closeAllShotGradeTips({ except = null } = {}) {
  dom.shotTrayList?.querySelectorAll('.shot-card__grade-wrap--open').forEach((wrap) => {
    if (wrap === except) return;
    wrap.classList.remove('shot-card__grade-wrap--open');
    const btn = wrap.querySelector('.shot-card__grade');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
}

function positionShotGradeTip(wrap) {
  if (!wrap || window.innerWidth <= 600) {
    wrap?.classList.remove('shot-card__grade-wrap--align-right');
    return;
  }
  const rect = wrap.getBoundingClientRect();
  const estimatedTipWidth = Math.min(260, window.innerWidth * 0.78);
  const wouldClipRight = rect.left + estimatedTipWidth > window.innerWidth - 16;
  const hasRoomOnLeft = rect.right - estimatedTipWidth >= 16;
  wrap.classList.toggle('shot-card__grade-wrap--align-right', wouldClipRight && hasRoomOnLeft);
}

function renderShotTray({ restoreFocus = false } = {}) {
  syncCaptureSectionMode();
  if (!state.shots.length) {
    dom.shotTray.hidden = true;
    dom.shotTrayList.innerHTML = '';
    dom.shotTrayList.dataset.layoutKey = '';
    return;
  }

  dom.shotTray.hidden = false;
  const ms = state.combinedMetrics?.multiShot;
  const statusById = new Map((ms?.shotStatuses || []).map((st) => [st.id, st]));

  const isDemoOnly = state.shots.length === 1 && state.shots[0].isDemo;
  const layoutKey = state.shots.map((s) => s.id).join(',');

  const GRADE_LABELS = { great: 'Great!', good: 'Good', fair: 'Fair', poor: 'Poor' };

  const escapeHtml = (str) =>
    String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const buildGradeTipHtml = (shot, st, qualityGrade, qualityLabel, errLabel) => {
    if (qualityGrade === 'great' && !st?.isOutlier) {
      return '<p>This shot is great! No adjustments needed.</p>';
    }

    const notes = [];
    const report = shot.qualityReport;
    if (st?.isOutlier) {
      notes.push(`Outlier (${formatVal(st.outlierDiffMm)}): differs noticeably from your other shots.`);
    }
    if (report?.checks?.length) {
      for (const c of report.checks) {
        if (c.status === 'bad' || c.status === 'warn') {
          notes.push(`${c.label}: ${c.tip}`);
        }
      }
    }
    if (!notes.length && report?.unreliableReasons?.length) {
      notes.push(...report.unreliableReasons);
    }
    if (!notes.length && report?.topTip) {
      notes.push(report.topTip);
    }
    if (!notes.length) {
      notes.push('Hold the phone flat ~1.5 ft above the table with strong card contrast for a Great! rating.');
    }

    const headLabel =
      qualityGrade === 'poor' ? `${qualityLabel} · Low confidence` : `${qualityLabel} · Est. ${errLabel}`;
    const itemsHtml = notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('');
    return `<strong>${escapeHtml(headLabel)}</strong><ul>${itemsHtml}</ul>`;
  };

  const shotViewModels = state.shots.map((shot, i) => {
    const isActive = shot.id === state.activeShotId;
    const st = statusById.get(shot.id);
    const errMm = shot.qualityReport?.estimatedErrorMm ?? 1.2;
    const errLabel = `±${errMm.toFixed(1)} mm`;
    const handLabel = shot.hand === 'left' ? 'Left' : 'Right';
    const subText = `${errLabel} · ${handLabel}`;

    const rawGrade = shot.qualityReport?.grade;
    const qualityGrade =
      st?.unreliable || shot.qualityReport?.unreliable || rawGrade === 'poor'
        ? 'poor'
        : rawGrade === 'fair'
          ? 'fair'
          : rawGrade === 'good'
            ? 'good'
            : 'great';
    const qualityLabel = GRADE_LABELS[qualityGrade];
    const gradeTipHtml = buildGradeTipHtml(shot, st, qualityGrade, qualityLabel, errLabel);

    let warnCls = '';
    let badgeText = '';
    let badgeBad = false;
    if (st?.unreliable) {
      warnCls = 'shot-card--bad';
      badgeText = state.shots.length > 1 ? 'Low conf. (excluded)' : 'Low confidence';
      badgeBad = true;
    } else if (st?.isOutlier) {
      warnCls = 'shot-card--warn';
      badgeText = `Outlier (${formatVal(st.outlierDiffMm)})`;
    }

    return {
      shot,
      index: i,
      isActive,
      subText,
      qualityGrade,
      qualityLabel,
      gradeTipHtml,
      warnCls,
      badgeText,
      badgeBad,
    };
  });

  if (dom.shotTrayList.dataset.layoutKey === layoutKey) {
    // Reconcile existing card nodes in place so live drags or blur/change commits never detach clicked elements
    for (const vm of shotViewModels) {
      const cardEl = dom.shotTrayList.querySelector(`[data-shot-id="${vm.shot.id}"]`);
      if (!cardEl) continue;
      cardEl.classList.toggle('shot-card--active', vm.isActive);
      cardEl.classList.toggle('shot-card--q-great', vm.qualityGrade === 'great');
      cardEl.classList.toggle('shot-card--q-good', vm.qualityGrade === 'good');
      cardEl.classList.toggle('shot-card--q-fair', vm.qualityGrade === 'fair');
      cardEl.classList.toggle('shot-card--q-poor', vm.qualityGrade === 'poor');
      cardEl.classList.toggle('shot-card--bad', vm.warnCls === 'shot-card--bad');
      cardEl.classList.toggle('shot-card--warn', vm.warnCls === 'shot-card--warn');
      const selectBtn = cardEl.querySelector('.shot-card__select');
      if (selectBtn) {
        if (vm.isActive) selectBtn.setAttribute('aria-current', 'true');
        else selectBtn.removeAttribute('aria-current');
      }

      const gradeEl = cardEl.querySelector('.shot-card__grade');
      if (gradeEl) {
        gradeEl.className = `shot-card__grade shot-card__grade--${vm.qualityGrade}`;
        if (gradeEl.textContent !== vm.qualityLabel) gradeEl.textContent = vm.qualityLabel;
      }

      const tipEl = cardEl.querySelector('.shot-card__grade-tip');
      if (tipEl && tipEl.innerHTML !== vm.gradeTipHtml) {
        tipEl.innerHTML = vm.gradeTipHtml;
      }

      const subEl = cardEl.querySelector('.shot-card__sub');
      if (subEl && subEl.textContent !== vm.subText) subEl.textContent = vm.subText;

      const metaEl = cardEl.querySelector('.shot-card__meta');
      let badgeEl = metaEl?.querySelector('.shot-card__badge');
      if (vm.badgeText) {
        if (!badgeEl && metaEl) {
          badgeEl = document.createElement('span');
          metaEl.appendChild(badgeEl);
        }
        if (badgeEl) {
          badgeEl.className = vm.badgeBad ? 'shot-card__badge shot-card__badge--bad' : 'shot-card__badge';
          if (badgeEl.textContent !== vm.badgeText) badgeEl.textContent = vm.badgeText;
        }
      } else if (badgeEl) {
        badgeEl.remove();
      }
    }
  } else {
    const trayHadFocus = restoreFocus && dom.shotTrayList.contains(document.activeElement);
    const cardsHtml = shotViewModels
      .map((vm) => {
        const badgeHtml = vm.badgeText
          ? `<span class="shot-card__badge${vm.badgeBad ? ' shot-card__badge--bad' : ''}">${vm.badgeText}</span>`
          : '';
        return `
          <div class="shot-card shot-card--q-${vm.qualityGrade} ${vm.isActive ? 'shot-card--active' : ''} ${vm.warnCls}" role="listitem" data-shot-id="${vm.shot.id}">
            <div class="shot-card__grade-wrap">
              <button type="button" class="shot-card__grade shot-card__grade--${vm.qualityGrade}" aria-expanded="false" aria-describedby="shot-tip-${vm.shot.id}">${vm.qualityLabel}</button>
              <div id="shot-tip-${vm.shot.id}" class="shot-card__grade-tip" role="tooltip">${vm.gradeTipHtml}</div>
            </div>
            <button type="button" class="shot-card__select" data-select-shot="${vm.shot.id}"${vm.isActive ? ' aria-current="true"' : ''}>
              <img class="shot-card__thumb" src="${vm.shot.thumbUrl}" alt="Shot ${vm.index + 1}" />
              <span class="shot-card__meta">
                <span class="shot-card__title">Shot ${vm.index + 1}</span>
                <span class="shot-card__sub">${vm.subText}</span>
                ${badgeHtml}
              </span>
            </button>
            <button type="button" class="shot-card__remove" data-remove-shot="${vm.shot.id}" aria-label="Remove Shot ${vm.index + 1}" title="Remove photo">×</button>
          </div>
        `;
      })
      .join('');

    dom.shotTrayList.innerHTML = cardsHtml;
    dom.shotTrayList.dataset.layoutKey = layoutKey;

    // Bind click handlers on sibling shot select buttons, quality grade tips, & remove buttons
    dom.shotTrayList.querySelectorAll('[data-select-shot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectShot(btn.dataset.selectShot, { restoreTrayFocus: true });
      });
    });

    dom.shotTrayList.querySelectorAll('.shot-card__grade-wrap').forEach((wrap) => {
      const gradeBtn = wrap.querySelector('.shot-card__grade');
      if (!gradeBtn) return;
      wrap.addEventListener('mouseenter', () => positionShotGradeTip(wrap));
      gradeBtn.addEventListener('focus', () => positionShotGradeTip(wrap));
      gradeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !wrap.classList.contains('shot-card__grade-wrap--open');
        closeAllPopovers({ except: willOpen ? wrap : null });
        if (willOpen) positionShotGradeTip(wrap);
        wrap.classList.toggle('shot-card__grade-wrap--open', willOpen);
        gradeBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
    });

    dom.shotTrayList.querySelectorAll('[data-remove-shot]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeShot(btn.dataset.removeShot, { restoreTrayFocus: true });
      });
    });

    if (trayHadFocus && state.activeShotId) {
      dom.shotTrayList.querySelector(`[data-select-shot="${state.activeShotId}"]`)?.focus({ preventScroll: true });
    }
  }

  // Nudge bar copy
  const count = state.shots.length;
  const usedCount = ms?.usedCount ?? count;
  const pillDone = usedCount >= RECOMMENDED_SHOTS;
  const pillText = isDemoOnly
    ? 'Sample Demo'
    : ms?.hasUnreliableShots
      ? `${usedCount} / ${RECOMMENDED_SHOTS} valid${pillDone ? ' ✓' : ''}`
      : `${count} / ${RECOMMENDED_SHOTS} photos${pillDone ? ' ✓' : ''}`;

  const bilateralLabel = ms?.isBilateral ? ' Left & Right' : '';
  let nudgeMsg;
  if (isDemoOnly) {
    nudgeMsg = `Select 1–${MAX_SHOTS} real photos of your hand (or both hands) to measure your exact offsets.`;
  } else if (ms?.unreliable) {
    nudgeMsg = "Couldn't read your card and 4 fingers clearly. Retake a photo above, or drag the dots into place.";
  } else if (ms?.hasUnreliableShots) {
    const excluded = Math.max(1, count - ms.usedCount);
    nudgeMsg = `${ms.usedCount} of ${count} photos used (${excluded} unclear photo${excluded === 1 ? '' : 's'} excluded). Remove the flagged photo${excluded === 1 ? '' : 's'} or drag ${excluded === 1 ? 'its' : 'their'} dots into place.`;
  } else if (usedCount === 1) {
    nudgeMsg =
      'Instant result ready! For tighter accuracy, lift your hand, relax, and add 2 more photos (or your other hand) to average out variation.';
  } else if (usedCount === 2) {
    nudgeMsg = `Averaging 2${bilateralLabel} photos. Add 1 more (3 total) to double-check your fit and catch any bad angle.`;
  } else {
    nudgeMsg = '';
  }

  const pillCls = isDemoOnly ? '' : pillDone ? 'shot-tray__pill--done' : 'shot-tray__pill--warn';
  if (dom.shotTrayPill) {
    dom.shotTrayPill.className = pillCls ? `shot-tray__pill ${pillCls}` : 'shot-tray__pill';
    dom.shotTrayPill.textContent = pillText;
  }
  if (dom.shotTrayNudge) {
    dom.shotTrayNudge.hidden = !nudgeMsg;
    dom.shotTrayNudge.textContent = nudgeMsg || '';
  }

  // Optional, dismissible non-error tip nudging the user to include the other hand when all shots are the same hand
  if (dom.shotTrayHandTip) {
    const validRealShots = state.shots.filter(
      (s) => !s.isDemo && !s.qualityReport?.unreliable && !statusById.get(s.id)?.unreliable,
    );
    const hasLeft = validRealShots.some((s) => s.hand === 'left');
    const hasRight = validRealShots.some((s) => s.hand === 'right');
    const singleHandOnly = validRealShots.length > 0 && hasLeft !== hasRight && !ms?.isBilateral;
    const showHandTip =
      !state.handTipDismissed && !isDemoOnly && singleHandOnly && usedCount >= 1 && state.shots.length < MAX_SHOTS;

    dom.shotTrayHandTip.hidden = !showHandTip;
    if (showHandTip) {
      const otherHand = hasRight ? 'left' : 'right';
      if (dom.shotTrayHandTip.dataset.tipKey !== otherHand) {
        dom.shotTrayHandTip.dataset.tipKey = otherHand;
        dom.shotTrayHandTip.innerHTML = `
          <span class="shot-tray__hand-tip-copy">
            <strong>Tip:</strong> Add a <strong>${otherHand} hand</strong> photo too to custom-mold each side of your double-sided block.
          </span>
          <button type="button" class="shot-tray__hand-tip-close" id="shot-tray-hand-tip-close" aria-label="Dismiss tip" title="Dismiss">×</button>
        `;
        document.getElementById('shot-tray-hand-tip-close')?.addEventListener('click', () => {
          state.handTipDismissed = true;
          dom.shotTrayHandTip.hidden = true;
        });
      }
    } else if (dom.shotTrayHandTip.dataset.tipKey) {
      dom.shotTrayHandTip.dataset.tipKey = '';
      dom.shotTrayHandTip.innerHTML = '';
    }
  }
}

function syncEdgePreviewNote() {
  if (dom.edgePreviewNote) {
    const isSavedSession = Boolean(state.savedSpecSession && state.shots.length === 0);
    dom.edgePreviewNote.textContent = isSavedSession
      ? '1:1 scale · loaded from your saved hand profile'
      : '1:1 scale · updates as you drag';
  }
  const sublabel = dom.specSheetToggleBtn?.querySelector('.spec-sheet-toggle__sublabel');
  if (sublabel && dom.specSheetBody) {
    sublabel.textContent = dom.specSheetBody.hidden ? 'View Full Measurements' : 'Hide Measurements';
  }
}

function renderEdgeDiagnosis(metrics, isUnreliable) {
  if (!dom.edgeDiagnosis) return;
  if (isUnreliable || !metrics?.offsetsFromMiddleMm) {
    dom.edgeDiagnosis.hidden = true;
    dom.edgeDiagnosis.innerHTML = '';
    return;
  }

  const offs = metrics.offsetsFromMiddleMm;
  const candidates = ['pinky', 'index', 'ring']
    .map((id) => ({
      id,
      label: FINGER_META[id]?.label?.toLowerCase() || id,
      dropMm: Number.isFinite(offs[id]) ? -offs[id] : 0,
    }))
    .filter((f) => f.dropMm >= 1.0)
    .sort((a, b) => b.dropMm - a.dropMm);

  if (candidates.length === 0) {
    dom.edgeDiagnosis.innerHTML =
      'Your fingers sit unusually level across your half-crimp. Your custom <strong>Unlevel Alpha</strong> still matches your exact millimeter pad widths and micro-offsets.';
    dom.edgeDiagnosis.hidden = false;
    return;
  }

  const primary = candidates[0];
  const secondary = candidates[1] && candidates[1].dropMm >= 3.0 ? candidates[1] : null;
  const primaryText = `Your <strong>${primary.label} sits ${primary.dropMm.toFixed(1)} mm below</strong> your middle finger`;
  const secondaryText = secondary
    ? ` (and your ${secondary.label} sits <strong>${secondary.dropMm.toFixed(1)} mm below</strong>)`
    : '';

  dom.edgeDiagnosis.innerHTML = `${primaryText}${secondaryText}. On a flat edge, your ring and middle pulleys absorb that gap on every pull. Your custom Unlevel Alpha steps each pad to match.`;
  dom.edgeDiagnosis.hidden = false;
}

function renderResults() {
  const shot = getActiveShot();
  const m = state.combinedMetrics;
  const isSavedSession = Boolean(state.savedSpecSession && state.shots.length === 0);
  if ((!shot && !isSavedSession) || !m) return;

  const ms = m.multiShot;
  const hand = ms?.hand || shot?.hand || 'right';

  if (dom.savedSpecBanner) {
    dom.savedSpecBanner.hidden = !isSavedSession;
  }
  syncEdgePreviewNote();

  // Results subtitle reflects multi-shot consensus, saved profile, or unreliable warning (hidden for single photo)
  let subtitleMsg = '';
  if (ms?.unreliable) {
    subtitleMsg = isSavedSession
      ? SITE_CONFIG.ORDERING_ENABLED
        ? "We couldn't get a clean read from this saved scan. Snap fresh photos above before ordering."
        : "We couldn't get a clean read from this saved scan. Snap fresh photos above before joining the waitlist."
      : "Couldn't get a clean read on this photo. Drag the dots into place above or retake it.";
  } else if (isSavedSession) {
    subtitleMsg =
      ms && ms.shotCount > 1
        ? `Loaded from your saved ${ms.shotCount}-photo profile`
        : 'Loaded from your saved hand profile';
  } else if (ms && ms.usedCount > 1) {
    subtitleMsg = 'Averaged across all your photos';
  }
  dom.resultsSubtitle.textContent = subtitleMsg;
  dom.resultsSubtitle.hidden = !subtitleMsg;
  if (activeProduct === 'alpha') alphaController?.setHandSpec(currentHandSpec(), { isExample: isDemoOnlySession() });
  syncOrderCardSubtitle();
  if (!checkoutInFlight) {
    resetCheckoutButton();
  }
  updateBatchCountdownDisplay();

  // Finger spec cards
  const order = hand === 'left' ? ['pinky', 'ring', 'middle', 'index'] : ['index', 'middle', 'ring', 'pinky'];
  dom.specCardsGrid.innerHTML = order
    .map((id) => {
      const meta = FINGER_META[id];
      const off = m.offsetsFromMiddleMm[id];
      const w = m.widthsMm[id];
      const spreadVal = ms?.perFingerSpreadMm?.[id];
      const spreadHtml =
        ms && ms.shotCount > 1 && id !== 'middle' && Number.isFinite(spreadVal)
          ? `<span class="spec-card__spread" title="Cross-photo standard deviation">±${formatVal(spreadVal)}</span>`
          : '';
      return `
        <div class="spec-card spec-card--${id}">
          <div class="spec-card__top">
            <span class="spec-card__dot"></span>
            <span class="spec-card__name">${meta.label}</span>
          </div>
          <div class="spec-card__value">${formatVal(off, true)}</div>
          <div class="spec-card__sub">Step from middle${spreadHtml}</div>
          <div class="spec-card__width">Pad width: <strong>${formatVal(w)}</strong></div>
        </div>
      `;
    })
    .join('');

  // Center spacing & span summary
  const sp = m.centerSpacingMm;
  dom.spacingSummary.innerHTML = `
    <div class="metric-pill">
      <span>Total 4-Finger Span</span>
      <strong>${formatVal(m.totalSpanMm)}</strong>
      <small>Outer edge to outer edge</small>
    </div>
    <div class="metric-pill">
      <span>Index – Middle</span>
      <strong>${formatVal(sp.indexToMiddle)}</strong>
      <small>Center-to-center spacing</small>
    </div>
    <div class="metric-pill">
      <span>Middle – Ring</span>
      <strong>${formatVal(sp.middleToRing)}</strong>
      <small>Center-to-center spacing</small>
    </div>
    <div class="metric-pill">
      <span>Ring – Pinky</span>
      <strong>${formatVal(sp.ringToPinky)}</strong>
      <small>Center-to-center spacing</small>
    </div>
  `;

  // Live scaled SVG ergonomic edge profile & personalized biomechanical diagnosis
  renderEdgePreviewSvg(dom.edgePreviewContainer, m, hand);
  if (atlasController) {
    atlasController.setMetrics(m);
  }
  renderEdgeDiagnosis(m, Boolean(ms ? ms.unreliable : shot?.qualityReport?.unreliable));

  // Photo Quality & Repeatability diagnostics
  renderQualityReport(shot, ms);

  // Live Perfect-Fit Guarantee eligibility indicator & nudge
  renderGuaranteeStatus(ms);

  setOrderCardNote('');
  if (!isCheckoutBlocked()) {
    ensureTurnstileWidget();
    if (!isSavedSession && !state.trackedResultsReady) {
      state.trackedResultsReady = true;
      trackEvent('results_ready', {
        shots: state.shots.length || ms?.shotCount || 1,
        isBilateral: Boolean(ms?.isBilateral),
      });
    }
  } else if (dom.turnstileWidget) {
    dom.turnstileWidget.hidden = true;
  }
}

function renderGuaranteeStatus(ms) {
  if (!dom.orderGuarantee || !dom.orderGuaranteePill || !dom.orderGuaranteeText) return;

  const isSavedSession = Boolean(state.savedSpecSession && state.shots.length === 0);
  const isDemoOnly = !isSavedSession && state.shots.length > 0 && state.shots.every((s) => s.isDemo);
  const statusById = new Map((ms?.shotStatuses || []).map((st) => [st.id, st]));

  let highQualityCount = 0;
  let realShotCount = 0;
  let outlierCount = 0;
  let hasLeft = false;
  let hasRight = false;

  if (isSavedSession) {
    realShotCount = Math.max(1, Number(ms?.shotCount || 1));
    highQualityCount = ms?.unreliable ? 0 : Math.max(0, Number(ms?.highQualityCount || 0));
    hasLeft = Number(ms?.leftCount || 0) > 0 || ms?.hand === 'left';
    hasRight = Number(ms?.rightCount || 0) > 0 || ms?.hand === 'right';
  } else {
    for (const s of state.shots) {
      if (s.isDemo) continue;
      realShotCount += 1;
      const st = statusById.get(s.id);
      const grade = s.qualityReport?.grade;
      const isGoodOrGreat = !s.qualityReport?.unreliable && !st?.unreliable && (grade === 'great' || grade === 'good');
      if (isGoodOrGreat && st?.isOutlier) {
        outlierCount += 1;
      } else if (isGoodOrGreat) {
        highQualityCount += 1;
      }
    }
    const validRealShots = state.shots.filter(
      (s) => !s.isDemo && !s.qualityReport?.unreliable && !statusById.get(s.id)?.unreliable,
    );
    hasLeft = validRealShots.some((s) => s.hand === 'left');
    hasRight = validRealShots.some((s) => s.hand === 'right');
  }

  const unlocked = !isDemoOnly && highQualityCount >= RECOMMENDED_SHOTS;
  dom.orderGuarantee.classList.toggle('order-guarantee--unlocked', unlocked);
  dom.orderGuarantee.classList.toggle('order-guarantee--pending', !unlocked);

  const hasBothHands = Boolean(ms?.isBilateral) || (hasLeft && hasRight);
  const singleHandOnly = (isSavedSession ? !ms?.unreliable : hasLeft || hasRight) && !hasBothHands;
  const showGuaranteeHandTip = !isDemoOnly && singleHandOnly && state.shots.length < MAX_SHOTS;

  const needsMorePhotos = isDemoOnly || highQualityCount < RECOMMENDED_SHOTS || !hasBothHands;
  if (dom.orderGuaranteeActions) {
    dom.orderGuaranteeActions.hidden = !needsMorePhotos || state.shots.length >= MAX_SHOTS;
  }

  // Optional other-hand tip inside the guarantee box when only one hand has been uploaded
  if (dom.orderGuaranteeHandTip) {
    dom.orderGuaranteeHandTip.hidden = !showGuaranteeHandTip;
    if (showGuaranteeHandTip) {
      const otherHand = hasRight ? 'left' : 'right';
      dom.orderGuaranteeHandTip.innerHTML = isSavedSession
        ? `
          <span class="shot-tray__pill">Optional Tip</span>
          <span>Want separate Left &amp; Right sides? Because photos stay on your device, start a fresh scan in Step 1 including both your ${hasRight ? 'right' : 'left'} and <strong>${otherHand} hand</strong>.</span>
        `
        : `
          <span class="shot-tray__pill">Optional Tip</span>
          <span>Want an even better fit? Add a photo of your <strong>${otherHand} hand</strong> so we can custom-mold each side of your block to that exact hand.</span>
        `;
    } else {
      dom.orderGuaranteeHandTip.innerHTML = '';
    }
  }

  if (isDemoOnly) {
    dom.orderGuaranteePill.textContent = `Demo · 0 / ${RECOMMENDED_SHOTS} Photos`;
    dom.orderGuaranteeText.textContent =
      'Measure your real hand with 3+ high-quality photos (rated Good or Great) to qualify for our Perfect-Fit Reprint Guarantee. Breakage under normal climbing load is always covered.';
    return;
  }

  if (unlocked) {
    if (!isSavedSession && !state.trackedGuaranteeUnlocked) {
      state.trackedGuaranteeUnlocked = true;
      trackEvent('guarantee_unlocked', {
        highQualityShots: highQualityCount,
        totalShots: realShotCount,
        isBilateral: hasBothHands,
      });
    }
    dom.orderGuaranteePill.textContent = `✓ Qualified (${highQualityCount} High-Quality Photos)`;
    dom.orderGuaranteeText.textContent =
      activeProduct === 'atlas'
        ? "If your custom Atlas Hangboard doesn't feel quite right within 30 days, send us a quick photo of your hand on the stepped holds and we'll adjust your profile for one free reprint. If it ever breaks under normal climbing load, we'll replace it."
        : "If your custom Unlevel Alpha doesn't feel quite right within 30 days, send us a quick photo of your hand on the block and we'll adjust your profile for one free reprint (matching Insert Kits included if ordered). If it ever breaks under normal climbing load, we'll replace it.";
    return;
  }

  const needed = Math.max(1, RECOMMENDED_SHOTS - highQualityCount);
  const lowQualityCount = Math.max(0, realShotCount - highQualityCount - outlierCount);
  dom.orderGuaranteePill.textContent = `${highQualityCount} / ${RECOMMENDED_SHOTS} High-Quality Photos`;

  if (isSavedSession) {
    dom.orderGuaranteeText.textContent =
      'Because your original photos never left your device, qualifying for our Perfect-Fit Reprint Guarantee requires starting a fresh 3+ photo scan in Step 1 (which replaces this loaded profile). Breakage under normal climbing load is always covered.';
    return;
  }

  const hintParts = [];
  if (outlierCount > 0) {
    hintParts.push(
      `${outlierCount} photo${outlierCount === 1 ? ' was' : 's were'} flagged as an outlier: verify handles or remove ${outlierCount === 1 ? 'it' : 'them'}`,
    );
  }
  if (lowQualityCount > 0) {
    hintParts.push(
      `${lowQualityCount} current photo${lowQualityCount === 1 ? ' needs' : 's need'} better clarity or handle verification`,
    );
  }
  const qualityHint = hintParts.length ? ` (${hintParts.join('; ')}.)` : '';
  if (state.shots.length >= MAX_SHOTS) {
    dom.orderGuaranteeText.textContent = `Maximum ${MAX_SHOTS} photos reached. Remove or verify an existing photo to qualify for our Free Perfect-Fit Reprint Guarantee.${qualityHint} Breakage under normal climbing load is already covered.`;
  } else {
    dom.orderGuaranteeText.textContent = `Snap ${needed} quick extra angle${needed === 1 ? '' : 's'} (~15s) to average out camera tilt to ±1 mm and qualify for our Free Perfect-Fit Reprint Guarantee.${qualityHint} Breakage under normal climbing load is already covered.`;
  }
}

function renderQualityReport(shot, ms) {
  const report = shot?.qualityReport || null;
  if (!report && !ms) return;

  const isSavedSession = Boolean(ms?.isSavedSpec && !shot);
  const isMulti = Boolean(ms && (ms.shotCount > 1 || isSavedSession));
  const isUnreliable = Boolean(ms ? ms.unreliable : report?.unreliable);
  const errMm = isMulti ? ms.combinedErrorMm : report.estimatedErrorMm;
  const grade = isMulti ? ms.grade : report.grade;
  const gradeLabel = isMulti ? ms.gradeLabel : report.gradeLabel;

  // Toggle big red low-confidence banner + dim unreliable spec sheet
  if (dom.unreliableBanner) {
    dom.unreliableBanner.hidden = !isUnreliable;
    if (isUnreliable && dom.unreliableBannerText) {
      const reasons = (ms?.unreliableReasons?.length ? ms.unreliableReasons : report?.unreliableReasons) || [];
      const why = reasons.length ? `${reasons.join(' ')} ` : '';
      dom.unreliableBannerText.textContent = isSavedSession
        ? SITE_CONFIG.ORDERING_ENABLED
          ? `${why}We couldn't get a clean read from this saved scan. Snap a fresh overhead photo above before ordering.`
          : `${why}We couldn't get a clean read from this saved scan. Snap a fresh overhead photo above before joining the waitlist.`
        : `${why}Retake a flat overhead photo above, or drag the blue card corners and colored finger dots into place.`;
    }
  }
  dom.resultsSection.classList.toggle('results-panel--unreliable', isUnreliable);

  const errStr = `±${errMm.toFixed(1)} mm`;

  dom.qualityBadge.className = `quality-badge quality-badge--${grade}`;
  if (isUnreliable) {
    dom.qualityBadgeText.textContent = isSavedSession ? 'Unclear Scan · Rescan Needed' : 'Unclear Scan · Check Dots';
  } else if (isSavedSession) {
    dom.qualityBadgeText.textContent =
      ms.shotCount > 1
        ? `${ms.shotCount} saved shots · Est. ${errStr} · ${gradeLabel}`
        : `Saved profile · Est. ${errStr} · ${gradeLabel}`;
  } else {
    dom.qualityBadgeText.textContent =
      isMulti && ms.usedCount > 1
        ? `${ms.usedCount} shots · Est. ${errStr} · ${gradeLabel}`
        : `Est. ${errStr} · ${gradeLabel}`;
  }

  if (dom.qualityBadgeTip) {
    const escapeHtml = (str) =>
      String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const title = isUnreliable ? 'Unclear Photo Read' : `Estimated Accuracy: ${errStr} (${gradeLabel})`;

    let meaning;
    if (isUnreliable) {
      meaning = isSavedSession
        ? "We couldn't get a clean read from this saved scan. Start a fresh scan above."
        : "We couldn't get a clean read on this photo. Retake it or drag the dots into place above.";
    } else if (errMm <= 1.1) {
      meaning = `Your finger measurements are estimated within ${errStr} of your true half-crimp, smaller than the natural squish of your fingertip pads (~1–2 mm).`;
    } else if (errMm <= 1.8) {
      meaning = `Your finger measurements are estimated within ${errStr} of your true half-crimp, well within the natural squish of your fingertip pads (~1–2 mm).`;
    } else {
      meaning = isSavedSession
        ? `Current accuracy is ${errStr}. Scanning 3+ flat overhead photos above will tighten this.`
        : `Current accuracy is ${errStr}. Adding more flat overhead photos or tweaking the dots above will tighten this.`;
    }

    const bullets = [];
    if (isMulti && ms.usedCount > 1) {
      const handSummary = ms.isBilateral
        ? `${ms.leftCount} Left + ${ms.rightCount} Right bilateral average`
        : `${ms.usedCount} of ${ms.shotCount} photos averaged`;
      bullets.push(`Photos combined: ${handSummary}.`);
      if (Number.isFinite(ms.repeatabilityMm)) {
        bullets.push(`Cross-shot agreement: ±${ms.repeatabilityMm.toFixed(1)} mm measured spread between shots.`);
      }
      if (ms.hasUnreliableShots) {
        bullets.push('Low-confidence photo(s) were automatically excluded from the average.');
      } else if (ms.hasOutliers) {
        bullets.push('An outlier shot was automatically downweighted so it cannot skew your block.');
      }
    } else {
      bullets.push(
        isSavedSession
          ? 'Single-photo saved profile: scanning 3+ flat overhead shots in Step 1 averages out hand pose variation and shrinks ±mm.'
          : 'Single-photo estimate: adding 3+ flat overhead shots averages out hand pose variation and shrinks ±mm.',
      );
    }
    bullets.push(
      'Tolerance combines card calibration lock, camera angle, overhead height (parallax), and cross-shot agreement.',
    );

    const bulletsHtml = bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
    dom.qualityBadgeTip.innerHTML = `
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(meaning)}</p>
      <ul>${bulletsHtml}</ul>
      <div class="quality-badge__tip-scale">Great ≤1.1 mm · Good ≤1.8 mm · Fair ≤3.0 mm</div>
    `;
  }
}

let toastTimer = null;
function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.add('toast--visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('toast--visible'), 2600);
}

init();
