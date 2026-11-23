import { CARD, FINGER_META, PARALLAX_PRESETS, RULER_DEFAULTS } from './config.js';
import { initAdSlots, trackEvent } from './analytics.js';
import { parseJpegExif } from './cv/exif.js';
import { buildCardCalibration, buildRulerCalibration } from './cv/homography.js';
import { detectCardQuad } from './cv/cardDetector.js';
import { detectRulerEdge } from './cv/rulerDetector.js';
import { detectCalibrationAuto } from './cv/autoDetector.js';
import { computeFingerMetrics, detectFingers } from './cv/fingerDetector.js';
import { evaluatePhotoQuality } from './cv/qualityScore.js';
import { renderSampleDemoCanvas } from './cv/sampleGenerator.js';
import { CanvasEditor } from './ui/canvasEditor.js';
import { CameraModal } from './ui/cameraModal.js';
import { renderEdgePreviewSvg } from './ui/edgePreview.js';
import {
  downloadSpecCardPng,
  downloadTextFile,
  formatOpenScad,
  formatSpecJson,
  formatSpecText,
  formatVal,
} from './ui/exporter.js';

/**
 * MeasureMyCrimp — Main application controller.
 * 100% client-side static web app: photo decoding, card/ruler calibration,
 * hand silhouette detection, parallax correction, and spec exports.
 */

const state = {
  modePreference: 'auto', // 'auto' | 'card' | 'ruler'
  mode: 'card', // active resolved mode: 'card' | 'ruler'
  autoDetectedMode: false,
  unit: 'mm', // 'mm' | 'in'
  viewMode: 'original', // 'original' | 'rectified'
  hand: 'right', // 'right' | 'left'
  handAuto: true,

  rulerDistMm: RULER_DEFAULTS.DISTANCE_MM,
  fingerHeightMm: PARALLAX_PRESETS['half-crimp'].heightMm,
  baselineAngleDeg: 0,
  focalLength35mm: null,

  sourceCanvas: null,
  sourceRgba: null,
  sourceW: 0,
  sourceH: 0,

  calibration: null,
  cardDetected: false,
  cardConfidence: 0,
  cardInfo: null,
  rulerEdgeDetected: false,
  rulerScaleDetected: false,
  rulerInfo: null,
  fingerInfo: null,
  calibrationManuallyEdited: false,

  fingers: null,
  fingersManuallyEdited: false,
  silhouetteImg: [],
  metrics: null,
  lastElapsedMs: 0,
};

// DOM references
const dom = {
  unitBtns: document.querySelectorAll('[data-unit]'),
  modeBtns: document.querySelectorAll('[data-mode]'),
  viewBtns: document.querySelectorAll('[data-view]'),
  handBtns: document.querySelectorAll('[data-hand]'),

  dropZone: document.getElementById('drop-zone'),
  fileInput: document.getElementById('file-input'),
  uploadBtn: document.getElementById('upload-btn'),
  cameraBtn: document.getElementById('camera-btn'),
  demoBtn: document.getElementById('demo-btn'),
  newPhotoBtn: document.getElementById('new-photo-btn'),

  captureSection: document.getElementById('capture-section'),
  workspaceSection: document.getElementById('workspace-section'),
  resultsSection: document.getElementById('results-section'),

  statusBanner: document.getElementById('status-banner'),
  statusText: document.getElementById('status-text'),
  statusMeta: document.getElementById('status-meta'),

  rulerControls: document.getElementById('ruler-controls'),
  rulerDistInput: document.getElementById('ruler-dist-input'),
  rulerUnitLabel: document.getElementById('ruler-unit-label'),

  redetectCardBtn: document.getElementById('redetect-card-btn'),
  redetectFingersBtn: document.getElementById('redetect-fingers-btn'),

  poseSelect: document.getElementById('pose-select'),
  parallaxSlider: document.getElementById('parallax-slider'),
  parallaxVal: document.getElementById('parallax-val'),
  parallaxReadout: document.getElementById('parallax-readout'),

  baselineSlider: document.getElementById('baseline-slider'),
  baselineVal: document.getElementById('baseline-val'),
  baselineResetBtn: document.getElementById('baseline-reset-btn'),

  editorCanvas: document.getElementById('editor-canvas'),
  edgePreviewContainer: document.getElementById('edge-preview-container'),
  specCardsGrid: document.getElementById('spec-cards-grid'),
  spacingSummary: document.getElementById('spacing-summary'),

  qualityBadge: document.getElementById('quality-badge'),
  qualityBadgeText: document.getElementById('quality-badge-text'),
  qualityDrawer: document.getElementById('quality-drawer'),
  qualityTip: document.getElementById('quality-tip'),
  qualityChecksGrid: document.getElementById('quality-checks-grid'),

  copyTextBtn: document.getElementById('copy-text-btn'),
  copyJsonBtn: document.getElementById('copy-json-btn'),
  downloadPngBtn: document.getElementById('download-png-btn'),
  downloadScadBtn: document.getElementById('download-scad-btn'),

  toast: document.getElementById('toast'),

  cameraModal: {
    modal: document.getElementById('camera-modal'),
    video: document.getElementById('camera-video'),
    closeBtn: document.getElementById('camera-close-btn'),
    snapBtn: document.getElementById('camera-snap-btn'),
    statusText: document.getElementById('camera-status'),
    guideCard: document.getElementById('guide-card'),
    guideRuler: document.getElementById('guide-ruler'),
    levelPill: document.getElementById('level-pill'),
    levelDot: document.getElementById('level-dot'),
    levelText: document.getElementById('level-text'),
    hudBadges: document.getElementById('camera-hud-badges'),
  },
};

const editor = new CanvasEditor(dom.editorCanvas, {
  onCardCornersChange: (cornersPx, committed) => {
    const calib = buildCardCalibration(cornersPx, state.sourceW, state.sourceH, state.focalLength35mm);
    if (!calib) return;
    state.calibration = calib;
    state.calibrationManuallyEdited = true;

    if (committed && !state.fingersManuallyEdited) {
      runFingerDetection();
    } else {
      recomputeMetricsAndRender();
    }
  },
  onRulerPtsChange: (ptsPx, committed) => {
    const calib = buildRulerCalibration(
      ptsPx[0],
      ptsPx[1],
      state.rulerDistMm,
      state.sourceW,
      state.sourceH,
      state.focalLength35mm,
    );
    if (!calib) return;
    state.calibration = calib;
    state.calibrationManuallyEdited = true;

    if (committed && !state.fingersManuallyEdited) {
      runFingerDetection();
    } else {
      recomputeMetricsAndRender();
    }
  },
  onFingerChange: (id, updatedFinger) => {
    state.fingersManuallyEdited = true;
    state.fingers = { ...state.fingers, [id]: updatedFinger };
    recomputeMetricsAndRender();
  },
});

const cameraModal = new CameraModal(dom.cameraModal, (capturedCanvas) => {
  trackEvent('photo_captured_camera', { mode: state.mode });
  processDecodedCanvas(capturedCanvas, null);
});

function init() {
  initAdSlots();
  bindControls();
  syncToggleUI();
}

function bindControls() {
  // Unit switch (mm / in)
  dom.unitBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.unit = btn.dataset.unit;
      syncToggleUI();
      if (state.metrics) {
        editor.setState({ unit: state.unit });
        renderResults();
      }
    });
  });

  // Calibration mode switch (auto / card / ruler)
  dom.modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPref = btn.dataset.mode;
      if (nextPref === state.modePreference) return;
      state.modePreference = nextPref;
      if (nextPref !== 'auto') state.mode = nextPref;
      syncToggleUI();
      if (state.sourceCanvas) {
        runFullDetectionPipeline();
      }
    });
  });

  // Canvas view switch (original / rectified)
  dom.viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.view;
      syncToggleUI();
      if (state.sourceCanvas) {
        editor.setState({ viewMode: state.viewMode });
        editor.resizeAndRender();
      }
    });
  });

  // Hand side toggle
  dom.handBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextHand = btn.dataset.hand;
      if (nextHand === state.hand) return;
      state.hand = nextHand;
      state.handAuto = false;
      swapFingerLabels();
      syncToggleUI();
      recomputeMetricsAndRender();
    });
  });

  // File upload + drag & drop
  dom.uploadBtn.addEventListener('click', () => dom.fileInput.click());
  dom.newPhotoBtn.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleUploadedFile(file);
    e.target.value = '';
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
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      handleUploadedFile(file);
    }
  });

  // Guided camera
  dom.cameraBtn.addEventListener('click', () =>
    cameraModal.open(state.modePreference === 'ruler' ? 'ruler' : 'card'),
  );

  // Built-in synthetic demo photo
  dom.demoBtn.addEventListener('click', () => {
    trackEvent('demo_loaded', { mode: state.modePreference });
    state.modePreference = 'auto';
    syncToggleUI();
    const { canvas } = renderSampleDemoCanvas(1200, 960);
    processDecodedCanvas(canvas, 28, true);
  });

  // Ruler distance input
  dom.rulerDistInput.addEventListener('input', () => {
    const val = parseFloat(dom.rulerDistInput.value);
    if (!Number.isFinite(val) || val <= 0) return;
    state.rulerDistMm = state.unit === 'in' ? val * 25.4 : val;
    if (state.calibration?.mode === 'ruler') {
      state.calibration = buildRulerCalibration(
        state.calibration.rulerPtsPx[0],
        state.calibration.rulerPtsPx[1],
        state.rulerDistMm,
        state.sourceW,
        state.sourceH,
        state.focalLength35mm,
      );
      recomputeMetricsAndRender();
    }
  });

  // Re-detect buttons
  dom.redetectCardBtn.addEventListener('click', () => {
    if (state.sourceCanvas) runFullDetectionPipeline();
  });
  dom.redetectFingersBtn.addEventListener('click', () => {
    if (state.sourceCanvas && state.calibration) {
      state.fingersManuallyEdited = false;
      runFingerDetection();
    }
  });

  // Parallax preset & slider
  dom.poseSelect.addEventListener('change', () => {
    const preset = PARALLAX_PRESETS[dom.poseSelect.value];
    if (preset) {
      state.fingerHeightMm = preset.heightMm;
      dom.parallaxSlider.value = String(preset.heightMm);
      dom.parallaxVal.textContent = `${preset.heightMm} mm`;
      recomputeMetricsAndRender();
    }
  });
  dom.parallaxSlider.addEventListener('input', () => {
    const v = parseInt(dom.parallaxSlider.value, 10) || 0;
    state.fingerHeightMm = v;
    dom.parallaxVal.textContent = `${v} mm`;
    recomputeMetricsAndRender();
  });

  // Hand baseline angle trim
  dom.baselineSlider.addEventListener('input', () => {
    const deg = parseFloat(dom.baselineSlider.value) || 0;
    state.baselineAngleDeg = deg;
    dom.baselineVal.textContent = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`;
    recomputeMetricsAndRender();
  });
  dom.baselineResetBtn.addEventListener('click', () => {
    state.baselineAngleDeg = 0;
    dom.baselineSlider.value = '0';
    dom.baselineVal.textContent = '0.0°';
    recomputeMetricsAndRender();
  });

  // Export actions
  dom.copyTextBtn.addEventListener('click', async () => {
    if (!state.metrics) return;
    await copyToClipboard(formatSpecText(state.metrics, state.hand, state.unit));
    showToast('Copied spec sheet to clipboard!');
    trackEvent('export_copy_text');
  });
  dom.copyJsonBtn.addEventListener('click', async () => {
    if (!state.metrics) return;
    await copyToClipboard(formatSpecJson(state.metrics, state.hand));
    showToast('Copied JSON specs to clipboard!');
    trackEvent('export_copy_json');
  });
  dom.downloadPngBtn.addEventListener('click', () => {
    if (!state.metrics) return;
    downloadSpecCardPng(state.metrics, state.hand, state.unit);
    showToast('Downloaded PNG spec card!');
    trackEvent('export_png');
  });
  dom.downloadScadBtn.addEventListener('click', () => {
    if (!state.metrics) return;
    downloadTextFile(`measuremycrimp-${state.hand}-edge.scad`, formatOpenScad(state.metrics, state.hand));
    showToast('Downloaded OpenSCAD 3D-print file!');
    trackEvent('export_scad');
  });
}

function syncToggleUI() {
  dom.unitBtns.forEach((b) => b.classList.toggle('seg-btn--active', b.dataset.unit === state.unit));
  dom.modeBtns.forEach((b) => b.classList.toggle('seg-btn--active', b.dataset.mode === state.modePreference));
  dom.viewBtns.forEach((b) => b.classList.toggle('seg-btn--active', b.dataset.view === state.viewMode));
  dom.handBtns.forEach((b) => b.classList.toggle('seg-btn--active', b.dataset.hand === state.hand));

  dom.rulerControls.hidden = state.mode !== 'ruler';
  dom.redetectCardBtn.textContent =
    state.modePreference === 'auto'
      ? 'Re-run Auto-Detect'
      : state.mode === 'card'
        ? 'Auto-Detect Card'
        : 'Auto-Detect Ruler';
  dom.rulerUnitLabel.textContent = state.unit === 'in' ? 'inches' : 'mm';
  dom.rulerDistInput.value =
    state.unit === 'in'
      ? (state.rulerDistMm / 25.4).toFixed(2)
      : Math.round(state.rulerDistMm).toString();
}

async function handleUploadedFile(file) {
  trackEvent('photo_uploaded', { mode: state.mode });
  try {
    const buf = await file.arrayBuffer();
    const exif = parseJpegExif(buf);
    const focal35 = exif.focalLengthIn35mm || null;

    const blobUrl = URL.createObjectURL(file);
    const img = await loadImageElement(blobUrl);
    URL.revokeObjectURL(blobUrl);

    // Cap working canvas at 1800 px max dimension for crisp accuracy + instant mobile speed
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    processDecodedCanvas(canvas, focal35, false);
  } catch (err) {
    showToast(`Could not load image: ${err.message}`);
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

function processDecodedCanvas(canvas, focalLength35mm = null, isDemo = false) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  state.sourceCanvas = canvas;
  state.sourceRgba = imgData.data;
  state.sourceW = canvas.width;
  state.sourceH = canvas.height;
  state.focalLength35mm = focalLength35mm;
  state.fingersManuallyEdited = false;
  state.calibrationManuallyEdited = false;
  state.handAuto = true;
  state.viewMode = 'original';
  state.baselineAngleDeg = 0;
  dom.baselineSlider.value = '0';
  dom.baselineVal.textContent = '0.0°';

  // For synthetic planar demo, default Z=0 so user sees exact ground-truth match immediately
  if (isDemo) {
    state.fingerHeightMm = 0;
    dom.poseSelect.value = 'flat';
    dom.parallaxSlider.value = '0';
    dom.parallaxVal.textContent = '0 mm';
  }

  dom.workspaceSection.hidden = false;
  dom.resultsSection.hidden = false;
  editor.setImage(canvas, imgData.data);

  runFullDetectionPipeline();
  dom.workspaceSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function runFullDetectionPipeline() {
  const t0 = performance.now();

  let cardRes = null;
  let rulerRes = null;

  if (state.modePreference === 'auto') {
    const auto = detectCalibrationAuto(state.sourceRgba, state.sourceW, state.sourceH, state.rulerDistMm);
    state.mode = auto.mode;
    state.autoDetectedMode = auto.autoSelected;
    cardRes = auto.card;
    rulerRes = auto.ruler;
  } else {
    state.mode = state.modePreference;
    state.autoDetectedMode = false;
    if (state.mode === 'card') {
      cardRes = detectCardQuad(state.sourceRgba, state.sourceW, state.sourceH);
    } else {
      rulerRes = detectRulerEdge(state.sourceRgba, state.sourceW, state.sourceH, state.rulerDistMm);
    }
  }

  state.calibrationManuallyEdited = false;
  state.cardInfo = cardRes;
  state.rulerInfo = rulerRes;

  if (state.mode === 'card') {
    state.cardDetected = cardRes.detected;
    state.cardConfidence = cardRes.confidence;
    state.rulerEdgeDetected = false;
    state.rulerScaleDetected = false;
    state.calibration = buildCardCalibration(
      cardRes.corners,
      state.sourceW,
      state.sourceH,
      state.focalLength35mm,
    );
  } else {
    state.cardDetected = false;
    state.cardConfidence = 0;
    state.rulerEdgeDetected = rulerRes.edgeDetected;
    state.rulerScaleDetected = rulerRes.scaleDetected;
    state.rulerDistMm = rulerRes.knownDistMm;
    state.calibration = buildRulerCalibration(
      rulerRes.rulerPtsPx[0],
      rulerRes.rulerPtsPx[1],
      rulerRes.knownDistMm,
      state.sourceW,
      state.sourceH,
      state.focalLength35mm,
    );
  }

  runFingerDetection(t0);
}

function runFingerDetection(t0 = performance.now()) {
  if (!state.calibration) return;

  const fingerRes = detectFingers(state.sourceRgba, state.sourceW, state.sourceH, state.calibration, {
    handPreference: state.handAuto ? 'auto' : state.hand,
    fingerHeightMm: state.fingerHeightMm,
    baselineAngleDeg: state.baselineAngleDeg,
  });

  state.fingerInfo = fingerRes;
  state.fingers = fingerRes.fingers;
  state.silhouetteImg = fingerRes.silhouetteImg;
  state.hand = fingerRes.hand;
  state.metrics = fingerRes.metrics;
  state.lastElapsedMs = Math.round(performance.now() - t0);

  syncToggleUI();
  updateStatusBanner(fingerRes);
  editor.setState({
    calibration: state.calibration,
    fingers: state.fingers,
    metrics: state.metrics,
    silhouetteImg: state.silhouetteImg,
    viewMode: state.viewMode,
    unit: state.unit,
  });
  editor.resizeAndRender();
  renderResults();
}

function recomputeMetricsAndRender() {
  if (!state.calibration || !state.fingers) return;
  state.metrics = computeFingerMetrics(
    state.fingers,
    state.calibration,
    state.fingerHeightMm,
    state.baselineAngleDeg,
  );

  editor.setState({
    calibration: state.calibration,
    fingers: state.fingers,
    metrics: state.metrics,
    viewMode: state.viewMode,
    unit: state.unit,
  });
  renderResults();
}

function swapFingerLabels() {
  if (!state.fingers) return;
  const f = state.fingers;
  // Flip left-to-right labels when user toggles Right <-> Left hand
  state.fingers = {
    index: { ...f.pinky, id: 'index' },
    middle: { ...f.ring, id: 'middle' },
    ring: { ...f.middle, id: 'ring' },
    pinky: { ...f.index, id: 'pinky' },
  };
}

function updateStatusBanner(fingerRes) {
  dom.statusBanner.classList.remove('status-banner--ok', 'status-banner--warn');

  const autoTag = state.autoDetectedMode ? 'Auto-detected: ' : '';

  if (state.mode === 'ruler') {
    if (state.rulerEdgeDetected && state.rulerScaleDetected && fingerRes.detected) {
      dom.statusBanner.classList.add('status-banner--ok');
      dom.statusText.textContent = `${autoTag}Ruler edge, metric tick scale & fingers detected! Verify A–B matches the distance shown and nudge any handle if needed.`;
    } else if (state.rulerEdgeDetected) {
      dom.statusBanner.classList.add('status-banner--warn');
      dom.statusText.textContent = `${autoTag}Ruler bottom edge aligned! Slide A & B along the edge onto two exact tick marks (e.g. 10 & 110 mm) to lock in scale.`;
    } else {
      dom.statusBanner.classList.add('status-banner--warn');
      dom.statusText.textContent =
        'Ruler Mode: Drag A & B onto two known tick marks (e.g. 0 and 100 mm) along the bottom ruler edge.';
    }
  } else if (state.cardDetected && fingerRes.detected) {
    dom.statusBanner.classList.add('status-banner--ok');
    dom.statusText.textContent = `${autoTag}ID-1 card & fingers detected! Nudge any handle if needed — switch to Rectified Grid to verify alignment.`;
  } else if (state.cardDetected) {
    dom.statusBanner.classList.add('status-banner--warn');
    dom.statusText.textContent = `${autoTag}Card detected, but finger contrast was low. Drag the 4 colored markers onto your finger tips.`;
  } else {
    dom.statusBanner.classList.add('status-banner--warn');
    dom.statusText.textContent =
      'Low reference contrast — drag the 4 blue corners onto your card edges (or switch to Ruler mode above).';
  }

  dom.statusMeta.textContent = `Processed locally in ${state.lastElapsedMs} ms · ${state.sourceW}×${state.sourceH}px`;
}

function renderResults() {
  if (!state.metrics) return;
  const m = state.metrics;

  // Parallax info readout
  const camCm = Math.round(m.cameraHeightMm / 10);
  const corrStr = m.fingerHeightMm > 0 ? `${m.parallaxPct.toFixed(1)}% radial scale` : 'off (0 mm)';
  dom.parallaxReadout.textContent = `Est. camera height: ~${camCm} cm · Correction: ${corrStr}`;

  // Finger spec cards
  const order = state.hand === 'left' ? ['pinky', 'ring', 'middle', 'index'] : ['index', 'middle', 'ring', 'pinky'];
  dom.specCardsGrid.innerHTML = order
    .map((id) => {
      const meta = FINGER_META[id];
      const off = m.offsetsFromMiddleMm[id];
      const w = m.widthsMm[id];
      return `
        <div class="spec-card" style="--accent: ${meta.color}">
          <div class="spec-card__top">
            <span class="spec-card__dot"></span>
            <span class="spec-card__name">${meta.label}</span>
          </div>
          <div class="spec-card__value">${formatVal(off, state.unit, true)}</div>
          <div class="spec-card__sub">Offset vs. Middle</div>
          <div class="spec-card__width">Pad width: <strong>${formatVal(w, state.unit)}</strong></div>
        </div>
      `;
    })
    .join('');

  // Center spacing & span summary
  const sp = m.centerSpacingMm;
  dom.spacingSummary.innerHTML = `
    <div class="metric-pill">
      <span>Total 4-Finger Span</span>
      <strong>${formatVal(m.totalSpanMm, state.unit)}</strong>
    </div>
    <div class="metric-pill">
      <span>Index – Middle</span>
      <strong>${formatVal(sp.indexToMiddle, state.unit)}</strong>
    </div>
    <div class="metric-pill">
      <span>Middle – Ring</span>
      <strong>${formatVal(sp.middleToRing, state.unit)}</strong>
    </div>
    <div class="metric-pill">
      <span>Ring – Pinky</span>
      <strong>${formatVal(sp.ringToPinky, state.unit)}</strong>
    </div>
  `;

  // Live scaled SVG ergonomic edge profile
  renderEdgePreviewSvg(dom.edgePreviewContainer, m, state.hand, state.unit);

  // Photo Quality & Estimated Accuracy (±mm) diagnostics
  renderQualityReport();
}

function renderQualityReport() {
  const report = evaluatePhotoQuality({
    calibration: state.calibration,
    metrics: state.metrics,
    cardInfo: state.cardInfo,
    rulerInfo: state.rulerInfo,
    fingerInfo: state.fingerInfo,
    manuallyAdjusted: state.calibrationManuallyEdited || state.fingersManuallyEdited,
    hasExifFocal: Boolean(state.focalLength35mm),
    baselineAngleDeg: state.baselineAngleDeg,
  });
  if (!report) return;

  const errStr =
    state.unit === 'in'
      ? `±${(report.estimatedErrorMm / 25.4).toFixed(2)} in`
      : `±${report.estimatedErrorMm.toFixed(1)} mm`;

  dom.qualityBadge.className = `quality-badge quality-badge--${report.grade}`;
  dom.qualityBadgeText.textContent = `Est. ${errStr} · ${report.gradeLabel}`;
  dom.qualityTip.textContent = report.topTip;

  // Auto-open details drawer if photo quality is fair/poor so user immediately sees why
  if (report.grade === 'poor') {
    dom.qualityDrawer.open = true;
  }

  dom.qualityChecksGrid.innerHTML = report.checks
    .map(
      (c) => `
        <div class="qcheck-card qcheck-card--${c.status}">
          <div class="qcheck-card__head">
            <span class="qcheck-card__label">${c.label}</span>
            <span class="qcheck-card__val">${c.value}</span>
          </div>
          <p class="qcheck-card__tip">${c.tip}</p>
        </div>
      `,
    )
    .join('');
}

async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
}

let toastTimer = null;
function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.add('toast--visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('toast--visible'), 2600);
}

init();
